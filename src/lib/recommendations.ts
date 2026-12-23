export function topicWords(value: string) {
  const common = new Set([
    "with",
    "this",
    "that",
    "what",
    "from",
    "when",
    "there",
    "would",
    "which",
    "your",
    "have",
    "first",
    "where",
    "does",
    "them",
    "more",
    "about",
    "could",
    "should",
    "than",
    "into",
    "before",
    "after",
    "then",
    "some",
    "were",
    "just",
    "been",
    "their",
    "without",
    "other",
  ]);
  return [
    ...new Set((value.toLowerCase().match(/[\p{L}\p{N}]{4,36}/gu) ?? []).filter((w) => !common.has(w))),
  ].slice(0, 10);
}
export function diverse<T extends { username: string; club: string | null; id: string }>(
  rows: T[],
  author: string,
  club?: string,
) {
  const seen = new Set<string>();
  const unique = rows.filter((r) => {
    if (seen.has(r.username)) return false;
    seen.add(r.username);
    return true;
  });
  const preferred = unique.filter((r) => r.username !== author);
  const result = (preferred.length ? preferred : unique).slice(0, 3);
  if (club && result.length === 3 && result.every((r) => r.club === club)) {
    const cross = preferred.find((r) => r.club && r.club !== club);
    if (cross) result[2] = cross;
  }
  return result;
}
export function unexpected(rows: { id: string; interest: boolean }[], recent: string[], current?: string) {
  const pool = rows.filter((r) => r.id !== current);
  const fresh = pool.filter((r) => !recent.includes(r.id));
  const choices = fresh.length ? fresh : pool;
  const outside = choices.filter((r) => !r.interest);
  return (outside.length ? outside : choices).map((x) => x.id);
}

/** Keep real contributions first. Rotate ties once a day, never during a visit. */
export function varied<
  T extends {
    club?: string | null;
    format?: string | null;
    example?: boolean;
    username?: string;
    interest?: boolean;
    title: string;
  },
>(rows: T[], day: number, count: number) {
  const pool = rows.slice(day % rows.length).concat(rows.slice(0, day % rows.length));
  const picks: T[] = [];
  while (pool.length && picks.length < count) {
    const cost = (p: T) =>
      Number(!!p.example) * 40 +
      Number(!!p.username && picks.some((r) => r.username === p.username)) * 10 -
      Number(!!p.interest) * 3 +
      Number(!!p.club && picks.at(-1)?.club === p.club) * 8 +
      Number(picks.some((r) => r.club === p.club)) * 4 +
      Number(picks.some((r) => r.format === p.format)) * 2 +
      Number(p.title.length > 84 || ["Story", "Snippet"].includes(p.format ?? ""));
    const i = pool.reduce((best, p, j) => (cost(p) < cost(pool[best]) ? j : best), 0);
    picks.push(...pool.splice(i, 1));
  }
  return picks;
}

/** The server chooses once per visit. Do not replace links under the reader. */
export function welcome<
  T extends {
    title: string;
    excerpt?: string;
    replies?: number;
    format: string | null;
    club: string | null;
    username: string;
    example: boolean;
  },
>(rows: T[], offset: number) {
  const pool = rows.slice(offset).concat(rows.slice(0, offset));
  const picks: T[] = [];
  for (const formats of [
    ["Discussion"],
    ["Career"],
    ["Question", "Research", "Editorial", "Build log", "Peer review"],
  ]) {
    if (!pool.length) break;
    function score(p: T) {
      // Look for a shared situation, not simply a second-person question.
      const relatable =
        !picks.length &&
        (/\b(anyone else|do you ever|how often|who else|has anyone|does anyone)\b/i.test(p.title) ||
          /\b(home|school|college|campus|class|exam|students?|internship|office|meetings?|team|boss|job|teaching|friends?|family|neighbou?r|commute|bus|train|station|lunch|dinner|rent|shopping|weekend|phone|laptop|keyboard|photos?|games?|rain)\b/i.test(
            p.title + " " + (p.excerpt ?? "").slice(0, 120),
          ));
      return (
        Number(formats.includes(p.format ?? "Discussion")) * 10 +
        Number(!p.example) * 4 +
        Number(relatable) * 3 +
        Number((p.replies??0)>0) * 1.5 +
        Number(!!p.excerpt && p.excerpt.length>=55 && p.title.length>14 && p.title.length<84) -
        Number(p.title.endsWith("?") && !!picks.at(-1)?.title.endsWith("?")) * 7 -
        Number(picks.some((r) => r.username === p.username)) * 16 -
        Number(!!p.club && p.club === picks.at(-1)?.club) * 13 -
        Number(!!p.club && p.club === picks[0]?.club) * 2
      );
    }
    const best = pool.reduce((i, p, j) => (score(p) > score(pool[i]) ? j : i), 0);
    picks.push(...pool.splice(best, 1));
  }
  return picks;
}

const connections = [
  [
    "How surfaces change movement",
    /\b(carpet|thresholds?|pavement|flooring|wheels?|slopes?|ramps?|curbs?)\b/i,
  ],
  ["What changes when someone watches", /\b(observers?|watching|watched|sitter|observed|self-conscious)\b/i],
  ["Measuring time", /\b(timestamps?|latency|tempo|metronome|synchroni[sz]e|timing|clocks?)\b/i],
  ["Who gets counted", /\b(sampling|samples?|respondents?|surveys?|denominator|sold out|selection bias)\b/i],
  ["Designing for hands", /\b(knuckles?|wrist|handles?|grip|left-handed|thumbs?|fingertips?)\b/i],
  ["What gets lost at handoff", /\b(handoffs?|handovers?|shift change|on-call)\b/i],
  ["Where your eye goes first", /\b(focal point|visual hierarchy|leading lines|eye tracking|first glance)\b/i],
  ["Getting the spacing right", /\b(kerning|tolerances?|letter spacing|clearance fit|line spacing)\b/i],
  ["Tracking down noise", /\b(hum|hiss|vibrations?|rattle|buzzing|interference)\b/i],
] as const;
export function perspective<
  T extends { id: string; username: string; club: string | null; title: string; excerpt: string },
>(source: { id: string; username: string; club?: string | null; title: string; body: string }, rows: T[]) {
  if (!source.club) return;
  for (const [why, pattern] of connections) {
    if (!pattern.test(source.title + " " + source.body.slice(0, 420))) continue;
    const match = rows.find(
      (r) =>
        r.id !== source.id &&
        r.club &&
        r.club !== source.club &&
        r.username !== source.username &&
        pattern.test(r.title + " " + r.excerpt),
    );
    if (match) return { why, match };
  }
}

/** Keep ranked member posts, then fill from less recently listed subjects. */
export function discoveryMix<T extends {id:string; example?:boolean; club?:string|null; username:string; format?:string|null; title:string; interest?:boolean}>(
  candidates:T[], latest:Set<string>, limit:number
){
 const pool=[...new Map(candidates.map(p=>[p.id,p])).values()];
 const picks:T[]=[];
 const topics=new Map(pool.map(p=>[p.id,topicWords(p.title)]));
 while(pool.length && picks.length<limit){
  const last=picks.at(-1);
  function cost(p:T){
   return Number(!!p.example)*100+Number(latest.has(p.id))*8-Number(!!p.interest)*10+
     Number(p.username===last?.username)*35+Number(!!p.club&&p.club===last?.club)*24+
     picks.filter(x=>x.username===p.username).length*14+
     picks.filter(x=>x.club&&x.club===p.club).length*4+
     Number(last&&topics.get(last.id)?.some(w=>topics.get(p.id)?.includes(w))||false)*9+
     Number(!!last&&last.format===p.format)*2;
  }
  const i=pool.reduce((best,p,j)=>cost(p)<cost(pool[best])?j:best,0);
  picks.push(...pool.splice(i,1));
 }
 return picks;
}
