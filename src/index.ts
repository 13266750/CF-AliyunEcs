import { handleFetch } from "./api";
import { runMonitor } from "./monitor";
import { runReport } from "./report";
import { runDueTimers } from "./timers";
import type { Env } from "./types";

async function dispatch(cron: string, env: Env): Promise<void> {
  if (cron === "0 1 * * *") {
    await runReport(env);
    return;
  }
  if (cron === "*/5 * * * *") {
    await runMonitor(env);
    return;
  }
  if (cron === "* * * * *") await runDueTimers(env);
}

function notFound(): Response {
  return new Response(null, { status: 404 });
}

function safeEqual(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let index = 0; index < left.length; index += 1) diff |= left.charCodeAt(index) ^ right.charCodeAt(index);
  return diff === 0;
}

async function servePanel(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  if (request.method !== "GET" && request.method !== "HEAD") return notFound();
  let segment = "";
  try {
    segment = decodeURIComponent(url.pathname.replace(/^\/|\/$/g, ""));
  } catch {
    return notFound();
  }
  const token = typeof env.ADMIN_TOKEN === "string" ? env.ADMIN_TOKEN : "";
  const assets = env.ASSETS;
  if (!segment || segment.includes("/") || !token || !assets || typeof assets === "string" || !safeEqual(segment, token)) {
    return notFound();
  }
  let asset = await assets.fetch(new Request(new URL("/panel.html", url.origin), { method: request.method }));
  if (asset.status >= 300 && asset.status < 400) {
    const location = asset.headers.get("Location");
    if (!location) return notFound();
    asset = await assets.fetch(new Request(new URL(location, url.origin), { method: request.method }));
  }
  if (!asset.ok) return notFound();
  const headers = new Headers(asset.headers);
  headers.delete("Location");
  headers.set("Referrer-Policy", "no-referrer");
  headers.set("Cache-Control", "no-store");
  headers.set("X-Robots-Tag", "noindex");
  headers.set("X-Content-Type-Options", "nosniff");
  return new Response(asset.body, { status: asset.status, headers });
}

export default {
  async scheduled(controller: ScheduledController, env: Env): Promise<void> {
    try {
      await dispatch(controller.cron, env);
    } catch (error) {
      console.error(error instanceof Error ? error.message : error);
      throw error;
    }
  },
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/telegram" || url.pathname.startsWith("/api/")) return handleFetch(request, env, ctx);
    return servePanel(request, env);
  },
};
