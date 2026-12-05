import { redactSecrets } from "./rpc";
import { currencySymbol, getAccountBalance } from "./aliyun";
import type { Money, TelegramConfig, UserConfig } from "./types";

export function sanitizeMarkdown(text: string): string {
  return String(text).replace(/[_*`[]/g, " ").trim();
}

export function splitMessage(message: string, limit = 4000): string[] {
  const chunks: string[] = [];
  let current = "";
  for (let line of message.split("\n")) {
    while (line.length > limit) {
      if (current) {
        chunks.push(current);
        current = "";
      }
      chunks.push(line.slice(0, limit));
      line = line.slice(limit);
    }
    const candidate = current ? `${current}\n${line}` : line;
    if (candidate.length > limit && current) {
      chunks.push(current);
      current = line;
    } else {
      current = candidate;
    }
  }
  if (current) chunks.push(current);
  return chunks.length > 0 ? chunks : [""];
}

function urlEncode(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
}

interface TelegramResult {
  ok?: boolean;
  description?: string;
  result?: unknown;
}

export async function telegramCall(
  token: string,
  method: string,
  body: Record<string, unknown>,
): Promise<TelegramResult["result"]> {
  let response: Response;
  try {
    response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const safe = redactSecrets(message);
    throw new Error(token ? safe.replaceAll(token, "[TOKEN]") : safe);
  }
  const data = (await response.json().catch(() => ({}))) as TelegramResult;
  if (!data.ok) {
    const description = redactSecrets(data.description || `Telegram HTTP ${response.status}`);
    throw new Error(token ? description.replaceAll(token, "[TOKEN]") : description);
  }
  return data.result;
}

async function sendOnce(
  token: string,
  method: "sendMessage" | "editMessageText",
  body: Record<string, unknown>,
): Promise<void> {
  const plain = { ...body };
  delete plain.parse_mode;
  try {
    await telegramCall(token, method, { ...body, parse_mode: "Markdown" });
  } catch {
    await telegramCall(token, method, plain);
  }
}

export async function sendTelegramText(
  token: string,
  chatId: string | number,
  text: string,
  markup?: unknown,
): Promise<string> {
  if (!token) return "没有填写 Telegram Bot Token";
  if (chatId === "" || chatId === undefined || chatId === null) {
    return "没有填写 Chat ID。日报发到 Chat ID，不是管理员用户 ID";
  }
  try {
    for (const chunk of splitMessage(redactSecrets(text))) {
      await sendOnce(token, "sendMessage", {
        chat_id: chatId,
        text: chunk,
        reply_markup: markup,
      });
    }
    return "";
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`Telegram 发送失败: ${message}`);
    return message;
  }
}

export async function sendTelegramMessage(
  token: string,
  chatId: string | number,
  text: string,
  markup?: unknown,
): Promise<boolean> {
  return (await sendTelegramText(token, chatId, text, markup)) === "";
}

export async function editTelegramMessage(
  token: string,
  chatId: string | number,
  messageId: number,
  text: string,
  markup?: unknown,
): Promise<void> {
  try {
    await sendOnce(token, "editMessageText", {
      chat_id: chatId,
      message_id: messageId,
      text: redactSecrets(text),
      reply_markup: markup,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes("message is not modified")) return;
    await sendTelegramMessage(token, chatId, text, markup);
    console.error(`编辑消息失败，已改为新消息: ${message}`);
  }
}

export async function sendTelegramAlert(
  telegram: TelegramConfig,
  title: string,
  message: string,
  level: "green" | "red",
): Promise<boolean> {
  if (!telegram.bot_token || !telegram.chat_id) return false;
  const icon = level === "green" ? "✅" : "🚨";
  return sendTelegramMessage(
    telegram.bot_token,
    telegram.chat_id,
    `${icon} *[${sanitizeMarkdown(title)}]*\n\n${message}`,
  );
}

export async function sendBark(barkUrl: string, message: string): Promise<void> {
  const base = barkUrl.trim().replace(/\/+$/, "");
  if (!base) return;
  const url = `${base}/${urlEncode("Aliyun监控")}/${urlEncode(message.slice(0, 1200))}`;
  const response = await fetch(url, { signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error(`Bark HTTP ${response.status}`);
}

export function formatBalanceLine(balance: Money | null, fallbackCurrency: string): string {
  if (!balance) return "";
  const symbol = currencySymbol(balance.currency, fallbackCurrency || "$");
  const warning = balance.amount < 0 ? " ⚠️" : "";
  return `\n当前余额: ${symbol}${balance.amount.toFixed(2)}${warning}`;
}

export async function balanceLine(user: UserConfig): Promise<string> {
  try {
    const balance = await getAccountBalance(user);
    return formatBalanceLine(balance, user.currency);
  } catch (error) {
    console.warn(`查询余额失败: ${error instanceof Error ? error.message : error}`);
    return "";
  }
}
