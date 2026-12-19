import { discoverTelegram, handleTelegramUpdate, setupWebhook, type TgUpdate } from "./bot";
import { runHourlyNotice, runMonitor } from "./monitor";
import { runReport } from "./report";
import { formOptions, loadConfig, saveConfig } from "./store";
import { APP_VERSION } from "./version";
import { EMPTY_CONFIG, type Env } from "./types";

const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,PUT,OPTIONS",
  "Access-Control-Allow-Headers": "Authorization,Content-Type",
  "Access-Control-Max-Age": "86400",
};

function json(data: unknown, status = 200): Response {
  return Response.json(data, { status, headers: CORS });
}

function safeEqual(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let index = 0; index < left.length; index += 1) diff |= left.charCodeAt(index) ^ right.charCodeAt(index);
  return diff === 0;
}

function authorized(request: Request, env: Env): boolean {
  const header = request.headers.get("Authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice("Bearer ".length).trim() : "";
  return Boolean(env.ADMIN_TOKEN) && safeEqual(token, env.ADMIN_TOKEN || "");
}

export async function handleFetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(request.url);
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });

  if (url.pathname === "/telegram" && request.method === "POST") {
    const secret = request.headers.get("X-Telegram-Bot-Api-Secret-Token") || "";
    if (!env.ADMIN_TOKEN || !safeEqual(secret, env.ADMIN_TOKEN)) return new Response("unauthorized", { status: 401 });
    let update: TgUpdate;
    try {
      update = (await request.json()) as TgUpdate;
    } catch {
      return new Response("bad request", { status: 400 });
    }
    ctx.waitUntil(
      handleTelegramUpdate(update, env).catch((error: unknown) => {
        console.error(error instanceof Error ? error.message : error);
      }),
    );
    return new Response("ok");
  }

  if (!url.pathname.startsWith("/api/")) return new Response(null, { status: 404 });
  if (url.pathname === "/api/health") return json({ ok: true, service: "aliyun-ecs-monitor", version: APP_VERSION });
  if (!env.ADMIN_TOKEN) return json({ error: "Worker 还没有设置 ADMIN_TOKEN" }, 500);
  if (!authorized(request, env)) return json({ error: "管理口令不正确" }, 401);

  try {
    return await route(request, env, url);
  } catch (error) {
    const message = error instanceof Error ? error.message : "请求失败";
    const status = /无效|缺少|必须|不在|格式|最多|重复|损坏/.test(message) ? 400 : 500;
    return json({ error: message }, status);
  }
}

async function readBody(request: Request): Promise<unknown> {
  if (!request.headers.get("content-type")?.includes("application/json")) return {};
  return request.json();
}

function asRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return value as Record<string, unknown>;
}

function asString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

async function route(request: Request, env: Env, url: URL): Promise<Response> {
  if (url.pathname === "/api/config" && request.method === "GET") {
    const options = formOptions();
    try {
      return json({ config: await loadConfig(env), options, warning: "" });
    } catch (error) {
      const message = error instanceof Error ? error.message : "读取配置失败";
      if (message.includes("绑定")) throw error;
      return json({ config: structuredClone(EMPTY_CONFIG), options, warning: message });
    }
  }
  if (url.pathname === "/api/config" && request.method === "PUT") {
    const config = await saveConfig(env, await request.json());
    return json({ ok: true, config });
  }
  if (url.pathname === "/api/run/monitor" && request.method === "POST") {
    return json({ ok: true, logs: await runMonitor(env) });
  }
  if (url.pathname === "/api/run/report" && request.method === "POST") {
    return json({ ok: true, logs: await runReport(env) });
  }
  if (url.pathname === "/api/run/hourly" && request.method === "POST") {
    return json({ ok: true, logs: await runHourlyNotice(env) });
  }
  if (url.pathname === "/api/telegram/discover" && request.method === "POST") {
    const body = asRecord(await readBody(request));
    const typed = asString(body.bot_token);
    const config = typed ? null : await loadConfig(env);
    const token = typed || config?.telegram.bot_token || "";
    if (!token) return json({ error: "请先填写 Telegram Bot Token" }, 400);
    const found = await discoverTelegram(token);
    return json({
      ...found,
      hint:
        found.hint ||
        (found.chats.length
          ? "点下面的会话填入 Chat ID，点用户填入管理员，然后保存。"
          : "没有读到会话。请先给机器人发送 /start，并且先不要设置 Webhook。"),
    });
  }
  if (url.pathname === "/api/telegram/webhook" && request.method === "POST") {
    const config = await loadConfig(env);
    if (!config.telegram.bot_token) return json({ error: "请先保存 Telegram Bot Token" }, 400);
    if (!/^[A-Za-z0-9_-]{8,256}$/.test(env.ADMIN_TOKEN || "")) {
      return json({ error: "ADMIN_TOKEN 需要是 8 到 256 位字母、数字、下划线或短横线" }, 400);
    }
    const webhookUrl = `${url.origin}/telegram`;
    await setupWebhook(config.telegram.bot_token, webhookUrl, env.ADMIN_TOKEN || "");
    return json({ ok: true, webhook: webhookUrl });
  }
  return json({ error: "未找到" }, 404);
}
