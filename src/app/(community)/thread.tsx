"use client";
import { change } from "./member-controls";
import { excerpt } from "@/lib/excerpt";
import { ReplyDraft, discardReply } from "./reply-draft";
import Link from "next/link";
import { useLayoutEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { replyInput } from "@/lib/social-policy";
import { LocalTime } from "@/components/local-time";
import { Avatar } from "@/components/identity-mark";
import type { Reply } from "@/types/social";
import type { Viewer } from "./community-controls";
import { PostActions } from "./post-actions";
import { CopyLink, MoreActions } from "./more-actions";
import { InteractionControls } from "./interaction-controls";
import styles from "./community.module.css";
import reading from "./reading.module.css";
export function Thread({
  context,
  rootId,
  replies,
  viewer,
  profileId,
  count,
  subscription,
  unread,
  authorId,
}: {
  authorId: string;
  context?: {anchor:string;title:string};
  rootId: string;
  replies: Reply[];
  count: number;
  subscription?: React.ReactNode;
  unread?: React.ReactNode;
  viewer: Viewer;
  profileId?: string;
}) {
  const router = useRouter();
  const text = useRef<HTMLTextAreaElement>(null),
    prompt = useRef<HTMLButtonElement>(null),
    busy = useRef(false),
    retry = useRef<{ payload: string; id: string } | null>(null),
    notice = useRef<HTMLParagraphElement>(null);
  const [parent, setParent] = useState<Reply | null>(null),
    [expanded, expand] = useState(false),
    [pending, setPending] = useState(false),
    [refreshing, refresh] = useTransition(),
    [message, setMessage] = useState("");
  const [draft, write] = useState(""),
    [collapsed, collapse] = useState<string[]>([]);
  const moving = useRef(false);
  useLayoutEffect(() => {
    const anchor = location.hash.slice(1);
    if (!/^reply-[a-f0-9-]{36}$/.test(anchor)) return;
    const target = document.getElementById(anchor);
    if (!target) return;
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: "center" });
  }, [rootId]);
  const map = new Map(replies.map((reply) => [reply.id, reply]));
  function hidden(reply: Reply) {
    let p = reply.parentId;
    for (let i = 0; p && i < map.size; i++) {
      if (collapsed.includes(p)) return true;
      p = map.get(p)?.parentId ?? null;
    }
    return false;
  }
  const [selection, select] = useState<{ source: string; text: string } | null>(null);
  useLayoutEffect(() => {
    if (viewer !== "member") return;
    const capture = () => {
      const sel = window.getSelection();
      const range = sel?.rangeCount ? sel.getRangeAt(0) : null;
      const node = range?.commonAncestorContainer;
      const el = node instanceof Element ? node : node?.parentElement;
      const article = el?.closest("article");
      const source = article?.dataset.discussion || article?.id;
      const text = sel?.toString().trim();
      if (
        source &&
        text &&
        !el?.closest("form,button,header,nav") &&
        (source === rootId || source.startsWith("reply-"))
      )
        select({ source, text: Array.from(text).slice(0, 360).join("") });
      else select(null);
    };
    document.addEventListener("selectionchange", capture);
    return () => document.removeEventListener("selectionchange", capture);
  }, [rootId, viewer]);
  function respond(reply: Reply | null, quote = false) {
    moving.current = true;
    if (quote) {
      const selected = selection?.source === (reply ? "reply-" + reply.id : rootId) ? selection.text : "";
      const quoteText = selected || (reply ? Array.from(reply.body).slice(0, 260).join("") : "");
      if (quoteText) {
        const next="> " + quoteText.replace(/\n/g, "\n> ") + "\n\n" + draft;
        if (next.length>2000) {moving.current=false;setMessage("That quote won’t fit. Select a shorter passage.");return}
        write(next);
      }
      select(null);
    }
    setParent(reply);
    expand(true);
    if (parent === reply && expanded) {
      moving.current = false;
      text.current?.focus();
      text.current?.scrollIntoView({ block: "center" });
    }
  }
  useLayoutEffect(() => {
    if (moving.current && text.current) {
      moving.current = false;
      text.current.focus();
      text.current.scrollIntoView({ block: "center" });
    }
  }, [parent, expanded]);
  useLayoutEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const reveal = () => {
      const field = text.current;
      if (!field || document.activeElement !== field) return;
      const bottom = viewport.offsetTop + viewport.height;
      const rect = field.getBoundingClientRect();
      if (rect.bottom > bottom - 60) window.scrollBy(0, rect.bottom - bottom + 60);
    };
    viewport.addEventListener("resize", reveal);
    return () => viewport.removeEventListener("resize", reveal);
  }, []);
  const displayed = replies.filter((reply) => !hidden(reply));
  const visibleIds = new Set(displayed.map((reply) => reply.id));
  useLayoutEffect(() => {
    if (message) notice.current?.focus();
  }, [message]);
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy.current) return;
    const form = event.currentTarget;
    let input;
    try {
      input = replyInput({
        body: new FormData(form).get("body"),
        ...(parent ? { parentId: parent.id } : {}),
      });
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Check your reply.");
      return;
    }
    const payload = JSON.stringify({
      body: input.body,
      ...(input.parentId ? { parentId: input.parentId } : {}),
    });
    if (!retry.current || retry.current.payload !== payload)
      retry.current = { payload, id: crypto.randomUUID() };
    busy.current = true;
    setPending(true);
    setMessage("");
    try {
      const response = await fetch(`/api/posts/${rootId}/replies`, {
        method: "POST",
        headers: {
          ...(profileId ? { "x-unlinked-profile": profileId } : {}),
          "Content-Type": "application/json",
          "Idempotency-Key": retry.current.id,
        },
        body: payload,
        signal: AbortSignal.timeout(20000),
      });
      const result = await response.json();
      if (!response.ok)
        throw new Error(result.message ?? "Reply could not be confirmed. Retry the same text safely.");
      if (profileId) discardReply(profileId, rootId);
      retry.current = null;
      write("");
      form.reset();
      setParent(null);
      expand(false);
      setMessage("Reply published.");
      refresh(() => router.refresh());
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Reply could not be confirmed. Retry safely.");
    } finally {
      busy.current = false;
      setPending(false);
    }
  }
  const composer =
    viewer === "member" ? (
      <>
      {!expanded && <button type="button" className={reading.replyPrompt} ref={prompt} onClick={() => respond(parent)} aria-expanded={false}>{parent ? `Continue reply to @${parent.author?.username}` : "Write a reply…"}</button>}
      {expanded && (
      <form className={reading.replyForm} onSubmit={submit} aria-busy={pending || refreshing}>
        {parent && (
          <p className={reading.context}>
            @{parent.author?.username} · {excerpt(parent.body, 150)}
          </p>
        )}
        <label>
          {parent ? `Reply to @${parent.author?.username}` : "Reply to this post"}
          <textarea
            aria-label={parent ? `Reply to @${parent.author?.username}` : "Reply to this post"}
            placeholder="Write a reply"
            aria-keyshortcuts="Control+Enter Meta+Enter"
            onKeyDown={event=>{
              if(event.key==="Enter" && (event.ctrlKey||event.metaKey) && !event.nativeEvent.isComposing){
                event.preventDefault();
                event.currentTarget.form?.requestSubmit();
              }
            }}
            ref={text}
            value={draft}
            onChange={(e) => write(e.target.value)}
            name="body"
            required
            disabled={pending || refreshing}
            aria-describedby="reply-limit"
          />
        </label>
        <div className={reading.replyFooter}>
          <small id="reply-limit">{Array.from(draft).length.toLocaleString()} / 2,000 characters</small>
          <div>
            {parent && (
              <button
                type="button"
                className={reading.flatButton}
                disabled={pending || refreshing}
                onClick={() => {
                  respond(null);
                }}
              >
                Reply to the post instead
              </button>
            )}
            <button type="button" className={reading.flatButton} disabled={pending || refreshing} onClick={() => {expand(false); requestAnimationFrame(() => prompt.current?.focus());}}>Close composer</button>
            <button className={styles.button} disabled={pending || refreshing}>
              {pending || refreshing ? "Publishing…" : "Publish reply"}
            </button>
          </div>
        </div>
      </form>)}
        {profileId && !pending && (
          <ReplyDraft
            owner={profileId}
            root={rootId}
            draft={draft}
            parent={parent?.id}
            restore={(body, id) => {
              const target = id ? map.get(id) : null;
              if (id && (!target || target.unavailable || hidden(target))) return false;
              write(body);
              respond(target ?? null);
              return true;
            }}
          />
        )}
      </>
    ) : (
      <p>
        {viewer === "guest" ? (
          <Link href="/sign-in">Sign in to reply</Link>
        ) : viewer === "onboarding" ? (
          <Link href="/onboarding">Choose a username to reply</Link>
        ) : (
          "Replies are temporarily unavailable."
        )}
      </p>
    );
  return (
    <section className={reading.thread} aria-labelledby="replies-heading" id="replies">
      <div className={reading.threadHeader}><h2 id="replies-heading">{count === 1 ? "1 reply" : count === 0 ? "Replies" : count + " replies"}</h2>{subscription}</div>
      {unread}
      {selection?.source === rootId && (
        <button
          className={reading.flatButton}
          onPointerDown={(e) => e.preventDefault()}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => respond(null, true)}
        >
          Quote selection
        </button>
      )}
      {!parent && composer}
      <p className={reading.publishStatus} ref={notice} tabIndex={-1} role="status">
        {message}
      </p>
      <ol className={reading.replies} aria-label="Thread replies">
        {displayed.map((reply, index) => (
            <li
              key={reply.id}
              style={{ marginInlineStart: `${(Math.min(3, Math.max(1, reply.depth)) - 1) * 8}px` }}
            >
              <article
                id={`reply-${reply.id}`}
                tabIndex={-1}
                aria-label={reply.author ? `Reply by @${reply.author.username}` : "Unavailable reply"}
              >
                {context?.anchor===reply.id && <p className={reading.metadata}>
                  <a href={`#title-${rootId}`}>Back to {context.title}</a>
                </p>}
                <div className={reading.metadata}>
                  {reply.author ? (
                    <Link className={reading.replyLink} href={`/u/${reply.author.username.toLowerCase()}`}>
                      <Avatar name={reply.author.username} size={24} />@{reply.author.username}
                    </Link>
                  ) : (
                    <span>Reply unavailable</span>
                  )}
                  {reply.author?.id === authorId && <strong>Author</strong>}
                  <strong data-unread-label hidden>Unread</strong>
                  {reply.author?.example && <span>Founding reply</span>}
                  <LocalTime value={reply.createdAt} short />
                  {replies.some((r) => r.parentId === reply.id) && (
                    <button
                      type="button"
                      disabled={pending || refreshing}
                      className={reading.flatButton}
                      aria-expanded={!collapsed.includes(reply.id)}
                      onClick={() => {
                        if (collapsed.includes(reply.id)) collapse(collapsed.filter((id) => id !== reply.id));
                        else {
                          collapse([...collapsed, reply.id]);
                          if (parent) {
                            let ancestor=parent.parentId;
                            for(let i=0;ancestor&&i<map.size;i++){
                              if(ancestor===reply.id){respond(null);break}
                              ancestor=map.get(ancestor)?.parentId??null;
                            }
                          }
                        }
                      }}
                    >
                      {collapsed.includes(reply.id) ? "Show replies" : "Hide replies"}
                    </button>
                  )}
                </div>
                {reply.parentId && (
                  <p className={reading.parent}>
                    {visibleIds.has(reply.parentId) ? (
                      <>
                        <a href={`#reply-${reply.parentId}`} >
                          {map.get(reply.parentId)?.author ? `Replying to @${map.get(reply.parentId)?.author?.username}` : "Parent reply unavailable"}
                        </a>
                        {displayed[index - 1]?.id !== reply.parentId && !map.get(reply.parentId)?.unavailable &&
                          map.get(reply.parentId)?.author && " · " + excerpt(map.get(reply.parentId)?.body ?? "", 110)}
                      </>
                    ) : (
                      <>
                        <a href={`/posts/${rootId}?reply=${reply.parentId}#reply-${reply.parentId}`}>
                          View earlier parent
                        </a>
                      </>
                    )}
                  </p>
                )}
                <p className={reading.body}>{reply.body}</p>
                {!reply.unavailable && profileId && viewer==="member" && profileId===reply.author?.id &&
                  <ReplyEditor key={profileId} owner={profileId} id={reply.id} body={reply.body}/>}

                {!reply.unavailable && (
                  <div className={reading.actions}>
                    <InteractionControls
                      id={reply.id}
                      likeCount={reply.likeCount}
                      liked={reply.liked}
                      saved={reply.saved}
                      viewer={viewer}
                      reply
                      compact
                    />
                    {viewer === "member" && (
                      <button
                        className={reading.flatButton}
                        aria-label={`Reply to @${reply.author?.username}`}
                        onClick={() => {
                          respond(reply);
                        }}
                        disabled={pending || refreshing}
                      >
                        Reply
                      </button>
                    )}
                    {viewer === "member" && (
                      <button
                        type="button"
                        disabled={pending || refreshing}
                        className={reading.flatButton}
                        onPointerDown={(e) => e.preventDefault()}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => respond(reply, true)}
                      >
                        {selection?.source === "reply-" + reply.id ? "Quote selection" : "Quote"}
                      </button>
                    )}
                    <MoreActions label="More reply actions">
                      <a href={`/posts/${rootId}?reply=${reply.id}#reply-${reply.id}`} aria-label="Permalink to reply">Permalink</a>
                      <CopyLink path={`/posts/${rootId}?reply=${reply.id}#reply-${reply.id}`}/>
                      <PostActions postId={reply.id} kind="reply" viewer={viewer} canDelete={profileId === reply.author?.id} compact/>
                    </MoreActions>
                  </div>
                )}
              </article>
              {parent?.id === reply.id && composer}
            </li>
          ))}
      </ol>
      {replies.length > 2 && <a href={"#title-"+rootId}>Back to the post</a>}
      {!replies.length && <p>No replies yet.</p>}
    </section>
  );
}

function ReplyEditor({id,owner,body}:{id:string;owner:string;body:string}){
  const [edit,setEdit]=useState<{prior:string;text:string}|null>(null);
  const [error,setError]=useState("");
  const [saving,start]=useTransition();
  const router=useRouter();
  const trigger=useRef<HTMLButtonElement>(null);
  function close(){
    setEdit(null);
    setError("");
    requestAnimationFrame(()=>trigger.current?.focus({preventScroll:true}));
  }
  if(!edit)return <button ref={trigger} className={reading.flatButton} disabled={saving}
    onClick={()=>setEdit({prior:body,text:body})}>Edit reply</button>;
  return <form className={styles.composer} onSubmit={event=>{
    event.preventDefault();
    if(saving)return;
    setError("");
    start(async()=>{
      try{
        await change(owner,"edit-reply",{id,prior:edit.prior,body:edit.text});
        close();
        router.refresh();
      }catch(e){setError(e instanceof Error?e.message:"Try saving again.")}
    });
  }}>
    <label>Edit your reply<textarea required autoFocus rows={4} disabled={saving} value={edit.text}
      onChange={e=>setEdit({...edit,text:e.target.value})}/></label>
    <div className={reading.actions}>
      <button disabled={saving||!edit.text.trim()||edit.text.trim()===edit.prior}>Save reply</button>
      <button type="button" disabled={saving} onClick={close}>Cancel</button>
    </div>
    {error&&<p role="alert">{error}</p>}
  </form>;
}
