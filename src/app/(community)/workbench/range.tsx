"use client";
import { useState } from "react";
import { reviewedLines,split } from "@/lib/review-lines";
import s from "../network.module.css";

export function ReviewRange({ versions }: { versions: string[] }) {
  const [number, choose] = useState(versions.length);
  const [range, write] = useState("");
  const [start, mark] = useState<number>();
  const [open, set] = useState(false);
  const [lo, hi = lo] = range.split("-").map(Number);
  return (
    <>
      <label>
        Revision
        <select
          name="revision"
          value={number}
          onChange={(e) => {
            choose(Number(e.target.value));
            write("");
            mark(undefined);
          }}
        >
          {versions.map((_, i) => (
            <option key={i}>{i + 1}</option>
          ))}
        </select>
      </label>
      <label>
        Lines (optional)
        <input
          name="lines"
          value={range}
          maxLength={9}
          placeholder="4 or 4-10"
          onChange={(e) => {
            write(e.target.value);
            mark(undefined);
          }}
        />
      </label>
      {reviewedLines(versions[number-1],range)&&<a href={"#revision-"+number+"-lines-"+range}>Link to selected lines</a>}
      <details onToggle={(event) => set(event.currentTarget.open)}>
        <summary>Pick lines from revision {number}</summary>
        <small role="status">
          {start
            ? "Choose the last line or leave it at line " + start + "."
            : "Choose a line, then an optional end line."}
        </small>
        {open && (
          <div className={s.range}>
            {split(versions[number - 1])
              .code.split("\n")
              .slice(0, 300)
              .map((line, i) => {
                const n = i + 1;
                return (
                  <button
                    type="button"
                    key={n}
                    aria-pressed={n >= lo && n <= hi}
                    onClick={() => {
                      write(
                        !start || n === start ? String(n) : Math.min(n, start) + "-" + Math.max(n, start),
                      );
                      mark(start ? undefined : n);
                    }}
                  >
                    {n} {line}
                  </button>
                );
              })}
          </div>
        )}
        {open && split(versions[number - 1]).code.split("\n").length > 300 && (
          <small>Enter later line numbers above.</small>
        )}
      </details>
    </>
  );
}
