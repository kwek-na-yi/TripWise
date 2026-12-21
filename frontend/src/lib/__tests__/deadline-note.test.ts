// Run with: npm run test:unit
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { deadlineNote } from "../expenses.ts";

describe("deadlineNote", () => {
  it("counts whole days, across months and years", () => {
    assert.deepEqual(deadlineNote("2026-12-18", "2026-12-21"), { text: "3 days overdue", overdue: true, soon: false });
    assert.equal(deadlineNote("2026-12-20", "2026-12-21").text, "1 day overdue");
    assert.equal(deadlineNote("2026-12-21", "2026-12-21").text, "due today");
    assert.equal(deadlineNote("2026-12-22", "2026-12-21").text, "due tomorrow");
    assert.equal(deadlineNote("2027-01-02", "2026-12-28").text, "due in 5 days");
    assert.equal(deadlineNote("2026-03-01", "2026-02-28").text, "due tomorrow");
  });

  it("flags only the next week as soon", () => {
    assert.equal(deadlineNote("2026-12-28", "2026-12-21").soon, true);
    assert.equal(deadlineNote("2026-12-29", "2026-12-21").soon, false);
  });
});
