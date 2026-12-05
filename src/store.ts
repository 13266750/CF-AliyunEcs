import { EMPTY_CONFIG, MAX_USERS, type AppConfig, type Env, type TimerItem, type UserConfig } from "./types";

const CONFIG_KEY = "config";

export const REGIONS: { value: string; label: string }[] = [
  { value: "cn-qingdao", label: "华北1（青岛）" },
  { value: "cn-beijing", label: "华北2（北京）" },
  { value: "cn-zhangjiakou", label: "华北3（张家口）" },
  { value: "cn-huhehaote", label: "华北5（呼和浩特）" },
  { value: "cn-wulanchabu", label: "华北6（乌兰察布）" },
  { value: "cn-hangzhou", label: "华东1（杭州）" },
  { value: "cn-shanghai", label: "华东2（上海）" },
  { value: "cn-nanjing", label: "华东5（南京）" },
  { value: "cn-shenzhen", label: "华南1（深圳）" },
  { value: "cn-heyuan", label: "华南2（河源）" },
  { value: "cn-guangzhou", label: "华南3（广州）" },
  { value: "cn-chengdu", label: "西南1（成都）" },
  { value: "cn-hongkong", label: "中国香港" },
  { value: "ap-southeast-1", label: "新加坡" },
  { value: "ap-southeast-3", label: "马来西亚（吉隆坡）" },
  { value: "ap-southeast-5", label: "印度尼西亚（雅加达）" },
  { value: "ap-southeast-6", label: "菲律宾（马尼拉）" },
  { value: "ap-southeast-7", label: "泰国（曼谷）" },
  { value: "ap-northeast-1", label: "日本（东京）" },
  { value: "ap-northeast-2", label: "韩国（首尔）" },
  { value: "ap-south-1", label: "印度（孟买）" },
  { value: "us-west-1", label: "美国（硅谷）" },
  { value: "us-east-1", label: "美国（弗吉尼亚）" },
  { value: "eu-central-1", label: "德国（法兰克福）" },
  { value: "eu-west-1", label: "英国（伦敦）" },
  { value: "me-east-1", label: "阿联酋（迪拜）" },
];

export const BILL_ENDPOINTS: { value: string; label: string }[] = [
  { value: "business.aliyuncs.com", label: "国内站" },
  { value: "business.ap-southeast-1.aliyuncs.com", label: "国际站" },
];

export const CURRENCIES: { value: string; label: string }[] = [
  { value: "¥", label: "人民币 ¥" },
  { value: "$", label: "美元 $" },
  { value: "€", label: "欧元 €" },
];

export const TIMER_ACTIONS: { value: TimerItem["action"]; label: string }[] = [
  { value: "start", label: "开机" },
  { value: "stop", label: "关机" },
];

export function formOptions() {
  return {
    regions: REGIONS,
    bill_endpoints: BILL_ENDPOINTS,
    currencies: CURRENCIES,
    actions: TIMER_ACTIONS,
  };
}

function requireKv(env: Env): KVNamespace {
  const kv = env.CONFIG;
  if (!kv) throw new Error("还没有绑定名为 CONFIG 的 KV。在 Pages 或 Worker 的 Settings → Bindings 里添加，变量名填 CONFIG");
  return kv;
}

function asRecord(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${label}格式不正确`);
  return value as Record<string, unknown>;
}

function asString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function readNumber(value: unknown, fallback: number, label: string): number {
  if (value === "" || value === undefined || value === null) return fallback;
  const number = typeof value === "number" ? value : Number(asString(value));
  if (!Number.isFinite(number)) throw new Error(`${label}无效`);
  return number;
}

function oneOf(value: string, options: { value: string }[], label: string): string {
  if (!options.some((item) => item.value === value)) throw new Error(`${label}不在可选列表里`);
  return value;
}

function readAdminUsers(value: unknown): number[] {
  const items = Array.isArray(value) ? value : asString(value).split(/[\s,，]+/);
  const ids: number[] = [];
  for (const item of items) {
    if (item === "" || item === undefined || item === null) continue;
    const id = typeof item === "number" ? item : Number(String(item).trim());
    if (!Number.isInteger(id)) throw new Error(`管理员 ID 无效: ${String(item)}`);
    if (!ids.includes(id)) ids.push(id);
  }
  return ids;
}

function readUsers(value: unknown): UserConfig[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new Error("实例列表格式不正确");
  if (value.length > MAX_USERS) throw new Error(`最多 ${MAX_USERS} 个实例`);
  const users: UserConfig[] = [];
  value.forEach((item, index) => {
    const position = `实例 ${index + 1}`;
    const record = asRecord(item, position);
    const instanceId = asString(record.instance_id);
    if (!/^[A-Za-z0-9-]+$/.test(instanceId)) throw new Error(`${position} 的实例 ID 无效`);
    if (users.some((user) => user.instance_id === instanceId)) throw new Error(`${position} 的实例 ID 与前面重复`);
    const ak = asString(record.ak);
    const sk = asString(record.sk);
    if (!ak || ak.length > 128) throw new Error(`${position} 的 AccessKey ID 无效`);
    if (!sk || sk.length > 256) throw new Error(`${position} 的 AccessKey Secret 无效`);
    const trafficLimit = readNumber(record.traffic_limit, 180, `${position} 的流量阈值`);
    if (trafficLimit <= 0) throw new Error(`${position} 的流量阈值无效`);
    const quota = readNumber(record.quota, 200, `${position} 的流量配额`);
    const rate = readNumber(record.usd_cny_rate, 7, `${position} 的汇率`);
    if (quota <= 0 || rate <= 0) throw new Error(`${position} 的配额或汇率无效`);
    users.push({
      name: (asString(record.name) || instanceId).slice(0, 64),
      ak,
      sk,
      region: oneOf(asString(record.region), REGIONS, `${position} 的地域`),
      instance_id: instanceId,
      traffic_limit: trafficLimit,
      quota,
      bill_endpoint: oneOf(asString(record.bill_endpoint) || "business.aliyuncs.com", BILL_ENDPOINTS, `${position} 的账单站点`),
      currency: oneOf(asString(record.currency) || "¥", CURRENCIES, `${position} 的币种`),
      resgroup: asString(record.resgroup).slice(0, 128),
      paused: record.paused === true || record.paused === "true" || record.paused === 1 || record.paused === "1",
      bill_threshold: readNumber(record.bill_threshold, 1, `${position} 的账单预警`),
      usd_cny_rate: rate,
    });
  });
  return users;
}

function readTime(value: unknown, label: string): string {
  const match = /^([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/.exec(asString(value));
  if (!match) throw new Error(`${label}必须是北京时间 HH:MM`);
  return `${match[1]}:${match[2]}`;
}

function readTimers(value: unknown, users: UserConfig[]): TimerItem[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new Error("定时任务格式不正确");
  if (value.length > MAX_USERS) throw new Error(`最多 ${MAX_USERS} 条定时任务`);
  const timers: TimerItem[] = [];
  value.forEach((item, index) => {
    const position = `定时 ${index + 1}`;
    const record = asRecord(item, position);
    const instanceId = asString(record.instance_id);
    if (!users.some((user) => user.instance_id === instanceId)) throw new Error(`${position} 选择的实例不存在`);
    const action = asString(record.action);
    if (action !== "start" && action !== "stop") throw new Error(`${position} 的动作不在可选列表里`);
    const time = readTime(record.time, `${position} 的时间`);
    if (timers.some((timer) => timer.instance_id === instanceId && timer.action === action && timer.time === time)) {
      throw new Error(`${position} 与前面的定时重复`);
    }
    timers.push({ instance_id: instanceId, action, time });
  });
  return timers;
}

export function normalizeConfig(input: unknown): AppConfig {
  const record = asRecord(input, "配置");
  const telegram = asRecord(record.telegram ?? {}, "通知");
  const bark = asRecord(record.bark ?? {}, "Bark");
  const botToken = asString(telegram.bot_token);
  if (botToken && !/^\d+:[A-Za-z0-9_-]{20,}$/.test(botToken)) throw new Error("Telegram Bot Token 格式不正确");
  const chatId = asString(telegram.chat_id);
  if (chatId && !/^-?\d+$/.test(chatId)) throw new Error("Chat ID 必须是数字");
  const barkUrl = asString(bark.bark_url).replace(/\/+$/, "");
  if (barkUrl && !/^https:\/\/.+/i.test(barkUrl)) throw new Error("Bark 地址必须以 https:// 开头");
  const users = readUsers(record.users);
  return {
    telegram: { bot_token: botToken, chat_id: chatId },
    admin_users: readAdminUsers(record.admin_users),
    bark: { bark_url: barkUrl },
    users,
    timers: readTimers(record.timers, users),
  };
}

export async function loadConfig(env: Env): Promise<AppConfig> {
  const raw = await requireKv(env).get(CONFIG_KEY);
  if (!raw) return structuredClone(EMPTY_CONFIG);
  try {
    return normalizeConfig(JSON.parse(raw));
  } catch (error) {
    if (error instanceof SyntaxError) throw new Error("KV 里的配置已损坏，请重新保存");
    throw error;
  }
}

export async function saveConfig(env: Env, input: unknown): Promise<AppConfig> {
  const config = normalizeConfig(input);
  await requireKv(env).put(CONFIG_KEY, JSON.stringify(config));
  return config;
}
