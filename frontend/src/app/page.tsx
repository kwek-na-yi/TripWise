import { Logo } from "@/components/brand";

export default function Home() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 p-8 text-center">
      <Logo />
      <p className="text-muted">Plan together. Spend smarter. Travel better.</p>
    </main>
  );
}
