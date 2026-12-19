"use client";

import { Lightbulb, RefreshCw, Sparkles } from "lucide-react";
import { useRef, useState } from "react";
import { AIBadge, AIErrorNotice, useAIStatus } from "@/components/ai/ai-bits";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { api } from "@/lib/api";
import type { BudgetExplanation } from "@/lib/types";

/**
 * Plain-language budget guidance. The figures come from TripWise's own calculations;
 * the AI only explains them, and is called only when someone presses the button.
 */
export function BudgetExplainer({ tripId }: { tripId: number }) {
  const status = useAIStatus(tripId);
  const [result, setResult] = useState<BudgetExplanation | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const inflight = useRef(false);

  if (status.data && !status.data.connected) return null;

  async function ask(fresh = false) {
    if (inflight.current) return;
    inflight.current = true;
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ result: BudgetExplanation }>(`/trips/${tripId}/ai/recommend`, { body: { kind: "budget", prompt: "", fresh } });
      setResult(res.result);
    } catch (err) {
      setError(err);
    } finally {
      inflight.current = false;
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader
        icon={<Lightbulb className="h-4 w-4" />}
        title="Budget guidance"
        subtitle="A plain-language read of your group's numbers"
        action={result ? <AIBadge /> : undefined}
      />
      <CardBody className="flex flex-col gap-3 pt-0">
        <AIErrorNotice error={error} manualHint="All your figures are still shown above." />
        {result ? (
          <>
            <p className="font-semibold text-navy-900">{result.headline}</p>
            {result.points.length > 0 && (
              <ul className="flex list-disc flex-col gap-1 pl-5 text-sm text-slate-700">
                {result.points.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            )}
            {result.tips.length > 0 && (
              <div className="rounded-xl bg-navy-50 p-3">
                <div className="mb-1 text-xs font-semibold uppercase tracking-[0.06em] text-navy-700">Ideas</div>
                <ul className="flex flex-col gap-1 text-sm text-slate-700">
                  {result.tips.map((t) => (
                    <li key={t}>{t}</li>
                  ))}
                </ul>
              </div>
            )}
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs text-muted">Figures are calculated by TripWise; the explanation is AI-written.</p>
              <Button size="sm" variant="ghost" icon={<RefreshCw className="h-4 w-4" />} loading={busy} disabled={busy} onClick={() => ask(true)}>
                Refresh
              </Button>
            </div>
          </>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-slate-600">Are we on track? Get a short explanation and a few ideas. Only group totals are shared, never who owes whom.</p>
            <Button size="sm" variant="secondary" icon={<Sparkles className="h-4 w-4" />} loading={busy} disabled={busy} onClick={() => ask(false)}>
              Explain our budget
            </Button>
          </div>
        )}
      </CardBody>
    </Card>
  );
}
