import { Logo } from "@/components/brand";

export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      <aside className="relative hidden overflow-hidden bg-navy-900 p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <Logo light />
        <div className="relative z-10 max-w-md">
          <p className="text-[44px] leading-[1.1] font-bold tracking-tight">
            Plan together.
            <br />
            Spend smarter.
            <br />
            <span className="text-peach-300">Travel better.</span>
          </p>
          <p className="mt-6 text-[15px] leading-relaxed text-navy-200">
            One shared workspace for where you&apos;re going, what you&apos;re doing, how much you&apos;re spending — and who owes whom.
          </p>
        </div>
        <div className="relative z-10 grid max-w-md grid-cols-3 gap-3 text-sm">
          {[
            ["Itinerary", "Day-by-day plans"],
            ["Expenses", "Fair, exact splits"],
            ["Settle up", "Clear balances"],
          ].map(([t, d]) => (
            <div key={t} className="rounded-xl border border-white/10 bg-white/5 p-3">
              <div className="font-semibold text-white">{t}</div>
              <div className="mt-0.5 text-xs text-navy-200">{d}</div>
            </div>
          ))}
        </div>
        {/* decorative route line */}
        <svg className="pointer-events-none absolute -right-24 top-24 h-[520px] w-[520px] opacity-30" viewBox="0 0 400 400" aria-hidden="true">
          <circle cx="200" cy="200" r="160" fill="none" stroke="#6c91c7" strokeDasharray="4 10" />
          <circle cx="200" cy="200" r="110" fill="none" stroke="#a3bcdd" strokeDasharray="2 8" />
          <circle cx="330" cy="120" r="7" fill="#f0bfa6" />
          <circle cx="95" cy="290" r="5" fill="#eaf0f8" />
        </svg>
      </aside>
      <main className="flex flex-col justify-center bg-white px-6 py-12 sm:px-12">
        <div className="mx-auto w-full max-w-md">
          <div className="mb-10 lg:hidden">
            <Logo />
          </div>
          {children}
        </div>
      </main>
    </div>
  );
}
