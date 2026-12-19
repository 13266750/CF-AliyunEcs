import assert from "node:assert/strict";
import test from "node:test";
import { dueJobs, scheduledInstant } from "./schedule.ts";

test("整点发每小时通知，01:00 UTC 同时发日报", () => {
  const top = dueJobs(new Date("2026-12-19T00:00:00Z"));
  assert.deepEqual(top, { timers: true, monitor: true, hourly: true, report: false });
  const report = dueJobs(new Date("2026-12-19T01:00:00Z"));
  assert.equal(report.hourly, true);
  assert.equal(report.report, true);
  assert.equal(report.monitor, true);
});

test("第 5 分钟只巡检，其它分钟只跑定时开关机", () => {
  const fifth = dueJobs(new Date("2026-12-19T03:05:00Z"));
  assert.deepEqual(fifth, { timers: true, monitor: true, hourly: false, report: false });
  const plain = dueJobs(new Date("2026-12-19T03:07:00Z"));
  assert.deepEqual(plain, { timers: true, monitor: false, hourly: false, report: false });
});

test("scheduledTime 用计划时间，不因晚几秒错过整点", () => {
  const instant = scheduledInstant(Date.parse("2026-12-19T08:00:00Z"));
  assert.equal(instant.toISOString(), "2026-12-19T08:00:00.000Z");
  assert.equal(dueJobs(instant).hourly, true);
  assert.equal(scheduledInstant(0, Date.parse("2026-12-19T04:07:00Z")).toISOString(), "2026-12-19T04:07:00.000Z");
});
