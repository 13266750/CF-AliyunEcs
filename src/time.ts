export interface ShanghaiNow {
  date: string;
  time: string;
  month: string;
  hour: number;
  minute: number;
}

export function shanghaiNow(date = new Date()): ShanghaiNow {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const parts = Object.fromEntries(fmt.formatToParts(date).map((part) => [part.type, part.value]));
  let hour = Number(parts.hour);
  if (hour === 24) hour = 0;
  const minute = Number(parts.minute);
  const month = parts.month;
  const day = parts.day;
  return {
    date: `${parts.year}-${month}-${day}`,
    time: `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`,
    month: `${parts.year}-${month}`,
    hour,
    minute,
  };
}

export function formatShanghai(date = new Date()): string {
  const now = shanghaiNow(date);
  return `${now.date} ${now.time}`;
}

export function stamp(message: string, date = new Date()): string {
  return `${formatShanghai(date)} ${message}`;
}

export function parseUtc(value: string): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function createdLabel(creationTime: string): string {
  const created = parseUtc(creationTime);
  return created ? formatShanghai(created) : "未知";
}

export function formatDuration(from: Date, now = new Date()): string {
  const minutes = Math.max(0, Math.floor((now.getTime() - from.getTime()) / 60000));
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const rest = minutes % 60;
  if (days > 0) return hours > 0 ? `${days}天${hours}小时` : `${days}天`;
  if (hours > 0) return rest > 0 ? `${hours}小时${rest}分钟` : `${hours}小时`;
  if (rest > 0) return `${rest}分钟`;
  return "不到1分钟";
}

/** 只有 Running 才按最近一次启动时间计算。关机时不把上次开机时长当成仍在运行。 */
export function uptimeLabel(status: string, startTime: string, now = new Date()): string {
  if (status !== "Running") return "当前未运行";
  const started = parseUtc(startTime);
  return started ? formatDuration(started, now) : "未知";
}

export function record(logs: string[], message: string): void {
  const line = stamp(message);
  logs.push(line);
  console.log(line);
}
