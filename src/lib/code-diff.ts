// Match unmodified lines across insertions. Bound work on pathological snippets.
export function matches(lines: string[], other: string[]) {
  const stable = new Map<number, number>();
  let i = 0,
    j = 0,
    n = lines.length,
    m = other.length;
  while (i < n && j < m && lines[i] === other[j]) {
    stable.set(i++, j);
    j++;
  }
  while (n > i && m > j && lines[n - 1] === other[m - 1]) {
    stable.set(--n, m - 1);
    m--;
  }
  if (i === n || j === m || (n - i) * (m - j) > 250000) return stable;
  const rows = Array.from({ length: n - i + 1 }, () => new Uint16Array(m - j + 1));
  const a = i,
    b = j;
  for (let x = n - 1; x >= i; x--)
    for (let y = m - 1; y >= j; y--) {
      const r = x - a,
        c = y - b;
      rows[r][c] = lines[x] === other[y] ? 1 + rows[r + 1][c + 1] : Math.max(rows[r + 1][c], rows[r][c + 1]);
    }
  while (i < n && j < m) {
    if (lines[i] === other[j]) {
      stable.set(i++, j);
      j++;
    } else if (rows[i - a + 1][j - b] >= rows[i - a][j - b + 1]) i++;
    else j++;
  }
  return stable;
}

export function unified(before: string, after: string) {
  const lines = before.split("\n"),
    other = after.split("\n");
  const stable = matches(lines, other);
  const rows: { type: "Removed" | "Added" | "Unchanged"; line: string; number: number }[] = [];
  let next = 0;
  for (let i = 0; i < lines.length; i++) {
    const index = stable.get(i);
    if (index === undefined) {
      rows.push({ type: "Removed", line: lines[i], number: i + 1 });
      continue;
    }
    while (next < index) rows.push({ type: "Added", number: next + 1, line: other[next++] });
    rows.push({ type: "Unchanged", number: ++next, line: lines[i] });
  }
  while (next < other.length) rows.push({ type: "Added", number: next + 1, line: other[next++] });
  return rows;
}
