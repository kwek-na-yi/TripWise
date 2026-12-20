/**
 * Use as the `ref` of the selected item in a horizontally scrolling strip (tabs, chips, days):
 * scrolls the strip, never the page, just enough that the selection is visible. On a phone the
 * strip otherwise keeps its first items showing and the selected one can sit off-screen.
 */
export function revealInStrip(el: HTMLElement | null) {
  const strip = el?.parentElement;
  if (!el || !strip || strip.scrollWidth <= strip.clientWidth) return;
  const pad = 16;
  const s = strip.getBoundingClientRect();
  const r = el.getBoundingClientRect();
  if (r.left < s.left + pad) strip.scrollBy({ left: r.left - s.left - pad });
  else if (r.right > s.right - pad) strip.scrollBy({ left: r.right - s.right + pad });
}

/** "smooth" unless the person asked their device for reduced motion. */
export function scrollBehavior(): ScrollBehavior {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
}
