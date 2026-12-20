"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, FormError, Input, Select } from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";
import { GoogleSignIn } from "@/components/auth/google-sign-in";
import { ApiError } from "@/lib/api";
import { safeNext, useAuth } from "@/lib/auth";
import { COMMON_CURRENCIES } from "@/lib/currencies";

function RegisterForm() {
  const { register, status } = useAuth();
  const toast = useToast();
  const router = useRouter();
  const next = safeNext(useSearchParams().get("next"));
  const [form, setForm] = useState({ display_name: "", email: "", password: "", confirm: "", home_currency: "SGD" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (status === "authenticated" && !busy) router.replace(next);
  }, [status, router, next, busy]);

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  function validate() {
    const errs: Record<string, string> = {};
    if (!form.display_name.trim()) errs.display_name = "Please enter your name.";
    if (!/^\S+@\S+\.\S+$/.test(form.email)) errs.email = "Enter a valid email address.";
    if (form.password.length < 8) errs.password = "Use at least 8 characters.";
    if (form.password !== form.confirm) errs.confirm = "Passwords don't match.";
    setErrors(errs);
    return Object.keys(errs).length === 0;
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!validate()) return;
    setBusy(true);
    try {
      const { emailSent } = await register({ display_name: form.display_name.trim(), email: form.email.trim(), password: form.password, home_currency: form.home_currency });
      if (!emailSent) toast("Your account is ready, but the confirmation email couldn't be sent. You can resend it from Settings.", "error");
      router.replace(next);
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.fieldErrors());
        setError(err.message);
      } else setError("Registration failed.");
      setBusy(false);
    }
  }

  return (
    <div className="animate-fade-up">
      <h1 className="font-display text-3xl font-semibold text-navy-900">Create your account</h1>
      <p className="mt-2 text-sm text-muted">Start planning trips and sharing costs with your group.</p>
      <form onSubmit={onSubmit} className="mt-8 flex flex-col gap-4" noValidate>
        <FormError message={error} />
        <Field label="Your name" htmlFor="display_name" error={errors.display_name}>
          <Input id="display_name" autoComplete="name" value={form.display_name} onChange={set("display_name")} invalid={!!errors.display_name} />
        </Field>
        <Field label="Email" htmlFor="email" error={errors.email}>
          <Input id="email" type="email" autoComplete="email" value={form.email} onChange={set("email")} invalid={!!errors.email} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Password" htmlFor="password" error={errors.password}>
            <Input id="password" type="password" autoComplete="new-password" value={form.password} onChange={set("password")} invalid={!!errors.password} />
          </Field>
          <Field label="Confirm password" htmlFor="confirm" error={errors.confirm}>
            <Input id="confirm" type="password" autoComplete="new-password" value={form.confirm} onChange={set("confirm")} invalid={!!errors.confirm} />
          </Field>
        </div>
        <Field label="Home currency" htmlFor="home_currency" hint="Used for your personal summaries. You can change it later.">
          <Select id="home_currency" value={form.home_currency} onChange={set("home_currency")}>
            {COMMON_CURRENCIES.map((c) => (
              <option key={c.code} value={c.code}>
                {c.code} — {c.name}
              </option>
            ))}
          </Select>
        </Field>
        <Button type="submit" size="lg" loading={busy} className="mt-2">
          Create account
        </Button>
      </form>
      <GoogleSignIn onSuccess={() => router.replace(next)} />
      <p className="mt-8 text-center text-sm text-muted">
        Already have an account?{" "}
        <Link href="/login" className="font-semibold text-navy-800 hover:underline">
          Sign in
        </Link>
      </p>
    </div>
  );
}

export default function RegisterPage() {
  return (
    <Suspense>
      <RegisterForm />
    </Suspense>
  );
}
