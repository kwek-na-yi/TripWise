"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { clsx } from "clsx";
import { revealInStrip } from "@/lib/reveal";

export function LinkTabs({ tabs }: { tabs: { href: string; label: string; exact?: boolean }[] }) {
  const pathname = usePathname();
  return (
    <nav className="mb-6 flex gap-1 overflow-x-auto border-b border-line scrollbar-none" aria-label="Sections">
      {tabs.map((t) => {
        const active = t.exact ? pathname === t.href : pathname === t.href || pathname.startsWith(`${t.href}/`);
        return (
          <Link
            key={t.href}
            ref={active ? revealInStrip : undefined}
            href={t.href}
            aria-current={active ? "page" : undefined}
            className={clsx(
              "-mb-px whitespace-nowrap border-b-2 px-3.5 py-2.5 text-sm font-semibold transition-colors",
              active ? "border-navy-700 text-navy-900" : "border-transparent text-muted hover:border-line-strong hover:text-navy-800",
            )}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
