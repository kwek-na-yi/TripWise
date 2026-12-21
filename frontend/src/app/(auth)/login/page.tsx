"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, FormError, Input, PasswordInput } from "@/components/ui/form";
import { GoogleSignIn } from "@/components/auth/google-sign-in";
import { ApiError } from "@/lib/api";
import { safeNext, useAuth } from "@/lib/auth";

function LoginForm() {
  const { login, status } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get("next"));
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (status === "authenticated") router.replace(next);
  }, [status, router, next]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!email || !password) {
      setError("Enter your email and password.");
      return;
    }
    setBusy(true);
    try {
      await login(email, password);
      router.replace(next);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Sign in failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="animate-fade-up">
      <h1 className="font-display text-3xl font-semibold text-navy-900">Welcome back</h1>
      <p className="mt-2 text-sm text-muted">Sign in to continue planning your trips.</p>
      <form onSubmit={onSubmit} className="mt-8 flex flex-col gap-4" noValidate>
        <FormError message={error} />
        <Field label="Email" htmlFor="email">
          <Input id="email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" required />
        </Field>
        <Field label="Password" htmlFor="password">
          <PasswordInput id="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </Field>
        <div className="-mt-1 text-right">
          <Link href="/forgot-password" className="text-sm font-medium text-navy-600 hover:text-navy-900">
            Forgot password?
          </Link>
        </div>
        <Button type="submit" size="lg" loading={busy}>
          Sign in
        </Button>
      </form>
      <GoogleSignIn onSuccess={() => router.replace(next)} />
      <p className="mt-8 text-center text-sm text-muted">
        New to TripWise?{" "}
        <Link href={`/register${next !== "/overview" ? `?next=${encodeURIComponent(next)}` : ""}`} className="font-semibold text-navy-800 hover:underline">
          Create an account
        </Link>
      </p>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
