BEGIN;

-- Expand only the two optional text fields. Preserve the actor, quota,
-- locks, public-link trigger and every other member command unchanged.
DO $patch$
DECLARE
 original text := pg_get_functiondef('community.member_command(uuid,text,jsonb)'::regprocedure);
 revised text;
BEGIN
 revised := replace(original, $old$'skills','projects','interests','research'$old$,
                              $new$'focus','ask','skills','projects','interests','research'$new$);
 IF revised=original THEN RAISE EXCEPTION 'Unexpected portfolio validator'; END IF;
 EXECUTE revised;
END
$patch$;

CREATE INDEX reply_words ON community.posts USING gin(to_tsvector('simple'::regconfig,body))
 WHERE is_reply AND listed AND hidden_at IS NULL AND deleted_at IS NULL AND purged_at IS NULL AND thread_removed_at IS NULL;

-- Build support sets in three joins instead of probing each table for every
-- eligible contribution. Keep the same reciprocal and club exclusions.
CREATE OR REPLACE FUNCTION identity.scores_at(period text,field text,cutoff timestamptz)
RETURNS TABLE(username text,club text,contributions int,credits int,helpful int,days int,signals int,reviewed int)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 WITH bounds AS NOT MATERIALIZED (
 SELECT CASE period WHEN 'week' THEN date_trunc('week',now()) WHEN 'month' THEN date_trunc('month',now())
 WHEN 'season' THEN date_trunc('quarter',now()) WHEN 'previous' THEN date_trunc('week',now())-interval '7 days'
 WHEN 'all' THEN '-infinity'::timestamptz ELSE now() END AS start,
 CASE WHEN period='previous' THEN date_trunc('week',now()) ELSE cutoff END AS stop
 ), bonuses AS MATERIALIZED (SELECT * FROM identity.earned()), members AS MATERIALIZED (
 SELECT p.id,p.username,a.account_id,m.club FROM community.profiles p JOIN identity.account_profiles a ON a.profile_id=p.id
 LEFT JOIN identity.club_people m ON m.person=p.id AND m.role IN ('member','deputy','captain') WHERE NOT p.example
 ), eligible AS MATERIALIZED (
 SELECT t.* FROM (
 SELECT p.id,p.profile_id,p.created_at::date AS day,p.is_reply,p.reviewed,p.format,
 row_number() OVER(PARTITION BY p.profile_id,lower(regexp_replace(p.body,'[[:space:]]+','','g')) ORDER BY p.created_at,p.id) AS copy
 FROM community.posts p CROSS JOIN bounds w JOIN members m ON m.id=p.profile_id
 WHERE p.listed AND p.created_at>=w.start AND p.created_at<w.stop AND p.hidden_at IS NULL AND p.deleted_at IS NULL AND p.purged_at IS NULL
 AND EXISTS(SELECT FROM community.rooms r WHERE r.id=p.room_id AND r.is_open)
 AND (NOT p.is_reply OR EXISTS(SELECT FROM community.posts root WHERE root.id=p.root_post_id AND NOT root.is_reply
    AND root.hidden_at IS NULL AND root.deleted_at IS NULL AND root.purged_at IS NULL))
 AND NOT EXISTS(SELECT FROM identity.briefs b WHERE b.post=CASE WHEN p.is_reply THEN p.root_post_id ELSE p.id END
   AND (b.withdrawn OR (b.kind='weekly' AND b.starts>now())))
 AND (field IS NULL OR EXISTS(SELECT FROM community.room_fields f JOIN community.fields d ON f.field_id=d.id WHERE f.room_id=p.room_id AND d.slug=field AND d.status='active'))
 AND (NOT p.is_reply OR (length(btrim(p.body))>=60 AND EXISTS(SELECT FROM community.posts root WHERE root.id=p.root_post_id AND root.profile_id<>p.profile_id)))
 ) t WHERE t.copy=1
 ), effort AS (
 SELECT e.profile_id,count(*)::int AS n,count(DISTINCT day)::int AS d,count(DISTINCT day) FILTER(WHERE is_reply)::int AS h,
 count(*) FILTER(WHERE reviewed AND format IN ('Research','Build log','Snippet'))::int AS r FROM eligible e GROUP BY e.profile_id
 ), edges AS MATERIALIZED (
 SELECT DISTINCT v.receiver,actor.id AS sender,v.kind
 FROM (
   SELECT e.profile_id AS receiver,l.account_id,1 AS kind FROM eligible e JOIN identity.item_likes l ON l.post_id=e.id
   UNION ALL
   SELECT e.profile_id,s.account_id,2 FROM eligible e JOIN identity.saved_posts s ON s.post_id=e.id WHERE NOT e.is_reply
   UNION ALL
   SELECT e.profile_id,ap.account_id,3 FROM eligible e JOIN community.posts q ON q.root_post_id=e.id
   JOIN identity.account_profiles ap ON ap.profile_id=q.profile_id
   WHERE q.is_reply AND length(btrim(q.body))>=60 AND community.public_item_visible(q.id)
 ) v JOIN members author ON author.id=v.receiver JOIN members actor ON actor.account_id=v.account_id
 WHERE actor.id<>author.id AND (actor.club IS NULL OR actor.club IS DISTINCT FROM author.club)
 ), support AS (
 SELECT receiver,count(*) FILTER(WHERE kind=1)::int AS likes,count(*) FILTER(WHERE kind=2)::int AS saves,
 count(*) FILTER(WHERE kind=3)::int AS answers FROM edges e WHERE NOT EXISTS(
 SELECT FROM edges reciprocal WHERE reciprocal.receiver=e.sender AND reciprocal.sender=e.receiver AND reciprocal.kind=e.kind)
 GROUP BY receiver
 )
 SELECT m.username::text,m.club,f.n,greatest(0,round((
 s.weights[1]*coalesce(b.likes::numeric/(b.likes+4),0)+s.weights[2]*coalesce(b.answers::numeric/(b.answers+3),0)+
 s.weights[3]*coalesce(b.saves::numeric/(b.saves+4),0)+s.weights[4]*f.r::numeric/(f.r+2)+
 s.weights[5]*f.d::numeric/(f.d+5)+s.weights[6]*f.h::numeric/(f.h+3))*least(1,f.d/3.0))::int+
 coalesce((SELECT sum(z.amount)::int FROM bonuses z CROSS JOIN bounds w WHERE z.person=m.id AND z.earned_at>=w.start AND z.earned_at<w.stop
 AND (field IS NULL OR EXISTS(SELECT FROM community.posts p JOIN community.room_fields f ON f.room_id=p.room_id JOIN community.fields d ON d.id=f.field_id WHERE p.id=z.post AND d.slug=field AND d.status='active'))),0)+
 coalesce((SELECT sum(x.amount)::int FROM identity.credit_adjustments x CROSS JOIN bounds w WHERE x.person=m.id AND x.created_at>=w.start AND x.created_at<w.stop),0)),
 f.h,f.d,coalesce(b.likes,0),f.r FROM effort f JOIN members m ON m.id=f.profile_id LEFT JOIN support b ON b.receiver=m.id CROSS JOIN identity.community_settings s
 ORDER BY 4 DESC,3 DESC,1
$$;


REVOKE ALL ON FUNCTION identity.scores_at(text,text,timestamptz) FROM PUBLIC;
COMMIT;
