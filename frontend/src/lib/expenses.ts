import { BedDouble, Bus, Clapperboard, Landmark, Package, Plane, ShoppingBag, Ticket, UtensilsCrossed, type LucideIcon } from "lucide-react";
import type { EffectiveStatus, ExpenseCategory, PaymentMethod } from "./types";

/** Fixed categorical order, validated with the dataviz palette checker (OTHER folds to neutral gray). */
export const CATEGORIES: { value: ExpenseCategory; label: string; icon: LucideIcon; color: string }[] = [
  { value: "ACCOMMODATION", label: "Accommodation", icon: BedDouble, color: "#3d64b0" },
  { value: "FOOD", label: "Food & Drinks", icon: UtensilsCrossed, color: "#e07b4f" },
  { value: "TRANSPORT", label: "Transport", icon: Bus, color: "#1f9a8a" },
  { value: "SHOPPING", label: "Shopping", icon: ShoppingBag, color: "#c9962a" },
  { value: "ATTRACTIONS", label: "Attractions", icon: Landmark, color: "#d0668f" },
  { value: "ENTERTAINMENT", label: "Entertainment", icon: Clapperboard, color: "#3f9a3a" },
  { value: "FLIGHTS", label: "Flights", icon: Plane, color: "#7a5cc9" },
  { value: "TICKETS", label: "Tickets & Bookings", icon: Ticket, color: "#d9534a" },
  { value: "OTHER", label: "Other", icon: Package, color: "#9a958c" },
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
