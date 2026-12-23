"use client";
import Link from "next/link";
import { LocalTime } from "@/components/local-time";
import { Prose } from "./prose";
import { change } from "./member-controls";
import type { Network } from "@/server/community/network";
import social from "./social.module.css";
import { ChevronDown, SquarePen } from "lucide-react";
import { VideoAttachment } from "./video-attachment";
import type { VideoInput } from "@/lib/video-policy";
import { ImageAttachments } from "./image-attachments";
import type { PostImageInput } from "@/lib/media-policy";
import { useCallback, useLayoutEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { UUID_PATTERN, validatePostInput, type PostInput } from "@/lib/post-policy";
import type { PublicRoom } from "@/types/public";
import styles from "./community.module.css";
import reading from "./reading.module.css";
export type Viewer = "guest" | "onboarding" | "member" | "unavailable";
export function RefreshFeed() {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button
      className={`${styles.button} ${styles.secondary}`}
      disabled={pending}
      onClick={() => start(() => router.refresh())}
    >
      {pending ? "Refreshing…" : "Refresh"}
    </button>
  );
}
export function PostComposer({
  state,
  rooms,
  selected,
  viewer,
  basePath,
  company,
  profileId,
  mediaEnabled = false,
  videoEnabled = false,
  startOpen = false,
  initialFormat = "Discussion",
}: {
  startOpen?: boolean;
  initialFormat?: "Discussion" | "Peer review";
  state?: Network;
  profileId?: string;
  mediaEnabled?: boolean;
  videoEnabled?: boolean;
  company?: { slug: string; name: string };
  rooms: PublicRoom[];
  selected?: string;
  viewer: Viewer;
  basePath: string;
}) {
  const router = useRouter();
  const [format, setFormat] = useState<string>(initialFormat),
    [preview, setPreview] = useState(""),
    [club, setClub] = useState("");
  const clubs = Object.entries(state?.roles ?? {}).filter(([, role]) =>
    ["captain", "deputy", "member"].includes(role),
  );
  const inFlight = useRef(false);
  const retry = useRef<{ input: string; id: string } | null>(null);
  const notice = useRef<HTMLParagraphElement>(null);
  const disclosure = useRef<HTMLDetailsElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const [images, setImages] = useState<PostImageInput[]>([]),
    [uploadBusy, setUploadBusy] = useState(false),
    [imageEpoch, setImageEpoch] = useState(0),
    [accountChanged, setAccountChanged] = useState(false);
  const [video, setVideo] = useState<VideoInput>(),
    [videoBusy, setVideoBusy] = useState(false),
    [videoActive, setVideoActive] = useState(false);
  const videoState = useCallback((value: VideoInput | undefined, busy: boolean, active: boolean) => {
    setVideo(value);
    setVideoBusy(busy);
    setVideoActive(active);
  }, []);
  const imageState = useCallback((value: PostImageInput[], busy: boolean) => {
    setImages(value);
    setUploadBusy(busy);
  }, []);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);
  const [publishedId, setPublishedId] = useState<string>();
  const changed = useCallback(() => {
    formRef.current?.reset();
    setPreview("");
    setClub("");
    setFormat("Discussion");
    setImageEpoch((n) => n + 1);
    setImages([]);
    setVideo(undefined);
    setVideoBusy(false);
    setVideoActive(false);
    setUploadBusy(false);
    setAccountChanged(true);
    setMessage("Your sign-in changed. Reload before publishing.");
    setFailed(true);
  }, []);
  useLayoutEffect(() => {
    const status = notice.current;
    if (!message || !status) return;
    if (failed) {
      status.focus();
      return;
    }
    status.focus({ preventScroll: true });
    const scrollToConfirmation = () => status.scrollIntoView({ block: "start", behavior: "instant" });
    scrollToConfirmation();
    const pane = status.closest("main");
    if (!pane || !publishedId || document.getElementById(`post-${publishedId}`)) return;

    // The refreshed post can arrive after focus moves to the confirmation.
    const observer = new MutationObserver(() => {
      if (!document.getElementById(`post-${publishedId}`)) return;
      observer.disconnect();
      if (document.activeElement === status) scrollToConfirmation();
    });
    const stop = () => observer.disconnect();
    status.addEventListener("blur", stop, { once: true });
    observer.observe(pane, { childList: true, subtree: true });
    return () => {
      stop();
      status.removeEventListener("blur", stop);
    };
  }, [failed, message, publishedId]);
  useLayoutEffect(() => {
    const node = disclosure.current,
      summary = node?.querySelector("summary");
    function open() {
      if (node) {
        node.open = true;
        node.querySelector("input[name=title]")?.scrollIntoView({ block: "center" });
        node.querySelector<HTMLInputElement>("input[name=title]")?.focus({ preventScroll: true });
      }
    }
    function fromHash() {
      if (location.hash === "#compose-heading") open();
    }
    summary?.addEventListener("compose", open);
    window.addEventListener("hashchange", fromHash);
    if (startOpen) open();
    else fromHash();
    return () => {
      summary?.removeEventListener("compose", open);
      window.removeEventListener("hashchange", fromHash);
    };
  }, [startOpen]);
  const draftKey = "unlink:post-text:" + profileId + ":" + basePath;
  function forgetText() {
    try {
      sessionStorage.removeItem(draftKey);
    } catch {
      /* No storage. */
    }
  }
  const [draftNotice, draftStatus] = useState("");
  async function manageDraft(action: "save" | "load" | "clear") {
    const form = formRef.current;
    if (!profileId || !form || accountChanged || inFlight.current) return;
    if (action === "clear") {
      forgetText();
      draftStatus("Draft cleared.");
      return;
    }
    try {
      const r = await fetch("/api/me", { cache: "no-store", signal: AbortSignal.timeout(8000) });
      if (!r.ok || (await r.json()).id !== profileId) {
        changed();
        return;
      }
      if (formRef.current !== form || inFlight.current) return;
      const title = form.querySelector<HTMLInputElement>("input[name=title]")!;
      const body = form.querySelector<HTMLTextAreaElement>("textarea[name=body]")!;
      if (action === "save") {
        sessionStorage.setItem(draftKey, JSON.stringify([title.value, body.value]));
        draftStatus("Title and text saved in this tab.");
      } else {
        const data = JSON.parse(sessionStorage.getItem(draftKey) ?? "null");
        if (
          !Array.isArray(data) ||
          data.length !== 2 ||
          data.some((v) => typeof v !== "string" || v.length > 10000)
        )
          return draftStatus("No text draft in this tab.");
        if ((title.value || body.value) && !window.confirm("Replace the current title and text?")) return;
        [title.value, body.value] = data;
        setPreview("");
        draftStatus("Text restored. Check the destination and any attachments.");
        title.focus();
      }
    } catch {
      draftStatus("Couldn’t access this draft. Check your connection and browser storage.");
    }
  }
  function insert(before: string, after = "") {
    setPreview("");
    const body = formRef.current?.querySelector<HTMLTextAreaElement>("textarea[name=body]");
    if (!body) return;
    const start = body.selectionStart,
      end = body.selectionEnd;
    body.setRangeText(before + body.value.slice(start, end) + after, start, end, "end");
    body.focus();
    body.setSelectionRange(start + before.length, end + before.length);
    setPreview("");
  }
  if (viewer !== "member")
    return (
      <p className={styles.notice}>
        {viewer === "guest" ? (
          <>
            <Link href="/sign-in">Sign in</Link> to share a post.
          </>
        ) : viewer === "onboarding" ? (
          <>
            <Link href="/onboarding">Choose your public username</Link> before posting.
          </>
        ) : (
          "Posting is temporarily unavailable. You can still browse public conversations."
        )}
      </p>
    );
  if (!rooms.length) return <p>No Rooms are open for posting right now.</p>;
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current || uploadBusy || videoBusy || accountChanged) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    let input: PostInput;
    try {
      input = validatePostInput({
        roomSlug: data.get("roomSlug"),
        title: data.get("title"),
        body: data.get("body"),
        ...(video
          ? { attachments: [...images.map((image) => ({ ...image, kind: "image" as const })), video] }
          : images.length
            ? { images }
            : {}),
        ...(company ? { companySlug: company.slug } : {}),
      });
    } catch (error) {
      setFailed(true);
      setMessage(error instanceof Error ? error.message : "Check your post.");
      return;
    }
    const extra = profileId && !company && (format !== "Discussion" || club);
    const extended = {
      title: input.title,
      body: input.body,
      room: input.roomSlug,
      format,
      club,
      deadline: String(data.get("deadline") ?? ""),
    };
    const payload = JSON.stringify(extra ? extended : input);
    if (!retry.current || retry.current.input !== payload)
      retry.current = { input: payload, id: crypto.randomUUID() };
    inFlight.current = true;
    setPending(true);
    setMessage("");
    try {
      if (extra && profileId) {
        const result = await change(profileId, "write", { ...extended, request: retry.current.id });
        if (!result.id) throw Error("Check the post and try again.");
        retry.current = null;
        forgetText();
        draftStatus("");
        form.reset();
        setPreview("");
        setClub("");
        setFormat("Discussion");
        router.push("/posts/" + result.id);
        return;
      }
      const response = await fetch("/api/posts", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": retry.current.id,
          ...(profileId ? { "X-Unlinked-Profile": profileId } : {}),
        },
        body: payload,
      });
      const result = await response.json();
      if (
        response.status === 409 &&
        typeof result.message === "string" &&
        result.message.startsWith("Your sign-in changed")
      )
        changed();
      if (!response.ok)
        throw new Error(
          typeof result.message === "string"
            ? result.message
            : "Your post could not be confirmed. Retry safely.",
        );
      retry.current = null;
      const postId: unknown = result.post?.id;
      setPublishedId(typeof postId === "string" && UUID_PATTERN.test(postId) ? postId : undefined);
      forgetText();
      draftStatus("");
      form.reset();
      setPreview("");
      setImageEpoch((n) => n + 1);
      setImages([]);
      setVideo(undefined);
      setVideoBusy(false);
      setVideoActive(false);
      setFailed(false);
      setMessage("Post published.");
      if (disclosure.current) disclosure.current.open = false;
      router.replace(basePath, { scroll: false });
      router.refresh();
    } catch (error) {
      setFailed(true);
      setMessage(
        error instanceof Error
          ? error.message
          : "Your post could not be confirmed. Retry the same post safely.",
      );
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }
  return (
    <section aria-labelledby="compose-heading">
      <details ref={disclosure} className={reading.composer}>
        <summary id="compose-heading">
          <SquarePen size={17} aria-hidden="true" />
          {pending || uploadBusy || videoBusy ? "Post in progress" : "New post"}
          <ChevronDown size={16} aria-hidden="true" />
        </summary>
        <p className={reading.privacy}>
          Public under your username. <Link href="/guidelines">Guidelines</Link>
          {state && (
            <>
              {" "}
              · {state.left} of {state.limit} posts left
              {state.next && (
                <>
                  {" "}
                  · Next slot{" "}
                  <LocalTime value={state.next} />
                </>
              )}
            </>
          )}
        </p>
        {company && (
          <p>
            About {company.name}. Share personal experiences, not confidential or identifying information.
            Company association does not verify employment.
          </p>
        )}
        <form ref={formRef} onSubmit={submit} aria-busy={pending || uploadBusy || videoBusy}>
          {!company && (
            <>
              <label>
                Post type
                <select
                  aria-label="Post type"
                  value={format}
                  disabled={pending || !!images.length || videoActive}
                  onChange={(e) => setFormat(e.target.value)}
                >
                  {[
                    "Discussion",
                    "Question",
                    "Research",
                    "Build log",
                    "Peer review",
                    "Poll",
                    "Time capsule",
                    ...(club ? ["Challenge"] : []),
                  ].map((f) => (
                    <option key={f}>{f}</option>
                  ))}
                </select>
              </label>
              <div className={social.choices}>
                <Link href={"/posts/new?kind=field-note" + (selected ? "&room=" + selected : "")}>
                  Field Note
                </Link>
                <Link href={"/posts/new?kind=crossroads" + (selected ? "&room=" + selected : "")}>
                  Crossroads
                </Link>
                <Link href="/workbench">Snippet</Link>
                <Link href="/stories/new">Story</Link>
                <Link href="/interviews/new">Interview</Link>
              </div>
              {!!clubs.length && (
                <label>
                  Club
                  <select
                    value={club}
                    onChange={(e) => {
                      setClub(e.target.value);
                      if (!e.target.value && format === "Challenge") setFormat("Discussion");
                    }}
                    disabled={pending || !!images.length || videoActive}
                  >
                    <option value="">No club</option>
                    {clubs.map(([k]) => (
                      <option key={k}>{k}</option>
                    ))}
                  </select>
                </label>
              )}
              {["Challenge", "Time capsule"].includes(format) && (
                <label>
                  Review date or deadline (UTC)
                  <input required type="date" name="deadline" />
                </label>
              )}
            </>
          )}
          <label>
            Room
            <select name="roomSlug" defaultValue={selected ?? rooms[0].slug} disabled={pending} required>
              {rooms.map((room) => (
                <option key={room.id} value={room.slug}>
                  {room.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Title
            <input name="title" required disabled={pending} aria-describedby="title-limit" />
          </label>
          <small id="title-limit">Up to 150 characters.</small>
          <div className={social.editorTools}>
            <button type="button" disabled={pending} onClick={() => insert("**", "**")}>
              <strong>Bold</strong>
            </button>
            <button type="button" disabled={pending} onClick={() => insert("\x60", "\x60")}>
              Code
            </button>
            <button type="button" disabled={pending} onClick={() => insert("\n> ")}>
              Quote
            </button>
            <button
              type="button"
              onClick={() =>
                setPreview(
                  preview
                    ? ""
                    : formRef.current?.querySelector("textarea")?.value || "Write something first.",
                )
              }
            >
              {preview ? "Hide preview" : "Preview"}
            </button>
          </div>
          {preview && (
            <section aria-label="Preview">
              <Prose text={preview} />
            </section>
          )}
          {format==="Peer review"&&<p>Peer review posts are public. <Link href="/feed?view=review">Request blind feedback privately</Link></p>}
          {format === "Poll" && <p>Enter two to four answers on separate lines.</p>}
          <label>
            Post text
            <textarea placeholder={format==="Question"?"What are you trying to figure out?":format==="Discussion"?"What’s on your mind?":undefined}
              name="body"
              onChange={() => setPreview("")}
              required={!images.length && !video}
              disabled={pending}
              aria-describedby="post-limit"
            />
          </label>
          <small id="post-limit">Up to 5,000 characters. Use plain text or Markdown.</small>
          {format === "Discussion" && !club && mediaEnabled && profileId && (
            <fieldset disabled={pending || accountChanged} style={{ border: 0, padding: 0, margin: 0 }}>
              <ImageAttachments
                key={`${profileId}-${imageEpoch}`}
                profileId={profileId}
                onState={imageState}
                onAccountChanged={changed}
                maxImages={videoActive ? 3 : 4}
              />
              {videoEnabled && (
                <VideoAttachment
                  key={`video-${profileId}-${imageEpoch}`}
                  profileId={profileId}
                  imageCount={images.length}
                  disabled={uploadBusy}
                  onState={videoState}
                  onAccountChanged={changed}
                />
              )}
            </fieldset>
          )}
          <details>
            <summary>Text draft</summary>
            <small>Only the title and text stay in this tab. Avoid shared devices.</small>
            <div className={social.editorTools}>
              {(["save", "load", "clear"] as const).map((action) => (
                <button
                  type="button"
                  key={action}
                  disabled={pending || accountChanged}
                  onClick={() => manageDraft(action)}
                >
                  {action === "save" ? "Save draft" : action === "load" ? "Load draft" : "Clear draft"}
                </button>
              ))}
            </div>
            <small role="status">{draftNotice}</small>
          </details>
          <button
            className={styles.button}
            disabled={pending || uploadBusy || videoBusy || accountChanged}
            type="submit"
          >
            {pending ? "Publishing…" : "Post"}
          </button>
        </form>
      </details>
      {accountChanged && (
        <button
          type="button"
          className={`${styles.button} ${styles.secondary}`}
          onClick={() => window.location.reload()}
        >
          Reload composer
        </button>
      )}
      <p className={reading.publishStatus} ref={notice} tabIndex={-1} role={failed ? "alert" : "status"}>
        {message}
        {!failed && publishedId && (
          <>
            {" "}
            <Link href={"/posts/" + publishedId}>Open post</Link>
          </>
        )}
      </p>
    </section>
  );
}
