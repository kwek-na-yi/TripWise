import { CalendarRange, Compass, LayoutDashboard, Users, Wallet, type LucideIcon } from "lucide-react";

/**
 * Trip workspace navigation: five travel-first sections. Detailed pages (settlements,
 * analytics, map, members…) live as tabs inside their section instead of competing in
 * the main navigation.
 */
export interface TripSub {
  seg: string;
  label: string;
  exact?: boolean;
}
export interface TripSection {
  key: string;
  label: string;
  icon: LucideIcon;
  seg: string;
  subs?: TripSub[];
  /** Extra route segments that belong to this section. */
  also?: string[];
}

export const TRIP_SECTIONS: TripSection[] = [
  { key: "overview", label: "Overview", icon: LayoutDashboard, seg: "" },
  { key: "itinerary", label: "Itinerary", icon: CalendarRange, seg: "itinerary", subs: [{ seg: "itinerary", label: "Day plans" }, { seg: "map", label: "Map" }, { seg: "plan", label: "Plan with AI" }] },
  { key: "discover", label: "Discover", icon: Compass, seg: "board", subs: [{ seg: "board", label: "Group board" }, { seg: "discover", label: "Ideas" }, { seg: "food", label: "Food" }] },
  {
    key: "expenses",
    label: "Expenses",
    icon: Wallet,
    seg: "expenses",
    subs: [
      { seg: "expenses", label: "Summary", exact: true },
      { seg: "expenses/transactions", label: "Transactions" },
      { seg: "settlements", label: "Settle up" },
      { seg: "expenses/insights", label: "Insights" },
      { seg: "analytics", label: "Analytics" },
    ],
  },
  { key: "group", label: "Group", icon: Users, seg: "chat", subs: [{ seg: "chat", label: "Chat" }, { seg: "manage", label: "Members & settings" }] },
];

function under(pathname: string, base: string, seg: string, exact?: boolean) {
  const href = seg ? `${base}/${seg}` : base;
  return exact || !seg ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
}

export function activeSection(pathname: string, base: string): TripSection | undefined {
  return TRIP_SECTIONS.find((s) => (s.seg === "" ? pathname === base : [s.seg, ...(s.subs ?? []).map((x) => x.seg), ...(s.also ?? [])].some((seg) => under(pathname, base, seg))));
}

export function subActive(pathname: string, base: string, sub: TripSub) {
  return under(pathname, base, sub.seg, sub.exact);
}
