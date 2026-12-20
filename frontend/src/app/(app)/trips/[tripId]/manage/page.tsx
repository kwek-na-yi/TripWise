"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Copy, KeyRound, LogOut, Mail, Pencil, Trash2, UserMinus } from "lucide-react";
import { TripFormModal } from "@/components/trips/trip-form";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader, PageHeader } from "@/components/ui/card";
import { Avatar, Badge } from "@/components/ui/data";
import { ConfirmDialog } from "@/components/ui/dialog";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/feedback";
import { Field, Input, Select } from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatDate, formatDateRange, formatDateTime } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import { useTrip } from "@/lib/trip-context";
import type { Invitation, Membership, Role } from "@/lib/types";
import { Money } from "@/components/money";

const ROLE_LABEL: Record<Role, string> = { ADMIN: "Admin", CO_ADMIN: "Co-admin", MEMBER: "Member" };

function useCountdown(expiresAt: string | undefined) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!expiresAt) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [expiresAt]);
  if (!expiresAt) return null;
  const secs = Math.max(0, Math.floor((new Date(expiresAt).getTime() - now) / 1000));
  return { secs, label: `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}` };
}

function InviteCodeCard({ tripId }: { tripId: number }) {
  const toast = useToast();
  const active = useApi<{ active: Invitation | null }>(`/trips/${tripId}/invitations/code`);
  const [busy, setBusy] = useState(false);
  const code = active.data?.active;
  const countdown = useCountdown(code?.expires_at);
  const expired = countdown?.secs === 0;

  async function generate() {
    setBusy(true);
    try {
      const inv = await api<Invitation>(`/trips/${tripId}/invitations/code`, { method: "POST" });
      active.setData({ active: inv });
      toast("New invitation code generated");
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "Could not generate code", "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader title="Invitation code" subtitle="Share this code with friends. It works for 30 minutes and any signed-in user can join with it." />
      <CardBody>
        {active.loading ? (
          <LoadingState className="py-6" />
        ) : code && !expired ? (
          <div className="flex flex-col items-center gap-3 rounded-2xl bg-navy-900 p-6 text-white">
            <div className="font-mono text-3xl font-semibold tracking-[0.35em]" data-testid="invite-code">
              {code.code}
            </div>
            <div className="text-sm text-navy-200">
              Expires in <span className="tabular font-semibold text-peach-300">{countdown?.label}</span> · used {code.use_count}×
            </div>
            <div className="flex gap-2">
              <Button
                variant="accent"
                size="sm"
                icon={<Copy className="h-4 w-4" />}
                onClick={() => {
                  void navigator.clipboard?.writeText(code.code ?? "");
                  toast("Code copied");
                }}
              >
                Copy
              </Button>
              <Button variant="secondary" size="sm" onClick={generate} loading={busy}>
                New code
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-3 py-4 text-center">
            <p className="text-sm text-muted">{expired ? "The last code expired." : "No active code."}</p>
            <Button icon={<KeyRound className="h-4 w-4" />} onClick={generate} loading={busy}>
              Generate code
            </Button>
          </div>
        )}
      </CardBody>
    </Card>
  );
}

function EmailInvites({ tripId }: { tripId: number }) {
  const toast = useToast();
  const invites = useApi<Invitation[]>(`/trips/${tripId}/invitations`);
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!/^\S+@\S+\.\S+$/.test(email)) return setError("Enter a valid email address.");
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ email_sent?: boolean }>(`/trips/${tripId}/invitations`, { body: { email } });
      setEmail("");
      if (res.email_sent === false) toast("Invitation created, but the email couldn't be sent. Share the invite code instead.", "error");
      else toast("Invitation sent");
      await invites.reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not send invitation");
    } finally {
      setBusy(false);
    }
  }

  async function revoke(id: number) {
    try {
      await api(`/trips/${tripId}/invitations/${id}`, { method: "DELETE" });
      await invites.reload();
      toast("Invitation revoked");
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "Could not revoke", "error");
    }
  }

  const emailInvites = (invites.data ?? []).filter((i) => i.kind === "EMAIL");

  return (
    <Card>
      <CardHeader title="Invite by email" subtitle="They'll get a link (and a notification if they already have an account). Valid for 7 days." />
      <CardBody>
        <form onSubmit={send} className="flex flex-col gap-2 sm:flex-row sm:items-start" noValidate>
          <Field error={error ?? undefined} className="flex-1">
            <Input type="email" placeholder="friend@example.com" value={email} onChange={(e) => setEmail(e.target.value)} aria-label="Email to invite" invalid={!!error} />
          </Field>
          <Button type="submit" icon={<Mail className="h-4 w-4" />} loading={busy}>
            Send invite
          </Button>
        </form>
        <div className="mt-5">
          {invites.loading ? (
            <LoadingState className="py-4" />
          ) : invites.error ? (
            <ErrorState message={invites.error.message} onRetry={invites.reload} className="py-4" />
          ) : emailInvites.length === 0 ? (
            <p className="text-sm text-muted">No email invitations yet.</p>
          ) : (
            <ul className="divide-y divide-line">
              {emailInvites.map((inv) => {
                const state = inv.status === "PENDING" && inv.is_expired ? "EXPIRED" : inv.status;
                const tone = state === "ACCEPTED" ? "success" : state === "PENDING" ? "navy" : "neutral";
                return (
                  <li key={inv.id} className="flex items-center justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium text-navy-900">{inv.email}</div>
                      <div className="text-xs text-muted">Sent {formatDateTime(inv.created_at)}</div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge tone={tone}>{state.charAt(0) + state.slice(1).toLowerCase()}</Badge>
                      {state === "PENDING" && (
                        <Button variant="ghost" size="sm" onClick={() => revoke(inv.id)}>
                          Revoke
                        </Button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </CardBody>
    </Card>
  );
}

export default function ManageTripPage() {
  const { trip, setTrip, reload, isManager, isAdmin } = useTrip();
  const { user } = useAuth();
  const router = useRouter();
  const toast = useToast();
  // "?edit=1" (from the trip's setup checklist) opens the trip form straight away for admins.
  const [editing, setEditing] = useState(() => isManager && typeof window !== "undefined" && new URLSearchParams(window.location.search).get("edit") === "1");
  const [removing, setRemoving] = useState<Membership | null>(null);
  const [deleting, setDeleting] = useState(false);
  const me = trip.members.find((m) => m.user.id === user?.id);

  async function changeRole(m: Membership, role: Role) {
    try {
      await api(`/trips/${trip.id}/members/${m.user.id}`, { method: "PATCH", body: { role } });
      await reload();
      toast(`${m.user.name} is now ${ROLE_LABEL[role].toLowerCase()}`);
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "Could not change role", "error");
    }
  }

  return (
    <div>
      <PageHeader title="Members & settings" subtitle="Manage who's on this trip and how they can participate." />
      <div className="grid gap-6 xl:grid-cols-2">
        <Card className="xl:col-span-2">
          <CardHeader
            title="Trip details"
            action={
              isManager && (
                <Button variant="secondary" size="sm" icon={<Pencil className="h-4 w-4" />} onClick={() => setEditing(true)}>
                  Edit
                </Button>
              )
            }
          />
          <CardBody className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <div className="text-muted">Destination</div>
              <div className="font-medium text-navy-900">{trip.destination}</div>
            </div>
            <div>
              <div className="text-muted">Dates</div>
              <div className="font-medium text-navy-900">{formatDateRange(trip.start_date, trip.end_date)}</div>
            </div>
            <div>
              <div className="text-muted">Group budget</div>
              <div className="font-medium tabular text-navy-900"><Money amount={trip.budget} currency={trip.base_currency} /></div>
            </div>
            <div>
              <div className="text-muted">Currencies</div>
              <div className="font-medium text-navy-900">
                {trip.base_currency} budget · {trip.destination_currency} local
              </div>
            </div>
            {trip.description && <p className="text-muted sm:col-span-2 lg:col-span-4">{trip.description}</p>}
          </CardBody>
        </Card>

        <Card className="xl:col-span-2">
          <CardHeader title={`Members (${trip.members.length})`} subtitle="Admins manage everything. Co-admins manage trip details, budget and invitations. Members plan, spend and chat." />
          <CardBody>
            <ul className="divide-y divide-line">
              {trip.members.map((m) => {
                const isMe = m.user.id === user?.id;
                const canRemove = !isMe && isManager && (isAdmin || m.role === "MEMBER");
                return (
                  <li key={m.id} className="flex flex-wrap items-center gap-3 py-3">
                    <Avatar id={m.user.id} name={m.user.name} src={m.user.avatar} size={40} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-semibold text-navy-900">
                        {m.user.name} {isMe && <span className="font-normal text-muted">(you)</span>}
                      </div>
                      <div className="truncate text-xs text-muted">
                        {m.user.email} · joined {formatDate(m.joined_at)}
                      </div>
                    </div>
                    {/* Phones: role and remove sit on their own row, lined up under the name. */}
                    <div className="flex min-w-0 basis-full items-center gap-2 pl-[52px] sm:w-48 sm:basis-auto sm:pl-0">
                      {isAdmin ? (
                        <Select value={m.role} onChange={(e) => changeRole(m, e.target.value as Role)} className="w-auto! min-w-0 max-w-36 flex-1 sm:w-36! sm:flex-none" aria-label={`Role for ${m.user.name}`}>
                          <option value="ADMIN">Admin</option>
                          <option value="CO_ADMIN">Co-admin</option>
                          <option value="MEMBER">Member</option>
                        </Select>
                      ) : (
                        <Badge tone={m.role === "MEMBER" ? "neutral" : "navy"}>{ROLE_LABEL[m.role]}</Badge>
                      )}
                      {canRemove && (
                        <Button variant="ghost" size="sm" onClick={() => setRemoving(m)} aria-label={`Remove ${m.user.name}`} icon={<UserMinus className="h-4 w-4" />}>
                          <span className="max-[359px]:sr-only sm:sr-only">Remove</span>
                        </Button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </CardBody>
        </Card>

        {isManager ? (
          <>
            <InviteCodeCard tripId={trip.id} />
            <EmailInvites tripId={trip.id} />
          </>
        ) : (
          <Card className="xl:col-span-2">
            <EmptyState title="Want to invite someone?" description="Ask a trip admin or co-admin to generate an invitation code or send an email invite." />
          </Card>
        )}

        <Card className="xl:col-span-2 border-danger/20">
          <CardHeader title="Danger zone" />
          <CardBody className="flex flex-wrap gap-3">
            {me && (
              <Button variant="secondary" icon={<LogOut className="h-4 w-4" />} onClick={() => setRemoving(me)}>
                Leave trip
              </Button>
            )}
            {isAdmin && (
              <Button variant="danger" icon={<Trash2 className="h-4 w-4" />} onClick={() => setDeleting(true)}>
                Delete trip
              </Button>
            )}
          </CardBody>
        </Card>
      </div>

      {editing && <TripFormModal open trip={trip} onClose={() => setEditing(false)} onSaved={(t) => { setTrip(t); toast("Trip updated"); }} />}
      <ConfirmDialog
        open={!!removing}
        onClose={() => setRemoving(null)}
        title={removing?.user.id === user?.id ? "Leave this trip?" : `Remove ${removing?.user.name}?`}
        message={removing?.user.id === user?.id ? "You'll lose access to this trip's plans, expenses and chat. Balances must be settled first." : "They'll lose access to this trip. Their balances must be settled first."}
        confirmLabel={removing?.user.id === user?.id ? "Leave trip" : "Remove member"}
        onConfirm={async () => {
          if (!removing) return;
          await api(`/trips/${trip.id}/members/${removing.user.id}`, { method: "DELETE" });
          if (removing.user.id === user?.id) {
            toast("You left the trip");
            router.replace("/trips");
          } else {
            toast(`${removing.user.name} was removed`);
            await reload();
          }
        }}
      />
      <ConfirmDialog
        open={deleting}
        onClose={() => setDeleting(false)}
        title="Delete this trip permanently?"
        message={`All expenses, settlements, itinerary, chat and saved places for "${trip.name}" will be deleted for every member. This can't be undone.`}
        confirmLabel="Delete trip"
        onConfirm={async () => {
          await api(`/trips/${trip.id}`, { method: "DELETE" });
          toast("Trip deleted");
          router.replace("/trips");
        }}
      />
    </div>
  );
}
