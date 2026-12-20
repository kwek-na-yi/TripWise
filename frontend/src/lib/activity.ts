/** Folding of activity feeds: consecutive entries of one kind, by one person, close together. */
export interface GroupableEntry {
  id: number;
  action: string;
  actor: { id: number } | null;
  created_at: string;
  trip?: { id: number };
}

const WINDOW_MS = 60 * 60 * 1000;

export function groupActivity<T extends GroupableEntry>(entries: T[]): T[][] {
  const groups: T[][] = [];
  for (const e of entries) {
    const last = groups[groups.length - 1];
    const head = last?.[last.length - 1];
    if (
      head &&
      head.action === e.action &&
      (head.actor?.id ?? null) === (e.actor?.id ?? null) &&
      (head.trip?.id ?? null) === (e.trip?.id ?? null) &&
      Math.abs(new Date(head.created_at).getTime() - new Date(e.created_at).getTime()) <= WINDOW_MS
    ) {
      last.push(e);
    } else {
      groups.push([e]);
    }
  }
  return groups;
}
