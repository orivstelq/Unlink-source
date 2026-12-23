"use client";
import {useCodeWrap} from "./use-code-wrap";
import { useRef, useState } from "react";
import { Check, ChevronDown, ChevronUp, Copy, Maximize2, WrapText, X } from "lucide-react";
import s from "./network.module.css";

import {matches} from "@/lib/code-diff";
export function Code({
  source,
  lang,
  against,
  previous = false,
}: {
  source: string;
  lang: string;
  against?: string;
  previous?: boolean;
}) {
  const [message, setMessage] = useState(""),
    [wrap, setWrap, auto] = useCodeWrap(),
    [expanded, expand] = useState(true),
    [full, fullscreen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const lines = source.split("\n"),
    stable = against === undefined ? null : matches(lines, against.split("\n"));
  const diff = previous ? "Removed" : "Added";
  const tools = (inside = false) => (
    <header>
      <strong>{lang}</strong>
      <button
        type="button"
        aria-label="Wrap lines"
        title="Wrap lines"
        aria-pressed={wrap}
        onClick={() => setWrap(!wrap)}
      >
        <WrapText size={17} aria-hidden="true" />
      </button>
      <button
        type="button"
        aria-label="Copy"
        title="Copy code"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(source);
            setMessage("Copied");
          } catch {
            setMessage("Select the text to copy");
          }
        }}
      >
        {message === "Copied" ? <Check size={17} /> : <Copy size={17} aria-hidden="true" />}
      </button>
      {inside ? (
        <button type="button" aria-label="Close full screen" onClick={() => dialog.current?.close()}>
          <X size={18} aria-hidden="true" />
        </button>
      ) : (
        <>
          <button
            type="button"
            aria-label="Full screen"
            title="Full screen"
            onClick={() => {
              fullscreen(true);
              dialog.current?.showModal();
            }}
          >
            <Maximize2 size={16} aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label={expanded ? "Collapse code" : "Expand code"}
            aria-expanded={expanded}
            onClick={() => expand(!expanded)}
          >
            {expanded ? (
              <ChevronUp size={17} aria-hidden="true" />
            ) : (
              <ChevronDown size={17} aria-hidden="true" />
            )}
          </button>
        </>
      )}
    </header>
  );
  const content = (
    <>
      <small role="status">{message}</small>
      {stable && (
        <small>
          {lines.length - stable.size} {previous ? "removed" : "added"} or changed
        </small>
      )}
      <pre tabIndex={0} aria-label={lang + " code"} data-wrap={auto?"auto":wrap}>
        {lines.map((line, i) => {
          const changed = stable && !stable.has(i);
          return (
            <code key={i} data-changed={changed}>
              <i aria-hidden="true">
                {changed ? (previous ? "−" : "+") : ""}
                {i + 1}
              </i>
              {changed && (
                <span className="visually-hidden">
                  {diff} line {i + 1}{" "}
                </span>
              )}
              {line
                .split(
                  /(\b(?:await|async|function|def|return|const|for|let|var|in|while|if|else|match|class|static|import|from|int|void|fn|func|select|filter|as|order|by|where|group|end|join|struct|double|public|private|package|true|false|none|null|use|mut|impl|type|export|try|catch|except|elif|with|case|switch|new|break|continue)\b|"[^"]*"|'[^']*'|\/\/.*$|#.*$)/gi,
                )
                .map((t, j) =>
                  j % 2 ? /^["'/#]/.test(t) ? <em key={j}>{t}</em> : <strong key={j}>{t}</strong> : t,
                )}
              {"\n"}
            </code>
          );
        })}
      </pre>
    </>
  );
  return (
    <div className={s.code}>
      {tools()}
      {expanded && !full && content}
      <dialog
        className={s.fullCode}
        ref={dialog}
        aria-label={lang + " source"}
        onClose={() => fullscreen(false)}
      >
        {full && (
          <>
            {tools(true)}
            {content}
          </>
        )}
      </dialog>
    </div>
  );
}
