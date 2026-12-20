"use client";

import { useRef, useState } from "react";
import { Camera } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader, PageHeader } from "@/components/ui/card";
import { Avatar, Badge } from "@/components/ui/data";
import { Field, FormError, Input, Textarea } from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatDate } from "@/lib/format";
import type { Me } from "@/lib/types";

export default function ProfilePage() {
  const { user, setUser } = useAuth();
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [form, setForm] = useState(() => ({
    display_name: user?.display_name ?? "",
    first_name: user?.first_name ?? "",
    last_name: user?.last_name ?? "",
    bio: user?.profile.bio ?? "",
    phone: user?.profile.phone ?? "",
  }));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);

  if (!user) return null;
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!form.display_name.trim()) {
      setErrors({ display_name: "Name is required." });
      return;
    }
    setBusy(true);
    setError(null);
    setErrors({});
    try {
      const updated = await api<Me>("/auth/me", {
        method: "PATCH",
        body: { display_name: form.display_name.trim(), first_name: form.first_name, last_name: form.last_name, profile: { bio: form.bio, phone: form.phone } },
      });
      setUser(updated);
      toast("Profile saved");
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
        setErrors(err.fieldErrors());
      }
    } finally {
      setBusy(false);
    }
  }

  async function uploadAvatar(file: File) {
    const fd = new FormData();
    fd.append("profile.avatar", file);
    setUploading(true);
    try {
      setUser(await api<Me>("/auth/me", { method: "PATCH", form: fd }));
      toast("Photo updated");
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "Upload failed", "error");
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Your profile" subtitle="Your name, photo and email are what other members of your trips see." />
      <Card className="mb-6">
        <CardBody className="flex flex-col items-center gap-5 sm:flex-row">
          <div className="relative">
            <Avatar id={user.id} name={user.name} src={user.profile.avatar} size={88} />
            <button
              onClick={() => fileRef.current?.click()}
              disabled={uploading}
              className="absolute -bottom-1 -right-1 flex h-9 w-9 items-center justify-center rounded-full border-2 border-white bg-navy-800 text-white hover:bg-navy-700"
              aria-label="Change photo"
            >
              <Camera className="h-4 w-4" />
            </button>
            <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden" onChange={(e) => e.target.files?.[0] && uploadAvatar(e.target.files[0])} />
          </div>
          <div className="text-center sm:text-left">
            <div className="font-display text-2xl font-semibold text-navy-900">{user.name}</div>
            <div className="text-sm text-muted">{user.email}</div>
            <div className="mt-2 flex flex-wrap justify-center gap-2 sm:justify-start">
              {user.email_verified ? <Badge tone="success">Email verified</Badge> : <Badge tone="warning">Email not verified</Badge>}
              <Badge tone="navy">Home currency {user.profile.home_currency}</Badge>
              <Badge>Joined {formatDate(user.date_joined)}</Badge>
            </div>
          </div>
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Personal details" />
        <CardBody>
          <form onSubmit={save} className="grid gap-4 sm:grid-cols-2" noValidate>
            <div className="sm:col-span-2">
              <FormError message={error} />
            </div>
            <Field label="Display name" htmlFor="display_name" error={errors.display_name} className="sm:col-span-2" required>
              <Input id="display_name" value={form.display_name} onChange={set("display_name")} invalid={!!errors.display_name} />
            </Field>
            <Field label="First name" htmlFor="first_name">
              <Input id="first_name" value={form.first_name} onChange={set("first_name")} />
            </Field>
            <Field label="Last name" htmlFor="last_name">
              <Input id="last_name" value={form.last_name} onChange={set("last_name")} />
            </Field>
            <Field label="Phone" htmlFor="phone" hint="Optional. Private to you: not shown to other members.">
              <Input id="phone" value={form.phone} onChange={set("phone")} />
            </Field>
            <Field label="Bio" htmlFor="bio" className="sm:col-span-2" hint={`Private to you · ${form.bio.length}/280`}>
              <Textarea id="bio" maxLength={280} value={form.bio} onChange={set("bio")} placeholder="Foodie, early riser, keeper of the spreadsheet…" />
            </Field>
            <div className="sm:col-span-2 flex justify-end">
              <Button type="submit" loading={busy}>
                Save changes
              </Button>
            </div>
          </form>
        </CardBody>
      </Card>
    </div>
  );
}
