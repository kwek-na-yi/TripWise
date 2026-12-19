"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { BookmarkPlus, CalendarPlus, Check, Clock, Compass, MapPin, RefreshCw, Sparkles, UtensilsCrossed } from "lucide-react";
import { AIBadge, AIErrorNotice, UsageNote, useAIStatus } from "@/components/ai/ai-bits";
import { Button, ButtonLink } from "@/components/ui/button";
import { Card, CardBody, CardHeader, PageHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/data";
import { EmptyState, Skeleton } from "@/components/ui/feedback";
import { Input } from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";
import { api, duplicateOf } from "@/lib/api";
import { minutesToLabel } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import { useTrip } from "@/lib/trip-context";
import type { ActivityIdea, FoodIdeas, SavedLocation } from "@/lib/types";

const MOODS = ["Must-see highlights", "Hidden gems", "Rainy-day ideas", "Great views", "Culture and history", "Shopping", "Nightlife"];
const FOOD_MOODS = ["Where should we eat tonight?", "Something cheap and local", "Vegetarian-friendly", "Best for a group dinner"];

type IdeasResult = { intro: string; items: ActivityIdea[] };

/** Discover: AI ideas for things to do and places to eat, all on explicit request. */
export default function DiscoverPage() {
  const { trip } = useTrip();
  const toast = useToast();
  const status = useAIStatus(trip.id);
  const places = useApi<SavedLocation[]>(`/trips/${trip.id}/locations`);
  const [prompt, setPrompt] = useState("");
  const [ideas, setIdeas] = useState<IdeasResult | null>(null);
  const [ideasBusy, setIdeasBusy] = useState(false);
  const [ideasError, setIdeasError] = useState<unknown>(null);
  const [foodPrompt, setFoodPrompt] = useState("");
  const [food, setFood] = useState<FoodIdeas | null>(null);
  const [foodBusy, setFoodBusy] = useState(false);
  const [foodError, setFoodError] = useState<unknown>(null);
  const [saved, setSaved] = useState<Record<string, boolean>>({});
  const inflight = useRef(false);

  async function ask(kind: "activities" | "food", text: string, fresh = false) {
    if (inflight.current) return;
    inflight.current = true;
    const setBusy = kind === "food" ? setFoodBusy : setIdeasBusy;
    const setError = kind === "food" ? setFoodError : setIdeasError;
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ result: IdeasResult | FoodIdeas }>(`/trips/${trip.id}/ai/recommend`, { body: { kind, prompt: text, fresh } });
      if (kind === "food") setFood(res.result as FoodIdeas);
      else setIdeas(res.result as IdeasResult);
      status.reload();
    } catch (err) {
      setError(err);
    } finally {
      inflight.current = false;
      setBusy(false);
    }
  }

  async function savePlace(idea: ActivityIdea) {
    try {
      await api(`/trips/${trip.id}/locations`, {
        body: {
          name: idea.title,
          category: idea.category,
          address: idea.area,
          description: idea.why,
          estimated_duration_minutes: idea.duration_minutes,
          notes: `Suggested by TripWise AI${idea.check ? ` · Check: ${idea.check}` : ""}. Details are unverified.`,
        },
      });
      setSaved((s) => ({ ...s, [idea.title]: true }));
      toast(`Added “${idea.title}” to the group board`);
      places.reload();
    } catch (err) {
      const existing = duplicateOf(err);
      if (existing) {
        setSaved((s) => ({ ...s, [idea.title]: true }));
        toast(`“${existing.name}” is already on the group board`);
      } else toast("Couldn't save that place", "error");
    }
  }

  const offline = status.data && !status.data.connected;
  const savedNames = new Set((places.data ?? []).map((p) => p.name.toLowerCase()));

  return (
    <div>
      <PageHeader eyebrow={trip.destination} title="Discover" subtitle="Find things to do and places to eat that suit your group. Ideas are suggestions to check, not bookings." />

      {offline && (
        <Card className="mb-6">
          <EmptyState icon={<Compass />} title="AI ideas are switched off" description="You can still save places and restaurants yourself and plan them into your days." action={<ButtonLink href={`/trips/${trip.id}/food`}>Browse food spots</ButtonLink>} className="py-10" />
        </Card>
      )}

      <div className="grid gap-6 xl:grid-cols-[1.4fr_1fr]">
        <Card>
          <CardHeader icon={<Sparkles className="h-4 w-4" />} title="Things to do" subtitle={`What are you in the mood for in ${trip.destination.split(",")[0]}?`} action={<UsageNote status={status.data} />} />
          <CardBody className="flex flex-col gap-4">
            <form
              className="flex flex-col gap-2 sm:flex-row"
              onSubmit={(e) => {
                e.preventDefault();
                ask("activities", prompt);
              }}
            >
              <Input value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="e.g. Quiet spots with great views, good for photos" aria-label="What are you looking for?" maxLength={800} />
              <Button type="submit" icon={<Sparkles className="h-4 w-4" />} loading={ideasBusy} disabled={ideasBusy || !!offline} className="shrink-0">
                Get ideas
              </Button>
            </form>
            <div className="flex flex-wrap gap-1.5">
              {MOODS.map((m) => (
                <button key={m} type="button" disabled={ideasBusy || !!offline} onClick={() => { setPrompt(m); ask("activities", m); }} className="rounded-full border border-line bg-white px-3 py-1 text-xs font-medium text-slate-600 transition-colors hover:border-navy-300 hover:text-navy-900 disabled:opacity-50">
                  {m}
                </button>
              ))}
            </div>
            <AIErrorNotice error={ideasError} manualHint="You can still save places yourself from the Map." />

            {ideasBusy && !ideas ? (
              <div className="grid gap-3 sm:grid-cols-2">
                {[0, 1, 2, 3].map((i) => (
                  <Skeleton key={i} className="h-40" />
                ))}
              </div>
            ) : ideas ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm text-slate-600">{ideas.intro}</p>
                  <Button size="sm" variant="ghost" icon={<RefreshCw className="h-4 w-4" />} disabled={ideasBusy} loading={ideasBusy} onClick={() => ask("activities", prompt, true)}>
                    More ideas
                  </Button>
                </div>
                <ul className="grid gap-3 sm:grid-cols-2">
                  {ideas.items.map((idea) => {
                    const isSaved = saved[idea.title] || savedNames.has(idea.title.toLowerCase());
                    return (
                      <li key={idea.title} className="flex flex-col rounded-xl border border-line bg-white p-4 transition-[border-color,box-shadow] hover:border-navy-200 hover:shadow-[var(--shadow-card)]">
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="font-semibold text-navy-900">{idea.title}</h3>
                          <AIBadge label="AI idea" />
                        </div>
                        <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted">
                          {idea.area && (
                            <span className="inline-flex items-center gap-1">
                              <MapPin className="h-3 w-3" /> {idea.area}
                            </span>
                          )}
                          {(idea.best_time || idea.duration_minutes) && (
                            <span className="inline-flex items-center gap-1">
                              <Clock className="h-3 w-3" /> {[idea.best_time, idea.duration_minutes ? `about ${minutesToLabel(idea.duration_minutes)}` : ""].filter(Boolean).join(" · ")}
                            </span>
                          )}
                        </div>
                        <p className="mt-2 flex-1 text-sm leading-6 text-slate-700">{idea.why}</p>
                        {idea.pairs_with && <p className="mt-1 text-xs text-navy-700">Pairs well with {idea.pairs_with}</p>}
                        {idea.check && <p className="mt-1 text-xs text-warning">Check: {idea.check}</p>}
                        <div className="mt-3 flex flex-wrap gap-2">
                          <Button size="sm" variant={isSaved ? "ghost" : "secondary"} icon={isSaved ? <Check className="h-4 w-4" /> : <BookmarkPlus className="h-4 w-4" />} disabled={isSaved} onClick={() => savePlace(idea)}>
                            {isSaved ? "Saved" : "Save place"}
                          </Button>
                          <ButtonLink size="sm" variant="ghost" icon={<CalendarPlus className="h-4 w-4" />} href={`/trips/${trip.id}/itinerary?plan=${encodeURIComponent(`Include ${idea.title}${idea.area ? ` (${idea.area})` : ""}`)}`}>
                            Plan into a day
                          </ButtonLink>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </>
            ) : (
              !offline && <p className="rounded-xl bg-navy-50 px-4 py-6 text-center text-sm text-slate-600">Pick a mood or describe what you&apos;re after. TripWise only asks the AI when you press a button.</p>
            )}
          </CardBody>
        </Card>

        <div className="flex flex-col gap-6">
          <Card>
            <CardHeader icon={<UtensilsCrossed className="h-4 w-4" />} title="Where to eat" subtitle="Help choosing from your saved spots, plus local dishes to try" />
            <CardBody className="flex flex-col gap-4">
              <form
                className="flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  ask("food", foodPrompt);
                }}
              >
                <Input value={foodPrompt} onChange={(e) => setFoodPrompt(e.target.value)} placeholder="e.g. Somewhere near the night market" aria-label="What do you feel like eating?" maxLength={800} />
                <Button type="submit" variant="secondary" loading={foodBusy} disabled={foodBusy || !!offline} className="shrink-0">
                  Ask
                </Button>
              </form>
              <div className="flex flex-wrap gap-1.5">
                {FOOD_MOODS.map((m) => (
                  <button key={m} type="button" disabled={foodBusy || !!offline} onClick={() => { setFoodPrompt(m); ask("food", m); }} className="rounded-full border border-line bg-white px-3 py-1 text-xs font-medium text-slate-600 transition-colors hover:border-navy-300 hover:text-navy-900 disabled:opacity-50">
                    {m}
                  </button>
                ))}
              </div>
              <AIErrorNotice error={foodError} manualHint="Your saved food spots and votes are still on the Food tab." />
              {foodBusy && !food && <Skeleton className="h-32" />}
              {food && (
                <div className="flex flex-col gap-3">
                  <div className="flex items-center gap-2">
                    <AIBadge />
                    <p className="text-sm text-slate-600">{food.intro}</p>
                  </div>
                  {food.picks.length > 0 && (
                    <ul className="flex flex-col gap-2">
                      {food.picks.map((p) => (
                        <li key={p.restaurant_id} className="rounded-xl border border-line p-3">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-navy-900">{p.name}</span>
                            <Badge tone="success">Saved spot</Badge>
                          </div>
                          <p className="mt-1 text-sm text-slate-700">{p.why}</p>
                          {p.fits_when && <p className="mt-0.5 text-xs text-muted">Good for: {p.fits_when}</p>}
                        </li>
                      ))}
                    </ul>
                  )}
                  {food.ideas.length > 0 && (
                    <div>
                      <div className="mb-1.5 text-xs font-semibold uppercase tracking-[0.06em] text-muted">Dishes to try</div>
                      <ul className="flex flex-col gap-1.5 text-sm">
                        {food.ideas.map((i) => (
                          <li key={i.dish}>
                            <span className="font-semibold text-navy-900">{i.dish}</span> <span className="text-slate-600">· {i.why}</span>
                            {i.where_to_look && <span className="text-muted"> Look for it at {i.where_to_look}.</span>}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
              <Link href={`/trips/${trip.id}/food`} className="text-[13px] font-semibold text-navy-700 hover:underline">
                Open your food list and votes →
              </Link>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Your saved places" subtitle={places.data ? `${places.data.length} saved for this trip` : undefined} action={<Link href={`/trips/${trip.id}/map`} className="text-[13px] font-semibold text-navy-700 hover:underline">Map</Link>} />
            <CardBody>
              {places.loading ? (
                <Skeleton className="h-24" />
              ) : !places.data?.length ? (
                <p className="text-sm text-muted">Nothing saved yet. Save ideas above or add places on the map.</p>
              ) : (
                <ul className="flex flex-wrap gap-1.5">
                  {places.data.slice(0, 16).map((p) => (
                    <li key={p.id} className="rounded-full bg-navy-50 px-3 py-1 text-xs font-medium text-navy-800">
                      {p.name}
                    </li>
                  ))}
                </ul>
              )}
            </CardBody>
          </Card>
        </div>
      </div>
    </div>
  );
}
