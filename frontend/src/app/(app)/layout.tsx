"use client";

import { AppShell } from "@/components/app-shell";
import { LoadingState } from "@/components/ui/feedback";
import { useRequireAuth } from "@/lib/auth";

export default function AppLayout({ children }: LayoutProps<"/">) {
  const status = useRequireAuth();
  if (status !== "authenticated") {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <LoadingState label={status === "loading" ? "Loading your workspace…" : "Redirecting to sign in…"} />
      </div>
    );
  }
  return <AppShell>{children}</AppShell>;
}
