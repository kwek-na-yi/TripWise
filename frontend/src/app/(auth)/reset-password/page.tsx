"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { Field, FormError, Input } from "@/components/ui/form";
import { api, ApiError } from "@/lib/api";

function ResetForm() {
  const params = useSearchParams();
  const uid = params.get("uid") ?? "";
  const token = params.get("token") ?? "";
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [expired, setExpired] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (password.length < 8) return setError("Use at least 8 characters.");
    if (password !== confirm) return setError("Passwords don't match.");
    setBusy(true);
    setError(null);
    try {
      await api("/auth/password/reset/confirm", { body: { uid, token, new_password: password }, auth: false });
      setDone(true);
    } catch (err) {
      if (err instanceof ApiError && err.code === "invalid_token") setExpired(true);
      setError(err instanceof ApiError ? err.message : "Reset failed.");
    } finally {
      setBusy(false);
    }
  }

  if (!uid || !token || expired) {
    return (
      <div>
        <h1 className="font-display text-3xl font-semibold text-navy-900">{expired ? "This link has expired" : "Invalid link"}</h1>
        <p className="mt-2 text-sm text-muted">{expired ? "Reset links work for 1 hour and only once. Request a new one and use the newest email." : "This reset link is incomplete. Request a new one."}</p>
        <ButtonLink href="/forgot-password" className="mt-6">
          Request new link
        </ButtonLink>
      </div>
    );
  }

  if (done) {
    return (
      <div className="animate-fade-up">
        <h1 className="font-display text-3xl font-semibold text-navy-900">Password updated</h1>
        <p className="mt-2 text-sm text-muted">You can now sign in with your new password.</p>
        <ButtonLink href="/login" className="mt-6">
          Sign in
        </ButtonLink>
      </div>
    );
  }

  return (
    <div className="animate-fade-up">
      <h1 className="font-display text-3xl font-semibold text-navy-900">Choose a new password</h1>
      <form onSubmit={onSubmit} className="mt-8 flex flex-col gap-4" noValidate>
        <FormError message={error} />
        <Field label="New password" htmlFor="password">
          <Input id="password" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <Field label="Confirm new password" htmlFor="confirm">
          <Input id="confirm" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </Field>
        <Button type="submit" size="lg" loading={busy}>
          Update password
        </Button>
      </form>
      <p className="mt-8 text-center text-sm">
        <Link href="/login" className="font-semibold text-navy-800 hover:underline">
          Back to sign in
        </Link>
      </p>
    </div>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense>
      <ResetForm />
    </Suspense>
  );
}
