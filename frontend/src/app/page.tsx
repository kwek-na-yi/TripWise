"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { LoadingState } from "@/components/ui/feedback";
import { useAuth } from "@/lib/auth";

export default function Home() {
  const { status } = useAuth();
  const router = useRouter();
  useEffect(() => {
    // Offline goes to /overview too: the app layout shows the retry screen there.
    if (status === "authenticated" || status === "offline") router.replace("/overview");
    if (status === "anonymous") router.replace("/login");
  }, [status, router]);
  return (
    <div className="flex min-h-screen items-center justify-center">
      <LoadingState />
    </div>
  );
}
