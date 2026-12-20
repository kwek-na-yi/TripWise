"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/dialog";
import { Field, FormError, Input } from "@/components/ui/form";
import { ApiError, api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { Me } from "@/lib/types";

/**
 * First visit after creating an account with Google: confirm the name the group will see.
 * Google's name is prefilled; saving it (even unchanged) marks it confirmed on the server, so
 * returning users are never asked again. Dismissing keeps Google's name and asks next visit.
 */
export function NameOnboarding() {
  const { user, setUser } = useAuth();
  const [name, setName] = useState(user?.display_name ?? "");
  const [dismissed, setDismissed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!user?.needs_name || dismissed) return null;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return setError("Please enter a name.");
    setBusy(true);
    setError(null);
    try {
      setUser(await api<Me>("/auth/me", { method: "PATCH", body: { display_name: name.trim() } }));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't save your name. Please try again.");
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      onClose={() => setDismissed(true)}
      size="sm"
      title="Welcome to TripWise AI"
      description="What should your travel group call you? This is shown on trips, expenses and chat."
      footer={
        <Button type="submit" form="name-onboarding" loading={busy}>
          Continue
        </Button>
      }
    >
      <form id="name-onboarding" onSubmit={save} noValidate>
        <FormError message={error} />
        <Field label="Your name" htmlFor="onboarding-name" hint="You can change it later in Settings.">
          <Input id="onboarding-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoComplete="name" autoFocus />
        </Field>
      </form>
    </Modal>
  );
}
