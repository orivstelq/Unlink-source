export function split(body: string) {
  const m = body.match(/^\s*([\s\S]*?)`{3}([^\n]+)\n([\s\S]*?)\n`{3}\s*$/);
  return m ? { lang: m[2], code: m[3], notes: m[1].trim() } : { lang: "Text", code: body, notes: "" };
}
export function reviewedLines(body: string, range: string) {
  if (!/^[1-9]\d{0,3}(-[1-9]\d{0,3})?$/.test(range)) return null;
  const [first, last = first] = range.split("-").map(Number),
    lines = split(body).code.split("\n");
  if (last < first || last > lines.length) return null;
  return lines
    .slice(first - 1, last)
    .map((line, i) => first + i + "  " + line)
    .join("\n");
}
