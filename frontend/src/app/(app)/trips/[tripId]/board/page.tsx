"use client";

import { clsx } from "clsx";
import {
  CalendarPlus,
  ExternalLink,
  Heart,
  MapPin,
  MessageCircle,
  Plus,
  Sparkles,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import {
  CATEGORY_GROUP,
  KIND_FOR,
  MARKER_GROUPS,
  PLACE_META,
} from "@/components/map/place-meta";
import { Button, ButtonLink } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/card";
import { Avatar, AvatarStack, Badge } from "@/components/ui/data";
import { Modal } from "@/components/ui/dialog";
import {
  EmptyState,
  ErrorState,
  Notice,
  Skeleton,
} from "@/components/ui/feedback";
import {
  Field,
  FormError,
  Input,
  SegmentedControl,
  Select,
  Textarea,
} from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";
import { api, ApiError, duplicateOf } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { timeAgo } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import { PhotoPlaceholder, PlacePhoto, photoOf, usePhotoLookup } from "@/components/place-photo";
import { useTrip } from "@/lib/trip-context";
import type {
  Board,
  BoardPlace,
  Itinerary,
  LocationCategory,
  PlaceComment,
} from "@/lib/types";

type Filter = "all" | "unplanned" | "planned" | "food" | "do";
type Sort = "keen" | "newest";

const FILTERS: { value: Filter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "unplanned", label: "Not planned" },
  { value: "planned", label: "Planned" },
  { value: "food", label: "Food" },
  { value: "do", label: "Things to do" },
];

const ICON_BTN =
  "inline-flex h-9 min-w-9 items-center justify-center gap-1 rounded-lg px-2 text-navy-700 hover:bg-navy-100/70 hover:text-navy-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy-400";

function keenText(p: BoardPlace, members: number) {
  const names = p.keen.map((u) => u.name.split(" ")[0]);
  if (members > 1 && p.keen_count >= members) return "Everyone's keen";
  const who =
    names.length <= 2
      ? names.join(" and ")
      : `${names.slice(0, 2).join(", ")} and ${names.length - 2} more`;
  return members > 1
    ? `${who} ${p.keen_count === 1 ? "is" : "are"} keen · ${p.keen_count} of ${members}`
    : `${who} is keen`;
}

const isAiIdea = (p: BoardPlace) =>
  p.notes.startsWith("Suggested by TripWise AI");

/** The group's Discovery Board: every suggested place, who is keen on it, and the conversation about it. */
export default function BoardPage() {
  const { trip } = useTrip();
  const toast = useToast();
  const params = useSearchParams();
  const board = useApi<Board>(`/trips/${trip.id}/board`);
  const itinerary = useApi<Itinerary>(`/trips/${trip.id}/itinerary`);
  const [filter, setFilter] = useState<Filter>("all");
  const [sort, setSort] = useState<Sort>("keen");
  const [suggesting, setSuggesting] = useState(false);
  const [talkId, setTalkId] = useState<number | null>(() =>
    params.get("place") ? Number(params.get("place")) : null,
  );
  const [planning, setPlanning] = useState<BoardPlace | null>(null);
  const [busy, setBusy] = useState<Set<number>>(new Set());

  const places = useMemo(() => board.data?.places ?? [], [board.data]);

  // Photos for places never checked; stored on the places, so later visits make no outside requests.
  usePhotoLookup(
    trip.id,
    places.some((p) => p.latitude != null && !p.approximate && !p.photo_checked_at),
    board.reload,
  );
  const members = board.data?.members ?? 1;
  const shown = useMemo(() => {
    const keep = places.filter((p) => {
      const food = CATEGORY_GROUP[p.category] === "food";
      if (filter === "unplanned") return p.days.length === 0;
      if (filter === "planned") return p.days.length > 0;
      if (filter === "food") return food;
      if (filter === "do")
        return (
          !food && p.category !== "ACCOMMODATION" && p.category !== "TRANSPORT"
        );
      return true;
    });
    if (sort === "keen")
      return [...keep].sort(
        (a, b) =>
          b.keen_count - a.keen_count ||
          b.created_at.localeCompare(a.created_at),
      );
    return keep;
  }, [places, filter, sort]);

  const replace = (p: BoardPlace) =>
    board.setData((prev) => ({
      members: prev?.members ?? members,
      places: (prev?.places ?? []).map((x) => (x.id === p.id ? p : x)),
    }));

  async function toggleKeen(p: BoardPlace) {
    if (busy.has(p.id)) return;
    setBusy((s) => new Set(s).add(p.id));
    try {
      replace(
        await api<BoardPlace>(`/trips/${trip.id}/locations/${p.id}/keen`, {
          method: "POST",
        }),
      );
    } catch {
      toast("Couldn't save your vote. Try again.", "error");
    } finally {
      setBusy((s) => {
        const n = new Set(s);
        n.delete(p.id);
        return n;
      });
    }
  }

  const everyone = places.filter(
    (p) => members > 1 && p.keen_count >= members,
  ).length;
  const planned = places.filter((p) => p.days.length > 0).length;
  const talking = places.find((p) => p.id === talkId) ?? null;

  return (
    <div>
      <PageHeader
        eyebrow={trip.destination}
        title="Group board"
        subtitle="Everything your group has suggested. Say what you're keen on and the favourites rise to the top."
        actions={
          <>
            <ButtonLink
              href={`/trips/${trip.id}/plan`}
              variant="secondary"
              icon={<Sparkles className="h-4 w-4" />}
            >
              Plan my trip with AI
            </ButtonLink>
            <Button
              onClick={() => setSuggesting(true)}
              icon={<Plus className="h-4 w-4" />}
            >
              Suggest a place
            </Button>
          </>
        }
      />

      {board.error ? (
        <ErrorState message={board.error.message} onRetry={board.reload} />
      ) : board.loading && !board.data ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-52" />
          ))}
        </div>
      ) : places.length === 0 ? (
        <EmptyState
          icon={<Heart className="h-6 w-6" />}
          title="Nothing suggested yet"
          description="Suggest places you'd like to go, save AI ideas from Discover, or pin spots on the map. Everyone in the trip can then say what they're keen on."
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Button onClick={() => setSuggesting(true)} icon={<Plus className="h-4 w-4" />}>
                Suggest the first place
              </Button>
              <ButtonLink variant="secondary" href={`/trips/${trip.id}/discover`} icon={<Sparkles className="h-4 w-4" />}>
                Get ideas
              </ButtonLink>
            </div>
          }
        />
      ) : (
        <>
          {/* One row only when there's room for all the filters and the counts (xl); below that the
              counts and sort sit on their own line instead of squeezing the filters. */}
          <div className="mb-4 flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
            <SegmentedControl
              aria-label="Show"
              value={filter}
              onChange={setFilter}
              options={FILTERS}
              size="sm"
            />
            <div className="flex items-center justify-between gap-3 text-sm text-muted xl:justify-end">
              <span data-testid="board-summary">
                {places.length} suggested · {planned} planned
                {members > 1 ? ` · ${everyone} everyone's keen on` : ""}
              </span>
              <label className="sr-only" htmlFor="board-sort">
                Sort
              </label>
              <Select
                id="board-sort"
                value={sort}
                onChange={(e) => setSort(e.target.value as Sort)}
                className="!h-9 !w-auto !py-0 text-sm"
              >
                <option value="keen">Most keen</option>
                <option value="newest">Newest</option>
              </Select>
            </div>
          </div>
          {shown.length === 0 ? (
            <p className="rounded-xl bg-navy-50 p-6 text-center text-sm text-muted">
              Nothing matches this filter.
            </p>
          ) : (
            <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {shown.map((p) => (
                <PlaceCard
                  key={p.id}
                  place={p}
                  members={members}
                  tripId={trip.id}
                  busy={busy.has(p.id)}
                  onKeen={() => toggleKeen(p)}
                  onTalk={() => setTalkId(p.id)}
                  onPlan={() => setPlanning(p)}
                />
              ))}
            </ul>
          )}
        </>
      )}

      <SuggestModal
        open={suggesting}
        onClose={() => setSuggesting(false)}
        tripId={trip.id}
        onSaved={() => board.reload()}
        onShowExisting={(id) => {
          setSuggesting(false);
          setFilter("all");
          setTalkId(id);
        }}
      />
      <CommentsModal
        place={talking}
        tripId={trip.id}
        onClose={() => setTalkId(null)}
        onCount={(n) => talking && replace({ ...talking, comment_count: n })}
      />
      <PlanModal
        place={planning}
        itinerary={itinerary.data}
        tripId={trip.id}
        onClose={() => setPlanning(null)}
        onDone={() => {
          board.reload();
          itinerary.reload();
        }}
      />
    </div>
  );
}

function PlaceCard({
  place: p,
  members,
  tripId,
  busy,
  onKeen,
  onTalk,
  onPlan,
}: {
  place: BoardPlace;
  members: number;
  tripId: number;
  busy: boolean;
  onKeen: () => void;
  onTalk: () => void;
  onPlan: () => void;
}) {
  const meta = PLACE_META[p.category];
  const group = MARKER_GROUPS[CATEGORY_GROUP[p.category]];
  const Icon = meta.icon;
  const photo = photoOf(p);
  return (
    <li
      className="flex flex-col overflow-hidden rounded-[var(--radius-card)] border border-line bg-white shadow-[var(--shadow-card)]"
      data-testid="board-card"
    >
      {photo ? <PlacePhoto photo={photo} name={p.name} /> : <PhotoPlaceholder color={group.color} icon={<Icon />} ratio="max-sm:hidden sm:aspect-[16/9]" />}
      <div className="flex flex-1 flex-col p-4">
        <div className="flex items-start gap-3">
          <span
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white"
            style={{ background: group.color }}
            aria-hidden
          >
            <Icon className="h-4 w-4" />
          </span>
          <div className="min-w-0 flex-1">
            <h3 className="truncate font-semibold text-navy-900">{p.name}</h3>
            <p className="truncate text-xs text-muted">
              {meta.label}
              {p.address ? ` · ${p.address}` : ""}
            </p>
          </div>
          {p.days.length > 0 ? (
            <Link href={`/trips/${tripId}/itinerary?day=${p.days[0].id}`} className="shrink-0" title={`Open Day ${p.days[0].index} in the itinerary`}>
              <Badge tone="success">
                {p.days.map((d) => `Day ${d.index}`).join(", ")}
              </Badge>
            </Link>
          ) : null}
        </div>

        {p.description && (
          <p className="mt-3 line-clamp-2 text-sm text-navy-700">
            {p.description}
          </p>
        )}
        {p.reference_url && (
          <a
            href={p.reference_url}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-2 inline-flex w-fit items-center gap-1 text-xs font-semibold text-navy-700 hover:underline"
          >
            About this place on Wikipedia{" "}
            <ExternalLink className="h-3 w-3" aria-hidden />
            <span className="sr-only">(opens in a new tab)</span>
          </a>
        )}
        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted">
          {isAiIdea(p) && (
            <Badge tone="beige">
              <Sparkles className="h-3 w-3" /> AI idea · details unverified
            </Badge>
          )}
          <span>
            {p.added_by ? `Suggested by ${p.added_by.name}` : "Suggested"} ·{" "}
            {timeAgo(p.created_at)}
          </span>
        </div>

        {p.keen_count > 0 && (
          <div
            className="mt-3 flex items-center gap-2 text-xs text-muted"
            data-testid="keen-summary"
          >
            <AvatarStack people={p.keen} size={22} max={4} />
            <span>{keenText(p, members)}</span>
          </div>
        )}
        <div className="flex-1" />
        <div className="mt-4 flex items-center gap-2 border-t border-line pt-3">
          <button
            type="button"
            onClick={onKeen}
            disabled={busy}
            aria-pressed={p.i_am_keen}
            className={clsx(
              "inline-flex h-9 shrink-0 items-center whitespace-nowrap gap-1.5 rounded-full border px-3 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy-400",
              p.i_am_keen
                ? "border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100"
                : "border-line-strong bg-white text-navy-800 hover:bg-navy-50",
            )}
          >
            <Heart className={clsx("h-4 w-4", p.i_am_keen && "fill-current")} />
            {p.i_am_keen ? "Keen" : "I'm keen"}
          </button>
          <span className="ml-auto flex shrink-0 items-center">
            <button
              type="button"
              onClick={onTalk}
              className={ICON_BTN}
              title="Comments"
            >
              <MessageCircle className="h-4 w-4" aria-hidden />
              <span className="sr-only">Comments on {p.name}:</span>
              <span
                className={clsx(
                  "text-xs font-semibold",
                  p.comment_count === 0 && "sr-only",
                )}
              >
                {p.comment_count}
              </span>
            </button>
            {p.latitude != null && (
              <Link
                href={`/trips/${tripId}/map?focus=${p.id}`}
                className={ICON_BTN}
                aria-label={`Show ${p.name} on the map`}
                title="Show on map"
              >
                <MapPin className="h-4 w-4" />
              </Link>
            )}
            <button
              type="button"
              onClick={onPlan}
              className={ICON_BTN}
              aria-label={`Add ${p.name} to a day`}
              title="Add to a day"
            >
              <CalendarPlus className="h-4 w-4" />
            </button>
          </span>
        </div>
      </div>
    </li>
  );
}

const SUGGEST_CATEGORIES: LocationCategory[] = [
  "ATTRACTION",
  "RESTAURANT",
  "CAFE",
  "NIGHT_MARKET",
  "SHOPPING",
  "ENTERTAINMENT",
  "OTHER",
];

function SuggestModal({
  open,
  onClose,
  tripId,
  onSaved,
  onShowExisting,
}: {
  open: boolean;
  onClose: () => void;
  tripId: number;
  onSaved: () => void;
  onShowExisting: (id: number) => void;
}) {
  const toast = useToast();
  const [form, setForm] = useState({
    name: "",
    category: "ATTRACTION" as LocationCategory,
    address: "",
    description: "",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dup, setDup] = useState<{ id: number; name: string } | null>(null);

  const close = () => {
    setForm({ name: "", category: "ATTRACTION", address: "", description: "" });
    setError(null);
    setDup(null);
    onClose();
  };

  async function save(allowDuplicate = false) {
    if (!form.name.trim()) {
      setError("Give the place a name.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api(`/trips/${tripId}/locations`, {
        body: {
          ...form,
          name: form.name.trim(),
          allow_duplicate: allowDuplicate,
        },
      });
      toast(`Suggested “${form.name.trim()}” to the group`);
      onSaved();
      close();
    } catch (err) {
      const existing = duplicateOf(err);
      if (existing) setDup(existing);
      else
        setError(
          err instanceof ApiError
            ? err.message
            : "Couldn't save the suggestion.",
        );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={close}
      title="Suggest a place"
      description="Everyone in the trip will see it and can say whether they're keen."
      footer={
        <>
          <Button variant="secondary" onClick={close}>
            Cancel
          </Button>
          <Button onClick={() => save()} loading={busy}>
            Suggest
          </Button>
        </>
      }
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <Field label="Name" htmlFor="suggest-name" required>
          <Input
            id="suggest-name"
            value={form.name}
            onChange={(e) => (
              setForm({ ...form, name: e.target.value }),
              setDup(null)
            )}
            placeholder="e.g. Elephant Mountain"
            autoFocus
          />
        </Field>
        {dup && (
          <Notice
            tone="warning"
            title={`“${dup.name}” is already on the board`}
          >
            <div className="mt-2 flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="secondary"
                onClick={() => onShowExisting(dup.id)}
              >
                Open it
              </Button>
              <Button size="sm" variant="ghost" onClick={() => save(true)}>
                It&apos;s a different place, add anyway
              </Button>
            </div>
          </Notice>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Type" htmlFor="suggest-category">
            <Select
              id="suggest-category"
              value={form.category}
              onChange={(e) =>
                setForm({
                  ...form,
                  category: e.target.value as LocationCategory,
                })
              }
            >
              {SUGGEST_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {PLACE_META[c].label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Area or address" htmlFor="suggest-address" optional>
            <Input
              id="suggest-address"
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
              placeholder="e.g. Xinyi District"
            />
          </Field>
        </div>
        <Field
          label="Why go?"
          htmlFor="suggest-why"
          optional
          hint="Pin the exact spot later on the Map to see it there."
        >
          <Textarea
            id="suggest-why"
            rows={3}
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
            placeholder="Sunset views over Taipei 101"
          />
        </Field>
        <FormError message={error} />
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

function CommentsModal({
  place,
  tripId,
  onClose,
  onCount,
}: {
  place: BoardPlace | null;
  tripId: number;
  onClose: () => void;
  onCount: (n: number) => void;
}) {
  const { user } = useAuth();
  const { isManager } = useTrip();
  const toast = useToast();
  const comments = useApi<PlaceComment[]>(
    place ? `/trips/${tripId}/locations/${place.id}/comments` : null,
  );
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const list = comments.data ?? [];

  async function post() {
    if (!place || !body.trim() || busy) return;
    setBusy(true);
    try {
      const c = await api<PlaceComment>(
        `/trips/${tripId}/locations/${place.id}/comments`,
        { body: { body } },
      );
      comments.setData((prev) => [...(prev ?? []), c]);
      onCount(list.length + 1);
      setBody("");
    } catch (err) {
      toast(
        err instanceof ApiError ? err.message : "Couldn't post that comment",
        "error",
      );
    } finally {
      setBusy(false);
    }
  }

  async function remove(c: PlaceComment) {
    if (!place) return;
    try {
      await api(`/trips/${tripId}/locations/${place.id}/comments/${c.id}`, {
        method: "DELETE",
      });
      comments.setData((prev) => (prev ?? []).filter((x) => x.id !== c.id));
      onCount(list.length - 1);
    } catch {
      toast("Couldn't delete that comment", "error");
    }
  }

  return (
    <Modal
      open={!!place}
      onClose={onClose}
      title={place?.name ?? ""}
      description={
        place
          ? `${PLACE_META[place.category].label}${place.address ? ` · ${place.address}` : ""}`
          : undefined
      }
    >
      {place?.description && (
        <p className="mb-4 text-sm text-navy-700">{place.description}</p>
      )}
      {comments.loading && !comments.data ? (
        <Skeleton className="h-16" />
      ) : list.length === 0 ? (
        <p className="rounded-xl bg-navy-50 p-4 text-center text-sm text-muted">
          No comments yet. Ask a question or share a tip.
        </p>
      ) : (
        <ul className="space-y-3" aria-label="Comments">
          {list.map((c) => (
            <li key={c.id} className="flex gap-3">
              <Avatar
                id={c.author?.id}
                name={c.author?.name ?? "Former member"}
                src={c.author?.avatar}
                size={30}
              />
              <div className="min-w-0 flex-1 rounded-xl bg-navy-50 px-3 py-2">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-sm font-semibold text-navy-900">
                    {c.author?.name ?? "Former member"}
                  </span>
                  <span className="flex items-center gap-1 text-xs text-muted">
                    {timeAgo(c.created_at)}
                    {(c.author?.id === user?.id || isManager) && (
                      <button
                        type="button"
                        onClick={() => remove(c)}
                        className="rounded p-1 hover:bg-navy-100 hover:text-danger-600"
                        aria-label="Delete comment"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </span>
                </div>
                <p className="whitespace-pre-wrap break-words text-sm text-navy-800">
                  {c.body}
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}
      <form
        className="mt-4 flex items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          post();
        }}
      >
        <label htmlFor="comment-body" className="sr-only">
          Add a comment
        </label>
        <Textarea
          id="comment-body"
          rows={2}
          maxLength={1000}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              post();
            }
          }}
          placeholder="Ask a question or share a tip…"
        />
        <Button type="submit" loading={busy} disabled={!body.trim()}>
          Post
        </Button>
      </form>
    </Modal>
  );
}

function PlanModal({
  place,
  itinerary,
  tripId,
  onClose,
  onDone,
}: {
  place: BoardPlace | null;
  itinerary: Itinerary | undefined;
  tripId: number;
  onClose: () => void;
  onDone: () => void;
}) {
  const toast = useToast();
  const [dayId, setDayId] = useState("");
  const [busy, setBusy] = useState(false);
  const days = itinerary?.days ?? [];
  const already = new Set(place?.days.map((d) => d.id));

  async function add() {
    if (!place || !dayId) return;
    setBusy(true);
    try {
      await api(`/trips/${tripId}/itinerary/stops`, {
        body: {
          day: Number(dayId),
          title: place.name,
          kind: KIND_FOR[place.category] ?? "ACTIVITY",
          location: place.id,
        },
      });
      const d = days.find((x) => String(x.id) === dayId);
      toast(`${place.name} added to ${d ? `Day ${d.index}` : "the itinerary"}`);
      onDone();
      setDayId("");
      onClose();
    } catch (err) {
      toast(
        err instanceof ApiError
          ? err.message
          : "Couldn't add it to the itinerary",
        "error",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={!!place}
      onClose={onClose}
      size="sm"
      title={place ? `Add ${place.name} to a day` : ""}
      description="It goes at the end of that day. Set a time in the itinerary, or let Auto-schedule do it."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={add} loading={busy} disabled={!dayId}>
            Add to day
          </Button>
        </>
      }
    >
      <Field label="Day" htmlFor="plan-day">
        <Select
          id="plan-day"
          value={dayId}
          onChange={(e) => setDayId(e.target.value)}
        >
          <option value="">Choose a day…</option>
          {days.map((d) => (
            <option key={d.id} value={d.id}>
              Day {d.index} ·{" "}
              {new Date(`${d.date}T00:00:00`).toLocaleDateString("en-SG", {
                weekday: "short",
                day: "numeric",
                month: "short",
              })}
              {already.has(d.id) ? " (already planned)" : ""}
            </option>
          ))}
        </Select>
      </Field>
    </Modal>
  );
}
