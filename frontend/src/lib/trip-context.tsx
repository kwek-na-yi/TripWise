"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { Trip } from "./types";

interface TripContextValue {
  trip: Trip;
  reload: () => Promise<void>;
  setTrip: (trip: Trip) => void;
  isManager: boolean;
  isAdmin: boolean;
}

const TripContext = createContext<TripContextValue | null>(null);

export function TripProvider({ value, children }: { value: TripContextValue; children: ReactNode }) {
  return <TripContext.Provider value={value}>{children}</TripContext.Provider>;
}

export function useTrip() {
  const ctx = useContext(TripContext);
  if (!ctx) throw new Error("useTrip must be used inside a trip workspace");
  return ctx;
}
