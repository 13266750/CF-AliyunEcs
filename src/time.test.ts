import assert from "node:assert/strict";
import test from "node:test";
import { createdLabel, formatDuration, uptimeLabel } from "./time.ts";

const now = new Date("2026-12-19T08:30:00Z");

test("创建时间按北京时间显示", () => {
  assert.equal(createdLabel("2026-12-01T04:04:00Z"), "2026-12-01 12:04");
  assert.equal(createdLabel(""), "未知");
});

test("运行时长按天、小时、分钟缩短", () => {
  assert.equal(formatDuration(new Date("2026-12-16T05:30:00Z"), now), "3天3小时");
  assert.equal(formatDuration(new Date("2026-12-19T03:18:00Z"), now), "5小时12分钟");
  assert.equal(formatDuration(new Date("2026-12-19T08:29:30Z"), now), "不到1分钟");
});

test("只有运行中才计算已运行时长", () => {
  assert.equal(uptimeLabel("Running", "2026-12-19T06:30:00Z", now), "2小时");
  assert.equal(uptimeLabel("Stopped", "2026-12-19T06:30:00Z", now), "当前未运行");
  assert.equal(uptimeLabel("Running", "", now), "未知");
});
