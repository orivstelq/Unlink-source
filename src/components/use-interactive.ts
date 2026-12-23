"use client";

import { useSyncExternalStore } from "react";

const subscribe = () => () => {};
const client = () => true;
const server = () => false;

// A native submit before React attaches the handler can put draft text in the URL.
export function useInteractive() {
  return useSyncExternalStore(subscribe, client, server);
}
