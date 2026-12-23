// Normal reading dates use the browser zone. Explicit zones are useful to
// callers rendering the same instant in a fixed calendar, and in tests.
export function readingDates(timeZone?: string, locale?: string) {
  const short = new Intl.DateTimeFormat(locale, { timeZone, month: "short", day: "numeric" });
  const full = new Intl.DateTimeFormat(locale, { timeZone, month: "short", day: "numeric", year: "numeric" });
  const exact = new Intl.DateTimeFormat(locale, {
    timeZone,
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });
  return { short, full, exact };
}
