"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { LogOut, MailWarning, ShieldCheck } from "lucide-react";
import { Button, ButtonLink } from "@/components/ui/button";
import { Card, CardBody, CardHeader, PageHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/data";
import { Field, FormError, Input, Select } from "@/components/ui/form";
import { Notice } from "@/components/ui/feedback";
import { useToast } from "@/components/ui/toast";
import Link from "next/link";
import { api, ApiError, setAccessToken } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { COMMON_CURRENCIES } from "@/lib/currencies";
import type { Me } from "@/lib/types";

const TIMEZONES = ["Asia/Singapore", "Asia/Taipei", "Asia/Tokyo", "Asia/Seoul", "Asia/Bangkok", "Asia/Kuala_Lumpur", "Asia/Hong_Kong", "Asia/Jakarta", "Asia/Kolkata", "Australia/Sydney", "Europe/London", "Europe/Paris", "America/New_York", "America/Los_Angeles", "UTC"];

export default function SettingsPage() {
  const { user, setUser, logout } = useAuth();
  const router = useRouter();
  const toast = useToast();
  const [prefs, setPrefs] = useState(() => ({ home_currency: user?.profile.home_currency ?? "SGD", timezone: user?.profile.timezone ?? "Asia/Singapore" }));
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [pw, setPw] = useState({ current_password: "", new_password: "", confirm: "" });
  const [pwError, setPwError] = useState<string | null>(null);
  const [savingPw, setSavingPw] = useState(false);
  const [resending, setResending] = useState(false);

  if (!user) return null;

  async function savePrefs() {
    setSavingPrefs(true);
    try {
      setUser(await api<Me>("/auth/me", { method: "PATCH", body: { profile: prefs } }));
      toast("Preferences saved");
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "Could not save", "error");
    } finally {
      setSavingPrefs(false);
    }
  }

  async function changePassword(e: React.FormEvent) {
    e.preventDefault();
    setPwError(null);
    if (pw.new_password.length < 8) return setPwError("New password must be at least 8 characters.");
    if (pw.new_password !== pw.confirm) return setPwError("New passwords don't match.");
    setSavingPw(true);
    try {
      const res = await api<{ access?: string }>("/auth/password/change", { body: { current_password: pw.current_password, new_password: pw.new_password } });
      if (res.access) setAccessToken(res.access);
      setPw({ current_password: "", new_password: "", confirm: "" });
      toast("Password changed. Other devices have been signed out.");
    } catch (err) {
      setPwError(err instanceof ApiError ? err.message : "Could not change password");
    } finally {
      setSavingPw(false);
    }
  }

  async function resend() {
    setResending(true);
    try {
      await api("/auth/verify-email/resend", { method: "POST" });
      toast("Verification email sent");
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "Could not send", "error");
    } finally {
      setResending(false);
    }
  }

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Settings" subtitle="Preferences, security and account." actions={<ButtonLink href="/profile" variant="secondary">Edit profile</ButtonLink>} />

      {!user.email_verified && (
        <Notice tone="warning" icon={<MailWarning className="h-4 w-4" />} title="Verify your email" className="mb-6">
          We sent a verification link to {user.email}.{" "}
          <button onClick={resend} disabled={resending} className="font-semibold underline">
            {resending ? "Sending…" : "Resend link"}
          </button>
        </Notice>
      )}

      <Card className="mb-6">
        <CardHeader title="Preferences" subtitle="Your home currency is used for personal summaries and the converter." />
        <CardBody className="grid gap-4 sm:grid-cols-2">
          <Field label="Home currency" htmlFor="home_currency">
            <Select id="home_currency" value={prefs.home_currency} onChange={(e) => setPrefs((p) => ({ ...p, home_currency: e.target.value }))}>
              {COMMON_CURRENCIES.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code} — {c.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Time zone" htmlFor="timezone" hint="Message times, payment history and other timestamps are shown in this zone. Trip dates stay as planned.">
            <Select id="timezone" value={prefs.timezone} onChange={(e) => setPrefs((p) => ({ ...p, timezone: e.target.value }))}>
              {TIMEZONES.map((tz) => (
                <option key={tz}>{tz}</option>
              ))}
            </Select>
          </Field>
          <div className="flex justify-end sm:col-span-2">
            <Button onClick={savePrefs} loading={savingPrefs}>
              Save preferences
            </Button>
          </div>
        </CardBody>
      </Card>

      <Card className="mb-6">
        <CardHeader title="Password" subtitle={user.has_password ? "Use at least 8 characters with a mix of letters, numbers and symbols." : undefined} />
        <CardBody>
          {!user.has_password ? (
            <p className="text-sm text-slate-700">
              You sign in with Google, so this account has no password. To be able to sign in with your email too, use{" "}
              <Link href={`/forgot-password?email=${encodeURIComponent(user.email)}`} className="font-semibold text-navy-700 underline">
                Forgot password
              </Link>{" "}
              to set one.
            </p>
          ) : (
          <form onSubmit={changePassword} className="grid gap-4 sm:grid-cols-3" noValidate>
            <div className="sm:col-span-3">
              <FormError message={pwError} />
            </div>
            <Field label="Current password" htmlFor="current_password">
              <Input id="current_password" type="password" autoComplete="current-password" value={pw.current_password} onChange={(e) => setPw((p) => ({ ...p, current_password: e.target.value }))} />
            </Field>
            <Field label="New password" htmlFor="new_password">
              <Input id="new_password" type="password" autoComplete="new-password" value={pw.new_password} onChange={(e) => setPw((p) => ({ ...p, new_password: e.target.value }))} />
            </Field>
            <Field label="Confirm new password" htmlFor="confirm_password">
              <Input id="confirm_password" type="password" autoComplete="new-password" value={pw.confirm} onChange={(e) => setPw((p) => ({ ...p, confirm: e.target.value }))} />
            </Field>
            <div className="flex justify-end sm:col-span-3">
              <Button type="submit" variant="secondary" loading={savingPw}>
                Change password
              </Button>
            </div>
          </form>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Account" />
        <CardBody className="flex flex-col gap-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <div className="text-sm font-medium text-navy-900">Google sign-in</div>
              <div className="text-xs text-muted">{user.google_linked ? "You can sign in with the Google account for this email." : "Use \"Sign in with Google\" on the sign-in page with this email to link it."}</div>
            </div>
            {user.google_linked ? <Badge tone="success">Linked</Badge> : <Badge>Not linked</Badge>}
          </div>
          <div className="flex items-center justify-between gap-4">
            <div>
              <div className="text-sm font-medium text-navy-900">Email</div>
              <div className="text-xs text-muted">{user.email}</div>
            </div>
            {user.email_verified ? (
              <Badge tone="success">
                <ShieldCheck className="h-3 w-3" /> Verified
              </Badge>
            ) : (
              <Badge tone="warning">Unverified</Badge>
            )}
          </div>
          <div>
            <div className="text-sm font-medium text-navy-900">Account ID</div>
            <div className="break-all font-mono text-xs text-muted">{user.public_id}</div>
          </div>
          <div className="border-t border-line pt-4">
            <Button
              variant="secondary"
              icon={<LogOut className="h-4 w-4" />}
              onClick={async () => {
                await logout();
                router.replace("/login");
              }}
            >
              Sign out
            </Button>
          </div>
        </CardBody>
      </Card>
    </div>
  );
}
