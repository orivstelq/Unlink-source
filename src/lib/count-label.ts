export function countLabel(value: number, singular: string) {
  return value + " " + singular + (value === 1 ? "" : "s");
}
