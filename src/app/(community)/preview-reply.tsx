import { excerpt } from "@/lib/excerpt";
import type { replyPreviews } from "@/server/community/recommendations";
import reading from "./reading.module.css";

export function PreviewReply({
  id,
  previews,
}: {
  id: string;
  previews: Awaited<ReturnType<typeof replyPreviews>>;
}) {
  const preview = previews.get(id);
  if (!preview) return null;
  return (
    <a className={reading.previewReply} href={"/posts/" + id + "?reply="+preview.id+"#reply-" + preview.id}>
      {preview.example && "Founding reply · "}
      {preview.author && "Author · "}@{preview.username} · {excerpt(preview.excerpt, 150)}
    </a>
  );
}
