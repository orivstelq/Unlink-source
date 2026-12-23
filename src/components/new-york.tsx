import "server-only";
let reading: { until: number; load: Promise<number | null> } | undefined;
async function temperature() {
  const r = await fetch("https://api.weather.gov/stations/KNYC/observations/latest", {
    headers: { "User-Agent": "Unlink community (local time and weather)", Accept: "application/geo+json" },
    signal: AbortSignal.timeout(1600),
    cache: "no-store",
  });
  if (!r.ok) return null;
  const { properties: p } = await r.json();
  const c = p?.temperature?.value;
  return p?.temperature?.unitCode === "wmoUnit:degC" &&
    Number.isFinite(c) &&
    Math.abs(Date.now() - Date.parse(p.timestamp)) < 10800000
    ? Math.round(c * 1.8 + 32)
    : null;
}
function cachedTemperature() {
  if (!reading || Date.now() >= reading.until)
    reading = { until: Date.now() + 1800000, load: temperature().catch(() => null) };
  return reading.load;
}
export async function NewYork() {
  const degrees = await cachedTemperature();
  const time = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date());
  return (
    <small>
      New York · {time}{degrees !== null && " · " + degrees + "°F"}
    </small>
  );
}
