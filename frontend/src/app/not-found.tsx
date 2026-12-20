import { Compass } from "lucide-react";
import { Logo } from "@/components/brand";
import { ButtonLink } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center px-6 py-12 text-center">
      <Logo className="mb-10" />
      <span className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-peach-50 text-peach-600">
        <Compass className="h-6 w-6" />
      </span>
      <h1 className="text-2xl font-semibold tracking-tight text-navy-900">This page isn&apos;t on the map</h1>
      <p className="mt-2 max-w-sm text-sm text-slate-600">
        The link may be old or mistyped, or the trip may have been deleted. Your trips are still where you left them.
      </p>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        <ButtonLink href="/overview">Go home</ButtonLink>
        <ButtonLink href="/trips" variant="secondary">
          My trips
        </ButtonLink>
      </div>
    </main>
  );
}
