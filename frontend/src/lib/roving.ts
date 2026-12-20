import type { KeyboardEvent } from "react";

/**
 * Arrow-key navigation for a `role="tablist"` or `role="radiogroup"` (WAI-ARIA tabs and radio
 * group patterns): ←/→ (and ↑/↓ in radio groups) move to the next or previous choice and select it, Home/End jump
 * to the ends. Put it on the group's `onKeyDown`.
 */
export function rovingKeyDown(e: KeyboardEvent<HTMLElement>) {
  const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]:not([disabled]), [role="radio"]:not([disabled])'));
  const i = items.indexOf(document.activeElement as HTMLElement);
  if (i < 0 || !items.length) return;
  // Tab strips here are horizontal, so ↑/↓ stay free to scroll the page; radio groups take all four.
  const vertical = e.currentTarget.getAttribute("role") === "radiogroup";
  const keys: Record<string, number> = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: items.length - 1, ...(vertical ? { ArrowDown: i + 1, ArrowUp: i - 1 } : {}) };
  const n = keys[e.key];
  if (n === undefined) return;
  e.preventDefault();
  const next = items[(n + items.length) % items.length];
  next.focus();
  next.click();
}

/**
 * With rovingKeyDown, the group is one Tab stop: only the selected choice is tabbable. Use only
 * where something is always selected, or the group could not be reached with Tab.
 */
export const rovingTabIndex = (selected: boolean) => (selected ? 0 : -1);
