"use client";

import { Fragment } from "react";
import { Money } from "@/components/money";
import { COMMON_CURRENCIES } from "@/lib/currencies";
import { splitMoneyText } from "@/lib/money-text";

const CODES: ReadonlySet<string> = new Set(COMMON_CURRENCIES.map((c) => c.code));

/**
 * Server-written text (notifications, activity) with each amount shown like every other amount:
 * in SGD (or the chosen home currency) when that display is on, the original in its tooltip.
 */
export function MoneyText({ text }: { text: string }) {
  const parts = splitMoneyText(text, CODES);
  if (parts.length === 1 && "text" in parts[0]) return <>{text}</>;
  return (
    <>
      {parts.map((p, i) => (
        <Fragment key={i}>{"text" in p ? p.text : <Money amount={p.amount} currency={p.currency} />}</Fragment>
      ))}
    </>
  );
}
