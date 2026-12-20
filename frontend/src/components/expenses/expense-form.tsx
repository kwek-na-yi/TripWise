"use client";

import { clsx } from "clsx";
import { ArrowLeft, Paperclip, Sparkles, Wand2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Avatar, Badge } from "@/components/ui/data";
import { Modal } from "@/components/ui/dialog";
import { Notice } from "@/components/ui/feedback";
import { Checkbox, Field, FormError, Input, SegmentedControl, Select, Textarea } from "@/components/ui/form";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { COMMON_CURRENCIES } from "@/lib/currencies";
import { CATEGORIES, CATEGORY_MAP, PAYMENT_METHODS, STATUS_META } from "@/lib/expenses";
import { formatDate, money, todayISO } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import type { Conversion, Expense, ExpenseCategory, ExpenseStatus, ParsedExpense, PaymentMethod, SavedLocation, SplitMethod, Trip } from "@/lib/types";
import { Money } from "@/components/money";

interface Participant {
  included: boolean;
  amount: string;
  percentage: string;
}

interface FormState {
  description: string;
  amount: string;
  currency: string;
  category: ExpenseCategory;
  status: ExpenseStatus;
  payer: string;
  split_method: SplitMethod;
  expense_date: string;
  payment_deadline: string;
  payment_method: PaymentMethod;
  booking_url: string;
  booking_reference: string;
  location: string;
  notes: string;
  manual_rate: boolean;
  exchange_rate: string;
}

function initialState(trip: Trip, userId: number | undefined, expense?: Expense): { form: FormState; parts: Record<number, Participant> } {
  const parts: Record<number, Participant> = {};
  for (const m of trip.members) {
    const split = expense?.splits.find((s) => s.user.id === m.user.id);
    parts[m.user.id] = {
      included: expense ? !!split : true,
      amount: split ? String(Number(split.share_amount)) : "",
      percentage: split?.percentage ? String(Number(split.percentage)) : "",
    };
  }
  return {
    parts,
    form: {
      description: expense?.description ?? "",
      amount: expense ? String(Number(expense.amount)) : "",
      currency: expense?.currency ?? trip.destination_currency,
      category: expense?.category ?? "FOOD",
      status: expense?.status ?? "PAID",
      payer: String(expense ? (expense.payer?.id ?? "") : (userId ?? "")),
      split_method: expense?.split_method ?? "EQUAL",
      expense_date: expense?.expense_date ?? todayISO(),
      payment_deadline: expense?.payment_deadline ?? "",
      payment_method: expense?.payment_method ?? "",
      booking_url: expense?.booking_url ?? "",
      booking_reference: expense?.booking_reference ?? "",
      location: expense?.location ? String(expense.location.id) : "",
      notes: expense?.notes ?? "",
      manual_rate: expense?.rate_source === "MANUAL",
      exchange_rate: expense && expense.rate_source === "MANUAL" ? String(Number(expense.exchange_rate)) : "",
    },
  };
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

export function ExpenseFormModal({ trip, expense, open, onClose, onSaved }: { trip: Trip; expense?: Expense; open: boolean; onClose: () => void; onSaved: (e: Expense) => void }) {
  const { user } = useAuth();
  const init = useMemo(() => initialState(trip, user?.id, expense), [trip, user?.id, expense]);
  const [form, setForm] = useState<FormState>(init.form);
  const [parts, setParts] = useState<Record<number, Participant>>(init.parts);
  const [receipt, setReceipt] = useState<File | null>(null);
  const [removeReceipt, setRemoveReceipt] = useState(false);
  const [step, setStep] = useState<"edit" | "confirm">("edit");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [quickText, setQuickText] = useState("");
  const [parseNotes, setParseNotes] = useState<string[] | null>(null);
  const [parsing, setParsing] = useState(false);
  const [rate, setRate] = useState<Conversion | null>(null);
  const locations = useApi<SavedLocation[]>(open ? `/trips/${trip.id}/locations` : null);

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setForm((f) => ({ ...f, [k]: v }));
  const included = trip.members.filter((m) => parts[m.user.id]?.included);
  const amountNum = Number(form.amount) || 0;
  const needsRate = form.currency !== trip.base_currency;

  useEffect(() => {
    if (!needsRate) return;
    let cancelled = false;
    api<Conversion>("/currencies/convert", { query: { from: form.currency, to: trip.base_currency, amount: 1 } })
      .then((r) => !cancelled && setRate(r))
      .catch(() => !cancelled && setRate(null));
    return () => {
      cancelled = true;
    };
  }, [form.currency, trip.base_currency, needsRate]);

  const effectiveRate = !needsRate ? 1 : form.manual_rate ? Number(form.exchange_rate) || 0 : expense && expense.currency === form.currency && expense.rate_source !== "MANUAL" ? Number(expense.exchange_rate) : Number(rate?.rate ?? 0);
  const baseEstimate = amountNum * effectiveRate;

  const fixedTotal = round2(included.reduce((s, m) => s + (Number(parts[m.user.id].amount) || 0), 0));
  const pctTotal = round2(included.reduce((s, m) => s + (Number(parts[m.user.id].percentage) || 0), 0));

  function splitEvenly() {
    if (!included.length) return;
    const n = included.length;
    setParts((p) => {
      const next = { ...p };
      if (form.split_method === "FIXED") {
        const cents = Math.round(amountNum * 100);
        included.forEach((m, i) => {
          const share = Math.floor(cents / n) + (i < cents % n ? 1 : 0);
          next[m.user.id] = { ...next[m.user.id], amount: (share / 100).toFixed(2) };
        });
      } else {
        const thousandths = 100000;
        included.forEach((m, i) => {
          const share = Math.floor(thousandths / n) + (i < thousandths % n ? 1 : 0);
          next[m.user.id] = { ...next[m.user.id], percentage: String(share / 1000) };
        });
      }
      return next;
    });
  }

  async function runParser() {
    if (!quickText.trim()) return;
    setParsing(true);
    try {
      const r = await api<ParsedExpense>(`/trips/${trip.id}/expenses/parse`, { body: { text: quickText } });
      setForm((f) => ({
        ...f,
        description: r.description || f.description,
        amount: r.amount ? String(Number(r.amount)) : f.amount,
        currency: r.currency || f.currency,
        category: r.category,
        payer: r.payer ? String(r.payer) : f.payer,
        split_method: "EQUAL",
        expense_date: r.expense_date || f.expense_date,
        manual_rate: false,
      }));
      setParts((p) => {
        const next = { ...p };
        for (const id of Object.keys(next)) next[Number(id)] = { ...next[Number(id)], included: r.participants.includes(Number(id)) };
        return next;
      });
      setParseNotes(r.notes);
    } catch (err) {
      setParseNotes([err instanceof ApiError ? err.message : "Couldn't read that text."]);
    } finally {
      setParsing(false);
    }
  }

  function validate() {
    const errs: Record<string, string> = {};
    if (!form.description.trim()) errs.description = "Describe the expense.";
    if (!(amountNum > 0)) errs.amount = "Enter an amount greater than zero.";
    if (form.status !== "PLANNED" && !form.payer) errs.payer = "Choose who pays the vendor.";
    if (!included.length) errs.splits = "Choose at least one participant.";
    else if (form.split_method === "FIXED" && Math.abs(fixedTotal - amountNum) > 0.001) errs.splits = `Fixed amounts total ${fixedTotal.toFixed(2)} but the expense is ${amountNum.toFixed(2)}.`;
    else if (form.split_method === "PERCENTAGE" && Math.abs(pctTotal - 100) > 0.0001) errs.splits = `Percentages total ${pctTotal}% — they must add up to 100%.`;
    if (needsRate && form.manual_rate && !(Number(form.exchange_rate) > 0)) errs.exchange_rate = "Enter the exchange rate.";
    if (form.booking_url && !/^https?:\/\//i.test(form.booking_url)) errs.booking_url = "Start the link with http:// or https://";
    setErrors(errs);
    return Object.keys(errs).length === 0;
  }

  function review(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (validate()) setStep("confirm");
  }

  async function save() {
    setBusy(true);
    setError(null);
    const splits = included.map((m) => {
      const p = parts[m.user.id];
      if (form.split_method === "FIXED") return { user: m.user.id, amount: p.amount || "0" };
      if (form.split_method === "PERCENTAGE") return { user: m.user.id, percentage: p.percentage || "0" };
      return { user: m.user.id };
    });
    const payload: Record<string, unknown> = {
      description: form.description.trim(),
      amount: amountNum.toFixed(2),
      currency: form.currency,
      category: form.category,
      status: form.status,
      payer: form.payer ? Number(form.payer) : null,
      split_method: form.split_method,
      splits,
      expense_date: form.expense_date,
      payment_deadline: form.payment_deadline || null,
      payment_method: form.payment_method,
      booking_url: form.booking_url,
      booking_reference: form.booking_reference,
      location: form.location ? Number(form.location) : null,
      notes: form.notes,
    };
    if (needsRate && form.manual_rate) payload.exchange_rate = Number(form.exchange_rate).toFixed(10);
    try {
      let saved: Expense;
      const path = expense ? `/trips/${trip.id}/expenses/${expense.id}` : `/trips/${trip.id}/expenses`;
      const method = expense ? "PATCH" : "POST";
      if (receipt || removeReceipt) {
        const fd = new FormData();
        for (const [k, v] of Object.entries(payload)) {
          if (v === null) {
            if (k === "payer" || k === "location" || k === "payment_deadline") fd.append(k, "");
            continue;
          }
          fd.append(k, typeof v === "object" ? JSON.stringify(v) : String(v));
        }
        if (receipt) fd.append("receipt", receipt);
        if (removeReceipt) fd.append("remove_receipt", "true");
        saved = await api<Expense>(path, { method, form: fd });
      } else {
        saved = await api<Expense>(path, { method, body: payload });
      }
      onSaved(saved);
      onClose();
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.fieldErrors());
        setError(err.message);
      } else setError("Could not save the expense.");
      setStep("edit");
    } finally {
      setBusy(false);
    }
  }

  const payerName = trip.members.find((m) => String(m.user.id) === form.payer)?.user.name;
  const cat = CATEGORY_MAP[form.category];

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title={step === "confirm" ? "Confirm expense" : expense ? "Edit expense" : "Add expense"}
      description={step === "confirm" ? "Check the details. Nothing is saved until you confirm." : undefined}
      footer={
        step === "edit" ? (
          <>
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" form="expense-form">
              Review
            </Button>
          </>
        ) : (
          <>
            <Button variant="secondary" icon={<ArrowLeft className="h-4 w-4" />} onClick={() => setStep("edit")} disabled={busy}>
              Back to edit
            </Button>
            <Button onClick={save} loading={busy}>
              Confirm & save
            </Button>
          </>
        )
      }
    >
      {step === "confirm" ? (
        <div className="flex flex-col gap-5">
          <div className="flex items-start justify-between gap-4 rounded-2xl bg-navy-50 p-5">
            <div className="flex items-center gap-3">
              <span className="flex h-11 w-11 items-center justify-center rounded-xl text-white" style={{ background: cat.color }}>
                <cat.icon className="h-5 w-5" />
              </span>
              <div>
                <div className="font-semibold text-navy-900">{form.description}</div>
                <div className="text-sm text-muted">
                  {cat.label} · {formatDate(form.expense_date)}
                </div>
              </div>
            </div>
            <div className="text-right">
              <div className="text-2xl font-semibold tabular text-navy-900"><Money amount={amountNum} currency={form.currency} /></div>
              {needsRate && <div className="text-xs text-muted tabular">≈ <Money amount={baseEstimate} currency={trip.base_currency} /> at {effectiveRate.toFixed(4)}</div>}
            </div>
          </div>
          <div className="grid gap-4 text-sm sm:grid-cols-3">
            <div>
              <div className="text-muted">Status</div>
              <Badge tone={STATUS_META[form.status].tone}>{STATUS_META[form.status].label}</Badge>
            </div>
            <div>
              <div className="text-muted">Main payer</div>
              <div className="font-medium text-navy-900">{payerName ?? "Not decided"}</div>
            </div>
            <div>
              <div className="text-muted">Split</div>
              <div className="font-medium text-navy-900">{form.split_method === "EQUAL" ? "Equally" : form.split_method === "FIXED" ? "Fixed amounts" : "Percentages"}</div>
            </div>
          </div>
          <div>
            <div className="mb-2 text-sm text-muted">Participants (final amounts are calculated exactly by the server)</div>
            <ul className="divide-y divide-line rounded-2xl border border-line">
              {included.map((m) => {
                const p = parts[m.user.id];
                const est = form.split_method === "EQUAL" ? amountNum / included.length : form.split_method === "FIXED" ? Number(p.amount) : (amountNum * Number(p.percentage)) / 100;
                return (
                  <li key={m.user.id} className="flex items-center justify-between px-4 py-2.5 text-sm">
                    <span className="flex items-center gap-2">
                      <Avatar id={m.user.id} name={m.user.name} src={m.user.avatar} size={24} /> {m.user.name}
                    </span>
                    <span className="tabular font-medium text-navy-900">
                      {form.split_method === "PERCENTAGE" && <span className="mr-2 text-muted">{p.percentage}%</span>}≈ <Money amount={est} currency={form.currency} />
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
          {(receipt || form.notes || form.booking_reference) && (
            <div className="text-sm text-muted">
              {receipt && <div>Receipt: {receipt.name}</div>}
              {form.booking_reference && <div>Booking ref: {form.booking_reference}</div>}
              {form.notes && <div>Notes: {form.notes}</div>}
            </div>
          )}
        </div>
      ) : (
        <form id="expense-form" onSubmit={review} className="flex flex-col gap-6" noValidate>
          <FormError message={error} />
          {!expense && (
            <div className="rounded-2xl border border-dashed border-line-strong bg-navy-50 p-4">
              <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-navy-900">
                <Wand2 className="h-4 w-4 text-navy-500" /> Quick entry
                <Badge tone="beige">Rule-based · not AI</Badge>
              </div>
              <div className="flex gap-2">
                <Input value={quickText} onChange={(e) => setQuickText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), runParser())} placeholder="e.g. Dinner at Raohe NT$1,200 paid by Bob split with Carol" aria-label="Describe the expense in a sentence" />
                <Button variant="secondary" onClick={runParser} loading={parsing} icon={<Sparkles className="h-4 w-4" />}>
                  Fill form
                </Button>
              </div>
              {parseNotes && (
                <p className="mt-2 text-xs text-muted">
                  Fields were filled from your text — please review them.{parseNotes.length > 0 && ` ${parseNotes.join(" ")}`}
                </p>
              )}
            </div>
          )}

          {/* Phones: description on its own row, amount and currency side by side. */}
          <div className="grid grid-cols-[1fr_7.5rem] gap-4 sm:grid-cols-[2fr_1fr_1fr]">
            <Field label="Description" htmlFor="exp-desc" className="col-span-2 sm:col-span-1" error={errors.description} required>
              <Input id="exp-desc" value={form.description} onChange={(e) => set("description", e.target.value)} placeholder="Hotpot dinner" invalid={!!errors.description} />
            </Field>
            <Field label="Amount" htmlFor="exp-amount" error={errors.amount} required>
              <Input id="exp-amount" inputMode="decimal" value={form.amount} onChange={(e) => set("amount", e.target.value.replace(/[^0-9.]/g, ""))} className="tabular" placeholder="0.00" invalid={!!errors.amount} />
            </Field>
            <Field label="Currency" htmlFor="exp-currency" error={errors.currency}>
              <Select id="exp-currency" value={form.currency} onChange={(e) => set("currency", e.target.value)}>
                {COMMON_CURRENCIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          {needsRate && (
            <div className="flex flex-col gap-3 rounded-2xl bg-navy-50 p-4 text-sm sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="font-medium text-navy-900 tabular">
                  ≈ <Money amount={baseEstimate} currency={trip.base_currency} /> <span className="font-normal text-muted">in trip currency</span>
                </div>
                <div className="text-xs text-muted">
                  {form.manual_rate
                    ? "Using your manual rate."
                    : expense && expense.currency === form.currency && expense.rate_source !== "MANUAL"
                      ? `Keeps the original rate (${Number(expense.exchange_rate).toFixed(4)}) recorded on ${formatDate(expense.created_at)}.`
                      : rate
                        ? `1 ${form.currency} = ${Number(rate.rate).toFixed(4)} ${trip.base_currency} · ${rate.is_sample ? "sample rate (development data)" : rate.source === "MANUAL" ? "your saved rate" : "today's rate"}`
                        : "Rate unavailable — enter it manually."}
                </div>
              </div>
              <div className="flex items-center gap-3">
                <Checkbox label="Manual rate" checked={form.manual_rate} onChange={(e) => set("manual_rate", e.target.checked)} />
                {form.manual_rate && (
                  <Input aria-label="Exchange rate" inputMode="decimal" className="w-32 tabular" value={form.exchange_rate} onChange={(e) => set("exchange_rate", e.target.value.replace(/[^0-9.]/g, ""))} placeholder={`${trip.base_currency} per ${form.currency}`} invalid={!!errors.exchange_rate} />
                )}
              </div>
            </div>
          )}

          <Field label="Category">
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Category">
              {CATEGORIES.map((c) => (
                <button
                  key={c.value}
                  type="button"
                  role="radio"
                  aria-checked={form.category === c.value}
                  onClick={() => set("category", c.value)}
                  className={clsx("inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition", form.category === c.value ? "border-navy-800 bg-navy-800 text-white" : "border-line bg-white text-navy-800 hover:border-line-strong")}
                >
                  <c.icon className="h-3.5 w-3.5" /> {c.label}
                </button>
              ))}
            </div>
          </Field>

          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Status" className="sm:col-span-3">
              <SegmentedControl<ExpenseStatus>
                value={form.status}
                onChange={(v) => set("status", v)}
                options={[
                  { value: "PLANNED", label: "Planned" },
                  { value: "PENDING", label: "Pending payment" },
                  { value: "PAID", label: "Paid" },
                ]}
              />
            </Field>
            <Field label="Main payer" htmlFor="exp-payer" error={errors.payer} hint="Who pays (or will pay) the vendor.">
              <Select id="exp-payer" value={form.payer} onChange={(e) => set("payer", e.target.value)} invalid={!!errors.payer}>
                <option value="">{form.status === "PLANNED" ? "Not decided yet" : "Choose…"}</option>
                {trip.members.map((m) => (
                  <option key={m.user.id} value={m.user.id}>
                    {m.user.name}
                    {m.user.id === user?.id ? " (you)" : ""}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Date" htmlFor="exp-date">
              <Input id="exp-date" type="date" value={form.expense_date} onChange={(e) => set("expense_date", e.target.value)} />
            </Field>
            {/* A deadline only matters until it's paid. */}
            {form.status !== "PAID" && (
              <Field label="Payment deadline" htmlFor="exp-deadline" hint="Becomes overdue after this date.">
                <Input id="exp-deadline" type="date" value={form.payment_deadline} onChange={(e) => set("payment_deadline", e.target.value)} />
              </Field>
            )}
          </div>

          <div className="rounded-2xl border border-line p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <div className="text-sm font-semibold text-navy-900">Split between</div>
              <SegmentedControl<SplitMethod>
                value={form.split_method}
                onChange={(v) => set("split_method", v)}
                options={[
                  { value: "EQUAL", label: "Equally" },
                  { value: "FIXED", label: "Fixed" },
                  { value: "PERCENTAGE", label: "Percent" },
                ]}
              />
            </div>
            <ul className="flex flex-col gap-2">
              {trip.members.map((m) => {
                const p = parts[m.user.id];
                return (
                  <li key={m.user.id} className="flex items-center gap-3">
                    <Checkbox
                      label={
                        <span className="flex items-center gap-2">
                          <Avatar id={m.user.id} name={m.user.name} src={m.user.avatar} size={24} />
                          {m.user.name}
                        </span>
                      }
                      checked={p.included}
                      onChange={(e) => setParts((all) => ({ ...all, [m.user.id]: { ...all[m.user.id], included: e.target.checked } }))}
                      className="flex-1"
                    />
                    {p.included && form.split_method === "EQUAL" && <span className="text-sm tabular text-muted">{included.length ? <Money amount={amountNum / included.length} currency={form.currency} /> : "—"}</span>}
                    {p.included && form.split_method === "FIXED" && (
                      <Input aria-label={`Amount for ${m.user.name}`} inputMode="decimal" className="w-32 tabular" value={p.amount} onChange={(e) => setParts((all) => ({ ...all, [m.user.id]: { ...all[m.user.id], amount: e.target.value.replace(/[^0-9.]/g, "") } }))} placeholder="0.00" />
                    )}
                    {p.included && form.split_method === "PERCENTAGE" && (
                      <div className="flex items-center gap-1">
                        <Input aria-label={`Percentage for ${m.user.name}`} inputMode="decimal" className="w-24 tabular" value={p.percentage} onChange={(e) => setParts((all) => ({ ...all, [m.user.id]: { ...all[m.user.id], percentage: e.target.value.replace(/[^0-9.]/g, "") } }))} placeholder="0" />
                        <span className="text-sm text-muted">%</span>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
            {form.split_method !== "EQUAL" && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3 text-sm">
                <span className={clsx("tabular", (form.split_method === "FIXED" ? Math.abs(fixedTotal - amountNum) < 0.001 : Math.abs(pctTotal - 100) < 0.0001) ? "text-success" : "text-warning")}>
                  {form.split_method === "FIXED"
                    ? `${money(fixedTotal, form.currency)} of ${money(amountNum, form.currency)} assigned · ${money(round2(amountNum - fixedTotal), form.currency)} remaining`
                    : `${pctTotal}% of 100% assigned · ${round2(100 - pctTotal)}% remaining`}
                </span>
                <Button variant="ghost" size="sm" onClick={splitEvenly}>
                  Fill evenly
                </Button>
              </div>
            )}
            {errors.splits && <p className="mt-2 text-xs text-danger">{errors.splits}</p>}
          </div>

          <details className="group rounded-2xl border border-line p-4" open={!!(expense && (expense.booking_url || expense.notes || expense.location || expense.booking_reference))}>
            <summary className="cursor-pointer text-sm font-semibold text-navy-900">More details — booking, place, notes, receipt</summary>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <Field label="Payment method" htmlFor="exp-method">
                <Select id="exp-method" value={form.payment_method} onChange={(e) => set("payment_method", e.target.value as PaymentMethod)}>
                  {PAYMENT_METHODS.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Place" htmlFor="exp-location" hint="Saved places from this trip.">
                <Select id="exp-location" value={form.location} onChange={(e) => set("location", e.target.value)}>
                  <option value="">None</option>
                  {(locations.data ?? []).map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Booking link" htmlFor="exp-url" error={errors.booking_url}>
                <Input id="exp-url" type="url" value={form.booking_url} onChange={(e) => set("booking_url", e.target.value)} placeholder="https://" invalid={!!errors.booking_url} />
              </Field>
              <Field label="Booking reference" htmlFor="exp-ref">
                <Input id="exp-ref" value={form.booking_reference} onChange={(e) => set("booking_reference", e.target.value)} />
              </Field>
              <Field label="Notes" htmlFor="exp-notes" className="sm:col-span-2">
                <Textarea id="exp-notes" value={form.notes} onChange={(e) => set("notes", e.target.value)} maxLength={2000} />
              </Field>
              <Field label="Receipt" htmlFor="exp-receipt" error={errors.receipt} hint="JPG, PNG, WebP, GIF or PDF up to 10 MB." className="sm:col-span-2">
                <div className="flex flex-wrap items-center gap-3">
                  <label htmlFor="exp-receipt" className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-dashed border-line-strong bg-navy-50 px-3.5 py-2.5 text-sm text-muted hover:border-navy-300">
                    <Paperclip className="h-4 w-4" /> {receipt ? receipt.name : expense?.has_receipt && !removeReceipt ? "Replace receipt" : "Attach receipt"}
                  </label>
                  <input id="exp-receipt" type="file" accept="image/png,image/jpeg,image/webp,image/gif,application/pdf" className="hidden" onChange={(e) => setReceipt(e.target.files?.[0] ?? null)} />
                  {expense?.has_receipt && !receipt && <Checkbox label="Remove current receipt" checked={removeReceipt} onChange={(e) => setRemoveReceipt(e.target.checked)} />}
                </div>
              </Field>
            </div>
          </details>
          {form.status === "PLANNED" && <Notice tone="info">Planned expenses are estimates: they count toward expected spending but don&apos;t create debts until paid.</Notice>}
        </form>
      )}
    </Modal>
  );
}
