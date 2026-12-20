"use client";

import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { Me } from "@/lib/types";

interface GoogleConfig {
  enabled: boolean;
  client_id: string | null;
}

interface GoogleIdentity {
  accounts: {
    id: {
      initialize: (opts: { client_id: string; callback: (r: { credential: string }) => void }) => void;
      renderButton: (el: HTMLElement, opts: Record<string, unknown>) => void;
    };
  };
}

/**
 * "Sign in with Google" — rendered only when the backend reports that
 * GOOGLE_OAUTH_CLIENT_ID is configured. Otherwise nothing is shown, so
 * email/password sign-in is never blocked.
 */
export function GoogleSignIn({ onSuccess }: { onSuccess: () => void }) {
  const [config, setConfig] = useState<GoogleConfig | null>(null);
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const { signIn } = useAuth();
  // Pages pass a new onSuccess on every render; keep the latest without reloading Google's script.
  const done = useRef(onSuccess);
  useEffect(() => {
    done.current = onSuccess;
  }, [onSuccess]);

  useEffect(() => {
    api<GoogleConfig>("/auth/google", { auth: false }).then(setConfig).catch(() => setConfig(null));
  }, []);

  useEffect(() => {
    if (!config?.enabled || !config.client_id || !ref.current) return;
    const clientId = config.client_id;
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.onload = () => {
      const google = (window as unknown as { google?: GoogleIdentity }).google;
      if (!google || !ref.current) return;
      google.accounts.id.initialize({
        client_id: clientId,
        callback: async ({ credential }) => {
          try {
            const res = await api<{ access: string; user: Me }>("/auth/google", { body: { credential }, auth: false });
            // Marks the session as signed in (not just the user), so the app doesn't bounce back to /login.
            signIn(res.access, res.user);
            done.current();
          } catch (e) {
            setError((e as Error).message);
          }
        },
      });
      // Google draws the button at a fixed pixel width (200–400): fit it to the column, so a
      // phone doesn't get a button wider than the form (which made the page scroll sideways).
      const width = Math.max(200, Math.min(360, Math.floor(ref.current.clientWidth || 360)));
      google.accounts.id.renderButton(ref.current, { theme: "outline", size: "large", shape: "pill", width });
    };
    document.body.appendChild(script);
    return () => {
      script.remove();
    };
  }, [config, signIn]);

  if (!config?.enabled) return null;
  return (
    <div className="mt-6">
      <div className="mb-4 flex items-center gap-3 text-xs text-muted">
        <span className="h-px flex-1 bg-line" />
        or
        <span className="h-px flex-1 bg-line" />
      </div>
      <div ref={ref} className="flex w-full justify-center" />
      {error && <p className="mt-2 text-center text-sm text-danger">{error}</p>}
    </div>
  );
}
