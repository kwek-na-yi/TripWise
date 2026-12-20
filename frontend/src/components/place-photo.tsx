"use client";

import { clsx } from "clsx";
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";

export interface PlacePhotoData {
  url: string;
  credit: string;
  license: string;
  license_url?: string;
  source_url?: string;
  reference_url?: string;
}

/** Normalises the flat SavedLocation fields into PlacePhotoData (or null when there is no photo). */
export function photoOf(p: { photo_url?: string; photo_credit?: string; photo_license?: string; photo_license_url?: string; photo_source_url?: string; reference_url?: string }): PlacePhotoData | null {
  if (!p.photo_url) return null;
  return { url: p.photo_url, credit: p.photo_credit ?? "", license: p.photo_license ?? "", license_url: p.photo_license_url, source_url: p.photo_source_url, reference_url: p.reference_url };
}

/**
 * A freely licensed photo of the actual place (Wikimedia Commons), with the credit and licence
 * the licence requires, linked to the image's page. Renders nothing if the image fails to load.
 */
export function PlacePhoto({ photo, name, className, ratio = "aspect-[16/9]" }: { photo: PlacePhotoData; name: string; className?: string; ratio?: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return null;
  return (
    <figure className={clsx("relative overflow-hidden bg-navy-100", ratio, className)}>
      {/* eslint-disable-next-line @next/next/no-img-element -- remote Commons thumbnails, sized by the provider */}
      <img src={photo.url} alt={`Photo of ${name}`} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(true)} className="h-full w-full object-cover" />
      <figcaption className="absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-navy-950/80 to-transparent px-2.5 pb-1.5 pt-4 text-[11px] leading-4 text-white">
        <span className="sr-only">Photo credit: </span>
        {photo.source_url ? (
          <a href={photo.source_url} target="_blank" rel="noopener noreferrer" className="underline decoration-white/50 underline-offset-2 hover:decoration-white">
            {photo.credit || "Unknown author"}, {photo.license}
          </a>
        ) : (
          <>
            {photo.credit}, {photo.license}
          </>
        )}
        <span className="text-white/80"> · Wikimedia Commons</span>
      </figcaption>
    </figure>
  );
}

/** Same footprint as PlacePhoto for places without a verified photo, so card grids stay even. */
export function PhotoPlaceholder({ color, icon, className, ratio = "aspect-[16/9]" }: { color: string; icon: React.ReactNode; className?: string; ratio?: string }) {
  return (
    <div className={clsx("relative flex items-center justify-center overflow-hidden", ratio, className)} style={{ background: `${color}14` }} aria-hidden="true">
      <span className="flex h-12 w-12 items-center justify-center rounded-full bg-white/80 [&_svg]:h-6 [&_svg]:w-6" style={{ color }}>
        {icon}
      </span>
    </div>
  );
}

/**
 * Asks the server to look up photos for places never checked (a few per call, at most three
 * rounds per visit). The server makes outside requests only for unchecked places, so this is
 * free once every place has been checked. ``onFound`` reloads the page's data.
 */
export function usePhotoLookup(tripId: number, needed: boolean, onFound: () => void) {
  const rounds = useRef(0);
  useEffect(() => {
    if (!needed || rounds.current >= 3) return;
    rounds.current += 1;
    api<{ checked: number; found: number }>(`/trips/${tripId}/locations/photos`, { method: "POST" })
      .then((r) => {
        if (r.checked > 0) onFound();
      })
      .catch(() => {});
  }, [tripId, needed, onFound]);
}

/**
 * Same idea for trip covers: asks the server to look up destination photos for the user's trips
 * never checked. Trips already checked cost nothing (the server skips them without outside calls).
 */
export function useCoverLookup(trips: { cover_image: string | null; destination_photo?: { url?: string }; destination_photo_checked?: boolean }[] | undefined, onFound: () => void) {
  const rounds = useRef(0);
  // Only trips never checked: a destination already looked up (photo found or not) costs no request.
  const needed = !!trips?.some((t) => !t.cover_image && !t.destination_photo?.url && t.destination_photo_checked === false);
  useEffect(() => {
    if (!needed || rounds.current >= 2) return;
    rounds.current += 1;
    api<{ checked: number }>(`/trips/cover-photos`, { method: "POST" })
      .then((r) => {
        if (r.checked > 0) onFound();
      })
      .catch(() => {});
  }, [needed, onFound]);
}
