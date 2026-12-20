"use client";

import { useEffect, useRef, type RefObject } from "react";

/**
 * Keyboard behaviour for a `role="menu"` popup (WAI-ARIA menu button pattern): opening moves
 * focus to the first item; ↑/↓/Home/End move between items; Escape closes and returns focus to
 * the button; Tab closes and carries on. Listens in the capture phase so Escape closes only the
 * menu, not a dialog or drawer it sits in.
 */
export function useMenuKeyboard(menuRef: RefObject<HTMLElement | null>, buttonRef: RefObject<HTMLElement | null>, open: boolean, close: () => void) {
  const closeRef = useRef(close);
  useEffect(() => {
    closeRef.current = close;
  }, [close]);

  useEffect(() => {
    if (!open) return;
    const items = () => Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);
    items()[0]?.focus();
    const onKey = (e: KeyboardEvent) => {
      const list = items();
      if (!list.length) return;
      const i = list.indexOf(document.activeElement as HTMLElement);
      const go = (n: number) => {
        e.preventDefault();
        list[(n + list.length) % list.length].focus();
      };
      if (e.key === "ArrowDown") go(i + 1);
      else if (e.key === "ArrowUp") go(i < 0 ? -1 : i - 1);
      else if (e.key === "Home") go(0);
      else if (e.key === "End") go(-1);
      else if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        closeRef.current();
        buttonRef.current?.focus();
      } else if (e.key === "Tab") closeRef.current();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, menuRef, buttonRef]);
}
