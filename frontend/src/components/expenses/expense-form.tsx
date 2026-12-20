"use client";

import { clsx } from "clsx";
import { Check, ChevronDown, Paperclip, Sparkles, Wand2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Avatar, Badge } from "@/components/ui/data";
import { Modal } from "@/components/ui/dialog";
import { Checkbox, Field, FormError, Input, SegmentedControl, Select, Textarea } from "@/components/ui/form";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { COMMON_CURRENCIES } from "@/lib/currencies";
import { CATEGORIES, PAYMENT_METHODS } from "@/lib/expenses";
import { formatDate, money, todayISO } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import { useDisplayMode } from "@/lib/rates";
import type { Conversion, Expense, ExpenseCategory, ExpenseStatus, ParsedExpense, PaymentMethod, SavedLocation, SplitMethod, Trip } from "@/lib/types";
import { Money } from "@/components/money";
import { revealInStrip } from "@/lib/reveal";
import { rovingKeyDown } from "@/lib/roving";
import { cleanAmount } from "@/lib/amount-input";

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
  const [quickOpen, setQuickOpen] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [quickText, setQuickText] = useState("");
  const [parseNotes, setParseNotes] = useState<string[] | null>(null);
  const [parsing, setParsing] = useState(false);
  const [rate, setRate] = useState<Conversion | null>(null);
  const { home } = useDisplayMode();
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

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (validate()) void save();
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
    } finally {
      setBusy(false);
    }
  }

  const payerName = trip.members.find((m) => String(m.user.id) === form.payer)?.user.name;
  const everyone = included.length === trip.members.length;
  const shareOf = (id: number) => {
    const p = parts[id];
    if (form.split_method === "EQUAL") return included.length ? amountNum / included.length : 0;
    if (form.split_method === "FIXED") return Number(p.amount) || 0;
    return (amountNum * (Number(p.percentage) || 0)) / 100;
  };
  const splitBalanced = form.split_method === "EQUAL" || (form.split_method === "FIXED" ? Math.abs(fixedTotal - amountNum) < 0.001 : Math.abs(pctTotal - 100) < 0.0001);
  const setIncluded = (id: number, on: boolean) => setParts((all) => ({ ...all, [id]: { ...all[id], included: on } }));
  const setAll = (on: boolean) =>
    setParts((all) => Object.fromEntries(Object.entries(all).map(([id, p]) => [id, { ...p, included: on || Number(id) === user?.id }])));
  const rateNote = form.manual_rate
    ? "your manual rate"
    : expense && expense.currency === form.currency && expense.rate_source !== "MANUAL"
      ? `the rate recorded on ${formatDate(expense.created_at)}`
      : rate
        ? rate.is_sample
          ? "a sample rate (development data)"
          : rate.source === "MANUAL"
            ? "your saved rate"
            : "today's rate"
        : null;
  const chip = (on: boolean) =>
    clsx(
      "inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy-400",
      on ? "border-navy-800 bg-navy-800 text-white" : "border-line bg-white text-navy-800 hover:border-line-strong",
    );

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title={expense ? "Edit expense" : "Add expense"}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" form="expense-form" loading={busy}>
            {expense ? "Save changes" : "Add expense"}
          </Button>
        </>
      }
    >
      <form id="expense-form" onSubmit={submit} className="flex flex-col gap-6" noValidate>
        <FormError message={error} />

        {/* 1. What and how much: the amount leads, with its value in the trip and home currency as you type. */}
        <section className="rounded-2xl bg-navy-50 p-4 sm:p-5" aria-label="Amount and description">
          <div className="grid grid-cols-[1fr_6.5rem] gap-3 sm:grid-cols-[1fr_8rem]">
            <Field label="Amount" htmlFor="exp-amount" error={errors.amount} required>
              <Input
                id="exp-amount"
                inputMode="decimal"
                value={form.amount}
                onChange={(e) => set("amount", cleanAmount(e.target.value))}
                className="h-14! bg-white text-2xl! font-semibold tabular"
                placeholder="0.00"
                invalid={!!errors.amount}
                autoFocus={!expense}
              />
            </Field>
            <Field label="Currency" htmlFor="exp-currency" error={errors.currency}>
              <Select id="exp-currency" value={form.currency} onChange={(e) => set("currency", e.target.value)} className="h-14! bg-white text-base! font-semibold">
                {COMMON_CURRENCIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <div className="mt-2 min-h-5 text-[13px] text-slate-600" aria-live="polite" data-testid="amount-conversion">
            {amountNum > 0 && needsRate && (
              <>
                {effectiveRate > 0 ? (
                  <>
                    ≈ <Money amount={baseEstimate} currency={trip.base_currency} convert={trip.base_currency !== home} /> for the trip{rateNote && <span className="text-muted"> · {rateNote}</span>}
                  </>
                ) : (
                  <span className="text-warning">No rate available for {form.currency}: enter one below.</span>
                )}
              </>
            )}
            {amountNum > 0 && !needsRate && form.currency !== home && (
              <>
                <Money amount={amountNum} currency={form.currency} /> <span className="text-muted">at today&apos;s rate, for your reference</span>
              </>
            )}
          </div>
          {needsRate && (
            <div className="mt-2 flex flex-wrap items-center gap-3 text-sm">
              <Checkbox label="Use the rate I actually got" checked={form.manual_rate} onChange={(e) => set("manual_rate", e.target.checked)} />
              {form.manual_rate && (
                <Input aria-label="Exchange rate" inputMode="decimal" className="w-36 bg-white tabular" value={form.exchange_rate} onChange={(e) => set("exchange_rate", cleanAmount(e.target.value, 10, 10))} placeholder={`${trip.base_currency} per ${form.currency}`} invalid={!!errors.exchange_rate} />
              )}
            </div>
          )}
          <Field label="What was it for?" htmlFor="exp-desc" error={errors.description} required className="mt-4">
            <Input id="exp-desc" value={form.description} onChange={(e) => set("description", e.target.value)} placeholder="Hotpot dinner" invalid={!!errors.description} className="bg-white" />
          </Field>
          {!expense && (
            <div className="mt-3">
              {!quickOpen ? (
                <button type="button" onClick={() => setQuickOpen(true)} className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-navy-700 hover:underline">
                  <Wand2 className="h-3.5 w-3.5" /> Or type it in one line
                </button>
              ) : (
                <div className="rounded-xl border border-dashed border-line-strong bg-white p-3">
                  <div className="mb-2 flex items-center gap-2 text-[13px] font-semibold text-navy-900">
                    <Wand2 className="h-3.5 w-3.5 text-navy-500" /> Quick entry <Badge tone="beige">Rule-based · not AI</Badge>
                  </div>
                  <div className="flex gap-2">
                    <Input value={quickText} onChange={(e) => setQuickText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), runParser())} placeholder="Dinner at Raohe NT$1,200 paid by Bob split with Carol" aria-label="Describe the expense in a sentence" autoFocus />
                    <Button variant="secondary" onClick={runParser} loading={parsing} icon={<Sparkles className="h-4 w-4" />}>
                      Fill in
                    </Button>
                  </div>
                  {parseNotes && <p className="mt-2 text-xs text-muted">Filled in from your text; check the fields.{parseNotes.length > 0 && ` ${parseNotes.join(" ")}`}</p>}
                </div>
              )}
            </div>
          )}
        </section>

        {/* 2. Category: one row that scrolls on phones. */}
        <Field label="Category">
          <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 scrollbar-none sm:flex-wrap sm:overflow-visible" role="radiogroup" aria-label="Category" onKeyDown={rovingKeyDown}>
            {CATEGORIES.map((c) => (
              <button key={c.value} ref={form.category === c.value ? revealInStrip : undefined} type="button" role="radio" aria-checked={form.category === c.value} onClick={() => set("category", c.value)} className={clsx(chip(form.category === c.value), "shrink-0 whitespace-nowrap")}>
                <c.icon className="h-3.5 w-3.5" /> {c.label}
              </button>
            ))}
          </div>
        </Field>

        {/* 3. Paid or not, by whom, when. */}
        <div className="flex flex-col gap-4">
          <Field label="Status">
            <SegmentedControl<ExpenseStatus>
              aria-label="Status"
              value={form.status}
              onChange={(v) => set("status", v)}
              options={[
                { value: "PAID", label: "Paid" },
                { value: "PENDING", label: "Still to pay" },
                { value: "PLANNED", label: "Planned" },
              ]}
            />
          </Field>
          <Field label={form.status === "PAID" ? "Paid by" : "Who pays the vendor"} error={errors.payer}>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={form.status === "PAID" ? "Paid by" : "Who pays the vendor"} onKeyDown={rovingKeyDown}>
              {trip.members.map((m) => {
                const on = form.payer === String(m.user.id);
                return (
                  <button key={m.user.id} type="button" role="radio" aria-checked={on} onClick={() => set("payer", String(m.user.id))} className={clsx(chip(on), "pl-1.5")}>
                    <Avatar id={m.user.id} name={m.user.name} src={m.user.avatar} size={22} />
                    {m.user.id === user?.id ? "You" : m.user.name}
                  </button>
                );
              })}
              {form.status === "PLANNED" && (
                <button type="button" role="radio" aria-checked={!form.payer} onClick={() => set("payer", "")} className={chip(!form.payer)}>
                  Not decided
                </button>
              )}
            </div>
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Date" htmlFor="exp-date">
              <Input id="exp-date" type="date" value={form.expense_date} onChange={(e) => set("expense_date", e.target.value)} />
            </Field>
            {form.status !== "PAID" && (
              <Field label="Pay by" htmlFor="exp-deadline" optional hint="Becomes overdue after this date.">
                <Input id="exp-deadline" type="date" value={form.payment_deadline} onChange={(e) => set("payment_deadline", e.target.value)} />
              </Field>
            )}
          </div>
        </div>

        {/* 4. Split. */}
        <section className="rounded-2xl border border-line p-4" aria-labelledby="split-heading">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 id="split-heading" className="text-sm font-semibold text-navy-900">
                Split between
              </h3>
              <button type="button" onClick={() => setAll(!everyone)} className="text-[13px] font-semibold text-navy-700 hover:underline">
                {everyone ? "Only me" : "Everyone"}
              </button>
            </div>
            <SegmentedControl<SplitMethod>
              aria-label="How to split"
              size="sm"
              value={form.split_method}
              onChange={(v) => set("split_method", v)}
              options={[
                { value: "EQUAL", label: "Equally" },
                { value: "FIXED", label: "Fixed" },
                { value: "PERCENTAGE", label: "Percent" },
              ]}
            />
          </div>
          <ul className="flex flex-col divide-y divide-line">
            {trip.members.map((m) => {
              const p = parts[m.user.id];
              return (
                <li key={m.user.id} className={clsx("flex min-h-12 items-center gap-3 py-1.5", !p.included && "opacity-60")}>
                  <Checkbox
                    label={
                      <span className="flex items-center gap-2">
                        <Avatar id={m.user.id} name={m.user.name} src={m.user.avatar} size={26} />
                        {m.user.name}
                        {m.user.id === user?.id && <span className="text-xs text-muted">(you)</span>}
                      </span>
                    }
                    checked={p.included}
                    onChange={(e) => setIncluded(m.user.id, e.target.checked)}
                    className="min-w-0 flex-1"
                  />
                  {p.included && form.split_method === "EQUAL" && amountNum > 0 && (
                    <span className="text-sm tabular text-slate-700">
                      <Money amount={shareOf(m.user.id)} currency={form.currency} />
                    </span>
                  )}
                  {p.included && form.split_method === "FIXED" && (
                    <Input aria-label={`Amount for ${m.user.name}`} inputMode="decimal" className="w-28 tabular" value={p.amount} onChange={(e) => setParts((all) => ({ ...all, [m.user.id]: { ...all[m.user.id], amount: cleanAmount(e.target.value) } }))} placeholder="0.00" />
                  )}
                  {p.included && form.split_method === "PERCENTAGE" && (
                    <div className="flex items-center gap-1">
                      <Input aria-label={`Percentage for ${m.user.name}`} inputMode="decimal" className="w-20 tabular" value={p.percentage} onChange={(e) => setParts((all) => ({ ...all, [m.user.id]: { ...all[m.user.id], percentage: cleanAmount(e.target.value, 3, 3) } }))} placeholder="0" />
                      <span className="text-sm text-muted">%</span>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          {form.split_method !== "EQUAL" && (
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3 text-sm">
              <span className={clsx("tabular", splitBalanced ? "text-success" : "text-warning")}>
                {form.split_method === "FIXED"
                  ? `${money(fixedTotal, form.currency)} of ${money(amountNum, form.currency)} · ${money(round2(amountNum - fixedTotal), form.currency)} left`
                  : `${pctTotal}% of 100% · ${round2(100 - pctTotal)}% left`}
              </span>
              <Button variant="ghost" size="sm" onClick={splitEvenly}>
                Fill evenly
              </Button>
            </div>
          )}
          {errors.splits && <p className="mt-2 text-xs text-danger">{errors.splits}</p>}
        </section>

        {/* 5. Optional details. */}
        <details className="group rounded-2xl border border-line" open={!!(expense && (expense.booking_url || expense.notes || expense.location || expense.booking_reference))}>
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 p-4 text-sm font-semibold text-navy-900 [&::-webkit-details-marker]:hidden">
            <span>
              More details <span className="font-normal text-muted">· receipt, place, booking, notes</span>
            </span>
            <ChevronDown className="h-4 w-4 text-muted transition group-open:rotate-180" />
          </summary>
          <div className="grid gap-4 px-4 pb-4 sm:grid-cols-2">
            <Field label="Receipt" htmlFor="exp-receipt" error={errors.receipt} hint="JPG, PNG, WebP, GIF or PDF up to 10 MB." className="sm:col-span-2">
              <div className="flex flex-wrap items-center gap-3">
                <label htmlFor="exp-receipt" className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-dashed border-line-strong bg-navy-50 px-3.5 py-2.5 text-sm text-muted hover:border-navy-300">
                  <Paperclip className="h-4 w-4" /> {receipt ? receipt.name : expense?.has_receipt && !removeReceipt ? "Replace receipt" : "Attach receipt"}
                </label>
                <input id="exp-receipt" type="file" accept="image/png,image/jpeg,image/webp,image/gif,application/pdf" className="sr-only" onChange={(e) => setReceipt(e.target.files?.[0] ?? null)} />
                {expense?.has_receipt && !receipt && <Checkbox label="Remove current receipt" checked={removeReceipt} onChange={(e) => setRemoveReceipt(e.target.checked)} />}
              </div>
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
            <Field label="Payment method" htmlFor="exp-method">
              <Select id="exp-method" value={form.payment_method} onChange={(e) => set("payment_method", e.target.value as PaymentMethod)}>
                {PAYMENT_METHODS.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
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
          </div>
        </details>

        {/* 6. What will be saved, in one sentence, right above the button. */}
        {amountNum > 0 && (
          <div className="flex items-start gap-3 rounded-2xl border border-navy-200 bg-white p-4 text-sm" data-testid="expense-summary" aria-live="polite">
            <span className={clsx("mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full", splitBalanced && included.length ? "bg-success-soft text-success" : "bg-warning-soft text-warning")}>
              <Check className="h-3.5 w-3.5" />
            </span>
            <p className="leading-6 text-slate-700">
              <span className="font-semibold text-navy-900">{form.status === "PLANNED" ? "Planned" : form.status === "PENDING" ? `${payerName ?? "Someone"} will pay` : `${payerName ?? "Someone"} paid`}</span>{" "}
              <span className="font-semibold text-navy-900">
                <Money amount={amountNum} currency={form.currency} convert={false} />
              </span>
              {form.description.trim() && <> for {form.description.trim()}</>}
              {", "}
              {included.length === 0
                ? "split with nobody yet"
                : included.length === 1
                  ? `all on ${included[0].user.id === user?.id ? "you" : included[0].user.name}`
                  : form.split_method === "EQUAL"
                    ? <>split {included.length} ways, <Money amount={amountNum / included.length} currency={form.currency} convert={false} /> each</>
                    : `split by ${form.split_method === "FIXED" ? "fixed amounts" : "percentage"}${splitBalanced ? "" : " (doesn't add up yet)"}`}
              .{" "}
              {form.status === "PLANNED" && <span className="text-muted">Counts toward expected spending; no one owes anything until it&apos;s paid.</span>}
              {form.status === "PENDING" && <span className="text-muted">Shown as still to pay{form.payment_deadline ? ` by ${formatDate(form.payment_deadline)}` : ""}; shares are settled once it&apos;s paid.</span>}
            </p>
          </div>
        )}
      </form>
    </Modal>
  );
}
