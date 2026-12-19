import { clsx } from "clsx";

/** Geoapify's free plan requires a "Powered by Geoapify" link plus OpenStreetMap credit wherever its data is shown. */
export const GEOAPIFY_CREDIT_HTML = '<a href="https://www.geoapify.com/" target="_blank" rel="noopener">Powered by Geoapify</a>';

export function GeoapifyCredit({ className }: { className?: string }) {
  return (
    <p className={clsx("text-[11px] text-muted", className)}>
      <a href="https://www.geoapify.com/" target="_blank" rel="noopener noreferrer" className="underline">
        Powered by Geoapify
      </a>{" "}
      · ©{" "}
      <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer" className="underline">
        OpenStreetMap
      </a>{" "}
      contributors
    </p>
  );
}
