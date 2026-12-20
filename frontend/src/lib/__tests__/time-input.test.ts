// Run with: npm run test:unit
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { durationBetween, endOf, formatTime12, parseDuration, parseTime, toHHMM } from "../time-input.ts";

const t = (s: string) => {
  const p = parseTime(s);
  return p ? toHHMM(p) : null;
};

describe("parseTime", () => {
  it("understands the way people type times", () => {
    assert.equal(t("7am"), "07:00");
    assert.equal(t("7:30am"), "07:30");
    assert.equal(t("7:30 PM"), "19:30");
    assert.equal(t("730pm"), "19:30");
    assert.equal(t("7.30pm"), "19:30");
    assert.equal(t("7p"), "19:00");
    assert.equal(t("12pm"), "12:00");
    assert.equal(t("12:45pm"), "12:45");
    assert.equal(t("12:30am"), "00:30");
    assert.equal(t("12am"), "00:00");
    assert.equal(t("2am"), "02:00");
    assert.equal(t("19:30"), "19:30");
    assert.equal(t("1930"), "19:30");
    assert.equal(t("0730"), "07:30");
    assert.equal(t("9"), "09:00");
    assert.equal(t("noon"), "12:00");
    assert.equal(t("midnight"), "00:00");
    assert.equal(t("  8:05 am "), "08:05");
  });

  it("rejects things that aren't times", () => {
    for (const bad of ["", "25:00", "13pm", "0am", "7:75", "abc", "7:3", "1260"]) assert.equal(t(bad), null, bad);
  });
});

describe("formatTime12", () => {
  it("shows a friendly 12-hour clock", () => {
    assert.equal(formatTime12("19:30"), "7:30 PM");
    assert.equal(formatTime12("00:00"), "12:00 AM");
    assert.equal(formatTime12("12:05"), "12:05 PM");
    assert.equal(formatTime12(null), "");
  });
});

describe("overnight", () => {
  it("Monday 7:00 PM for 7 hours ends Tuesday 2:00 AM", () => {
    assert.deepEqual(endOf("19:00", 7 * 60), { time: "02:00", dayOffset: 1 });
    assert.deepEqual(endOf("09:00", 90), { time: "10:30", dayOffset: 0 });
  });

  it("an end time before the start means the next day", () => {
    assert.equal(durationBetween("19:00", "02:00"), 7 * 60);
    assert.equal(durationBetween("07:00", "02:00"), 19 * 60);
    assert.equal(durationBetween("09:00", "10:15"), 75);
    assert.equal(durationBetween("09:00", "09:00"), 24 * 60);
  });
});

describe("parseDuration", () => {
  it("accepts common ways of writing a duration", () => {
    assert.equal(parseDuration("90"), 90);
    assert.equal(parseDuration("45 min"), 45);
    assert.equal(parseDuration("1h"), 60);
    assert.equal(parseDuration("1.5h"), 90);
    assert.equal(parseDuration("1h 30m"), 90);
    assert.equal(parseDuration("1h30"), 90);
    assert.equal(parseDuration("2 hours"), 120);
    assert.equal(parseDuration("1d 17h 50m"), 1440 + 17 * 60 + 50);
    assert.equal(parseDuration("2 days"), 2880);
    assert.equal(parseDuration("1d"), 1440);
    assert.equal(parseDuration("1:30"), 90);
  });

  it("rejects nonsense", () => {
    for (const bad of ["", "abc", "1:75", "1.5"]) assert.equal(parseDuration(bad), null, bad);
  });
});
