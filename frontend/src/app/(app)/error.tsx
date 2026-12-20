"use client";

import { TriangleAlert } from "lucide-react";
import { useEffect } from "react";
import { Button, ButtonLink } from "@/components/ui/button";

/** Shown inside the app shell when a page crashes, so the navigation stays usable. */
export default function AppError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  const digest = error instanceof Error && "digest" in error ? String((error as Error & { digest?: string }).digest ?? "") : "";
  return (
    <div className="flex min-h-[60vh] items-center justify-center px-6" role="alert">
      <div className="max-w-sm text-center">
        <span className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-danger-soft text-danger">
          <TriangleAlert className="h-6 w-6" />
        </span>
        <h1 className="text-lg font-semibold text-navy-900">This page hit a problem</h1>
        <p className="mt-1.5 text-sm text-slate-600">Nothing you saved has been lost. Try again, or head back home.</p>
        {digest && <p className="mt-2 font-mono text-xs text-muted">Reference: {digest}</p>}
        <div className="mt-5 flex justify-center gap-3">
          <Button onClick={() => retry()}>Try again</Button>
          <ButtonLink href="/overview" variant="secondary">
            Go home
          </ButtonLink>
        </div>
      </div>
    </div>
  );
}
