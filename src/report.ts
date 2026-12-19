import { currencySymbol, describeInstance, getAccountBalance, getCdtTrafficGb, getInstanceBill } from "./aliyun";
import { sanitizeMarkdown, sendBark, sendTelegramText } from "./notify";
import { loadConfig } from "./store";
import { createdLabel, record, shanghaiNow, uptimeLabel } from "./time";
import type { Env, Money, UserConfig } from "./types";

function moneyText(user: UserConfig, money: Money | null, owe: boolean): string {
  if (!money) return "⚠️ 查询失败";
  const text = `${currencySymbol(money.currency, user.currency || "$")}${money.amount.toFixed(2)}`;
  return owe && money.amount < 0 ? `${text} ⚠️ 欠费` : text;
}

async function reportUser(
  user: UserConfig,
  balanceCache: Map<string, Money | null>,
  logs: string[],
): Promise<string> {
  const name = user.name || user.instance_id || "Unknown_Device";
  if (user.paused) {
    record(logs, `[${name}] 监控已暂停，日报只标注暂停`);
    const detail = await describeInstance(user).catch(() => null);
    const clock = detail
      ? ` 🕐 创建: ${createdLabel(detail.creationTime)}\n ⏱️ 已运行: ${uptimeLabel(detail.status, detail.startTime)}\n`
      : "";
    return `👤 *${sanitizeMarkdown(name)}* (暂停)\n ⏸️ 监控: 已暂停\n${clock}`;
  }

  const quota = user.traffic_limit || 180;
  let traffic: number | null = null;
  let bill: Money | null = null;
  let balance: Money | null = null;
  let status = "NotFound";
  let ip = "N/A";
  let spec = "N/A";
  let creationTime = "";
  let startTime = "";

  try {
    traffic = await getCdtTrafficGb(user);
  } catch (error) {
    record(logs, `[${name}] 流量查询失败: ${error instanceof Error ? error.message : error}`);
  }
  try {
    bill = await getInstanceBill(user);
  } catch (error) {
    record(logs, `[${name}] 账单查询失败: ${error instanceof Error ? error.message : error}`);
  }
  try {
    if (balanceCache.has(user.ak)) balance = balanceCache.get(user.ak) ?? null;
    else {
      balance = await getAccountBalance(user);
      balanceCache.set(user.ak, balance);
    }
  } catch (error) {
    record(logs, `[${name}] 余额查询失败: ${error instanceof Error ? error.message : error}`);
  }
  try {
    const detail = await describeInstance(user);
    if (detail) {
      status = detail.status;
      ip = detail.ip;
      spec = detail.spec;
      creationTime = detail.creationTime;
      startTime = detail.startTime;
    }
  } catch (error) {
    record(logs, `[${name}] 实例查询失败: ${error instanceof Error ? error.message : error}`);
  }

  const trafficText =
    traffic === null ? "⚠️ 查询失败" : `${traffic.toFixed(2)} GB (${quota > 0 ? ((traffic / quota) * 100).toFixed(1) : "0.0"}%)`;
  let billLimit = user.bill_threshold ?? 1;
  let billText = "Fail";
  if (bill) {
    if (bill.currency === "CNY") {
      billText = `¥${bill.amount.toFixed(2)}`;
      billLimit *= user.usd_cny_rate || 7;
    } else {
      billText = `${user.currency || "$"}${bill.amount.toFixed(2)}`;
    }
  }

  let statusIcon = "✅";
  if (!bill) statusIcon = "⚠️ 账单查询异常";
  if (traffic !== null && traffic > quota) statusIcon = "⚠️ 流量超标";
  if (bill && bill.amount > billLimit) statusIcon = "💸 扣费预警";
  if (traffic === null) statusIcon = "⚠️ 流量查询异常";

  let runIcon = status === "Running" ? "🟢" : "🔴";
  if (status === "Stopped") runIcon = "⚫";
  if (status === "NotFound") runIcon = "❓";

  const block = [
    `👤 *${sanitizeMarkdown(name)}* (${spec})`,
    ` 🖥️ 状态: ${runIcon} ${status}`,
    ` 🕐 创建: ${createdLabel(creationTime)}`,
    ` ⏱️ 已运行: ${uptimeLabel(status, startTime)}`,
    ` 🌐 IP: \`${ip}\``,
    ` 📉 流量: ${trafficText}`,
    ` 💰 账单: *${billText}*`,
    ` 💳 余额: *${moneyText(user, balance, true)}*`,
    ` 📝 评价: ${statusIcon}`,
    "",
  ].join("\n");
  record(logs, `[${name}] 日报已生成`);
  return block;
}

export async function runReport(env: Env): Promise<string[]> {
  const logs: string[] = [];
  const config = await loadConfig(env);
  const today = shanghaiNow().date;
  const lines = ["📊 *[阿里云多账号 - 每日财报]*", `📅 日期: ${today}`, ""];
  const balanceCache = new Map<string, Money | null>();
  for (const user of config.users) {
    try {
      lines.push(await reportUser(user, balanceCache, logs));
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      record(logs, `[${user.name || "Unknown"}] 日报失败: ${reason}`);
      lines.push(`❌ *${sanitizeMarkdown(user.name || "Unknown")}* Error: ${sanitizeMarkdown(reason)}\n`);
    }
  }
  if (config.users.length === 0) lines.push("当前没有配置实例。");
  const message = lines.join("\n");
  const telegramError = await sendTelegramText(config.telegram.bot_token, config.telegram.chat_id, message);
  record(logs, telegramError ? `Telegram 日报未发送: ${telegramError}` : "Telegram 日报已发送");
  if (config.bark.bark_url) {
    try {
      await sendBark(config.bark.bark_url, message);
      record(logs, "Bark 日报已发送");
    } catch (error) {
      record(logs, `Bark 日报失败: ${error instanceof Error ? error.message : error}`);
    }
  }
  return logs;
}
