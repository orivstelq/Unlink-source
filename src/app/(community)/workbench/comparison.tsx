"use client";
import { useState } from "react";
import { unified } from "@/lib/code-diff";
import { Code } from "../code";
import { split } from "./editor";
import { LocalTime } from "@/components/local-time";
import s from "../network.module.css";
export function Comparison({
  versions,
  times,
  author,
}: {
  versions: string[];
  times: string[];
  author: string;
}) {
  const [left, from] = useState(versions.length - 2),
    [right, to] = useState(versions.length - 1);
  const base = split(versions[left]),
    change = split(versions[right]);
  return (
    <details className={s.toggle}>
      <summary>Compare published revisions</summary>
      <div className={s.row}>
        {["Earlier revision", "Later revision"].map((label, i) => (
          <label key={label}>
            {label}{" "}
            <select value={i ? right : left} onChange={(e) => (i ? to : from)(Number(e.target.value))}>
              {versions.map((_, n) => (
                <option key={n} value={n} disabled={i ? n <= left : n >= right}>
                  Revision {n + 1}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
      <p>@{author}</p>
      <pre className={s.unified} aria-label="Revision changes">
        {unified(base.code, change.code).map((row, i) => (
          <code key={i} data-kind={row.type}>
            <span className="visually-hidden">{row.type} line </span>
            <i aria-hidden="true">{row.type === "Added" ? "+" : row.type === "Removed" ? "−" : " "}</i>
            {row.number} {row.line}
            {"\n"}
          </code>
        ))}
      </pre>
      <div className={s.compare + " " + s.sideBySide}>
        {[left, right].map((n, i) => (
          <section key={i}>
            <h3>Revision {n + 1}</h3>
            {times[n] ? <LocalTime value={times[n]} /> : "Date unavailable"}
            <p>{i ? change.notes : base.notes}</p>
            <Code
              source={i ? change.code : base.code}
              against={i ? base.code : change.code}
              lang={i ? change.lang : base.lang}
              previous={!i}
            />
          </section>
        ))}
      </div>
    </details>
  );
}
