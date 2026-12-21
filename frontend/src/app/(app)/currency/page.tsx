"use client";

import { Info, Trash2 } from "lucide-react";
import { useState } from "react";
import { CurrencyConverter } from "@/components/currency-converter";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader, PageHeader } from "@/components/ui/card";
import { EmptyState, ErrorState, LoadingState, Notice } from "@/components/ui/feedback";
import { Field, Input, Select } from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import { COMMON_CURRENCIES } from "@/lib/currencies";
import { formatDateTime } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import type { RateOverride } from "@/lib/types";
import { cleanAmount } from "@/lib/amount-input";

export default function CurrencyPage() {
  const overrides = useApi<RateOverride[]>("/currencies/overrides");
  const toast = useToast();
  const [form, setForm] = useState({ base: "SGD", quote: "TWD", rate: "" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function addOverride(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (form.base === form.quote) return setError("Choose two different currencies.");
    if (!form.rate || Number(form.rate) <= 0) return setError("Enter a rate greater than zero.");
    setBusy(true);
    try {
      await api("/currencies/overrides", { body: form });
      setForm((f) => ({ ...f, rate: "" }));
      await overrides.reload();
      toast("Manual rate saved");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not save rate");
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: number) {
    try {
      await api(`/currencies/overrides/${id}`, { method: "DELETE" });
      overrides.setData((list) => (list ?? []).filter((o) => o.id !== id));
      toast("Manual rate removed");
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "Could not remove", "error");
    }
  }

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title="Currency converter" subtitle="Quick conversions for planning. Historical expenses always keep the rate they were recorded with." />
      <Notice tone="info" icon={<Info className="h-4 w-4" />} className="mb-6">
        Daily mid-market rates,{" "}
        <a href="https://www.exchangerate-api.com" target="_blank" rel="noopener noreferrer" className="font-semibold underline">
          Rates By Exchange Rate API
        </a>
        . Banks and money changers add their own margin, so add the rate you actually got below if it differs.
      </Notice>
      <div className="grid gap-6 lg:grid-cols-[1.6fr_1fr]">
        <Card>
          <CardHeader title="Convert" />
          <CardBody>
            <CurrencyConverter key={(overrides.data ?? []).map((o) => `${o.id}:${o.rate}`).join(",")} />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Your manual rates" subtitle="Use the rate you actually got, e.g. at a money changer, instead of the daily rate." />
          <CardBody>
            <form onSubmit={addOverride} className="grid grid-cols-2 gap-3" noValidate>
              <Field label="1 unit of" htmlFor="ov-base">
                <Select id="ov-base" value={form.base} onChange={(e) => setForm((f) => ({ ...f, base: e.target.value }))}>
                  {COMMON_CURRENCIES.map((c) => (
                    <option key={c.code}>{c.code}</option>
                  ))}
                </Select>
              </Field>
              <Field label="Equals (currency)" htmlFor="ov-quote">
                <Select id="ov-quote" value={form.quote} onChange={(e) => setForm((f) => ({ ...f, quote: e.target.value }))}>
                  {COMMON_CURRENCIES.map((c) => (
                    <option key={c.code}>{c.code}</option>
                  ))}
                </Select>
              </Field>
              <Field label="Rate" htmlFor="ov-rate" className="col-span-2" error={error ?? undefined}>
                <Input id="ov-rate" inputMode="decimal" placeholder="e.g. 23.85" value={form.rate} onChange={(e) => setForm((f) => ({ ...f, rate: cleanAmount(e.target.value, 10, 10) }))} />
              </Field>
              <Button type="submit" loading={busy} className="col-span-2">
                Save manual rate
              </Button>
            </form>
            <div className="mt-6 border-t border-line pt-4">
              {overrides.loading ? (
                <LoadingState className="py-6" />
              ) : overrides.error ? (
                <ErrorState message={overrides.error.message} onRetry={overrides.reload} className="py-6" />
              ) : !overrides.data?.length ? (
                <EmptyState title="No manual rates" description="The daily rate is used until you add one." className="py-6" />
              ) : (
                <ul className="divide-y divide-line">
                  {overrides.data.map((o) => (
                    <li key={o.id} className="flex items-center justify-between gap-3 py-3">
                      <div>
                        <div className="text-sm font-semibold tabular text-navy-900">
                          1 {o.base} = {Number(o.rate).toLocaleString("en", { maximumFractionDigits: 6 })} {o.quote}
                        </div>
                        <div className="text-xs text-muted">Set {formatDateTime(o.as_of)}</div>
                      </div>
                      <Button variant="ghost" size="icon" onClick={() => remove(o.id)} aria-label={`Remove ${o.base}/${o.quote} rate`}>
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
