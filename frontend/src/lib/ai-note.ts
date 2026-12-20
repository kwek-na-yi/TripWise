/**
 * Stops the AI adds carry a line like "Suggested by TripWise AI. Check prices before you go." in
 * their notes. Shown on every card it buries the real notes, so the card shows an "AI suggestion"
 * badge instead (its tooltip keeps the caution). The stored notes are left untouched.
 */
const AI_LINE = /^Suggested by TripWise AI\.(?:\s+Check [^\n]*)?$/;

export function splitAiNote(notes: string | null | undefined): { text: string; ai: boolean } {
  if (!notes) return { text: "", ai: false };
  const lines = notes.split("\n");
  const kept = lines.filter((l) => !AI_LINE.test(l.trim()));
  return { text: kept.join("\n").trim(), ai: kept.length !== lines.length };
}
