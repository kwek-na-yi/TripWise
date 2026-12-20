"use client";

import { WifiOff } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { LoadingState } from "@/components/ui/feedback";
import { useAuth, useRequireAuth } from "@/lib/auth";

export default function AppLayout({ children }: LayoutProps<"/">) {
  const status = useRequireAuth();
  const { retry } = useAuth();
  if (status === "offline") {
    // The server couldn't be reached: keep the session and say so, rather than sending people to sign in.
    return (
      <div className="flex min-h-screen items-center justify-center px-6">
        <div className="max-w-sm text-center" role="alert">
          <span className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-navy-50 text-navy-700">
            <WifiOff className="h-6 w-6" />
          </span>
          <h1 className="text-lg font-semibold text-navy-900">Can&apos;t reach TripWise</h1>
          <p className="mt-1.5 text-sm text-slate-600">Check your connection. Nothing has been lost, and this page loads by itself as soon as TripWise is reachable again.</p>
          <Button className="mt-5" onClick={retry}>
            Try again
          </Button>
        </div>
      </div>
    );
  }
  if (status !== "authenticated") {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <LoadingState label={status === "loading" ? "Loading your workspace…" : "Redirecting to sign in…"} />
      </div>
    );
  }
  return <AppShell>{children}</AppShell>;
}
