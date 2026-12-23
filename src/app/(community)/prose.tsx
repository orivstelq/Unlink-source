import { Code } from "./code";
import s from "./network.module.css";

// Only construct known React elements. HTML, math and unrecognized syntax stay text.
function inline(text: string) {
  return text
    .split(/(\x60[^\x60\n]+\x60|\*\*[^*\n]+\*\*|!?\[[^\]\n]+\]\(https:\/\/[^\s)]+\)|https:\/\/[^\s<>()]+)/g)
    .map((part, i) => {
      if (i % 2 === 0 || part.startsWith("!")) return part;
      if (part.startsWith("**")) return <strong key={i}>{part.slice(2, -2)}</strong>;
      if (part.startsWith("`")) return <code key={i}>{part.slice(1, -1)}</code>;
      const label = part.match(/^\[(.+?)\]\((.+)\)$/);
      const href = label?.[2] ?? part;
      if (!URL.canParse(href) || new URL(href).protocol !== "https:" || new URL(href).username) return part;
      return (
        <a href={href} key={i} rel="noreferrer nofollow ugc">
          {label?.[1] ?? part}
        </a>
      );
    });
}
export function Prose({ text }: { text: string }) {
  return (
    <div className={s.prose}>
      {text.split(/(`{3}[^\n]*\n[\s\S]*?\n`{3})/g).map((part, i) => {
        if (i % 2)
          return (
            <Code
              key={i}
              lang={part.slice(3, part.indexOf("\n")).slice(0, 24)}
              source={part.slice(part.indexOf("\n") + 1, -4)}
            />
          );
        return part.split(/\n\n+|\n(?=[#>]|[-*] )/).map((p, j) =>
          !p.trim() ? null : /^#{1,4} /.test(p) ? (
            <h3 key={i + "-" + j}>{inline(p.replace(/^#+ /, ""))}</h3>
          ) : p.startsWith("> ") ? (
            <blockquote key={i + "-" + j}>{inline(p.slice(2))}</blockquote>
          ) : /^[-*] /.test(p) ? (
            <ul key={i + "-" + j}>
              <li>{inline(p.slice(2))}</li>
            </ul>
          ) : (
            <p key={i + "-" + j}>{inline(p)}</p>
          ),
        );
      })}
    </div>
  );
}
