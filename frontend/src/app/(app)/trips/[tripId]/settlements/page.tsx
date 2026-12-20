"use client";

import { clsx } from "clsx";
import { ArrowRight, Banknote, Check, CheckCircle2, HandCoins, History, Lightbulb, Smartphone, X } from "lucide-react";
import { useState } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { Card, CardBody, CardHeader, PageHeader } from "@/components/ui/card";
import { Avatar, Badge, ProgressBar, Stat } from "@/components/ui/data";
import { Modal } from "@/components/ui/dialog";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/feedback";
import { Disclosure, Field, FormError, Input, Select, Textarea } from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatDateTime, money, toNumber } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import { useTrip } from "@/lib/trip-context";
import type { Balances, PairBalance, PairStatus, Reimbursement, ReimbursementMethod, ReimbursementStatus, UserSummary } from "@/lib/types";
import { Money } from "@/components/money";

const PAIR_STATUS: Record<PairStatus, { label: string; tone: "danger" | "warning" | "navy" | "success" }> = {
  UNPAID: { label: "Unpaid", tone: "danger" },
  PARTIALLY_PAID: { label: "Partially paid", tone: "warning" },
  AWAITING_CONFIRMATION: { label: "Awaiting confirmation", tone: "navy" },
  SETTLED: { label: "Settled", tone: "success" },
  REJECTED: { label: "Payment rejected", tone: "danger" },
};

const R_STATUS: Record<ReimbursementStatus, { label: string; tone: "navy" | "success" | "danger" | "neutral" }> = {
  AWAITING_CONFIRMATION: { label: "Awaiting confirmation", tone: "navy" },
  CONFIRMED: { label: "Confirmed", tone: "success" },
  REJECTED: { label: "Rejected", tone: "danger" },
  CANCELLED: { label: "Cancelled", tone: "neutral" },
};

const METHODS: { value: ReimbursementMethod; label: string }[] = [
  { value: "CASH", label: "Cash" },
  { value: "BANK_TRANSFER", label: "Bank transfer" },
  { value: "E_WALLET", label: "E-wallet (PayNow, LINE Pay…)" },
  { value: "CARD", label: "Card" },
  { value: "OTHER", label: "Other" },
];

interface PayDraft {
  payer: UserSummary;
  recipient: UserSummary;
  max: string;
  recording: boolean;
}

function PayModal({ draft, currency, tripId, onClose, onDone }: { draft: PayDraft; currency: string; tripId: number; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [amount, setAmount] = useState(String(toNumber(draft.max)));
  const [method, setMethod] = useState<ReimbursementMethod>("CASH");
  const [note, setNote] = useState("");
  const [reference, setReference] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const max = toNumber(draft.max);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const n = Number(amount);
    if (!(n > 0)) return setError("Enter an amount greater than zero.");
    if (n > max + 0.0001) return setError(`That's more than the ${money(max, currency)} outstanding.`);
    setBusy(true);
    setError(null);
    try {
      await api(`/trips/${tripId}/reimbursements`, { body: { payer: draft.payer.id, recipient: draft.recipient.id, amount: n.toFixed(2), method, note, reference } });
      toast(draft.recording ? "Payment recorded" : `Sent to ${draft.recipient.name} for confirmation`);
      onDone();
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not record the payment");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={draft.recording ? `Record payment from ${draft.payer.name}` : `Pay back ${draft.recipient.name}`}
      description={draft.recording ? "Confirmed immediately because you're the one receiving it." : `${draft.recipient.name} will be asked to confirm they received it.`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="pay-form" loading={busy}>
            {draft.recording ? "Record payment" : "Submit payment"}
          </Button>
        </>
      }
    >
      <form id="pay-form" onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <FormError message={error} />
        <div className="flex items-center justify-center gap-3 rounded-2xl bg-navy-50 p-4">
          <Avatar id={draft.payer.id} name={draft.payer.name} src={draft.payer.avatar} size={36} />
          <ArrowRight className="h-4 w-4 text-muted" />
          <Avatar id={draft.recipient.id} name={draft.recipient.name} src={draft.recipient.avatar} size={36} />
        </div>
        <Field label={`Amount (${currency})`} htmlFor="pay-amount" hint={`Outstanding: ${money(max, currency)}. Partial payments are fine.`}>
          <Input id="pay-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))} className="tabular text-lg" />
        </Field>
        <div className="flex gap-2">
          {[0.25, 0.5, 1].map((f) => (
            <button key={f} type="button" onClick={() => setAmount((Math.floor(max * f * 100) / 100).toFixed(2))} className="flex-1 rounded-full border border-line py-1.5 text-xs font-medium text-navy-700 hover:bg-navy-50">
              {f === 1 ? "Full amount" : `${f * 100}%`}
            </button>
          ))}
        </div>
        <Field label="Method" htmlFor="pay-method">
          <Select id="pay-method" value={method} onChange={(e) => setMethod(e.target.value as ReimbursementMethod)}>
            {METHODS.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </Select>
        </Field>
        {method !== "CASH" && (
          <Field label="Reference (optional)" htmlFor="pay-ref">
            <Input id="pay-ref" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Transfer ID" />
          </Field>
        )}
        <Field label="Note (optional)" htmlFor="pay-note">
          <Textarea id="pay-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} className="min-h-[64px]" />
        </Field>
      </form>
    </Modal>
  );
}

function RejectModal({ r, tripId, currency, onClose, onDone }: { r: Reimbursement; tripId: number; currency: string; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title="Reject this payment?"
      description={`${r.payer.name} will be told you haven't received ${money(r.amount, currency)}.`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="danger"
            loading={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await api(`/trips/${tripId}/reimbursements/${r.id}/reject`, { body: { note: reason } });
                toast("Payment rejected");
                onDone();
                onClose();
              } catch (err) {
                toast(err instanceof ApiError ? err.message : "Could not reject", "error");
              } finally {
                setBusy(false);
              }
            }}
          >
            Reject payment
          </Button>
        </>
      }
    >
      <Field label="Reason (optional)" htmlFor="reject-reason">
        <Textarea id="reject-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Haven't seen the transfer yet" maxLength={300} />
      </Field>
    </Modal>
  );
}

export default function SettlementsPage() {
  const { trip } = useTrip();
  const { user } = useAuth();
  const toast = useToast();
  const balances = useApi<Balances>(`/trips/${trip.id}/settlements`);
  const history = useApi<Reimbursement[]>(`/trips/${trip.id}/reimbursements`);
  const [draft, setDraft] = useState<PayDraft | null>(null);
  const [rejecting, setRejecting] = useState<Reimbursement | null>(null);
  const [acting, setActing] = useState<number | null>(null);
  const cur = trip.base_currency;

  const refresh = async () => {
    await Promise.all([balances.reload(), history.reload()]);
  };

  async function act(r: Reimbursement, action: "confirm" | "cancel") {
    setActing(r.id);
    try {
      await api(`/trips/${trip.id}/reimbursements/${r.id}/${action}`, { method: "POST" });
      toast(action === "confirm" ? `Confirmed ${money(r.amount, cur)} from ${r.payer.name}` : "Payment cancelled");
      await refresh();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "Something went wrong", "error");
    } finally {
      setActing(null);
    }
  }

  const toConfirm = (history.data ?? []).filter((r) => r.status === "AWAITING_CONFIRMATION" && r.recipient.id === user?.id);
  const b = balances.data;
  const mine = (b?.pairs ?? []).filter((p) => p.involves_me);
  const others = (b?.pairs ?? []).filter((p) => !p.involves_me);

  const pairRow = (p: PairBalance) => {
    const st = PAIR_STATUS[p.status];
    const owed = toNumber(p.owed);
    return (
      <li key={`${p.debtor.id}-${p.creditor.id}`} className={clsx("rounded-2xl border p-4", p.involves_me ? "border-navy-200 bg-navy-50/40" : "border-line")} data-testid="balance-row">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex min-w-0 flex-1 basis-full items-center gap-2 text-sm sm:basis-0">
            <Avatar id={p.debtor.id} name={p.debtor.name} src={p.debtor.avatar} size={28} />
            <span className="truncate font-medium text-navy-900">{p.debtor.id === user?.id ? "You" : p.debtor.name}</span>
            <ArrowRight className="h-4 w-4 shrink-0 text-muted" />
            <Avatar id={p.creditor.id} name={p.creditor.name} src={p.creditor.avatar} size={28} />
            <span className="truncate font-medium text-navy-900">{p.creditor.id === user?.id ? "You" : p.creditor.name}</span>
          </div>
          <Badge tone={st.tone}>{st.label}</Badge>
        </div>
        <div className="mt-3 flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-[180px] flex-1">
            <div className="text-xl font-semibold tabular text-navy-900">
              <Money amount={p.remaining} currency={cur} /> <span className="text-sm font-normal text-muted">remaining</span>
            </div>
            <ProgressBar value={toNumber(p.paid)} max={owed} tone="success" className="mt-2" label="Paid so far" />
            <div className="mt-1 text-xs text-muted tabular">
              <Money amount={p.paid} currency={cur} /> of <Money amount={p.owed} currency={cur} /> paid back
              {toNumber(p.awaiting) > 0 && ` · ${money(p.awaiting, cur)} awaiting confirmation`}
            </div>
          </div>
          {pairAction(p)}
        </div>
      </li>
    );
  };

  function pairAction(p: PairBalance) {
    if (p.status === "SETTLED" || toNumber(p.available_to_pay) <= 0) return null;
    if (p.debtor.id === user?.id)
      return (
        <Button size="sm" onClick={() => setDraft({ payer: p.debtor, recipient: p.creditor, max: p.available_to_pay, recording: false })}>
          Pay back
        </Button>
      );
    if (p.creditor.id === user?.id)
      return (
        <Button size="sm" variant="secondary" onClick={() => setDraft({ payer: p.debtor, recipient: p.creditor, max: p.available_to_pay, recording: true })}>
          Record received
        </Button>
      );
    return null;
  }

  return (
    <div>
      <PageHeader title="Expenses" subtitle="Who owes whom, and the history of every payment back." />
      {balances.loading ? (
        <LoadingState />
      ) : balances.error || !b ? (
        <ErrorState message={balances.error?.message} onRetry={balances.reload} />
      ) : b.pairs.length === 0 && history.data?.length === 0 ? (
        <Card>
          <EmptyState
            icon={<HandCoins className="h-6 w-6" />}
            title="Nothing to settle yet"
            description="When someone pays for the group and the expense is marked paid, TripWise works out who owes whom here, using the fewest transfers. Everyone can then record paying back."
            action={
              <ButtonLink href={`/trips/${trip.id}/expenses/transactions?new=1`} variant="secondary">
                Add an expense
              </ButtonLink>
            }
            className="py-14"
          />
        </Card>
      ) : (
        <div className="flex flex-col gap-6">
          <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            <Stat label="You owe" value={<Money amount={b.me.owe} currency={cur} />} tone={toNumber(b.me.owe) > 0 ? "negative" : "default"} hint="Still to pay back" />
            <Stat label="You're owed" value={<Money amount={b.me.owed} currency={cur} />} tone={toNumber(b.me.owed) > 0 ? "positive" : "default"} hint="Others still to pay you" />
            <Stat label="Group outstanding" value={<Money amount={b.totals.outstanding} currency={cur} />} hint="Across all members" />
            <Stat label="Awaiting confirmation" value={<Money amount={b.totals.awaiting} currency={cur} />} hint={`${b.me.to_confirm} need your confirmation`} />
          </div>

          {toConfirm.length > 0 && (
            <Card className="border-navy-200 bg-navy-50/60">
              <CardHeader title="Needs your confirmation" subtitle="Confirm only once the money has actually reached you." />
              <CardBody className="flex flex-col gap-3">
                {toConfirm.map((r) => (
                  <div key={r.id} className="flex flex-wrap items-center gap-3 rounded-2xl bg-white p-4" data-testid="confirm-row">
                    <Avatar id={r.payer.id} name={r.payer.name} src={r.payer.avatar} size={36} />
                    <div className="min-w-0 flex-1 text-sm">
                      <div>
                        <span className="font-semibold text-navy-900">{r.payer.name}</span> says they paid you <span className="font-semibold tabular"><Money amount={r.amount} currency={cur} /></span>
                      </div>
                      <div className="text-xs text-muted">
                        {r.method_label} · {formatDateTime(r.created_at)}
                        {r.note && ` · “${r.note}”`}
                      </div>
                    </div>
                    <Button variant="secondary" size="sm" icon={<X className="h-4 w-4" />} onClick={() => setRejecting(r)}>
                      Reject
                    </Button>
                    <Button size="sm" icon={<Check className="h-4 w-4" />} loading={acting === r.id} onClick={() => act(r, "confirm")}>
                      Confirm receipt
                    </Button>
                  </div>
                ))}
              </CardBody>
            </Card>
          )}

          <div className="grid gap-6 xl:grid-cols-[1.4fr_1fr]">
            <Card>
              <CardHeader title="Your balances" subtitle="From paid expenses only. Opposite debts between two people cancel out." />
              <CardBody>
                {b.pairs.length === 0 ? (
                  <EmptyState icon={<CheckCircle2 className="h-6 w-6" />} title="All square" description="No one owes anything yet. Debts appear once a shared expense is marked paid." className="py-8" />
                ) : (
                  <>
                    {mine.length > 0 ? (
                      <ul className="flex flex-col gap-3">{mine.map(pairRow)}</ul>
                    ) : (
                      <p className="flex items-center gap-2 text-sm text-slate-700">
                        <CheckCircle2 className="h-4 w-4 text-success" /> You don&apos;t owe anyone and no one owes you.
                      </p>
                    )}
                    {others.length > 0 && (
                      <Disclosure className="mt-4" label={`Between other members (${others.length})`} defaultOpen={mine.length === 0}>
                        <ul className="flex flex-col gap-3">{others.map(pairRow)}</ul>
                      </Disclosure>
                    )}
                  </>
                )}
              </CardBody>
            </Card>

            <div className="flex flex-col gap-6">
              <Card>
                <CardHeader title="Member balances" subtitle="Paying for the group ≠ spending more. Personal share is what each person actually consumed." />
                <CardBody className="overflow-x-auto">
                  <ul className="divide-y divide-line text-sm sm:hidden">
                    {b.members.map((m) => (
                      <li key={m.user.id} className="flex items-center gap-3 py-2.5">
                        <Avatar id={m.user.id} name={m.user.name} src={m.user.avatar} size={28} />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="truncate font-medium text-navy-900">{m.user.name}</span>
                            {!m.is_member && <Badge>Left</Badge>}
                          </div>
                          <div className="text-xs tabular text-muted">
                            Paid <Money amount={m.paid_for_group} currency={cur} /> · Share <Money amount={m.personal_share} currency={cur} />
                          </div>
                        </div>
                        <div className={clsx("shrink-0 font-semibold tabular", toNumber(m.net) > 0 ? "text-success" : toNumber(m.net) < 0 ? "text-danger" : "text-muted")}>
                          <Money amount={m.net} currency={cur} sign />
                        </div>
                      </li>
                    ))}
                  </ul>
                  <table className="hidden w-full text-sm sm:table">
                    <thead>
                      <tr className="text-left text-xs text-muted">
                        <th className="pb-2 font-medium">Member</th>
                        <th className="pb-2 text-right font-medium">Paid for group</th>
                        <th className="pb-2 text-right font-medium">Personal share</th>
                        <th className="pb-2 text-right font-medium">Net</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {b.members.map((m) => (
                        <tr key={m.user.id}>
                          <td className="py-2.5">
                            <span className="flex items-center gap-2">
                              <Avatar id={m.user.id} name={m.user.name} src={m.user.avatar} size={24} />
                              <span className="truncate">{m.user.name}</span>
                              {!m.is_member && <Badge>Left</Badge>}
                            </span>
                          </td>
                          <td className="py-2.5 text-right tabular"><Money amount={m.paid_for_group} currency={cur} /></td>
                          <td className="py-2.5 text-right tabular"><Money amount={m.personal_share} currency={cur} /></td>
                          <td className={clsx("py-2.5 text-right font-semibold tabular", toNumber(m.net) > 0 ? "text-success" : toNumber(m.net) < 0 ? "text-danger" : "text-muted")}><Money amount={m.net} currency={cur} sign /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <p className="mt-3 text-xs text-muted">Net: positive means the group owes them; negative means they owe the group.</p>
                </CardBody>
              </Card>
              {b.suggestions.length > 0 && (
                <Card>
                  <CardHeader title="Simplest way to settle" subtitle="A suggestion with the fewest transfers, based on net balances." />
                  <CardBody>
                    <ul className="flex flex-col gap-2">
                      {b.suggestions.map((s, i) => (
                        <li key={i} className="flex items-center gap-2 text-sm">
                          <Lightbulb className="h-4 w-4 text-navy-500" />
                          <span className="font-medium">{s.from.name}</span>
                          <ArrowRight className="h-3.5 w-3.5 text-muted" />
                          <span className="font-medium">{s.to.name}</span>
                          <span className="ml-auto font-semibold tabular"><Money amount={s.amount} currency={cur} /></span>
                        </li>
                      ))}
                    </ul>
                  </CardBody>
                </Card>
              )}
            </div>
          </div>

          <Card>
            <CardHeader title="Payment history" subtitle="Every reimbursement and its confirmation trail." />
            <CardBody>
              {history.loading ? (
                <LoadingState className="py-6" />
              ) : history.error ? (
                <ErrorState message={history.error.message} onRetry={history.reload} className="py-6" />
              ) : !history.data?.length ? (
                <EmptyState icon={<HandCoins className="h-6 w-6" />} title="No payments yet" description="Payments back between members will be listed here." className="py-8" />
              ) : (
                <ul className="divide-y divide-line">
                  {history.data.map((r) => {
                    const st = R_STATUS[r.status];
                    return (
                      <li key={r.id} className="flex flex-wrap items-start gap-3 py-4">
                        <span className="mt-0.5 flex h-9 w-9 items-center justify-center rounded-xl bg-navy-100 text-navy-700">{r.is_digital ? <Smartphone className="h-4 w-4" /> : <Banknote className="h-4 w-4" />}</span>
                        <div className="min-w-0 flex-1 text-sm">
                          <div>
                            <span className="font-semibold text-navy-900">{r.payer.name}</span> paid <span className="font-semibold text-navy-900">{r.recipient.name}</span>{" "}
                            <span className="font-semibold tabular"><Money amount={r.amount} currency={cur} /></span>
                          </div>
                          <div className="text-xs text-muted">
                            {r.method_label}
                            {r.reference && ` · ref ${r.reference}`} · {formatDateTime(r.created_at)}
                          </div>
                          {r.note && <div className="mt-1 text-xs text-ink">“{r.note}”</div>}
                          {r.rejection_reason && <div className="mt-1 text-xs text-danger">Rejected: {r.rejection_reason}</div>}
                          <details className="mt-1">
                            <summary className="inline-flex cursor-pointer items-center gap-1 text-xs text-navy-600">
                              <History className="h-3 w-3" /> Trail
                            </summary>
                            <ol className="mt-1 border-l border-line pl-3 text-xs text-muted">
                              {r.history.map((h) => (
                                <li key={h.id}>
                                  {h.actor?.name ?? "Someone"} · {h.action.toLowerCase()} · {formatDateTime(h.created_at)}
                                  {h.note && ` — ${h.note}`}
                                </li>
                              ))}
                            </ol>
                          </details>
                        </div>
                        <div className="flex items-center gap-2">
                          <Badge tone={st.tone}>{st.label}</Badge>
                          {r.status === "AWAITING_CONFIRMATION" && r.payer.id === user?.id && (
                            <Button variant="ghost" size="sm" loading={acting === r.id} onClick={() => act(r, "cancel")}>
                              Cancel
                            </Button>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </CardBody>
          </Card>
        </div>
      )}
      {draft && <PayModal draft={draft} currency={cur} tripId={trip.id} onClose={() => setDraft(null)} onDone={refresh} />}
      {rejecting && <RejectModal r={rejecting} tripId={trip.id} currency={cur} onClose={() => setRejecting(null)} onDone={refresh} />}
    </div>
  );
}
