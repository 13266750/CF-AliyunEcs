export interface DueJobs {
  timers: boolean;
  monitor: boolean;
  hourly: boolean;
  report: boolean;
}

/** 用计划触发时间决定本轮要做的事，不依赖面板里登记了哪条 Cron。时间是 UTC。 */
export function dueJobs(date: Date): DueJobs {
  const minute = date.getUTCMinutes();
  const hour = date.getUTCHours();
  return {
    timers: true,
    monitor: minute % 5 === 0,
    hourly: minute === 0,
    report: hour === 1 && minute === 0,
  };
}

/** Cloudflare 的 scheduledTime 是毫秒。过小的值按秒处理，缺失时用当前时间。 */
export function scheduledInstant(scheduledTime: number, now = Date.now()): Date {
  if (!Number.isFinite(scheduledTime) || scheduledTime <= 0) return new Date(now);
  const millis = scheduledTime < 1_000_000_000_000 ? scheduledTime * 1000 : scheduledTime;
  return new Date(millis);
}
