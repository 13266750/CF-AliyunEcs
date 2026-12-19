import {
  currencySymbol,
  describeInstance,
  getAccountBalance,
  getCdtTrafficGb,
  getInstanceBill,
  runInstanceAction,
} from "./aliyun";
import { editTelegramMessage, sanitizeMarkdown, sendTelegramMessage, telegramCall } from "./notify";
import { loadConfig } from "./store";
import { createdLabel, formatShanghai, uptimeLabel } from "./time";
import type { AppConfig, Env, UserConfig } from "./types";

interface TgChat {
  id: number;
  type?: string;
  title?: string;
  username?: string;
  first_name?: string;
}

interface TgUser {
  id: number;
}

interface TgMessage {
  message_id: number;
  text?: string;
  chat: TgChat;
  from?: TgUser;
}

interface TgCallback {
  id: string;
  data?: string;
  from: TgUser;
  message?: TgMessage;
}

export interface TgUpdate {
  message?: TgMessage;
  callback_query?: TgCallback;
}

interface Markup {
  inline_keyboard: { text: string; callback_data: string }[][];
}

const EMPTY_KEYBOARD: Markup = { inline_keyboard: [] };

export const BOT_COMMANDS = [
  { command: "start", description: "检查机器人" },
  { command: "menu", description: "交互菜单" },
  { command: "list", description: "实例列表" },
  { command: "status", description: "状态查询" },
  { command: "start_instance", description: "启动实例" },
  { command: "stop", description: "停止实例" },
  { command: "reboot", description: "重启实例" },
  { command: "timers", description: "定时任务" },
  { command: "help", description: "帮助" },
];

function displayName(user: UserConfig): string {
  return user.name || user.instance_id;
}

function kb(rows: Markup["inline_keyboard"]): Markup {
  return { inline_keyboard: rows };
}

function instanceKeyboard(users: UserConfig[]): Markup {
  return kb(
    users.map((user, index) => [
      {
        text: `${displayName(user)}${user.paused ? "（已暂停）" : ""}`.slice(0, 60),
        callback_data: `inst_${index}`,
      },
    ]),
  );
}

function operationKeyboard(index: number): Markup {
  return kb([
    [{ text: "开机", callback_data: `start_${index}` }],
    [{ text: "关机", callback_data: `askstop_${index}` }],
    [{ text: "重启", callback_data: `askreboot_${index}` }],
    [{ text: "状态", callback_data: `status_${index}` }],
    [{ text: "定时", callback_data: `timers_${index}` }],
    [{ text: "返回", callback_data: "menu" }],
  ]);
}

function parseCommand(text: string): { command: string; args: string } | null {
  const match = /^\/([A-Za-z_]+)(?:@[A-Za-z0-9_]+)?(?:\s+([\s\S]*))?$/.exec(text.trim());
  if (!match) return null;
  return { command: match[1].toLowerCase(), args: (match[2] || "").trim() };
}

function findUser(config: AppConfig, identifier: string): UserConfig | undefined {
  return config.users.find((user) => user.name === identifier || user.instance_id === identifier);
}

function userAt(config: AppConfig, index: number): UserConfig | undefined {
  return config.users[index];
}

async function collectStatus(user: UserConfig): Promise<string> {
  const [detail, traffic, bill, balance] = await Promise.all([
    describeInstance(user).catch(() => null),
    getCdtTrafficGb(user).catch(() => null),
    getInstanceBill(user).catch(() => null),
    getAccountBalance(user).catch(() => null),
  ]);
  if (!detail) return "";
  const quota = user.traffic_limit || 180;
  const statusIcons: Record<string, string> = { Running: "🟢", Stopped: "⚫", Starting: "🟡", Stopping: "🟡" };
  const trafficText =
    traffic === null
      ? "⚠️ 查询失败"
      : `${traffic.toFixed(2)} GB (${quota > 0 ? ((traffic / quota) * 100).toFixed(1) : "0.0"}%)`;
  const threshold = user.bill_threshold ?? 1;
  const billText = bill ? `${user.currency || "¥"}${bill.amount.toFixed(2)}` : "⚠️ 查询失败";
  const evaluation = !bill ? "⚠️" : bill.amount > threshold ? "💸 扣费预警" : "✅";
  let balanceText = "⚠️ 查询失败";
  if (balance) {
    balanceText = `${currencySymbol(balance.currency, user.currency || "$")}${balance.amount.toFixed(2)}`;
    if (balance.amount < 0) balanceText += " ⚠️ 欠费";
  }
  return [
    `📅 时间: ${formatShanghai()}`,
    `👤 实例: *${sanitizeMarkdown(displayName(user))}* (${detail.spec})`,
    `🖥️ 状态: ${statusIcons[detail.status] || "❓"} ${detail.status}`,
    `🕐 创建: ${createdLabel(detail.creationTime)}`,
    `⏱️ 已运行: ${uptimeLabel(detail.status, detail.startTime)}`,
    `🌐 IP: \`${detail.ip}\``,
    `📉 流量: ${trafficText}`,
    `💰 账单: ${billText}`,
    `💳 余额: ${balanceText}`,
    `📝 评价: ${evaluation}`,
  ].join("\n");
}

function timerText(config: AppConfig, instanceId?: string): string {
  const timers = instanceId ? config.timers.filter((timer) => timer.instance_id === instanceId) : config.timers;
  if (timers.length === 0) return "当前没有定时任务。请在管理页面添加。";
  const lines = ["当前定时任务（北京时间）:"];
  for (const timer of timers) {
    const user = config.users.find((item) => item.instance_id === timer.instance_id);
    lines.push(`- ${user ? displayName(user) : timer.instance_id}: ${timer.action === "start" ? "开机" : "关机"} @ ${timer.time}`);
  }
  lines.push("修改请到管理页面。");
  return lines.join("\n");
}

export async function registerBotCommands(token: string): Promise<void> {
  await telegramCall(token, "setMyCommands", { commands: BOT_COMMANDS });
}

export async function setupWebhook(token: string, webhookUrl: string, secret: string): Promise<void> {
  await telegramCall(token, "setWebhook", {
    url: webhookUrl,
    secret_token: secret,
    allowed_updates: ["message", "callback_query"],
  });
  await registerBotCommands(token);
}

export async function discoverTelegram(token: string): Promise<{
  webhook: string;
  chats: { id: number; type: string; title: string }[];
  people: { id: number; name: string }[];
  hint?: string;
}> {
  const webhook = (await telegramCall(token, "getWebhookInfo", {})) as { url?: string };
  let updates: Array<{ message?: { chat?: TgChat; from?: TgUser & { first_name?: string; username?: string } } }> = [];
  try {
    updates = (await telegramCall(token, "getUpdates", { limit: 50, timeout: 0 })) as typeof updates;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.toLowerCase().includes("webhook")) {
      return {
        webhook: webhook?.url || "",
        chats: [],
        people: [],
        hint: "已经设置了 Webhook，所以读不到历史消息。只发给自己时，Chat ID 和管理员都填你的 Telegram 用户 ID。",
      };
    }
    throw error;
  }
  const chats = new Map<number, { id: number; type: string; title: string }>();
  const people = new Map<number, { id: number; name: string }>();
  for (const update of updates ?? []) {
    const chat = update.message?.chat;
    if (chat?.id) {
      chats.set(chat.id, {
        id: chat.id,
        type: chat.type || "private",
        title: chat.title || chat.username || chat.first_name || String(chat.id),
      });
    }
    const from = update.message?.from;
    if (from?.id) people.set(from.id, { id: from.id, name: from.username || from.first_name || String(from.id) });
  }
  return { webhook: webhook?.url || "", chats: [...chats.values()], people: [...people.values()] };
}

async function showMenu(token: string, chatId: number, messageId: number | undefined, config: AppConfig): Promise<void> {
  const text = config.users.length ? "请选择实例:" : "没有配置实例。";
  const markup = config.users.length ? instanceKeyboard(config.users) : EMPTY_KEYBOARD;
  if (messageId) await editTelegramMessage(token, chatId, messageId, text, markup);
  else await sendTelegramMessage(token, chatId, text, markup);
}

async function runAction(
  token: string,
  chatId: number,
  messageId: number | undefined,
  user: UserConfig,
  action: "start" | "stop" | "reboot",
): Promise<void> {
  const label = action === "start" ? "启动" : action === "stop" ? "停止" : "重启";
  const pending = `正在${label} ${displayName(user)}...`;
  if (messageId) await editTelegramMessage(token, chatId, messageId, pending, EMPTY_KEYBOARD);
  else await sendTelegramMessage(token, chatId, pending);
  const result = await runInstanceAction(user, action);
  const text = `${result.ok ? "成功" : "失败"}: ${displayName(user)}\n${result.message}`;
  if (messageId) await editTelegramMessage(token, chatId, messageId, text, EMPTY_KEYBOARD);
  else await sendTelegramMessage(token, chatId, text);
}

async function onText(config: AppConfig, token: string, chatId: number, text: string): Promise<void> {
  const command = parseCommand(text);
  if (!command) return;

  if (command.command === "start") {
    await sendTelegramMessage(token, chatId, "阿里云 ECS 控制机器人已就绪。使用 /menu 打开交互菜单。");
    return;
  }
  if (command.command === "help") {
    await sendTelegramMessage(
      token,
      chatId,
      [
        "/start - 检查机器人",
        "/menu - 交互菜单",
        "/list - 实例列表",
        "/status <实例名或ID> - 查询状态",
        "/start_instance <实例名或ID> - 开机",
        "/stop <实例名或ID> - 关机",
        "/reboot <实例名或ID> - 重启",
        "/timers - 查看定时任务",
        "定时任务在管理页面里修改。",
      ].join("\n"),
    );
    return;
  }
  if (command.command === "menu") {
    await showMenu(token, chatId, undefined, config);
    return;
  }
  if (command.command === "list") {
    if (config.users.length === 0) {
      await sendTelegramMessage(token, chatId, "没有配置实例。");
      return;
    }
    const lines = ["实例列表:"];
    config.users.forEach((user, index) => {
      const paused = user.paused ? "，已暂停" : "";
      lines.push(`${index + 1}. ${displayName(user)} (${user.region}${paused})`);
    });
    await sendTelegramMessage(token, chatId, lines.join("\n"));
    return;
  }
  if (command.command === "timers") {
    await sendTelegramMessage(token, chatId, timerText(config));
    return;
  }
  if (command.command === "status") {
    if (!command.args) {
      await sendTelegramMessage(token, chatId, "用法: /status <实例名或ID>");
      return;
    }
    const user = findUser(config, command.args);
    if (!user) {
      await sendTelegramMessage(token, chatId, "未找到该实例。");
      return;
    }
    await sendTelegramMessage(token, chatId, `正在查询 \`${sanitizeMarkdown(displayName(user))}\` 状态...`);
    const message = await collectStatus(user);
    await sendTelegramMessage(token, chatId, message || `查询实例 \`${sanitizeMarkdown(displayName(user))}\` 失败。`);
    return;
  }
  if (command.command === "start_instance" || command.command === "stop" || command.command === "reboot") {
    const action = command.command === "start_instance" ? "start" : command.command;
    const usage = { start: "/start_instance", stop: "/stop", reboot: "/reboot" }[action];
    if (!command.args) {
      await sendTelegramMessage(token, chatId, `用法: ${usage} <实例名或ID>`);
      return;
    }
    const user = findUser(config, command.args);
    if (!user) {
      await sendTelegramMessage(token, chatId, "未找到该实例。");
      return;
    }
    if (action === "start") {
      await runAction(token, chatId, undefined, user, "start");
      return;
    }
    const index = config.users.indexOf(user);
    const label = action === "stop" ? "关机" : "重启";
    await sendTelegramMessage(token, chatId, `确认对 ${displayName(user)} 执行${label}？`, kb([
      [{ text: `确认${label}`, callback_data: `${action}_${index}` }],
      [{ text: "取消", callback_data: "cancel" }],
    ]));
  }
}

async function onCallback(config: AppConfig, token: string, callback: TgCallback): Promise<void> {
  const message = callback.message;
  if (!message) return;
  const chatId = message.chat.id;
  const messageId = message.message_id;
  const data = callback.data || "";
  await telegramCall(token, "answerCallbackQuery", { callback_query_id: callback.id }).catch(() => undefined);

  if (data === "menu") {
    await showMenu(token, chatId, messageId, config);
    return;
  }
  if (data === "cancel") {
    await editTelegramMessage(token, chatId, messageId, "已取消。", EMPTY_KEYBOARD);
    return;
  }

  const matched = /^(inst|start|askstop|askreboot|stop|reboot|status|timers)_(\d+)$/.exec(data);
  if (!matched) return;
  const index = Number(matched[2]);
  const user = userAt(config, index);
  if (!user) {
    await editTelegramMessage(token, chatId, messageId, "实例不存在，配置可能已经更新。请重新 /menu。", EMPTY_KEYBOARD);
    return;
  }

  if (matched[1] === "inst") {
    await editTelegramMessage(token, chatId, messageId, `已选择: *${sanitizeMarkdown(displayName(user))}*`, operationKeyboard(index));
    return;
  }
  if (matched[1] === "start") {
    await runAction(token, chatId, messageId, user, "start");
    return;
  }
  if (matched[1] === "askstop" || matched[1] === "askreboot") {
    const action = matched[1] === "askstop" ? "stop" : "reboot";
    const label = action === "stop" ? "停止" : "重启";
    await editTelegramMessage(token, chatId, messageId, `确认${label} ${displayName(user)}？`, kb([
      [{ text: `确认${label}`, callback_data: `${action}_${index}` }],
      [{ text: "取消", callback_data: "cancel" }],
    ]));
    return;
  }
  if (matched[1] === "stop" || matched[1] === "reboot") {
    await runAction(token, chatId, messageId, user, matched[1]);
    return;
  }
  if (matched[1] === "status") {
    await editTelegramMessage(token, chatId, messageId, `正在查询 \`${sanitizeMarkdown(displayName(user))}\` 状态...`, EMPTY_KEYBOARD);
    const status = await collectStatus(user);
    await editTelegramMessage(token, chatId, messageId, status || `查询实例 \`${sanitizeMarkdown(displayName(user))}\` 失败。`, EMPTY_KEYBOARD);
    return;
  }
  await editTelegramMessage(token, chatId, messageId, timerText(config, user.instance_id), operationKeyboard(index));
}

export async function handleTelegramUpdate(update: TgUpdate, env: Env): Promise<void> {
  let config: AppConfig;
  try {
    config = await loadConfig(env);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    return;
  }
  const token = config.telegram.bot_token;
  const callback = update.callback_query;
  const message = callback?.message || update.message;
  const from = callback?.from || update.message?.from;
  if (!token || !from || !message) return;
  const chatId = message.chat.id;

  if (!config.admin_users.includes(from.id)) {
    if (callback) {
      await telegramCall(token, "answerCallbackQuery", {
        callback_query_id: callback.id,
        text: "无权限",
        show_alert: true,
      }).catch(() => undefined);
    } else {
      await sendTelegramMessage(token, chatId, "无权限。请在管理页面把你的 Telegram 用户 ID 加到管理员。");
    }
    return;
  }

  try {
    if (callback) await onCallback(config, token, callback);
    else if (update.message?.text) await onText(config, token, chatId, update.message.text);
  } catch (error) {
    console.error(`Bot 内部错误: ${error instanceof Error ? error.message : error}`);
    await sendTelegramMessage(token, chatId, "内部错误，请到 Cloudflare Workers 日志里查看详情。");
  }
}
