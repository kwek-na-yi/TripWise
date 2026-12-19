"use client";

import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { CheckCircle2, XCircle } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { Spinner } from "@/components/ui/feedback";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";

function Verify() {
  const params = useSearchParams();
  const { status, refreshUser } = useAuth();
  const incomplete = !params.get("uid") || !params.get("token");
  const [state, setState] = useState<"pending" | "ok" | "error">(incomplete ? "error" : "pending");
  const [message, setMessage] = useState(incomplete ? "This verification link is incomplete." : "");
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const uid = params.get("uid");
    const token = params.get("token");
    if (!uid || !token) return;
    api<{ detail: string }>("/auth/verify-email", { body: { uid, token }, auth: false })
      .then((r) => {
        setState("ok");
        setMessage(r.detail);
      })
      .catch((e) => {
        setState("error");
        setMessage(e instanceof ApiError ? e.message : "Verification failed.");
      });
  }, [params]);

  useEffect(() => {
    if (state === "ok" && status === "authenticated") void refreshUser();
  }, [state, status, refreshUser]);

  return (
    <div className="animate-fade-up text-center">
      <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-peach-100 text-peach-600">
        {state === "pending" ? <Spinner /> : state === "ok" ? <CheckCircle2 className="h-6 w-6 text-success" /> : <XCircle className="h-6 w-6 text-danger" />}
      </div>
      <h1 className="font-display text-3xl font-semibold text-navy-900">{state === "pending" ? "Verifying…" : state === "ok" ? "Email verified" : "Verification failed"}</h1>
      <p className="mt-3 text-sm text-muted">{message}</p>
      {state !== "pending" && (
        <ButtonLink href={status === "authenticated" ? "/overview" : "/login"} className="mt-8">
          {status === "authenticated" ? "Go to Overview" : "Sign in"}
        </ButtonLink>
      )}
    </div>
  );
}

export default function VerifyEmailPage() {
  return (
    <Suspense>
      <Verify />
    </Suspense>
  );
}
