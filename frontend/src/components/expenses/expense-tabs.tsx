"use client";

import { LinkTabs } from "@/components/ui/tabs";

/** The four Expense Intelligence sections, shared by /expenses/* and /settlements. */
export function ExpenseTabs({ tripId }: { tripId: number }) {
  const base = `/trips/${tripId}`;
  return (
    <LinkTabs
      tabs={[
        { href: `${base}/expenses`, label: "Overview", exact: true },
        { href: `${base}/expenses/transactions`, label: "Transactions" },
        { href: `${base}/settlements`, label: "Settlements" },
        { href: `${base}/expenses/insights`, label: "Insights" },
      ]}
    />
  );
}
