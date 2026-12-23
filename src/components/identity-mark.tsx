// Small-scale marks drawn on one 32-unit grid. Only the public handle
// contributes to an avatar. No account identifiers or private aliases.
const marks = {
  aperture: (
    <>
      <circle cx="16" cy="16" r="13.25" />
      {[0, 60, 120, 180, 240, 300].map((a) => (
        <path key={a} d="M3.2 12H18.31" transform={"rotate(" + a + " 16 16)"} />
      ))}
    </>
  ),
  blueprint: (
    <>
      <path d="M3 7H29M3 25H29M7 3V29M25 3V29M7 17L17 7M7 25L25 7M15 25L25 15" />
      <path strokeWidth="1.2" d="M12 7V3M20 25V29" />
    </>
  ),
  entropy: (
    <>
      {[0, 1, 2, 3].map((i) => (
        <path
          key={i}
          d={["M4 6H12L18 26H28", "M4 13H9L21 6H28", "M4 20H12L20 12H28", "M4 26H9L18 19H28"][i]}
        />
      ))}
    </>
  ),
  foundry: (
    <>
      <path d="M3 5H29L24 12H19V18L24 24V27H8V24L13 18V12H8ZM8 12H24M10 23H22" />
      <path d="M16 12V18" />
    </>
  ),
  kernel: (
    <>
      <path d="M16 2 28 9V23L16 30 4 23V9ZM16 7 23.5 11.5V20.5L16 25 8.5 20.5V11.5Z" />
      <path fill="currentColor" d="M16 13 19 14.5V17.5L16 19 13 17.5V14.5Z" />
    </>
  ),
  latent: (
    <>
      {[0, 4, 8, 12, 16].map((i) => (
        <path key={i} d="M3 8Q9 14 16 7T29 8" transform={"translate(0 " + i + ")"} />
      ))}
    </>
  ),
  meridian: (
    <>
      <circle cx="16" cy="16" r="13" />
      <ellipse cx="16" cy="16" rx="6" ry="13" />
      <path d="M3 16H29M6 8Q16 12 26 8M6 24Q16 20 26 24" />
    </>
  ),
  outlier: (
    <>
      {Array.from({ length: 12 }, (_, i) => (
        <circle key={i} cx={5 + (i % 4) * 6} cy={14 + Math.floor(i / 4) * 6} r="1.1" fill="currentColor" />
      ))}
      <circle cx="26" cy="5" r="3" />
    </>
  ),
  parallax: (
    <>
      <path d="M3 9 18 3V22L3 28ZM14 10 29 4V23L14 29Z" />
      <path d="M11 6V24M21 8V26" strokeWidth="1.2" />
    </>
  ),
  syntax: <path d="M10 8 3 16 10 24M22 8 29 16 22 24M19 4 13 28" strokeWidth="2.8" />,
};
function hash(key: string) {
  let n = 5381;
  for (const c of key.toLowerCase()) n = Math.imul(n, 33) ^ c.charCodeAt(0);
  return n >>> 0;
}
export function Avatar({ name, size = 32 }: { name: string; size?: number }) {
  const bits = hash(name);
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 32 32"
      style={{ flex: "none", borderRadius: "28%", background: "var(--inset)" }}
      fill="currentColor"
    >
      {Array.from({ length: 25 }, (_, i) => {
        const x = i % 5,
          y = Math.floor(i / 5),
          v = 1 << (Math.min(x, 4 - x) + y * 3);
        return bits & v ? (
          <rect
            key={i}
            x={6 + x * 4}
            y={6 + 4 * y}
            width={4.15}
            height={4.15}
            rx={bits & (v << 14) ? 1.6 : 0.2}
          />
        ) : null;
      })}
    </svg>
  );
}
export function Emblem({ slug, size = 24 }: { slug: string; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      aria-hidden="true"
      viewBox="0 0 32 32"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ flex: "none" }}
    >
      {Object.hasOwn(marks, slug) ? (
        marks[slug as keyof typeof marks]
      ) : (
        <path d={"M16 2 29 16 16 30 3 16ZM8 16L16 " + (8 + (hash(slug) % 8)) + " 24 16 16 24Z"} />
      )}
    </svg>
  );
}
