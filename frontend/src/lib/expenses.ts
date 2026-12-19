import { BedDouble, Bus, Clapperboard, Landmark, Package, Plane, ShoppingBag, Ticket, UtensilsCrossed, type LucideIcon } from "lucide-react";
import type { EffectiveStatus, ExpenseCategory, PaymentMethod } from "./types";

export const CATEGORIES: { value: ExpenseCategory; label: string; icon: LucideIcon; color: string }[] = [
  { value: "ACCOMMODATION", label: "Accommodation", icon: BedDouble, color: "#223a66" },
  { value: "FOOD", label: "Food & Drinks", icon: UtensilsCrossed, color: "#ea9a7a" },
  { value: "TRANSPORT", label: "Transport", icon: Bus, color: "#47679e" },
  { value: "SHOPPING", label: "Shopping", icon: ShoppingBag, color: "#a8916f" },
  { value: "ATTRACTIONS", label: "Attractions", icon: Landmark, color: "#2f7d5b" },
  { value: "ENTERTAINMENT", label: "Entertainment", icon: Clapperboard, color: "#7a4e8c" },
  { value: "FLIGHTS", label: "Flights", icon: Plane, color: "#111d36" },
  { value: "TICKETS", label: "Tickets & Bookings", icon: Ticket, color: "#c86a4a" },
  { value: "OTHER", label: "Other", icon: Package, color: "#9fb1d1" },
];

export const CATEGORY_MAP = Object.fromEntries(CATEGORIES.map((c) => [c.value, c])) as Record<ExpenseCategory, (typeof CATEGORIES)[number]>;

export const STATUS_META: Record<EffectiveStatus, { label: string; tone: "neutral" | "warning" | "danger" | "success" | "navy" }> = {
  PLANNED: { label: "Planned", tone: "neutral" },
  PENDING: { label: "Pending payment", tone: "warning" },
  OVERDUE: { label: "Overdue", tone: "danger" },
  PAID: { label: "Paid", tone: "success" },
};

export const PAYMENT_METHODS: { value: PaymentMethod; label: string }[] = [
  { value: "", label: "Not specified" },
  { value: "CASH", label: "Cash" },
  { value: "CARD", label: "Credit / debit card" },
  { value: "BANK_TRANSFER", label: "Bank transfer" },
  { value: "E_WALLET", label: "E-wallet" },
  { value: "OTHER", label: "Other" },
];
