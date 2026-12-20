// Run with: npm run test:unit
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { currentHour, formatDate, formatDateTime, formatTime, setDisplayTimeZone } from "../format.ts";

describe("display time zone", () => {
  afterEach(() => setDisplayTimeZone(null));

  it("shows moments in the chosen zone", () => {
    const at = "2026-12-20T16:30:00Z"; // 00:30 on 21 Dec in Singapore, 11:30 am on 20 Dec in New York
    setDisplayTimeZone("Asia/Singapore");
    assert.match(formatDateTime(at), /21 Dec/);
    assert.match(formatTime(at), /12:30/);
    setDisplayTimeZone("America/New_York");
    assert.match(formatDateTime(at), /20 Dec/);
    assert.match(formatTime(at), /11:30/);
    assert.equal(currentHour(new Date(at)), 11);
  });

  it("never shifts calendar dates", () => {
    setDisplayTimeZone("America/Los_Angeles");
    assert.match(formatDate("2026-12-21"), /21 Dec 2026/);
    setDisplayTimeZone("Pacific/Kiritimati");
    assert.match(formatDate("2026-12-21"), /21 Dec 2026/);
  });

  it("ignores a zone it doesn't know", () => {
    setDisplayTimeZone("Mars/Olympus_Mons");
    const at = "2026-12-20T16:30:00Z";
    assert.equal(formatDateTime(at), new Date(at).toLocaleString("en-SG", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }));
  });
});
