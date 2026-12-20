// Run with: npm run test:unit
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { splitAiNote } from "../ai-note.ts";

describe("splitAiNote", () => {
  it("lifts the AI line out of the notes, old and new wording", () => {
    assert.deepEqual(splitAiNote("Top pick.\nSuggested by TripWise AI. Check opening hours, prices and travel times before you go."), { text: "Top pick.", ai: true });
    assert.deepEqual(splitAiNote("Suggested by TripWise AI. Check prices before you go.\nGetting here: about 12 min walk."), { text: "Getting here: about 12 min walk.", ai: true });
    assert.deepEqual(splitAiNote("Suggested by TripWise AI."), { text: "", ai: true });
  });

  it("leaves people's own notes alone, even when they mention the AI", () => {
    assert.deepEqual(splitAiNote("Book ahead.\nOpen 9:00–17:00 that day (Google)."), { text: "Book ahead.\nOpen 9:00–17:00 that day (Google).", ai: false });
    assert.deepEqual(splitAiNote("Suggested by TripWise AI. Bella says it's great"), { text: "Suggested by TripWise AI. Bella says it's great", ai: false });
    assert.deepEqual(splitAiNote(null), { text: "", ai: false });
  });
});
