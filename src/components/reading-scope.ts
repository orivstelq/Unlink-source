"use client";

import { UUID_PATTERN } from "@/lib/post-policy";

let owner: string | null = null;
export const scopeChanged = "unlink:reading-scope-changed";

export function setReadingScope(value: string | null) {
  const next = value && UUID_PATTERN.test(value) ? value : null;
  if (owner === next) return;
  owner = next;
  window.dispatchEvent(new Event(scopeChanged));
}

export function readingKey() {
  return owner ? "unlink:reading:v2:" + owner : null;
}

export function storyPositionKey(profile?: string | null) {
  const current = profile === undefined ? owner : profile;
  return "unlink:story-position:" + (current && UUID_PATTERN.test(current) ? current : "guest");
}
