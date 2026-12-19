export interface Env {
  ADMIN_TOKEN?: string;
  ASSETS?: Fetcher;
  CONFIG?: KVNamespace;
}

export interface TelegramConfig {
  bot_token: string;
  chat_id: string;
}

export interface UserConfig {
  name: string;
  ak: string;
  sk: string;
  region: string;
  instance_id: string;
  traffic_limit: number;
  quota: number;
  bill_endpoint: string;
  currency: string;
  resgroup: string;
  paused: boolean;
  bill_threshold: number;
  usd_cny_rate: number;
}

export interface TimerItem {
  instance_id: string;
  action: "start" | "stop";
  time: string;
}

export interface AppConfig {
  telegram: TelegramConfig;
  admin_users: number[];
  bark: { bark_url: string };
  users: UserConfig[];
  timers: TimerItem[];
}

export interface InstanceDetail {
  instance_id: string;
  name: string;
  status: string;
  ip: string;
  spec: string;
  creationTime: string;
  startTime: string;
}

export interface Money {
  amount: number;
  currency: string;
}

export const EMPTY_CONFIG: AppConfig = {
  telegram: { bot_token: "", chat_id: "" },
  admin_users: [],
  bark: { bark_url: "" },
  users: [],
  timers: [],
};

export const MAX_USERS = 30;
export const BALANCE_ENDPOINTS = ["business.aliyuncs.com", "business.ap-southeast-1.aliyuncs.com"] as const;
