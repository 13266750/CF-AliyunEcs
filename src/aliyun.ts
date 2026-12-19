import { aliyunRpc } from "./rpc";
import { shanghaiNow } from "./time";
import { BALANCE_ENDPOINTS, type InstanceDetail, type Money, type UserConfig } from "./types";

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

function asArray(value: unknown): Record<string, unknown>[] {
  if (Array.isArray(value)) return value.map(asRecord);
  const record = asRecord(value);
  if (Array.isArray(record.Item)) return record.Item.map(asRecord);
  return [];
}

function parseAmount(value: unknown): number | null {
  if (value === undefined || value === null || value === "") return null;
  const amount = Number(String(value).replace(/,/g, ""));
  return Number.isFinite(amount) ? amount : null;
}

export function currencySymbol(code: string, fallback = "$"): string {
  if (code === "CNY") return "¥";
  if (code === "USD") return "$";
  return fallback || "$";
}

export async function describeInstance(user: UserConfig): Promise<InstanceDetail | null> {
  const data = await aliyunRpc({
    ak: user.ak,
    sk: user.sk,
    domain: "ecs.aliyuncs.com",
    version: "2014-05-26",
    action: "DescribeInstances",
    params: {
      RegionId: user.region,
      InstanceIds: JSON.stringify([user.instance_id]),
      PageSize: 10,
      ResourceGroupId: user.resgroup || undefined,
    },
  });
  const instances = asArray(asRecord(data.Instances).Instance);
  const found = instances.find((item) => item.InstanceId === user.instance_id) ?? instances[0];
  if (!found) return null;

  const ipList = asRecord(found.PublicIpAddress).IpAddress;
  const firstPublic = Array.isArray(ipList) ? String(ipList[0] || "") : typeof ipList === "string" ? ipList : "";
  const eip = String(asRecord(found.EipAddress).IpAddress || "");
  const memoryMb = Number(found.Memory || 0);
  const memory = memoryMb > 0 && memoryMb % 1024 === 0 ? String(memoryMb / 1024) : (memoryMb / 1024).toFixed(1);

  return {
    instance_id: user.instance_id,
    name: String(found.InstanceName || user.instance_id),
    status: String(found.Status || "Unknown"),
    ip: eip || firstPublic || "无公网IP",
    spec: `${Number(found.Cpu || 0)}C${memory}G`,
    creationTime: String(found.CreationTime || ""),
    startTime: String(found.StartTime || ""),
  };
}

export async function getInstanceStatus(user: UserConfig): Promise<string | null> {
  const detail = await describeInstance(user);
  return detail?.status ?? null;
}

export async function startInstance(user: UserConfig): Promise<void> {
  await aliyunRpc({
    ak: user.ak,
    sk: user.sk,
    domain: "ecs.aliyuncs.com",
    version: "2014-05-26",
    action: "StartInstance",
    params: { RegionId: user.region, InstanceId: user.instance_id },
  });
}

export async function stopInstance(user: UserConfig, force = false): Promise<void> {
  await aliyunRpc({
    ak: user.ak,
    sk: user.sk,
    domain: "ecs.aliyuncs.com",
    version: "2014-05-26",
    action: "StopInstance",
    params: { RegionId: user.region, InstanceId: user.instance_id, ForceStop: force },
  });
}

export async function rebootInstance(user: UserConfig, force = false): Promise<void> {
  await aliyunRpc({
    ak: user.ak,
    sk: user.sk,
    domain: "ecs.aliyuncs.com",
    version: "2014-05-26",
    action: "RebootInstance",
    params: { RegionId: user.region, InstanceId: user.instance_id, ForceStop: force },
  });
}

export async function getCdtTrafficGb(user: UserConfig): Promise<number> {
  const data = await aliyunRpc({
    ak: user.ak,
    sk: user.sk,
    domain: "cdt.aliyuncs.com",
    version: "2021-08-13",
    action: "ListCdtInternetTraffic",
    params: { RegionId: "cn-hangzhou" },
    retries: 3,
  });
  const details = Array.isArray(data.TrafficDetails) ? data.TrafficDetails : [];
  const totalBytes = details.reduce<number>((sum, item) => {
    const traffic = parseAmount(asRecord(item).Traffic) ?? 0;
    return sum + traffic;
  }, 0);
  return totalBytes / 1024 ** 3;
}

export async function getAccountBalance(user: UserConfig): Promise<Money | null> {
  const endpoints = [user.bill_endpoint, ...BALANCE_ENDPOINTS.filter((item) => item !== user.bill_endpoint)];
  for (const endpoint of endpoints) {
    try {
      const data = await aliyunRpc({
        ak: user.ak,
        sk: user.sk,
        domain: endpoint,
        version: "2017-12-14",
        action: "QueryAccountBalance",
        params: { RegionId: user.region },
        retries: 1,
      });
      if (data.Success === false) continue;
      const info = asRecord(data.Data);
      const amount = parseAmount(info.AvailableAmount);
      if (amount === null) continue;
      return { amount, currency: String(info.Currency || "") };
    } catch {
      continue;
    }
  }
  return null;
}

export async function getInstanceBill(
  user: UserConfig,
  options?: { productCode?: string },
): Promise<Money | null> {
  const cycle = shanghaiNow().month;
  try {
    const data = await aliyunRpc({
      ak: user.ak,
      sk: user.sk,
      domain: "business.aliyuncs.com",
      version: "2017-12-14",
      action: "DescribeInstanceBill",
      params: {
        RegionId: user.region,
        BillingCycle: cycle,
        InstanceID: user.instance_id,
        ProductCode: options?.productCode,
      },
      retries: 1,
    });
    if (data.Success === true || asArray(asRecord(data.Data).Items).length > 0) {
      const items = asArray(asRecord(data.Data).Items);
      const amount = items.reduce((sum, item) => sum + (parseAmount(item.PretaxAmount) ?? 0), 0);
      const currency = String(items[0]?.Currency || (user.currency === "¥" ? "CNY" : "USD"));
      return { amount, currency };
    }
  } catch {
    // 国际站经常拒掉国内账单节点，回退到账号自己的账单总览。
  }

  try {
    const data = await aliyunRpc({
      ak: user.ak,
      sk: user.sk,
      domain: user.bill_endpoint || "business.ap-southeast-1.aliyuncs.com",
      version: "2017-12-14",
      action: "QueryBillOverview",
      params: { RegionId: user.region, BillingCycle: cycle },
    });
    const items = asArray(asRecord(data.Data).Items);
    const amount = items.reduce((sum, item) => sum + (parseAmount(item.PretaxAmount) ?? 0), 0);
    const currency = String(items[0]?.Currency || (user.currency === "¥" ? "CNY" : "USD"));
    return { amount, currency };
  } catch {
    return null;
  }
}

export async function runInstanceAction(
  user: UserConfig,
  action: "start" | "stop" | "reboot",
): Promise<{ ok: boolean; message: string }> {
  try {
    if (action === "start") await startInstance(user);
    if (action === "stop") await stopInstance(user);
    if (action === "reboot") await rebootInstance(user);
    const label = action === "start" ? "启动" : action === "stop" ? "停止" : "重启";
    return { ok: true, message: `${label}命令已发送` };
  } catch (error) {
    const label = action === "start" ? "启动" : action === "stop" ? "停止" : "重启";
    return { ok: false, message: `${label}失败: ${error instanceof Error ? error.message : String(error)}` };
  }
}
