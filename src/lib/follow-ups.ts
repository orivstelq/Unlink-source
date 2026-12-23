// One editable, version-checked public note. No inferred dates or retained drafts.
export const updateBreak = "\n\n⋯\n\n";
export function updates(note: string) {
  return note
    .split(updateBreak)
    .map((part) => part.trim())
    .filter(Boolean);
}
export function appendUpdate(note: string, addition: string) {
  return [note.trim(), addition.trim()].filter(Boolean).join(updateBreak);
}
