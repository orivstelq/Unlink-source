/** Text nodes only. Strip fences before clipping, including a partial SQL prefix. */
export function excerpt(source: string, limit = 160): string {
  if (limit < 1) return "";
  const lines: string[] = [];
  let fence = "";
  for (const line of source.slice(0, 8192).toWellFormed().split(/\r?\n/)) {
    const clean = line.trim().replace(/^(?:>\s*)+/, "");
    if (fence) {
      if (clean.startsWith(fence)) fence = "";
      continue;
    }
    const start = clean.match(/^(?:`{3,}|~{3,})/)?.[0];
    if (start) {
      if (!clean.includes(start, start.length)) fence = start;
      continue;
    }
    lines.push(clean.replace(/^(?:#{1,6}|[-+*]|\d+[.)])\s+/, ""));
  }
  const text =
    lines
      .join(" ")
      .replace(/!?\[([^\]\n]{1,512})\]\((?:[^()\n]|\([^()]*\))*(?:\)|$)/g, "$1")
      .replace(/(?<![\w])<\/?[a-z][^<>]{0,512}>/gi, "")
      .replace(/https?:\/\/[^\s<>]+/gi, (url) => {
        try {
          return new URL(url).hostname;
        } catch {
          return "";
        }
      })
      .replace(/[`]+|\*\*|~~/g, "")
      .replace(/(?<![\p{L}\p{N}])([_*]{1,2})([^_*]{1,400})\1(?![\p{L}\p{N}])/gu, "$2")
      .replace(/\s+/g, " ")
      .trim() || (source.includes("```") || source.includes("~~~") ? "Code snippet" : "");
  if (text.length <= limit) return text;
  let head = "";
  for (const { segment } of new Intl.Segmenter("en").segment(text)) {
    if (head.length + segment.length >= limit) break;
    head += segment;
  }
  const space = head.lastIndexOf(" ");
  if (text[head.length] !== " " && space > limit * 0.55) head = head.slice(0, space);
  const sentence = head.match(/^.*[.!?](?=\s|$)/u)?.[0];
  if (sentence && sentence.length >= limit * 0.5) return sentence.replace(/\.{2,}$/, "…");
  const clean = head.replace(/\s+(?:and|or|but|the|an?|with|to|of|for)\s*$/iu, "");
  return clean.replace(/[\s.,;:…!?-]+$/u, "") + "…";
}
