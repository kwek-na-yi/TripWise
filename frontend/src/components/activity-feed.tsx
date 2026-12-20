"use client";

import Link from "next/link";
import { useState } from "react";
import { Avatar } from "@/components/ui/data";
import { groupActivity } from "@/lib/activity";
import { timeAgo } from "@/lib/format";
import type { ActivityEntry } from "@/lib/types";
import { MoneyText } from "@/components/money-text";

type Entry = ActivityEntry & { trip?: { id: number; name: string } };

/**
 * Recent activity, with runs of the same kind of change by the same person folded into
 * one line ("…and 7 more like this") so one busy planning session doesn't fill the feed.
 */
export function ActivityFeed({ entries, limit = 5, showTrip = false }: { entries: Entry[]; limit?: number; showTrip?: boolean }) {
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState<Set<number>>(new Set());
  const groups = groupActivity(entries);
  const shown = all ? groups : groups.slice(0, limit);
  return (
    <div>
      <ul className="flex flex-col gap-4">
        {shown.map((g) => {
          const a = g[0];
          const more = g.length - 1;
          const expanded = open.has(a.id);
          return (
            <li key={a.id} className="flex gap-3">
              <Avatar id={a.actor?.id ?? 0} name={a.actor?.name ?? "System"} src={a.actor?.avatar} size={32} />
              <div className="min-w-0 text-sm leading-6">
                <span className="font-semibold text-navy-900">{a.actor?.name ?? "Someone"}</span> <span className="text-ink"><MoneyText text={a.summary} /></span>
                {more > 0 && (
                  <>
                    {" "}
                    <button
                      type="button"
                      className="font-medium text-navy-700 underline decoration-navy-300 underline-offset-2 hover:decoration-navy-700"
                      aria-expanded={expanded}
                      onClick={() =>
                        setOpen((s) => {
                          const n = new Set(s);
                          if (n.has(a.id)) n.delete(a.id);
                          else n.add(a.id);
                          return n;
                        })
                      }
                    >
                      {expanded ? "show less" : `and ${more} more like this`}
                    </button>
                    {expanded && (
                      <ul className="mt-1 flex flex-col gap-0.5 border-l-2 border-line pl-3 text-[13px] text-slate-600">
                        {g.slice(1).map((x) => (
                          <li key={x.id}><MoneyText text={x.summary} /></li>
                        ))}
                      </ul>
                    )}
                  </>
                )}
                <div className="text-xs text-muted">
                  {showTrip && a.trip && (
                    <>
                      <Link href={`/trips/${a.trip.id}`} className="hover:underline">
                        {a.trip.name}
                      </Link>{" "}
                      ·{" "}
                    </>
                  )}
                  {timeAgo(a.created_at)}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      {groups.length > limit && (
        <button type="button" onClick={() => setAll((v) => !v)} className="mt-4 text-[13px] font-semibold text-navy-700 hover:underline">
          {all ? "Show less" : `Show ${groups.length - limit} more`}
        </button>
      )}
    </div>
  );
}
