export type Development = { id: string; text: string; href: string; at: string };
export function groupDevelopments(rows: Development[]) {
  const sorted = rows
    .filter((r) => Number.isFinite(Date.parse(r.at)))
    .sort((a, b) => b.at.localeCompare(a.at) || a.id.localeCompare(b.id));
  const byPost = new Map<string, Development>();
  for (const row of sorted) if (!byPost.has(row.id)) byPost.set(row.id, row);
  return [...byPost.values()];
}
