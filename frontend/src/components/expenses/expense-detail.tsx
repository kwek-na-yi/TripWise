"use client";

import { CalendarClock, Download, ExternalLink, FileText, MapPin, Pencil, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Avatar, Badge } from "@/components/ui/data";
import { ConfirmDialog, Modal } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/toast";
import { api, apiBlob, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { CATEGORY_MAP, PAYMENT_METHODS, STATUS_META, deadlineNote } from "@/lib/expenses";
import { formatDate, formatDateTime, todayISO } from "@/lib/format";
import type { Expense, ExpenseStatus, Trip } from "@/lib/types";
import { Money, expenseRate } from "@/components/money";

function ReceiptPreview({ trip, expense }: { trip: Trip; expense: Expense }) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const isPdf = expense.receipt_name?.toLowerCase().endsWith(".pdf");

  useEffect(() => {
    let objectUrl: string | null = null;
    apiBlob(`/trips/${trip.id}/expenses/${expense.id}/receipt`)
      .then((blob) => {
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch((e) => setError(e instanceof ApiError ? e.message : "Could not load receipt"));
    return () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [trip.id, expense.id]);

  async function download() {
    const blob = await apiBlob(`/trips/${trip.id}/expenses/${expense.id}/receipt?download=1`);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = expense.receipt_name ?? `receipt-${expense.id}`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  return (
    <div className="rounded-2xl border border-line p-3">
      <div className="mb-2 flex items-center justify-between">
        <span className="flex items-center gap-2 text-sm font-medium text-navy-900">
          <FileText className="h-4 w-4" /> Receipt
        </span>
        <Button variant="ghost" size="sm" icon={<Download className="h-4 w-4" />} onClick={download}>
          Download
        </Button>
      </div>
      {error ? (
        <p className="text-sm text-danger">{error}</p>
      ) : !url ? (
        <div className="h-32 animate-pulse rounded-xl bg-navy-100" />
      ) : isPdf ? (
        <iframe src={url} title="Receipt PDF" className="h-72 w-full rounded-xl border border-line" />
      ) : (
        // eslint-disable-next-line @next/next/no-img-element -- object URL from an authenticated download
        <img src={url} alt="Receipt" className="max-h-80 w-full rounded-xl object-contain bg-navy-50" />
      )}
    </div>
  );
}

export function ExpenseDetailModal({ trip, expense, onClose, onEdit, onChanged, onDeleted }: { trip: Trip; expense: Expense; onClose: () => void; onEdit: () => void; onChanged: (e: Expense) => void; onDeleted: (id: number) => void }) {
  const { user } = useAuth();
  const toast = useToast();
  const [busy, setBusy] = useState<ExpenseStatus | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const cat = CATEGORY_MAP[expense.category];
  const status = STATUS_META[expense.effective_status];
  const foreign = expense.currency !== trip.base_currency;
  const myShare = expense.splits.find((s) => s.user.id === user?.id);

  async function changeStatus(next: ExpenseStatus) {
    setBusy(next);
    try {
      const updated = await api<Expense>(`/trips/${trip.id}/expenses/${expense.id}/status`, { body: { status: next } });
      onChanged(updated);
      toast(`Marked as ${STATUS_META[next].label.toLowerCase()}`);
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "Could not update status", "error");
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <Modal
        open
        onClose={onClose}
        size="lg"
        title={expense.description}
        description={`${cat.label} · ${formatDate(expense.expense_date)}`}
        footer={
          expense.can_edit ? (
            <>
              <Button variant="ghost" icon={<Trash2 className="h-4 w-4" />} onClick={() => setConfirmDelete(true)} className="mr-auto text-danger hover:bg-danger-soft">
                Delete
              </Button>
              {expense.status !== "PLANNED" && (
                <Button variant="secondary" loading={busy === "PLANNED"} onClick={() => changeStatus("PLANNED")}>
                  Back to planned
                </Button>
              )}
              {expense.status === "PLANNED" && (
                <Button variant="secondary" loading={busy === "PENDING"} onClick={() => changeStatus("PENDING")} disabled={!expense.payer}>
                  Confirm booking
                </Button>
              )}
              {expense.status !== "PAID" && (
                <Button loading={busy === "PAID"} onClick={() => changeStatus("PAID")} disabled={!expense.payer} title={!expense.payer ? "Set a main payer first" : undefined}>
                  Mark paid
                </Button>
              )}
              <Button variant="secondary" icon={<Pencil className="h-4 w-4" />} onClick={onEdit}>
                Edit
              </Button>
            </>
          ) : (
            <p className="mr-auto text-xs text-muted">Only the creator, main payer or a trip admin can change this expense.</p>
          )
        }
      >
        <div className="flex flex-col gap-5">
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-navy-50 p-5">
            <div className="flex items-center gap-3">
              <span className="flex h-11 w-11 items-center justify-center rounded-xl text-white" style={{ background: cat.color }}>
                <cat.icon className="h-5 w-5" />
              </span>
              <Badge tone={status.tone} dot>
                {status.label}
              </Badge>
            </div>
            <div className="text-right">
              <div className="text-3xl font-semibold tabular text-navy-900"><Money amount={expense.amount} currency={expense.currency} rate={expenseRate(expense, trip.base_currency)} /></div>
              {foreign && (
                <div className="text-xs text-muted tabular">
                  <Money amount={expense.base_amount} currency={trip.base_currency} convert={false} /> · rate {Number(expense.exchange_rate).toFixed(4)} ({expense.rate_source === "SAMPLE" ? "sample" : expense.rate_source.toLowerCase()}, recorded {formatDate(expense.rate_as_of ?? expense.created_at)})
                </div>
              )}
            </div>
          </div>

          <div className="grid gap-4 text-sm sm:grid-cols-3">
            <div>
              <div className="text-muted">Main payer</div>
              <div className="mt-0.5 flex items-center gap-2 font-medium text-navy-900">
                {expense.payer ? (
                  <>
                    <Avatar id={expense.payer.id} name={expense.payer.name} src={expense.payer.avatar} size={22} /> {expense.payer.name}
                  </>
                ) : (
                  "Not decided"
                )}
              </div>
            </div>
            <div>
              <div className="text-muted">Added by</div>
              <div className="mt-0.5 font-medium text-navy-900">{expense.created_by?.name ?? "—"}</div>
            </div>
            <div>
              <div className="text-muted">Your share</div>
              <div className="mt-0.5 font-semibold tabular text-navy-900">{myShare ? <Money amount={myShare.share_amount} currency={expense.currency} rate={expenseRate(expense, trip.base_currency)} /> : "Not included"}</div>
            </div>
            {expense.payment_deadline && expense.status !== "PAID" && (
              <div className="flex items-center gap-2 sm:col-span-3">
                <CalendarClock className={`h-4 w-4 ${deadlineNote(expense.payment_deadline, todayISO()).overdue ? "text-danger" : "text-warning"}`} />
                <span>
                  Pay vendor by <strong>{formatDate(expense.payment_deadline)}</strong>
                  <span className={deadlineNote(expense.payment_deadline, todayISO()).overdue ? "font-medium text-danger" : "text-muted"}> · {deadlineNote(expense.payment_deadline, todayISO()).text}</span>
                </span>
              </div>
            )}
          </div>

          <div>
            <div className="mb-2 text-sm font-semibold text-navy-900">
              Split · {expense.split_method === "EQUAL" ? "equally" : expense.split_method === "FIXED" ? "fixed amounts" : "percentages"}
            </div>
            <ul className="divide-y divide-line rounded-2xl border border-line">
              {expense.splits.map((s) => (
                <li key={s.user.id} className="flex items-center justify-between px-4 py-2.5 text-sm">
                  <span className="flex items-center gap-2">
                    <Avatar id={s.user.id} name={s.user.name} src={s.user.avatar} size={24} />
                    {s.user.name}
                    {s.user.id === expense.payer?.id && <Badge tone="navy">Payer</Badge>}
                  </span>
                  <span className="text-right tabular">
                    {s.percentage && <span className="mr-2 text-muted">{Number(s.percentage)}%</span>}
                    <span className="font-medium text-navy-900"><Money amount={s.share_amount} currency={expense.currency} rate={expenseRate(expense, trip.base_currency)} /></span>
                    {foreign && <span className="ml-2 text-xs text-muted"><Money amount={s.base_share_amount} currency={trip.base_currency} convert={false} /></span>}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          {(expense.location || expense.booking_url || expense.booking_reference || expense.payment_method || expense.notes) && (
            <div className="grid gap-3 text-sm sm:grid-cols-2">
              {expense.location && (
                <div className="flex items-center gap-2">
                  <MapPin className="h-4 w-4 text-muted" /> {expense.location.name}
                </div>
              )}
              {expense.payment_method && <div>Paid with {PAYMENT_METHODS.find((m) => m.value === expense.payment_method)?.label}</div>}
              {expense.booking_reference && <div>Booking ref: <span className="font-mono">{expense.booking_reference}</span></div>}
              {expense.booking_url && (
                <a href={expense.booking_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-navy-600 hover:underline">
                  Booking link <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
              {expense.notes && <p className="text-muted sm:col-span-2 whitespace-pre-line">{expense.notes}</p>}
            </div>
          )}

          {expense.has_receipt && <ReceiptPreview trip={trip} expense={expense} />}

          <div className="text-xs text-muted">
            Created {formatDateTime(expense.created_at)}
            {expense.modified_by && expense.updated_at !== expense.created_at && ` · last edited by ${expense.modified_by.name} ${formatDateTime(expense.updated_at)}`}
            {expense.paid_at && ` · vendor paid ${formatDateTime(expense.paid_at)}`}
          </div>
        </div>
      </Modal>
      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title="Delete this expense?"
        message="Balances will be recalculated for everyone involved. This can't be undone."
        confirmLabel="Delete expense"
        onConfirm={async () => {
          await api(`/trips/${trip.id}/expenses/${expense.id}`, { method: "DELETE" });
          toast("Expense deleted");
          onDeleted(expense.id);
        }}
      />
    </>
  );
}
