import { getCdtTrafficGb, getInstanceStatus, startInstance, stopInstance } from "./aliyun";
import { balanceLine, sanitizeMarkdown, sendTelegramAlert } from "./notify";
import { loadConfig } from "./store";
import { record } from "./time";
import type { Env, TelegramConfig, UserConfig } from "./types";

async function checkUser(user: UserConfig, telegram: TelegramConfig, logs: string[]): Promise<void> {
  const name = user.name || user.instance_id;
  if (user.paused) {
    record(logs, `[${name}] 监控已暂停，跳过本轮检查`);
    return;
  }

  try {
    const traffic = await getCdtTrafficGb(user);
    const status = await getInstanceStatus(user);
    if (!status) {
      record(logs, `[${name}] 未找到实例 ${user.instance_id}`);
      return;
    }
    const limit = user.traffic_limit;

    if (traffic < limit) {
      if (status === "Stopped") {
        record(logs, `[${name}] 流量安全(${traffic.toFixed(2)}GB)，尝试启动实例`);
        try {
          await startInstance(user);
          record(logs, `[${name}] StartInstance 已发送`);
          const line = await balanceLine(user);
          await sendTelegramAlert(
            telegram,
            "恢复监控",
            `机器: ${sanitizeMarkdown(name)}\n当前流量: ${traffic.toFixed(2)}GB${line}\n动作: 已发送开机命令 ✅`,
            "green",
          );
        } catch (error) {
          const reason = error instanceof Error ? error.message : String(error);
          record(logs, `[${name}] StartInstance 失败: ${reason}`);
        }
        return;
      }
      if (status === "Running") {
        record(logs, `[${name}] 流量安全(${traffic.toFixed(2)}GB)，实例运行中`);
        return;
      }
      record(logs, `[${name}] 实例处于中间态: ${status}，不干预`);
      return;
    }

    if (status === "Running") {
      record(logs, `[${name}] 流量超标(${traffic.toFixed(2)}GB >= ${limit}GB)，正在停止`);
      await stopInstance(user);
      const line = await balanceLine(user);
      await sendTelegramAlert(
        telegram,
        "流量预警",
        `机器: ${sanitizeMarkdown(name)}\n当前流量: ${traffic.toFixed(2)}GB${line}\n动作: 已触发止损关机 🛑`,
        "red",
      );
      return;
    }
    record(logs, `[${name}] 已停止止损 - ${traffic.toFixed(2)}GB`);
  } catch (error) {
    record(logs, `[${name}] 检查出错: ${error instanceof Error ? error.message : error}`);
  }
}

export async function runMonitor(env: Env): Promise<string[]> {
  const logs: string[] = [];
  try {
    const config = await loadConfig(env);
    if (config.users.length === 0) {
      record(logs, "没有配置实例，跳过巡检");
      return logs;
    }
    for (const user of config.users) await checkUser(user, config.telegram, logs);
  } catch (error) {
    record(logs, `巡检失败: ${error instanceof Error ? error.message : error}`);
  }
  return logs;
}
