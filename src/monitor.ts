import { describeInstance, getCdtTrafficGb, startInstance, stopInstance } from "./aliyun";
import { balanceLine, sanitizeMarkdown, sendTelegramAlert, sendTelegramText } from "./notify";
import { loadConfig } from "./store";
import { createdLabel, formatShanghai, record, uptimeLabel } from "./time";
import type { Env, InstanceDetail, TelegramConfig, UserConfig } from "./types";
import { APP_VERSION } from "./version";

function clockText(detail: InstanceDetail): string {
  return `创建: ${createdLabel(detail.creationTime)}\n已运行: ${uptimeLabel(detail.status, detail.startTime)}`;
}

async function checkUser(user: UserConfig, telegram: TelegramConfig, logs: string[]): Promise<void> {
  const name = user.name || user.instance_id;
  if (user.paused) {
    record(logs, `[${name}] 监控已暂停，跳过本轮检查`);
    return;
  }

  try {
    const traffic = await getCdtTrafficGb(user);
    const detail = await describeInstance(user);
    const status = detail?.status;
    if (!detail || !status) {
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
            `机器: ${sanitizeMarkdown(name)}\n${clockText(detail)}\n当前流量: ${traffic.toFixed(2)}GB${line}\n动作: 已发送开机命令 ✅`,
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
        `机器: ${sanitizeMarkdown(name)}\n${clockText(detail)}\n当前流量: ${traffic.toFixed(2)}GB${line}\n动作: 已触发止损关机 🛑`,
        "red",
      );
      return;
    }
    record(logs, `[${name}] 已停止止损 - ${traffic.toFixed(2)}GB`);
  } catch (error) {
    record(logs, `[${name}] 检查出错: ${error instanceof Error ? error.message : error}`);
  }
}

async function hourlyLine(user: UserConfig): Promise<string> {
  const name = sanitizeMarkdown(user.name || user.instance_id);
  if (user.paused) {
    const detail = await describeInstance(user).catch(() => null);
    const clock = detail ? `\n${clockText(detail)}` : "";
    return `*${name}*\n巡检已暂停${clock}`;
  }
  try {
    const traffic = await getCdtTrafficGb(user);
    const detail = await describeInstance(user);
    const status = detail?.status;
    const statusText = status === "Running" ? "运行中" : status === "Stopped" ? "已关机" : status || "未知";
    const clock = detail ? `\n${clockText(detail)}` : "";
    return `*${name}*\n状态: ${statusText}${clock}\n流量: ${traffic.toFixed(2)} / ${user.traffic_limit} GB`;
  } catch (error) {
    const reason = sanitizeMarkdown(error instanceof Error ? error.message : String(error));
    return `*${name}*\n查询失败: ${reason}`;
  }
}

export async function runHourlyNotice(env: Env): Promise<string[]> {
  const logs: string[] = [];
  try {
    const config = await loadConfig(env);
    if (!config.telegram.bot_token || !config.telegram.chat_id) {
      record(logs, "未配置 Telegram，跳过每小时通知");
      return logs;
    }
    if (config.users.length === 0) {
      record(logs, "没有配置实例，跳过每小时通知");
      return logs;
    }
    const lines = [`⏰ *[每小时状态]* v${APP_VERSION}`, formatShanghai(), ""];
    for (const user of config.users) lines.push(await hourlyLine(user), "");
    const error = await sendTelegramText(config.telegram.bot_token, config.telegram.chat_id, lines.join("\n").trim());
    record(logs, error ? `每小时通知未发送: ${error}` : "每小时通知已发送");
  } catch (error) {
    record(logs, `每小时通知失败: ${error instanceof Error ? error.message : error}`);
  }
  return logs;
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
