import { clsx } from "clsx";
import type { ReactNode } from "react";
import { initials } from "@/lib/format";

type Tone = "neutral" | "navy" | "peach" | "success" | "warning" | "danger" | "beige";

const badgeTones: Record<Tone, string> = {
  neutral: "bg-slate-100 text-slate-700",
  navy: "bg-navy-100 text-navy-700",
  peach: "bg-peach-100 text-peach-600",
  success: "bg-success-soft text-success",
  warning: "bg-warning-soft text-warning",
  danger: "bg-danger-soft text-danger",
  beige: "bg-slate-100 text-slate-700",
};

export function Badge({ tone = "neutral", children, className, dot }: { tone?: Tone; children: ReactNode; className?: string; dot?: boolean }) {
  return (
    <span className={clsx("inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-xs font-semibold leading-5 whitespace-nowrap", badgeTones[tone], className)}>
      {dot && <span className="h-1.5 w-1.5 rounded-full bg-current" />}
      {children}
    </span>
  );
}

const AVATAR_COLORS = ["#243f67", "#4a70a8", "#16845b", "#7a4e8c", "#2f5287", "#9a5f12", "#3d7f8f", "#a9533a"];

export function avatarColor(seed: number | string) {
  const n = typeof seed === "number" ? seed : [...seed].reduce((a, c) => a + c.charCodeAt(0), 0);
  return AVATAR_COLORS[Math.abs(n) % AVATAR_COLORS.length];
}

export function Avatar({ name, id, size = 32, className, src }: { name: string; id?: number | string; size?: number; className?: string; src?: string | null }) {
  const style = { width: size, height: size, fontSize: Math.max(10, size * 0.38), backgroundColor: avatarColor(id ?? name) };
  if (src) {
    // eslint-disable-next-line @next/next/no-img-element -- user avatars are served from the API
    return <img src={src} alt={name} title={name} style={{ width: size, height: size }} className={clsx("rounded-full object-cover ring-2 ring-white", className)} />;
  }
  return (
    <span title={name} style={style} className={clsx("inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white ring-2 ring-white", className)}>
      {initials(name) || "?"}
    </span>
  );
}

export function AvatarStack({ people, max = 4, size = 28 }: { people: { id: number; name: string; avatar?: string | null }[]; max?: number; size?: number }) {
  const shown = people.slice(0, max);
  const extra = people.length - shown.length;
  return (
    <div className="flex -space-x-1">
      {shown.map((p) => (
        <Avatar key={p.id} id={p.id} name={p.name} src={p.avatar} size={size} />
      ))}
      {extra > 0 && (
        <span style={{ width: size, height: size }} className="inline-flex items-center justify-center rounded-full bg-navy-100 text-xs font-semibold text-navy-800 ring-2 ring-white">
          +{extra}
        </span>
      )}
    </div>
  );
}

export function ProgressBar({ value, max = 100, tone = "navy", className, overflowTone = "danger", label = "Progress" }: { value: number; max?: number; tone?: "navy" | "accent" | "peach" | "success" | "warning"; className?: string; overflowTone?: "danger" | "warning"; label?: string }) {
  const pct = max > 0 ? (value / max) * 100 : 0;
  const over = pct > 100;
  const fill = over ? (overflowTone === "danger" ? "bg-danger-bright" : "bg-warning-bright") : { navy: "bg-navy-700", accent: "bg-navy-400", peach: "bg-navy-400", success: "bg-success-bright", warning: "bg-warning-bright" }[tone];
  return (
    <div className={clsx("h-2 w-full overflow-hidden rounded-full bg-navy-100", className)} aria-label={label} role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
      <div className={clsx("h-full rounded-full transition-[width] duration-700 ease-out", fill)} style={{ width: `${Math.min(100, Math.max(0, pct))}%` }} />
    </div>
  );
}

export function Stat({ label, value, hint, tone, icon, className }: { label: ReactNode; value: ReactNode; hint?: ReactNode; tone?: "default" | "positive" | "negative" | "warning"; icon?: ReactNode; className?: string }) {
  const valueTone = { default: "text-navy-900", positive: "text-success", negative: "text-danger", warning: "text-warning" }[tone ?? "default"];
  return (
    <div className={clsx("rounded-[var(--radius-card)] border border-line bg-white p-5 shadow-[var(--shadow-card)] animate-fade-up", className)}>
      <div className="flex items-start justify-between gap-2">
        <div className="text-[13px] font-medium text-muted">{label}</div>
        {icon && <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-navy-50 text-navy-600 [&_svg]:h-4 [&_svg]:w-4">{icon}</div>}
      </div>
      <div className={clsx("mt-1 text-2xl font-semibold tabular tracking-tight", valueTone)}>{value}</div>
      {hint && <div className="mt-1 text-xs text-muted">{hint}</div>}
    </div>
  );
}
