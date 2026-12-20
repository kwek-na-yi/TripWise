// Run with: npm run test:unit
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { splitMoneyText } from "../money-text.ts";

const codes = new Set(["TWD", "SGD", "JPY"]);

describe("splitMoneyText", () => {
  it("finds amounts written by the server, with or without thousands separators", () => {
    assert.deepEqual(splitMoneyText("Your share: 1200.00 TWD · added by Dina", codes), [
      { text: "Your share: " },
      { amount: "1200.00", currency: "TWD" },
      { text: " · added by Dina" },
    ]);
    assert.deepEqual(splitMoneyText("3,600.00 TWD · deadline 20 Dec 2026", codes)[0], { amount: "3600.00", currency: "TWD" });
  });

  it("handles several amounts and negatives", () => {
    const parts = splitMoneyText("-35.50 SGD then 1,000 JPY", codes);
    assert.deepEqual(parts.filter((p) => "amount" in p), [
      { amount: "-35.50", currency: "SGD" },
      { amount: "1000", currency: "JPY" },
    ]);
  });

  it("leaves text alone when the code is not a known currency or there is no amount", () => {
    assert.deepEqual(splitMoneyText("Arrive 2 DAY early", codes), [{ text: "Arrive 2 DAY early" }]);
    assert.deepEqual(splitMoneyText("Marked as paid", codes), [{ text: "Marked as paid" }]);
    assert.deepEqual(splitMoneyText("", codes), []);
  });
});
