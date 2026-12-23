"use client";
import { useState, useSyncExternalStore, useRef, useLayoutEffect } from "react";
import s from "./network.module.css";
import { countLabel } from "@/lib/count-label";
const subscribe = () => () => {};
export function Calendar({ days, today, compact=false }: { compact?:boolean; days: Record<string, number>; today: string }) {
  const year = Number(today.slice(0, 4));
  const interactive = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
  const [selected, set] = useState(year);
  const [full,expand]=useState(()=>!compact&&Object.keys(days).filter(d=>d.startsWith(String(year))&&days[d]>0).length>=12);
  const [hint, show] = useState("");
  const end = Date.UTC(selected + 1, 0, 1);
  const start = Date.UTC(selected, 0, 1);
  const list = Array.from({ length: (end - start) / 86400000 }, (_, i) =>
    new Date(start + i * 86400000).toISOString().slice(0, 10),
  );
  const values = list.map((day) => days[day] ?? 0);
  const sparse=compact||values.filter(Boolean).length<12;
  const scroll = useRef<HTMLDivElement>(null);
  const latest = values.findLastIndex((n) => n > 0);
  const focusDay = Math.max(0, selected === year && today ? list.indexOf(today) : latest);
  useLayoutEffect(() => {
    const el = scroll.current;
    const target = el?.querySelector<HTMLElement>('[data-day="' + focusDay + '"]');
    if (!el || !target) return;
    const align = () => {
      const active = el.querySelector<HTMLElement>("button:focus") ?? target;
      el.scrollLeft =
        active.getBoundingClientRect().left -
        el.getBoundingClientRect().left +
        el.scrollLeft -
        el.clientWidth * 0.5 +
        active.offsetWidth / 2;
    };
    align();
    const observer = new ResizeObserver(align);
    observer.observe(el);
    return () => observer.disconnect();
  }, [focusDay, selected, full]);
  const years = Array.from(
    new Set([year, year - 1, ...Object.keys(days).map((day) => Number(day.slice(0, 4)))]),
  );
  return (
    <section className={s.section} aria-label="Contribution calendar">
      <div className={s.row}>
        <strong>Contributions</strong> <small className={s.meta}>UTC days</small>
        <select
          aria-label="Contribution year"
          disabled={!interactive}
          value={selected}
          onChange={(e) => {
            const y=Number(e.target.value);expand(Object.keys(days).filter(d=>d.startsWith(String(y))&&days[d]>0).length>=12);set(y);
            show("");
          }}
        >
          {years.map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </select>
        <span className={s.meta}>
          {countLabel(
            values.reduce((a, b) => a + b, 0),
            "contribution",
          )}{" "}
          · {countLabel(values.filter(Boolean).length, "active day")}
        </span>
      </div>
      {sparse && <div className={s.row}>
        {!full && <span className={s.meta}>{latest<0?"No contributions this year":"Most recent · "+new Date(list[latest]+"T00:00:00Z").toLocaleDateString("en-US",{month:"short",day:"numeric",timeZone:"UTC"})}</span>}
        <button className={s.action} aria-expanded={full} onClick={()=>expand(!full)}>{full?"Show summary":"Full calendar"}</button>
      </div>}
      {full && <div className={s.scroll} data-initial={!interactive} ref={scroll}>
        <div className={s.months} aria-hidden="true">
          {"Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ").map((m) => (
            <span key={m}>{m}</span>
          ))}
        </div>
        <div
          className={s.graph}
          onKeyDown={(event) => {
            const step = (
              { ArrowDown: 1, ArrowUp: -1, ArrowLeft: -7, ArrowRight: 7 } as Record<string, number>
            )[event.key];
            if (!step) return;
            event.preventDefault();
            const target = event.target as HTMLButtonElement;
            const next = event.currentTarget.querySelectorAll("button")[Number(target.dataset.day) + step];
            if (next) {
              target.tabIndex = -1;
              next.tabIndex = 0;
              next.focus();
            }
          }}
        >
          {list.map((date, i) => {
            const label =
              date +
              " UTC · " +
              values[i] +
              (values[i] === 1 ? " contribution" : " contributions") +
              (values[i] >= 5 ? " · High" : values[i] >= 2 ? " · Medium" : values[i] ? " · Low" : "");
            return (
              <button
                type="button"
                key={date}
                tabIndex={i === focusDay ? 0 : -1}
                data-day={i}
                aria-current={date === today ? "date" : undefined}
                disabled={!interactive}
                aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight"
                data-on={values[i] > 0}
                title={label}
                aria-label={label}
                style={{ "--level": Math.min(100, 22 + values[i] * 19) + "%" } as React.CSSProperties}
                onFocus={() => show(label)}
                onMouseEnter={() => show(label)}
                onClick={() => show(label)}
              />
            );
          })}
        </div>
      </div>
      }
      {full && <small className={s.meta} role="status">
        {hint || (latest >= 0 ? "Latest contribution · " + list[latest] : "No contributions this year.")}
      </small>}
      {values.some(Boolean) && <details className={s.toggle}><summary>Contribution dates</summary><ul>{list.map((date,i)=>values[i]>0&&<li key={date}><time dateTime={date}>{date} UTC</time> · {countLabel(values[i],"contribution")}</li>)}</ul></details>}
    </section>
  );
}
