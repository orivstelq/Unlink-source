"use client";
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import {encountered} from "@/components/encounters";
import { skipRepeats } from "@/components/reading-history";
import { unexpected } from "@/lib/recommendations";
import s from "./network.module.css";
// Only the last random draws in the current document. No stored visit log.
let draws: string[] = [];
export function Surprise({
  items,
  current,
}: {
  items: { id: string; interest: boolean }[];
  current?: string;
}) {
  const router = useRouter();
  const [busy, navigate] = useTransition();
  if (!items.some((r) => r.id !== current)) return null;
  return (
    <button
      type="button"
      disabled={busy}
      className={s.action}
      onClick={() => {
        const list = unexpected(items, [...draws, ...skipRepeats(), ...encountered()], current);
        const id = list[Math.floor(Math.random() * list.length)];
        draws = [id, ...draws].slice(0, 8);
        navigate(() => router.push("/posts/" + id + "?surprise=1"));
      }}
    >
      Surprise me
    </button>
  );
}
