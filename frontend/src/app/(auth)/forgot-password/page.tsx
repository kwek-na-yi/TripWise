"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { MailCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, FormError, Input } from "@/components/ui/form";
import { api, ApiError } from "@/lib/api";

export default function ForgotPasswordPage() {
  return (
    <Suspense>
      <ForgotPassword />
    </Suspense>
  );
}

function ForgotPassword() {
  const params = useSearchParams();
  const [email, setEmail] = useState(params.get("email") ?? "");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!/^\S+@\S+\.\S+$/.test(email)) {
      setError("Enter a valid email address.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api("/auth/password/reset", { body: { email }, auth: false });
      setSent(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  if (sent) {
    return (
      <div className="animate-fade-up text-center">
        <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-navy-100 text-navy-600">
          <MailCheck className="h-6 w-6" />
        </div>
        <h1 className="font-display text-3xl font-semibold text-navy-900">Check your inbox</h1>
        <p className="mt-3 text-sm text-muted">If an account exists for {email}, we&apos;ve sent a link to reset your password.</p>
        <p className="mt-2 text-sm text-muted">The link works for 1 hour and only once. Nothing there after a few minutes? Check your spam folder, or try again.</p>
        <button type="button" onClick={() => setSent(false)} className="mt-6 block w-full text-sm font-semibold text-navy-700 hover:underline">
          Use a different email
        </button>
        <Link href="/login" className="mt-3 inline-block text-sm font-semibold text-navy-800 hover:underline">
          Back to sign in
        </Link>
      </div>
    );
  }

  return (
    <div className="animate-fade-up">
      <h1 className="font-display text-3xl font-semibold text-navy-900">Forgot your password?</h1>
      <p className="mt-2 text-sm text-muted">Enter your email and we&apos;ll send you a reset link.</p>
      <form onSubmit={onSubmit} className="mt-8 flex flex-col gap-4" noValidate>
        <FormError message={error} />
        <Field label="Email" htmlFor="email">
          <Input id="email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Button type="submit" size="lg" loading={busy}>
          Send reset link
        </Button>
      </form>
      <p className="mt-8 text-center text-sm text-muted">
        Remembered it?{" "}
        <Link href="/login" className="font-semibold text-navy-800 hover:underline">
          Sign in
        </Link>
      </p>
    </div>
  );
}
