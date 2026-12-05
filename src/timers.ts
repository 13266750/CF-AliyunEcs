import { runInstanceAction } from "./aliyun";
import { sanitizeMarkdown, sendTelegramMessage } from "./notify";
import { loadConfig } from "./store";
import { record, shanghaiNow } from "./time";
import type { Env } from "./types";

export async function runDueTimers(env: Env): Promise<string[]> {
  const logs: string[] = [];
  const now = shanghaiNow();
  let config;
  try {
    config = await loadConfig(env);
  } catch (error) {
    record(logs, `读取配置失败: ${error instanceof Error ? error.message : error}`);
    return logs;
  }
  if (config.timers.length === 0) return logs;

  for (const timer of config.timers) {
    if (timer.time !== now.time) continue;
    const user = config.users.find((item) => item.instance_id === timer.instance_id);
    if (!user) continue;
    const result = await runInstanceAction(user, timer.action);
    const actionText = timer.action === "start" ? "开机" : "关机";
    const name = user.name || timer.instance_id;
    record(logs, `定时${actionText} ${name}: ${result.message}`);
    if (config.telegram.chat_id && config.telegram.bot_token) {
      await sendTelegramMessage(
        config.telegram.bot_token,
        config.telegram.chat_id,
        `⏰ 定时任务执行\n实例: \`${sanitizeMarkdown(name)}\`\n操作: ${actionText}\n结果: ${sanitizeMarkdown(result.message)}`,
      );
    }
  }
  return logs;
}
