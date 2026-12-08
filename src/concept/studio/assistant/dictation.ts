/** Spoken words added after what the owner already typed, so dictation never replaces a draft. */
export function withDictation(draft: string, heard: string): string {
  return [draft.trimEnd(), heard.trim()].filter(Boolean).join(" ");
}
