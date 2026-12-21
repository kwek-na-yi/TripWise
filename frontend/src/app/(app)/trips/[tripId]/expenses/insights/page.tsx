"use client";

import { clsx } from "clsx";
import { Lightbulb, Pencil, Plus, Target, Trash2 } from "lucide-react";
import { useState } from "react";
import { CategoryMeterList, MemberContributionChart } from "@/components/charts";
import { Approx, HealthFlags } from "@/components/finance";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader, PageHeader } from "@/components/ui/card";
import { Badge, ProgressBar, Stat } from "@/components/ui/data";
import { ConfirmDialog, Modal } from "@/components/ui/dialog";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/feedback";
import { Field, FormError, Input, Select } from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import { CATEGORIES } from "@/lib/expenses";
import { money, plural, toNumber } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import { useTrip } from "@/lib/trip-context";
import type { GoalProgress, TripAnalytics } from "@/lib/types";
import { Money } from "@/components/money";
import { useAnalyticsDisplay } from "@/lib/analytics-display";
import { cleanAmount } from "@/lib/amount-input";

function GoalModal({ tripId, goal, taken, currency, onClose, onSaved }: { tripId: number; goal: GoalProgress | null; taken: string[]; currency: string; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [category, setCategory] = useState<string>(goal?.category ?? (taken.includes("") ? CATEGORIES.find((c) => !taken.includes(c.value))?.value ?? "" : ""));
  const [amount, setAmount] = useState(goal ? String(toNumber(goal.target)) : "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!(Number(amount) > 0)) return setError("Enter a target greater than zero.");
    setBusy(true);
    setError(null);
    try {
      if (goal) await api(`/trips/${tripId}/spending-goals/${goal.id}`, { method: "PATCH", body: { amount } });
      else await api(`/trips/${tripId}/spending-goals`, { body: { category, amount } });
      toast(goal ? "Goal updated" : "Goal added");
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not save the goal");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={goal ? `Edit ${goal.label} goal` : "Add a spending goal"}
      description="A target for the whole group, in the trip's base currency."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="goal-form" loading={busy}>
            Save goal
          </Button>
        </>
      }
    >
      <form id="goal-form" onSubmit={save} className="flex flex-col gap-4" noValidate>
        <FormError message={error} />
        {!goal && (
          <Field label="Applies to" htmlFor="goal-cat">
            <Select id="goal-cat" value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="" disabled={taken.includes("")}>
                Whole trip
              </option>
              {CATEGORIES.map((c) => (
                <option key={c.value} value={c.value} disabled={taken.includes(c.value)}>
                  {c.label}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field label={`Target (${currency})`} htmlFor="goal-amount">
          <Input id="goal-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(cleanAmount(e.target.value))} placeholder="0.00" />
        </Field>
      </form>
    </Modal>
  );
}

export default function InsightsPage() {
  const { trip, isManager } = useTrip();
  const toast = useToast();
  const res = useApi<TripAnalytics>(`/trips/${trip.id}/analytics`);
  const [editing, setEditing] = useState<GoalProgress | null | "new">(null);
  const [deleting, setDeleting] = useState<GoalProgress | null>(null);
  // Figures follow the SGD / local toggle; the goal editor keeps the raw trip-currency data.
  const { a, cur, k, waiting } = useAnalyticsDisplay(res.data, trip.base_currency);
  const rawGoal = (g: GoalProgress) => res.data?.goals.find((x) => x.category === g.category) ?? g;

  return (
    <div>
      <PageHeader title="Expenses" subtitle={k ? `Observations, goals and who's carrying what. Shown in ${cur} at today's rate (≈); switch to ${trip.base_currency} above for exact figures.` : "Observations, goals and who's carrying what."} />
      {res.loading || waiting ? (
        <LoadingState />
      ) : res.error || !a ? (
        <ErrorState message={res.error?.message} onRetry={res.reload} />
      ) : (
        <div className="flex flex-col gap-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Forecast final spend" value={<><Approx on={!!k} /><Money amount={a.forecast} currency={cur} /></>} hint={toNumber(a.forecast_overrun) > 0 ? `${k ? "≈" : ""}${money(a.forecast_overrun, cur)} over budget` : toNumber(a.budget) > 0 ? "Within budget" : "No budget set"} tone={toNumber(a.forecast_overrun) > 0 ? "negative" : "default"} />
            <Stat label="Average per day" value={a.average_daily != null ? <><Approx on={!!k} /><Money amount={a.average_daily} currency={cur} /></> : "—"} hint={a.timeline.elapsed_days ? `Over ${plural(a.timeline.elapsed_days, "day")} so far` : a.timeline.days_until_start === 0 ? "Trip starts today" : `Trip starts in ${plural(a.timeline.days_until_start, "day")}`} />
            <Stat label="Recommended per day" value={a.recommended_daily_allowance != null ? <><Approx on={!!k} /><Money amount={a.recommended_daily_allowance} currency={cur} /></> : "—"} hint={a.recommended_daily_allowance == null ? "Needs a budget" : toNumber(a.recommended_daily_allowance) === 0 ? "Nothing left after expected spending" : `For the remaining ${plural(a.timeline.elapsed_days ? a.timeline.remaining_days : a.timeline.total_days, "day")}`} />
            <Stat label="Budget used" value={a.budget_utilisation ? `${a.budget_utilisation}%` : "—"} hint={a.expected_utilisation ? `${a.expected_utilisation}% once everything expected is paid` : undefined} />
          </div>

          <div className="grid gap-6 lg:grid-cols-[1fr_1fr]">
            <Card>
              <CardHeader title="Insights" subtitle="Rule-based observations from your trip's data." />
              <CardBody>
                {a.insights.length === 0 ? (
                  <EmptyState icon={<Lightbulb className="h-6 w-6" />} title="Not enough data yet" description="Add a few expenses to see observations." className="py-6" />
                ) : (
                  <ul className="flex flex-col gap-3">
                    {a.insights.map((i, idx) => (
                      <li key={idx} className="flex gap-3 rounded-2xl bg-navy-50 p-3.5">
                        <Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-navy-500" />
                        <div className="text-sm">
                          <div className="font-semibold text-navy-900">{i.title}</div>
                          <div className="text-muted">{i.detail}</div>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="mt-5 border-t border-line pt-4">
                  <div className="mb-2 text-sm font-semibold text-navy-900">Financial health</div>
                  <HealthFlags flags={a.health.flags} currency={a.currency} approx={!!k} />
                </div>
                <p className="mt-4 text-xs text-muted">How the forecast works: {a.forecast_method}</p>
              </CardBody>
            </Card>

            <Card>
              <CardHeader
                title="Spending goals"
                subtitle="Track categories or the whole trip against a target."
                action={
                  isManager && (
                    <Button size="sm" variant="secondary" icon={<Plus className="h-4 w-4" />} onClick={() => setEditing("new")} disabled={a.goals.length >= CATEGORIES.length + 1}>
                      Add goal
                    </Button>
                  )
                }
              />
              <CardBody>
                {a.goals.length === 0 ? (
                  <EmptyState icon={<Target className="h-6 w-6" />} title="No goals yet" description={isManager ? `Set a target, e.g. food under ${money(toNumber(trip.budget) > 0 ? Math.round(toNumber(trip.budget) * 0.3) : 500, trip.base_currency)}.` : "Trip admins can set spending goals."} className="py-6" />
                ) : (
                  <ul className="flex flex-col gap-4">
                    {a.goals.map((g) => {
                      const target = toNumber(g.target);
                      const current = toNumber(g.current);
                      return (
                        <li key={g.id}>
                          <div className="flex items-center justify-between gap-2 text-sm">
                            <span className="flex items-center gap-2 font-medium text-navy-900">
                              {g.label}
                              <Badge tone={g.on_track ? "success" : "danger"}>{g.on_track ? "On track" : "Expected to exceed"}</Badge>
                            </span>
                            {isManager && (
                              <span className="flex gap-1">
                                <button type="button" aria-label={`Edit ${g.label} goal`} onClick={() => setEditing(rawGoal(g))} className="rounded-lg p-1.5 text-muted hover:bg-navy-100 hover:text-navy-800">
                                  <Pencil className="h-3.5 w-3.5" />
                                </button>
                                <button type="button" aria-label={`Delete ${g.label} goal`} onClick={() => setDeleting(g)} className="rounded-lg p-1.5 text-muted hover:bg-danger-soft hover:text-danger">
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </span>
                            )}
                          </div>
                          <ProgressBar value={current} max={target} className="mt-2" tone={current / target > 0.9 ? "warning" : "navy"} label="Spending against this goal" />
                          <div className="mt-1 flex justify-between text-xs text-muted tabular">
                            <span>
                              <Approx on={!!k} /><Money amount={current} currency={cur} /> paid of <Approx on={!!k} /><Money amount={target} currency={cur} />
                            </span>
                            <span className={clsx(toNumber(g.remaining) < 0 && "text-danger")}>
                              {k ? "≈" : ""}{toNumber(g.remaining) < 0 ? `${money(-toNumber(g.remaining), cur)} over` : `${money(g.remaining, cur)} left`} · expected <Approx on={!!k} /><Money amount={g.expected} currency={cur} />
                            </span>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </CardBody>
            </Card>
          </div>

          <Card>
            <CardHeader title="Categories" subtitle="Paid versus still to pay, per category" />
            <CardBody>
              {a.categories.length ? <CategoryMeterList categories={a.categories} currency={cur} approx={!!k} /> : <p className="py-6 text-center text-sm text-muted">No expenses yet.</p>}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Who consumed vs who paid" subtitle="Paying vendors for the group isn't the same as spending more. Personal share is what each person actually consumed, from paid expenses." />
            <CardBody>
              {a.members.some((m) => toNumber(m.paid_for_group) > 0) ? (
                <MemberContributionChart members={a.members} currency={cur} />
              ) : (
                <p className="py-6 text-center text-sm text-muted">Appears once expenses are marked paid.</p>
              )}
            </CardBody>
          </Card>
        </div>
      )}
      {editing && a && (
        <GoalModal tripId={trip.id} goal={editing === "new" ? null : editing} taken={a.goals.map((g) => g.category)} currency={trip.base_currency} onClose={() => setEditing(null)} onSaved={res.reload} />
      )}
      <ConfirmDialog
        open={!!deleting}
        title={`Delete the ${deleting?.label ?? ""} goal?`}
        message="Only the target is removed. Expenses are unaffected."
        confirmLabel="Delete goal"
        tone="danger"
        onClose={() => setDeleting(null)}
        onConfirm={async () => {
          if (!deleting) return;
          await api(`/trips/${trip.id}/spending-goals/${deleting.id}`, { method: "DELETE" });
          toast("Goal deleted");
          res.reload();
        }}
      />
    </div>
  );
}
