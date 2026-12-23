import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { renderToStaticMarkup as render } from "react-dom/server";
const css = registerHooks({
  load(url, context, next) {
    if (url.endsWith("/network.module.css"))
      return { format: "module", source: "export default {}", shortCircuit: true };
    return next(url, context);
  },
});
const { Prose } = await import("../src/app/(community)/prose");
const { Calendar } = await import("../src/app/(community)/calendar");
css.deregister();

test("Markdown renders code and HTTPS references without active HTML or embedded images", () => {
  const body = [
    "# Notes",
    "> Quoted",
    "- Text",
    "<script>alert(1)</script>",
    "![img](https://example.org/p.png)",
    "[bad](javascript:alert(1))",
    "[read](https://example.org/paper)",
    "\x60\x60\x60js\nconst x='<img src=x onerror=alert(1)>'\n\x60\x60\x60",
  ].join("\n\n");
  const html = render(<Prose text={body} />);
  assert.doesNotMatch(html, /<(img|script|iframe)|href="javascript:/);
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /<blockquote>/);
  assert.match(html, /<a href="https:\/\/example.org\/paper" rel="noreferrer nofollow ugc"/);
  assert.equal(html.match(/<a /g)?.length, 1);
  assert.match(html, /<pre/);
});
test("keyboard calendar starts at January 1, includes leap day and exposes honest totals", () => {
  const html = render(<Calendar today="2024-12-01" days={{ "2024-01-01": 2, "2024-02-29": 3, "2023-12-31": 5 }} />);
  assert.equal(html.match(/<button /g)?.length, 366);
  assert.match(html,/data-day="335" aria-current="date"/);
  assert.match(html, /2024-01-01 UTC · 2 contributions/);
  assert.match(html, /2024-02-29 UTC · 3 contributions/);
  assert.match(html, /5 contributions · 2 active days/);
  assert.doesNotMatch(html, /2023-12-31/);
});
