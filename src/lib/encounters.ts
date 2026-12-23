// A short-lived hint for ordering public suggestions. No account or content data.
export class ExposureWindow {
  private readonly deadlines = new Map<string, number>();

  record(id: string, signal: "visible" | "opened" | "saved" | "read", now: number) {
    const minutes = { visible: 4, opened: 10, saved: 15, read: 20 }[signal];
    const expiry = Math.max(this.deadlines.get(id) ?? 0, now + minutes * 60_000);
    this.deadlines.delete(id);
    this.deadlines.set(id, expiry);
    if (this.deadlines.size > 64) this.deadlines.delete(this.deadlines.keys().next().value!);
  }

  recent(now: number) {
    for (const [id, until] of this.deadlines) if (until <= now) this.deadlines.delete(id);
    return [...this.deadlines.keys()];
  }

  clear() {
    this.deadlines.clear();
  }
}
