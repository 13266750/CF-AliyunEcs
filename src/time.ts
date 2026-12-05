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

export function record(logs: string[], message: string): void {
  const line = stamp(message);
  logs.push(line);
  console.log(line);
}
