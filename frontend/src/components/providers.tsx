"use client";

import type { ReactNode } from "react";
import { ToastProvider } from "@/components/ui/toast";
import { AuthProvider } from "@/lib/auth";
import { RatesProvider } from "@/lib/rates";

export function Providers({ children }: { children: ReactNode }) {
  return (
    <AuthProvider>
      <RatesProvider>
        <ToastProvider>{children}</ToastProvider>
      </RatesProvider>
    </AuthProvider>
  );
}
