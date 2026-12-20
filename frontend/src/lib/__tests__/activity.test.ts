// Run with: npm run test:unit
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { groupActivity } from "../activity.ts";

const at = (min: number) => new Date(Date.UTC(2026, 11, 20, 12, 0) - min * 60_000).toISOString();
const e = (id: number, action: string, actor: number | null, min: number, trip = 1) => ({ id, action, actor: actor === null ? null : { id: actor }, created_at: at(min), trip: { id: trip } });

describe("groupActivity", () => {
  it("folds consecutive same-action entries by the same person", () => {
    const g = groupActivity([e(1, "stop.added", 7, 0), e(2, "stop.added", 7, 1), e(3, "stop.added", 7, 2)]);
    assert.deepEqual(g.map((x) => x.map((y) => y.id)), [[1, 2, 3]]);
  });
  it("keeps different people, actions and trips apart", () => {
    const g = groupActivity([e(1, "stop.added", 7, 0), e(2, "stop.added", 8, 1), e(3, "expense.added", 8, 2), e(4, "expense.added", 8, 3, 2)]);
    assert.equal(g.length, 4);
  });
  it("does not fold entries more than an hour apart", () => {
    const g = groupActivity([e(1, "stop.added", 7, 0), e(2, "stop.added", 7, 61)]);
    assert.equal(g.length, 2);
  });
  it("does not fold across an interruption", () => {
    const g = groupActivity([e(1, "a", 7, 0), e(2, "b", 7, 1), e(3, "a", 7, 2)]);
    assert.equal(g.length, 3);
  });
});
