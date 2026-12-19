import { BedDouble, Coffee, Drama, Landmark, MapPin, ShoppingBag, Store, Train, UtensilsCrossed } from "lucide-react";
import type { LocationCategory, StopKind } from "@/lib/types";

/** Six marker groups people recognise at a glance; each saved category belongs to one. */
export const MARKER_GROUPS = {
  food: { label: "Food & drink", color: "#c2410c", icon: UtensilsCrossed },
  sights: { label: "Sights", color: "#1d4ed8", icon: Landmark },
  shopping: { label: "Shopping", color: "#0f766e", icon: ShoppingBag },
  stay: { label: "Stay", color: "#15803d", icon: BedDouble },
  transport: { label: "Transport", color: "#475569", icon: Train },
  other: { label: "Other", color: "#7c3aed", icon: MapPin },
} as const;
export type MarkerGroup = keyof typeof MARKER_GROUPS;

export const CATEGORY_GROUP: Record<LocationCategory, MarkerGroup> = {
  RESTAURANT: "food",
  CAFE: "food",
  NIGHT_MARKET: "food",
  ATTRACTION: "sights",
  ENTERTAINMENT: "sights",
  SHOPPING: "shopping",
  ACCOMMODATION: "stay",
  TRANSPORT: "transport",
  OTHER: "other",
};

export const PLACE_META: Record<LocationCategory, { label: string; icon: typeof MapPin }> = {
  ATTRACTION: { label: "Attraction", icon: Landmark },
  RESTAURANT: { label: "Restaurant", icon: UtensilsCrossed },
  CAFE: { label: "Cafe", icon: Coffee },
  NIGHT_MARKET: { label: "Night market", icon: Store },
  SHOPPING: { label: "Shopping", icon: ShoppingBag },
  ENTERTAINMENT: { label: "Entertainment", icon: Drama },
  ACCOMMODATION: { label: "Accommodation", icon: BedDouble },
  TRANSPORT: { label: "Transport hub", icon: Train },
  OTHER: { label: "Other", icon: MapPin },
};

/** The itinerary stop kind a place of this category becomes when added to a day. */
export const KIND_FOR: Partial<Record<LocationCategory, StopKind>> = { RESTAURANT: "MEAL", CAFE: "MEAL", NIGHT_MARKET: "MEAL", ACCOMMODATION: "STAY", TRANSPORT: "TRANSPORT" };
