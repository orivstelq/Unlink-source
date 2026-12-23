BEGIN;
-- Evaluate the root-only visibility predicate in the feed plan. There is no reply branch here.
CREATE OR REPLACE FUNCTION community.feed_ids(room_key text,at_time timestamptz,after_id uuid,page_size integer)
 RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 WITH setting AS MATERIALIZED (SELECT community.prominence() AS pct)
 SELECT p.id FROM community.posts p JOIN community.rooms r ON p.room_id=r.id CROSS JOIN setting
 WHERE page_size BETWEEN 1 AND 51 AND (room_key IS NULL OR r.slug=room_key) AND r.is_open AND NOT p.is_reply AND p.listed
 AND (at_time IS NULL OR (p.created_at,p.id)<(at_time,after_id))
 AND (p.catalog_key IS NULL OR mod(abs(hashtext(p.catalog_key)::bigint),100)<setting.pct)
 AND p.hidden_at IS NULL AND p.deleted_at IS NULL AND p.purged_at IS NULL
 AND NOT EXISTS(SELECT FROM identity.briefs b WHERE b.post=p.id AND (b.withdrawn OR (b.kind='weekly' AND b.starts>now())))
 ORDER BY p.created_at DESC,p.id DESC LIMIT least(51,greatest(page_size,0))
$$;

-- Keep the exact public policy for point reads. Minimise repeat work on pages of roots.
CREATE OR REPLACE FUNCTION community.public_item_visible(p_id uuid) RETURNS boolean
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT coalesce((SELECT p.hidden_at IS NULL AND p.deleted_at IS NULL AND p.purged_at IS NULL
 AND EXISTS(SELECT FROM community.rooms r WHERE r.id=p.room_id AND r.is_open)
 AND (NOT p.is_reply OR EXISTS(SELECT FROM community.posts root WHERE root.id=p.root_post_id AND NOT root.is_reply
 AND root.hidden_at IS NULL AND root.deleted_at IS NULL AND root.purged_at IS NULL))
 AND NOT EXISTS(SELECT FROM identity.briefs b WHERE b.post=CASE WHEN p.is_reply THEN p.root_post_id ELSE p.id END
   AND (b.withdrawn OR (b.kind='weekly' AND b.starts>now())))
 FROM community.posts p WHERE p.id=p_id),false)
$$;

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
 SELECT DISTINCT e.profile_id AS receiver,actor.id AS sender,v.kind
 FROM eligible e JOIN members author ON author.id=e.profile_id
 CROSS JOIN LATERAL (
 SELECT account_id,1 AS kind FROM identity.item_likes WHERE post_id=e.id
 UNION ALL SELECT account_id,2 FROM identity.saved_posts WHERE post_id=e.id AND NOT e.is_reply
 UNION ALL SELECT ap.account_id,3 FROM community.posts q JOIN identity.account_profiles ap ON ap.profile_id=q.profile_id
 WHERE q.root_post_id=e.id AND q.is_reply AND length(btrim(q.body))>=60 AND community.public_item_visible(q.id)
 ) v JOIN members actor ON actor.account_id=v.account_id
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
CREATE OR REPLACE FUNCTION community.credit_table(period text,field text)
RETURNS TABLE(username text,club text,contributions int,credits int,helpful int,days int,signals int,reviewed int)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT * FROM identity.scores_at(period,field,now()) ORDER BY 4 DESC,3 DESC,1 LIMIT 500
$$;

-- The score is nonlinear, capped, and can depend on other members. Record net
-- changes at the transaction boundary, never one speculative award per click.
CREATE TABLE identity.credit_balance(
 person uuid PRIMARY KEY REFERENCES community.profiles(id) ON DELETE CASCADE,
 amount integer NOT NULL, last_event uuid
);
CREATE TABLE identity.credit_events(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), person uuid NOT NULL REFERENCES community.profiles(id) ON DELETE CASCADE,
 action text NOT NULL, source text NOT NULL, amount integer NOT NULL CHECK(amount<>0), balance integer NOT NULL,
 changed_at timestamptz(3) NOT NULL DEFAULT clock_timestamp(), previous uuid, reverses uuid
);
CREATE INDEX credit_history ON identity.credit_events(person,changed_at DESC);
CREATE TABLE identity.credit_pending(tx bigint PRIMARY KEY,action text NOT NULL,source text NOT NULL);
ALTER TABLE identity.credit_balance ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity.credit_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity.credit_pending ENABLE ROW LEVEL SECURITY;
INSERT INTO identity.credit_pending VALUES(0,'fence','fence');
INSERT INTO identity.credit_balance(person,amount)
 SELECT p.id,s.credits FROM identity.scores_at('all',NULL,now()) s JOIN community.profiles p USING(username);
CREATE FUNCTION identity.queue_credits() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE rowdata jsonb;
BEGIN
 IF EXISTS(SELECT FROM identity.credit_pending WHERE tx=txid_current()) THEN RETURN NULL; END IF;
 rowdata:=CASE WHEN TG_OP='DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END;
 INSERT INTO identity.credit_pending VALUES(txid_current(),TG_TABLE_NAME||'.'||TG_OP,
   coalesce(rowdata->>'post_id',rowdata->>'reply',rowdata->>'id',rowdata->>'club',rowdata->>'slug','tx-'||txid_current()));
 RETURN NULL;
END $$;
CREATE FUNCTION identity.settle_credits() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 -- One reconciliation per committed mutation transaction, including cascades.
 -- Conflicting snapshot transactions must retry rather than settle stale scores.
 PERFORM pg_advisory_xact_lock(204221,801);
 -- Use a non-triggering row write as a snapshot fence for repeatable-read callers.
 UPDATE identity.credit_pending SET source=source WHERE tx=0;
 WITH latest AS MATERIALIZED (
   SELECT p.id AS person,s.credits FROM identity.scores_at('all',NULL,clock_timestamp()+interval '1 millisecond') s
    JOIN community.profiles p USING(username)
 ), changes AS (
   SELECT coalesce(l.person,b.person) person,coalesce(l.credits,0) total,
     coalesce(l.credits,0)-coalesce(b.amount,0) delta,b.last_event
   FROM latest l FULL JOIN identity.credit_balance b USING(person)
   WHERE coalesce(l.credits,0)<>coalesce(b.amount,0)
 ), events AS (
   INSERT INTO identity.credit_events(person,action,source,amount,balance,previous,reverses)
    SELECT c.person,NEW.action,NEW.source,c.delta,c.total,c.last_event,
     (SELECT e.id FROM identity.credit_events e WHERE e.person=c.person AND e.source=NEW.source
       AND e.amount=-c.delta AND NOT EXISTS(SELECT FROM identity.credit_events z WHERE z.person=c.person AND z.reverses=e.id)
       ORDER BY e.changed_at DESC LIMIT 1)
    FROM changes c
    RETURNING id,person,balance
 )
 INSERT INTO identity.credit_balance AS b(person,amount,last_event)
 SELECT person,balance,id FROM events ON CONFLICT(person) DO UPDATE SET amount=excluded.amount,last_event=excluded.last_event;
 DELETE FROM identity.credit_pending WHERE tx=NEW.tx;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER settle_credits AFTER INSERT ON identity.credit_pending DEFERRABLE INITIALLY DEFERRED
 FOR EACH ROW EXECUTE FUNCTION identity.settle_credits();
DO $$
DECLARE rel text;
BEGIN
 FOREACH rel IN ARRAY ARRAY['community.posts','community.rooms','community.clubs','community.open_loops',
   'identity.club_people','identity.entries','identity.briefs','identity.item_likes','identity.saved_posts',
   'identity.account_profiles','identity.community_settings','identity.credit_adjustments','identity.admissions','identity.referrals']
 LOOP
 EXECUTE format('CREATE TRIGGER journal AFTER INSERT OR UPDATE OR DELETE ON %s FOR EACH ROW EXECUTE FUNCTION identity.queue_credits()',rel);
 END LOOP;
END $$;
REVOKE ALL ON FUNCTION identity.queue_credits(),identity.settle_credits() FROM PUBLIC;
CREATE OR REPLACE FUNCTION community.recap(sid uuid,days int) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE a record; since timestamptz;
BEGIN
 SELECT * INTO a FROM identity.community_actor(sid,false);
 IF days IS NULL OR days NOT IN(0,7,30,90) THEN RAISE EXCEPTION USING ERRCODE='22023'; END IF;
 since:=CASE WHEN days=0 THEN '-infinity'::timestamptz ELSE now()-make_interval(days=>days) END;
 RETURN (
 WITH live AS MATERIALIZED (
 SELECT p.*,coalesce(p.root_post_id,p.id) AS root FROM community.posts p
 WHERE p.profile_id=a.profile_id AND p.listed AND community.public_item_visible(p.id)
 ), recent AS MATERIALIZED (
 SELECT p.*, (SELECT count(*) FROM identity.item_likes l WHERE l.post_id=p.id AND l.account_id<>a.account_id) AS signals
 FROM live p WHERE p.created_at>=since
 ), awards AS MATERIALIZED (SELECT * FROM identity.earned() WHERE person=a.profile_id)
 SELECT jsonb_build_object(
 'week',(SELECT count(*) FROM live WHERE created_at>=date_trunc('week',now())),
 'posts',(SELECT count(*) FROM recent WHERE NOT is_reply),
 'replies',(SELECT count(*) FROM recent WHERE is_reply),
 'received',(SELECT count(*) FROM community.posts q JOIN live p ON p.id=q.root_post_id WHERE q.is_reply AND q.profile_id<>a.profile_id AND q.created_at>=since AND q.catalog_key IS NULL AND community.public_item_visible(q.id)),
 'helpful',(SELECT count(*) FROM recent WHERE is_reply AND signals>0),
 'signals',(SELECT count(*) FROM identity.item_likes l JOIN live p ON p.id=l.post_id WHERE l.account_id<>a.account_id AND l.created_at>=since),
 'resolved',(SELECT count(*) FROM community.open_loops l JOIN live p ON p.id=l.post_id WHERE l.state='resolved' AND l.updated_at>=since),
 'club',(SELECT count(*) FROM recent p JOIN community.posts root ON root.id=p.root WHERE root.club_slug IS NOT NULL),
 'entries',(SELECT count(*) FROM recent p JOIN identity.entries e ON e.reply=p.id),
 'best',(SELECT jsonb_build_object('id',id,'title',title) FROM recent WHERE NOT is_reply AND signals>0 ORDER BY signals DESC,created_at DESC LIMIT 1),
 'history',ARRAY(SELECT jsonb_build_object('id',root,'title',CASE WHEN is_reply THEN 'Reply' ELSE title END,'date',created_at,'signals',signals) FROM recent ORDER BY created_at DESC LIMIT 25),
 'credits',ARRAY(SELECT jsonb_build_object('reason',reason,'amount',amount,'date',earned_at) FROM (
    SELECT CASE split_part(action,'.',1)
    WHEN 'posts' THEN 'Contribution or visibility' WHEN 'open_loops' THEN 'Discussion outcome'
    WHEN 'briefs' THEN 'Publication or challenge' WHEN 'credit_adjustments' THEN 'Operator adjustment'
    WHEN 'club_people' THEN 'Club eligibility' ELSE 'Community activity' END AS reason,
    amount,changed_at AS earned_at FROM identity.credit_events WHERE person=a.profile_id
 ) x WHERE earned_at>=since ORDER BY earned_at DESC LIMIT 40),
 'referral',(SELECT CASE WHEN EXISTS(SELECT FROM awards WHERE reason='Referral contribution' AND earned_at>=r.created_at) THEN 'qualified'
   WHEN d.revoked THEN 'revoked' WHEN r.status='approved' AND d.redeemed IS NOT NULL THEN 'awaiting onboarding'
   WHEN r.status='approved' AND d.expires<=now() THEN 'expired' ELSE r.status END
 FROM identity.referrals r LEFT JOIN identity.admissions d ON d.referral=r.id WHERE r.person=a.profile_id ORDER BY r.created_at DESC LIMIT 1)
 ));
END $$;
COMMIT;
