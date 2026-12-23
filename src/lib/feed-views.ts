export const feedViews = [
  ["", "Latest"],
  ["discover", "For you"],
  ["linked", "Linked"],
  ["trending", "Trending"],
] as const;

export function feedPath(view: (typeof feedViews)[number][0]) {
  return view ? "/feed?view=" + view : "/feed";
}
