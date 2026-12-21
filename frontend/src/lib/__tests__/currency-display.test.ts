// Run with: npm run test:unit  (Node's built-in test runner; TypeScript is type-stripped natively)
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { describeConversion, formatRate, primaryDisplay, referenceSteps, scaleAmount } from "../currency-display.ts";
import { money } from "../format.ts";

const SAMPLE = { rate: "0.041745", source: "SAMPLE", as_of: "2026-01-01T00:00:00Z", is_sample: true };

describe("describeConversion", () => {
  it("never converts an amount already in the home currency", () => {
    const c = describeConversion({ amount: "48", currency: "SGD", home: "SGD", referenceRate: SAMPLE });
    assert.equal(c.kind, "same");
    assert.equal(c.converted, null);
  });

  it("prefers the transaction's own stored rate (historical)", () => {
    const c = describeConversion({
      amount: "1200",
      currency: "TWD",
      home: "SGD",
      transactionRate: { value: "0.04", to: "SGD", source: "PROVIDER", asOf: "2026-12-01T09:00:00Z" },
      referenceRate: SAMPLE,
    });
    assert.equal(c.kind, "historical");
    assert.equal(c.converted, 48);
    assert.equal(c.rate, 0.04);
    assert.equal(c.asOf, "2026-12-01T09:00:00Z");
    assert.match(c.label, /recorded with this expense/);
  });

  it("labels manual and sample historical rates", () => {
    const manual = describeConversion({ amount: 100, currency: "TWD", home: "SGD", transactionRate: { value: 0.05, to: "SGD", source: "MANUAL" } });
    assert.equal(manual.label, "Manual rate entered for this expense");
    const sample = describeConversion({ amount: 100, currency: "TWD", home: "SGD", transactionRate: { value: 0.05, to: "SGD", source: "SAMPLE" } });
    assert.equal(sample.isSample, true);
  });

  it("replaces a stored sample rate with today's live rate, but keeps it when only samples exist", () => {
    const LIVE = { rate: "0.039312", source: "PROVIDER", as_of: "2026-12-20T00:00:00Z", is_sample: false };
    const stored = { value: "0.0417445483", to: "SGD", source: "SAMPLE" };
    const live = describeConversion({ amount: "4800", currency: "TWD", home: "SGD", transactionRate: stored, referenceRate: LIVE });
    assert.equal(live.kind, "reference");
    assert.equal(live.isSample, false);
    assert.equal(Math.round((live.converted ?? 0) * 100) / 100, 188.7);
    const offline = describeConversion({ amount: "4800", currency: "TWD", home: "SGD", transactionRate: stored, referenceRate: SAMPLE });
    assert.equal(offline.kind, "historical");
    assert.equal(offline.isSample, true);
    // Real stored rates always win over today's rate.
    const real = describeConversion({ amount: "4800", currency: "TWD", home: "SGD", transactionRate: { ...stored, source: "PROVIDER" }, referenceRate: LIVE });
    assert.equal(real.kind, "historical");
  });

  it("falls back to a clearly labelled reference rate when the stored rate is into another currency", () => {
    // e.g. a JPY expense on a TWD-based trip: its stored rate converts into TWD, not SGD.
    const c = describeConversion({
      amount: "1000",
      currency: "JPY",
      home: "SGD",
      transactionRate: { value: "0.21", to: "TWD", source: "SAMPLE" },
      referenceRate: { rate: "0.0089", source: "SAMPLE", as_of: "2026-01-01T00:00:00Z", is_sample: true },
    });
    assert.equal(c.kind, "reference");
    assert.ok(Math.abs((c.converted ?? 0) - 8.9) < 1e-9);
    assert.equal(c.label, "Reference rate · sample data, not live");
  });

  it("labels the user's manual override", () => {
    const c = describeConversion({ amount: 10, currency: "TWD", home: "SGD", referenceRate: { rate: "0.05", source: "MANUAL", as_of: null, is_sample: false } });
    assert.equal(c.label, "Your manual rate");
  });

  it("never invents a conversion when no rate exists", () => {
    const c = describeConversion({ amount: 10, currency: "XYZ", home: "SGD", referenceRate: null });
    assert.equal(c.kind, "unavailable");
    assert.equal(c.converted, null);
    assert.equal(c.label, "No SGD rate available for XYZ");
  });

  it("reports loading while the reference rate is being fetched", () => {
    assert.equal(describeConversion({ amount: 10, currency: "TWD", home: "SGD", referenceRate: undefined }).kind, "loading");
  });

  it("ignores identity and invalid stored rates", () => {
    const c = describeConversion({ amount: 10, currency: "TWD", home: "SGD", transactionRate: { value: "0", to: "SGD", source: "PROVIDER" }, referenceRate: null });
    assert.equal(c.kind, "unavailable");
  });
});

describe("formatting", () => {
  it("formats rates with 4 significant digits", () => {
    assert.equal(formatRate(0.0417452, "TWD", "SGD"), "1 TWD = 0.04175 SGD");
    assert.equal(formatRate(23.95, "SGD", "TWD"), "1 SGD = 23.95 TWD");
    assert.equal(formatRate(1158.2, "SGD", "KRW"), "1 SGD = 1,158 KRW");
  });

  it("uses currency symbols and zero decimals where appropriate", () => {
    assert.equal(money("1200", "TWD"), "NT$1,200.00");
    assert.equal(money("48", "SGD"), "S$48.00");
    assert.equal(money("15000", "JPY"), "¥15,000");
    assert.equal(money("52000.4", "KRW"), "₩52,000");
    assert.equal(money("-12.5", "SGD"), "−S$12.50");
  });
});

describe("SGD-first display mode", () => {
  const twd = (ref: Parameters<typeof describeConversion>[0]["referenceRate"], tx?: Parameters<typeof describeConversion>[0]["transactionRate"]) =>
    describeConversion({ amount: "1200", currency: "TWD", home: "SGD", referenceRate: ref, transactionRate: tx });

  it("shows the SGD equivalent first in home mode, using the transaction's historical rate", () => {
    const c = twd(SAMPLE, { value: "0.04", to: "SGD", source: "PROVIDER", asOf: "2026-03-01T00:00:00Z" });
    assert.equal(primaryDisplay("home", c), "converted");
    assert.equal(c.converted, 48);
    assert.equal(c.kind, "historical");
  });

  it("shows the original amount in local mode", () => {
    assert.equal(primaryDisplay("local", twd(SAMPLE)), "original");
  });

  it("falls back to the original amount when there is no rate (never invents one)", () => {
    assert.equal(primaryDisplay("home", twd(null)), "original");
    assert.equal(primaryDisplay("home", twd(undefined)), "original");
  });

  it("does not convert amounts already in SGD", () => {
    const c = describeConversion({ amount: "48", currency: "SGD", home: "SGD", referenceRate: SAMPLE });
    assert.equal(primaryDisplay("home", c), "original");
  });
});

describe("scaleAmount", () => {
  it("rounds a converted total once, so it shows the same cents as a directly converted amount", () => {
    // 47,000 TWD at 0.039325 is 1848.2749999… in floating point: rounding to cents first gave
    // 1,848.28 on Analytics while Expenses showed 1,848.27 for the same budget.
    for (const rate of ["0.039325", "0.039415", "0.039312"]) {
      const direct = describeConversion({ amount: "47000.00", currency: "TWD", home: "SGD", referenceRate: { rate, source: "PROVIDER", as_of: "2026-12-21T00:00:00Z", is_sample: false } });
      assert.equal(money(scaleAmount("47000.00", Number(rate)), "SGD"), money(direct.converted, "SGD"), `rate ${rate}`);
    }
  });

  it("keeps negatives and zero", () => {
    assert.equal(money(scaleAmount("-1000", 0.04), "SGD"), "−S$40.00");
    assert.equal(scaleAmount("0", 0.04), "0");
  });
});

describe("referenceSteps", () => {
  it("starts at 1 when a unit is worth more than the other currency", () => {
    assert.deepEqual(referenceSteps(25.43), [1, 5, 10, 20, 50, 100, 500]);
    assert.deepEqual(referenceSteps(1), [1, 5, 10, 20, 50, 100, 500]);
  });

  it("scales up for small units, e.g. TWD or JPY into SGD", () => {
    assert.deepEqual(referenceSteps(0.0393), [10, 50, 100, 200, 500, 1000, 5000]);
    assert.deepEqual(referenceSteps(0.0087), [100, 500, 1000, 2000, 5000, 10000, 50000]);
  });
});
