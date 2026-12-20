import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanAmount } from "../amount-input.ts";

test("plain amounts pass through", () => {
  assert.equal(cleanAmount("1200"), "1200");
  assert.equal(cleanAmount("12.5"), "12.5");
  assert.equal(cleanAmount("12."), "12.");
  assert.equal(cleanAmount(""), "");
});

test("decimal comma is read as a decimal point, not dropped", () => {
  assert.equal(cleanAmount("12,50"), "12.50");
  assert.equal(cleanAmount("12,5"), "12.5");
  assert.equal(cleanAmount(",5"), "0.5");
});

test("typing a decimal comma key by key keeps it", () => {
  let v = "";
  for (const ch of "12,50") v = cleanAmount(v + ch);
  assert.equal(v, "12.50");
  assert.equal(cleanAmount("12,"), "12.");
});

test("thousands commas are removed", () => {
  assert.equal(cleanAmount("1,200"), "1200");
  assert.equal(cleanAmount("1,200.50"), "1200.50");
  assert.equal(cleanAmount("1,234,567"), "1234567");
});

test("only one point and two decimals", () => {
  assert.equal(cleanAmount("1.2.3"), "1.23");
  assert.equal(cleanAmount("10.555"), "10.55");
  assert.equal(cleanAmount(".5"), "0.5");
});

test("currency symbols, spaces and signs are dropped", () => {
  assert.equal(cleanAmount("NT$ 3,000"), "3000");
  assert.equal(cleanAmount("-5"), "5");
});

test("leading zeros and length are kept sensible", () => {
  assert.equal(cleanAmount("007"), "7");
  assert.equal(cleanAmount("0.5"), "0.5");
  assert.equal(cleanAmount("1".repeat(20)), "1".repeat(12));
});

test("zero-decimal currencies can drop the fraction", () => {
  assert.equal(cleanAmount("1500.7", 0), "1500");
});
