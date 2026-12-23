BEGIN;

-- Private state. Public reads below are allowlisted projections.
CREATE TABLE identity.pins (
 person uuid REFERENCES community.profiles(id) ON DELETE CASCADE,
 post uuid UNIQUE NOT NULL REFERENCES community.posts(id) ON DELETE CASCADE,
 slot integer CHECK(slot BETWEEN 1 AND 3),
 PRIMARY KEY(person,slot)
);
CREATE TABLE identity.projects (
 person uuid REFERENCES community.profiles(id) ON DELETE CASCADE,
 slot integer CHECK(slot BETWEEN 1 AND 5),
 details jsonb NOT NULL CHECK(jsonb_typeof(details)='object' AND octet_length(details::text)<=6000),
 PRIMARY KEY(person,slot)
);
CREATE TABLE identity.briefs (
 id uuid PRIMARY KEY,
 author uuid NOT NULL REFERENCES community.profiles(id) ON DELETE CASCADE,
 post uuid UNIQUE REFERENCES community.posts(id) ON DELETE CASCADE,
 kind text NOT NULL CHECK(kind IN ('weekly','challenge')),
 title text NOT NULL CHECK(length(btrim(title)) BETWEEN 3 AND 140),
 description text NOT NULL CHECK(length(btrim(description)) BETWEEN 5 AND 1600),
 objective text NOT NULL DEFAULT '' CHECK(length(objective)<=400),
 requirements text NOT NULL DEFAULT '' CHECK(length(requirements)<=400),
 clubs text[] NOT NULL DEFAULT '{}',
 starts timestamptz(3) NOT NULL,
 deadline timestamptz(3) NOT NULL CHECK(deadline>starts),
 homepage boolean NOT NULL DEFAULT false,
 outcome text CHECK(length(btrim(outcome)) BETWEEN 10 AND 600),
 completed timestamptz(3),
 archived boolean NOT NULL DEFAULT false,
 withdrawn boolean NOT NULL DEFAULT false,
 CHECK(kind='weekly' OR (cardinality(clubs) BETWEEN 1 AND 10 AND length(btrim(objective))>0 AND length(btrim(requirements))>0))
);
CREATE UNIQUE INDEX weekly_slot ON identity.briefs(date_trunc('week',starts AT TIME ZONE 'UTC'))
 WHERE kind='weekly' AND post IS NOT NULL AND NOT withdrawn;
CREATE INDEX brief_dates ON identity.briefs(starts DESC);
CREATE TABLE identity.entries (
 brief uuid REFERENCES identity.briefs(id) ON DELETE CASCADE,
 person uuid REFERENCES community.profiles(id) ON DELETE CASCADE,
 club text NOT NULL REFERENCES community.clubs(slug) ON DELETE CASCADE,
 reply uuid UNIQUE NOT NULL REFERENCES community.posts(id) ON DELETE CASCADE,
 PRIMARY KEY(brief,person)
);
CREATE TABLE identity.reviews (
 reply uuid PRIMARY KEY REFERENCES community.posts(id) ON DELETE CASCADE,
 subject uuid NOT NULL REFERENCES community.posts(id) ON DELETE CASCADE,
 reviewer uuid NOT NULL REFERENCES community.profiles(id) ON DELETE CASCADE,
 revision integer NOT NULL CHECK(revision BETWEEN 1 AND 26),
 lines text NOT NULL CHECK(length(lines)<=15),
 resolved boolean NOT NULL DEFAULT false,
 UNIQUE(subject,reviewer,revision)
);
CREATE TABLE identity.admissions (
 digest text PRIMARY KEY CHECK(digest ~ '^[0-9a-f]{64}$'),
 referral uuid UNIQUE REFERENCES identity.referrals(id) ON DELETE SET NULL,
 address_hash text UNIQUE CHECK(address_hash ~ '^[0-9a-f]{64}$'),
 enrolled uuid UNIQUE REFERENCES identity.accounts(id) ON DELETE SET NULL,
 expires timestamptz(3) NOT NULL,
 revoked boolean NOT NULL DEFAULT false,
 redeemed timestamptz(3)
);
ALTER TABLE identity.pins ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity.projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity.briefs ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity.entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity.reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity.admissions ENABLE ROW LEVEL SECURITY;

-- A future Weekly Question is never readable through a public post route.
CREATE OR REPLACE FUNCTION community.public_item_visible(p_id uuid) RETURNS boolean
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT 1 FROM community.posts p JOIN community.rooms r ON r.id=p.room_id
 WHERE p.id=p_id AND p.hidden_at IS NULL AND p.deleted_at IS NULL AND p.purged_at IS NULL AND r.is_open
 AND (NOT p.is_reply OR EXISTS(SELECT 1 FROM community.posts root WHERE root.id=p.root_post_id AND NOT root.is_reply
 AND root.hidden_at IS NULL AND root.deleted_at IS NULL AND root.purged_at IS NULL))
 AND NOT EXISTS(SELECT FROM identity.briefs b WHERE b.post=CASE WHEN p.is_reply THEN p.root_post_id ELSE p.id END
   AND (b.withdrawn OR (b.kind='weekly' AND b.starts>now()))));
$$;

CREATE FUNCTION identity.unpublish_extras() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 DELETE FROM identity.pins WHERE post=NEW.id;
 IF NEW.deleted_at IS NOT NULL OR NEW.purged_at IS NOT NULL THEN
   DELETE FROM identity.reviews WHERE subject=NEW.id OR reply=NEW.id;
   DELETE FROM identity.entries WHERE reply=NEW.id;
   DELETE FROM identity.briefs WHERE post=NEW.id;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER unpublish_extras AFTER UPDATE OF deleted_at,purged_at,hidden_at,listed ON community.posts
 FOR EACH ROW WHEN(NEW.deleted_at IS NOT NULL OR NEW.purged_at IS NOT NULL OR NEW.hidden_at IS NOT NULL OR NOT NEW.listed)
 EXECUTE FUNCTION identity.unpublish_extras();


-- Always evaluate recognition against visible contributions. Awards are derived,
-- so retrying a command cannot accumulate points or retain a reversed outcome.
CREATE FUNCTION identity.earned() RETURNS TABLE(person uuid,post uuid,reason text,amount int,earned_at timestamptz)
 LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 WITH candidate AS (
 SELECT e.person,e.reply AS post,'Completed club challenge'::text AS reason,3 AS amount,b.completed AS earned_at
 FROM identity.entries e JOIN identity.briefs b ON b.id=e.brief JOIN community.clubs c ON c.slug=e.club
 WHERE b.completed IS NOT NULL AND NOT b.withdrawn AND NOT c.suspended AND NOT c.retired
 AND community.public_item_visible(b.post) AND community.public_item_visible(e.reply)
 UNION ALL
 SELECT p.profile_id,p.id,'Resolved discussion',2,l.updated_at
 FROM community.open_loops l JOIN community.posts p ON p.id=l.post_id
 WHERE l.state='resolved' AND p.listed AND community.public_item_visible(p.id)
 AND EXISTS(SELECT FROM community.posts r JOIN identity.account_profiles a ON a.profile_id=r.profile_id
   WHERE r.root_post_id=p.id AND r.profile_id<>p.profile_id AND length(btrim(r.body))>=60 AND community.public_item_visible(r.id))
 UNION ALL
 SELECT r.person,q.id,'Referral contribution',2,q.awarded
 FROM identity.referrals r JOIN identity.admissions d ON d.referral=r.id
 CROSS JOIN LATERAL (
    SELECT p.id,greatest(p.created_at,l.created_at) AS awarded FROM community.posts p
    JOIN identity.item_likes l ON l.post_id=p.id JOIN identity.account_profiles ap ON ap.account_id=l.account_id
    WHERE p.profile_id=r.recipient AND p.created_at>=d.redeemed AND NOT p.is_reply AND p.listed
     AND length(btrim(p.body))>=120 AND ap.profile_id NOT IN(r.person,r.recipient) AND community.public_item_visible(p.id)
     AND NOT EXISTS(SELECT FROM community.posts prior WHERE prior.id<>p.id AND prior.created_at<p.created_at
        AND lower(btrim(prior.body))=lower(btrim(p.body)))
    ORDER BY awarded,p.id LIMIT 1
 ) q WHERE NOT d.revoked AND r.status='redeemed'
 ), limited AS (
 SELECT *,row_number() OVER(PARTITION BY person,reason,date_trunc('week',earned_at AT TIME ZONE 'UTC') ORDER BY earned_at,post) AS n
 FROM candidate
 )
 SELECT person,post,reason,amount,earned_at FROM limited WHERE n=1
$$;
CREATE FUNCTION identity.milestones(who uuid) RETURNS TABLE(label text) LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 WITH live AS MATERIALIZED (
  SELECT p.* FROM community.posts p WHERE p.profile_id=who AND p.listed AND community.public_item_visible(p.id)
 ), earned AS MATERIALIZED (SELECT * FROM identity.earned() WHERE person=who)
 SELECT 'First contribution' WHERE EXISTS(SELECT FROM live)
 UNION ALL SELECT 'First useful reply' WHERE EXISTS(
   SELECT FROM live p JOIN community.posts root ON root.id=p.root_post_id
   JOIN identity.item_likes l ON l.post_id=p.id JOIN identity.account_profiles a ON a.account_id=l.account_id
   WHERE p.is_reply AND length(btrim(p.body))>=60 AND root.profile_id<>who AND a.profile_id<>who)
 UNION ALL SELECT 'Resolved discussion' WHERE EXISTS(SELECT FROM earned WHERE reason='Resolved discussion')
 UNION ALL SELECT 'Challenge contributor' WHERE EXISTS(SELECT FROM earned WHERE reason='Completed club challenge')
 UNION ALL SELECT 'Research contributor' WHERE EXISTS(SELECT FROM live WHERE format='Research' AND reviewed)
 UNION ALL SELECT 'Consistent contributor' WHERE
   (SELECT count(DISTINCT (p.created_at AT TIME ZONE 'UTC')::date) FROM live p
    JOIN identity.item_likes l ON l.post_id=p.id JOIN identity.account_profiles a ON a.account_id=l.account_id WHERE a.profile_id<>who)>=5
$$;

-- Preserve the existing curve, support exclusions and operator adjustments.

CREATE FUNCTION community.showcase(person_id uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object(
 'pins',ARRAY(SELECT jsonb_build_object('title',p.title,'id',p.id,'slot',x.slot) FROM identity.pins x
   JOIN community.posts p ON p.id=x.post WHERE x.person=a.id AND p.profile_id=a.id AND p.listed AND community.public_item_visible(p.id) ORDER BY x.slot),
 'projects',ARRAY(SELECT details FROM identity.projects WHERE person=a.id ORDER BY slot),
 'recognition',ARRAY(SELECT label FROM identity.milestones(a.id))
 ) FROM community.profiles a WHERE a.id=person_id AND NOT a.archived AND NOT a.example
$$;

CREATE OR REPLACE FUNCTION community.credit_table(period text,field text)
RETURNS TABLE(username text,club text,contributions int,credits int,helpful int,days int,signals int,reviewed int)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 WITH bounds AS NOT MATERIALIZED (
 SELECT CASE period WHEN 'week' THEN date_trunc('week',now()) WHEN 'month' THEN date_trunc('month',now())
 WHEN 'season' THEN date_trunc('quarter',now()) WHEN 'previous' THEN date_trunc('week',now())-interval '7 days'
 WHEN 'all' THEN '-infinity'::timestamptz ELSE now() END AS start,
 CASE WHEN period='previous' THEN date_trunc('week',now()) ELSE now() END AS stop
 ), members AS MATERIALIZED (
 SELECT p.id,p.username,a.account_id,m.club FROM community.profiles p JOIN identity.account_profiles a ON a.profile_id=p.id
 LEFT JOIN identity.club_people m ON m.person=p.id AND m.role IN ('member','deputy','captain') WHERE NOT p.example
 ), eligible AS MATERIALIZED (
 SELECT t.* FROM (
 SELECT p.id,p.profile_id,p.created_at::date AS day,p.is_reply,p.reviewed,p.format,
 row_number() OVER(PARTITION BY p.profile_id,lower(regexp_replace(p.body,'[[:space:]]+','','g')) ORDER BY p.created_at,p.id) AS copy
 FROM community.posts p CROSS JOIN bounds w JOIN members m ON m.id=p.profile_id
 WHERE p.listed AND p.created_at>=w.start AND p.created_at<w.stop AND community.public_item_visible(p.id)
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
 coalesce((SELECT sum(z.amount)::int FROM identity.earned() z CROSS JOIN bounds w WHERE z.person=m.id AND z.earned_at>=w.start AND z.earned_at<w.stop
 AND (field IS NULL OR EXISTS(SELECT FROM community.posts p JOIN community.room_fields f ON f.room_id=p.room_id JOIN community.fields d ON d.id=f.field_id WHERE p.id=z.post AND d.slug=field AND d.status='active'))),0)+
 coalesce((SELECT sum(x.amount)::int FROM identity.credit_adjustments x CROSS JOIN bounds w WHERE x.person=m.id AND x.created_at>=w.start AND x.created_at<w.stop),0)),
 f.h,f.d,coalesce(b.likes,0),f.r FROM effort f JOIN members m ON m.id=f.profile_id LEFT JOIN support b ON b.receiver=m.id CROSS JOIN identity.community_settings s
 ORDER BY 4 DESC,3 DESC,1 LIMIT 500
$$;

-- A referral can only narrow the configured, email-bound invitation allowlist.
-- No runtime role can approve one. Store only hashes and keep spent codes denied.
CREATE FUNCTION identity.referral_decision(request_id uuid,decision text,recipient_hash text DEFAULT NULL,invite_hash text DEFAULT NULL)
 RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE r identity.referrals%ROWTYPE;
BEGIN
 SELECT * INTO STRICT r FROM identity.referrals WHERE id=request_id FOR UPDATE;
 IF decision='approve' AND r.status='requested' AND recipient_hash IS NOT NULL AND invite_hash IS NOT NULL
 AND NOT EXISTS(SELECT FROM identity.accounts WHERE encode(sha256(convert_to(lower(btrim(email)),'UTF8')),'hex')=recipient_hash) THEN
   INSERT INTO identity.admissions(digest,referral,address_hash,expires) VALUES(invite_hash,r.id,recipient_hash,now()+interval '7 days');
   UPDATE identity.referrals SET status='approved' WHERE id=r.id;
 ELSIF decision IN ('revoke','decline') AND r.status IN ('requested','approved') THEN
   UPDATE identity.admissions SET revoked=true,address_hash=NULL WHERE referral=r.id AND redeemed IS NULL;
   IF r.status='approved' AND NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='UL409'; END IF;
   UPDATE identity.referrals SET status='declined' WHERE id=r.id;
 ELSE RAISE EXCEPTION USING ERRCODE='UL409'; END IF;
END $$;
CREATE FUNCTION identity.invite_available(code_digest text,recipient_hash text) RETURNS boolean
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT NOT EXISTS(SELECT FROM identity.admissions d WHERE (d.digest=code_digest OR d.address_hash=recipient_hash)
 AND (d.digest<>code_digest OR d.address_hash IS DISTINCT FROM recipient_hash OR d.referral IS NULL
 OR d.revoked OR d.redeemed IS NOT NULL OR d.expires<=now()))
$$;
CREATE FUNCTION identity.bind_admission() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE d identity.admissions%ROWTYPE;
BEGIN
 IF TG_TABLE_NAME='accounts' THEN
   SELECT * INTO d FROM identity.admissions WHERE address_hash=encode(sha256(convert_to(lower(btrim(NEW.email)),'UTF8')),'hex') FOR UPDATE;
   IF FOUND THEN
     IF d.revoked OR d.expires<=clock_timestamp() OR d.referral IS NULL OR d.redeemed IS NOT NULL THEN RAISE EXCEPTION USING ERRCODE='UL403'; END IF;
     UPDATE identity.admissions SET enrolled=NEW.id,redeemed=clock_timestamp(),address_hash=NULL WHERE digest=d.digest;
   END IF;
 ELSE
   UPDATE identity.referrals r SET status='redeemed',recipient=NEW.profile_id FROM identity.admissions d
   WHERE d.referral=r.id AND NOT d.revoked AND d.enrolled=NEW.account_id AND r.status='approved'
     AND EXISTS(SELECT FROM identity.accounts WHERE id=NEW.account_id AND email_verified);
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER bind_signup AFTER INSERT ON identity.accounts FOR EACH ROW EXECUTE FUNCTION identity.bind_admission();
CREATE TRIGGER bind_onboarding AFTER INSERT ON identity.account_profiles FOR EACH ROW EXECUTE FUNCTION identity.bind_admission();
CREATE FUNCTION identity.detach_invite() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF NEW.referral IS NULL OR (NEW.enrolled IS NULL AND OLD.enrolled IS NOT NULL) THEN
   NEW.revoked:=true; NEW.address_hash:=NULL; NEW.enrolled:=NULL;
   IF NEW.referral IS NOT NULL THEN UPDATE identity.referrals SET recipient=NULL,status='declined' WHERE id=NEW.referral; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER detach_invite BEFORE UPDATE OF referral,enrolled ON identity.admissions FOR EACH ROW EXECUTE FUNCTION identity.detach_invite();

CREATE FUNCTION community.contribute(sid uuid,op text,v jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE a record; me uuid; p community.posts%ROWTYPE; item uuid:=(v->>'id')::uuid;
 b identity.briefs%ROWTYPE; entry uuid; target integer; seat text; before_slot integer; other_post uuid; rev integer;
BEGIN
 IF v IS NULL OR jsonb_typeof(v)<>'object' OR octet_length(v::text)>24000 OR op IS NULL OR
   EXISTS(SELECT FROM jsonb_each(v) x WHERE jsonb_typeof(x.value)<>'string') THEN RAISE EXCEPTION USING ERRCODE='22023'; END IF;
 SELECT * INTO a FROM identity.community_actor(sid,false);
 me:=a.profile_id;
 PERFORM identity.interaction_quota(a.account_id);
 IF op IN ('project','remove-project') THEN
   target:=(v->>'slot')::int;
   IF op='remove-project' THEN DELETE FROM identity.projects WHERE person=me AND slot=target;
   ELSE
     IF v-ARRAY['slot','title','description','skills','repository','url','dates','collaborators']<>'{}'
       OR coalesce(length(btrim(v->>'title')),0) NOT BETWEEN 1 AND 90 OR coalesce(length(btrim(v->>'description')),0) NOT BETWEEN 1 AND 500
       OR EXISTS(SELECT FROM jsonb_each_text(v) WHERE length(value)>500)
       OR (nullif(v->>'url','') IS NOT NULL AND v->>'url' !~ '^https://[A-Za-z0-9.-]+([/?#][^[:space:]]*)?$')
       OR (nullif(v->>'repository','') IS NOT NULL AND v->>'repository' !~ '^https://github[.]com/[A-Za-z0-9-]+/[A-Za-z0-9_.-]+/?$')
       THEN RAISE EXCEPTION USING ERRCODE='22023'; END IF;
     INSERT INTO identity.projects VALUES(me,target,v) ON CONFLICT(person,slot) DO UPDATE SET details=excluded.details;
   END IF;
   RETURN '{}';
 END IF;
 SELECT * INTO p FROM community.posts WHERE id=item AND NOT is_reply AND listed AND community.public_item_visible(id) FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='UL404'; END IF;
 IF op IN ('pin','unpin','move') AND p.profile_id=me THEN
   SELECT slot INTO before_slot FROM identity.pins WHERE post=item AND person=me;
   IF op='unpin' THEN DELETE FROM identity.pins WHERE person=me AND post=item;
   ELSIF op='pin' AND before_slot IS NULL THEN
     SELECT i INTO target FROM generate_series(1,3) i WHERE NOT EXISTS(SELECT FROM identity.pins WHERE person=me AND slot=i) ORDER BY i LIMIT 1;
     IF target IS NULL THEN RAISE EXCEPTION USING ERRCODE='UL409'; END IF;
     INSERT INTO identity.pins VALUES(me,item,target);
   ELSIF op='move' AND before_slot IS NOT NULL THEN
     target:=(v->>'slot')::int;
     IF before_slot=target THEN RETURN '{}'; END IF;
     DELETE FROM identity.pins WHERE person=me AND slot=target RETURNING post INTO other_post;
     UPDATE identity.pins SET slot=target WHERE post=item;
     IF other_post IS NOT NULL THEN INSERT INTO identity.pins VALUES(me,other_post,before_slot); END IF;
   END IF;
 ELSIF op='entry' AND p.format='Challenge' THEN
   SELECT * INTO b FROM identity.briefs WHERE post=item AND NOT withdrawn AND completed IS NULL AND starts<=now() AND deadline>now() FOR UPDATE;
   IF NOT FOUND OR b.author=me OR coalesce(length(btrim(v->>'body')),0)<60 THEN RAISE EXCEPTION USING ERRCODE='UL403'; END IF;
   SELECT m.club INTO seat FROM identity.club_people m JOIN community.clubs c ON c.slug=m.club WHERE m.person=me
     AND m.club=ANY(b.clubs) AND m.role IN ('captain','deputy','member') AND NOT c.suspended AND NOT c.retired FOR SHARE OF m,c;
   IF seat IS NULL THEN RAISE EXCEPTION USING ERRCODE='UL403'; END IF;
   SELECT id INTO entry FROM community.publish_reply(sid,item,NULL,v->>'body',(v->>'request')::uuid);
   INSERT INTO identity.entries VALUES(b.id,me,seat,entry) ON CONFLICT(reply) DO NOTHING;
 ELSIF op='review-code' AND p.format='Snippet' AND p.profile_id<>me THEN
   rev:=(v->>'revision')::int;
   IF rev IS NULL OR rev NOT BETWEEN 1 AND (SELECT count(*)+1 FROM identity.snippet_versions WHERE post=item)
    OR coalesce(length(btrim(v->>'body')),0)<60 OR coalesce(v->>'lines','') !~ '^([1-9][0-9]{0,3}(-[1-9][0-9]{0,3})?)?$'
    OR EXISTS(SELECT FROM identity.member_links WHERE blocked AND (person,other) IN ((me,p.profile_id),(p.profile_id,me)))
    THEN RAISE EXCEPTION USING ERRCODE='22023'; END IF;
   SELECT id INTO entry FROM community.publish_reply(sid,item,NULL,v->>'body',(v->>'request')::uuid);
   INSERT INTO identity.reviews(reply,subject,reviewer,revision,lines) VALUES(entry,item,me,rev,coalesce(v->>'lines','')) ON CONFLICT(reply) DO NOTHING;
 ELSIF op='resolve-feedback' AND p.profile_id=me THEN
   UPDATE identity.reviews SET resolved=true WHERE subject=item AND reply=(v->>'reply')::uuid AND community.public_item_visible(reply);
   IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='UL404'; END IF;
 ELSE RAISE EXCEPTION USING ERRCODE='UL403'; END IF;
 RETURN '{}';
END $$;


CREATE FUNCTION community.manage_brief(sid uuid,op text,v jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE a record; b identity.briefs%ROWTYPE; item uuid; refs text[]; start_at timestamptz; k text:=v->>'kind';
BEGIN
 SELECT * INTO a FROM identity.community_actor(sid,true);
 IF op='list' THEN
   RETURN (SELECT coalesce(jsonb_agg(to_jsonb(t)),'[]') FROM
    (SELECT id,kind,title,description,objective,requirements,clubs,starts,deadline,post,completed,archived,withdrawn,homepage
      FROM identity.briefs WHERE author=a.profile_id ORDER BY starts DESC LIMIT 50) t);
 END IF;
 PERFORM identity.interaction_quota(a.account_id);
 IF op='draft' THEN
   refs:=string_to_array(coalesce(v->>'clubs',''),',');
   start_at:=(v->>'starts')::timestamptz;
   IF k='weekly' THEN
     start_at:=date_trunc('week',start_at AT TIME ZONE 'UTC') AT TIME ZONE 'UTC';
     refs:='{}';
   ELSIF cardinality(refs)<>(SELECT count(*) FROM community.clubs WHERE slug=ANY(refs) AND NOT suspended AND NOT retired)
     THEN RAISE EXCEPTION USING ERRCODE='22023';
   END IF;
   INSERT INTO identity.briefs(id,author,kind,title,description,objective,requirements,clubs,starts,deadline,homepage)
     VALUES((v->>'request')::uuid,a.profile_id,k,btrim(v->>'title'),btrim(v->>'description'),coalesce(v->>'objective',''),
     coalesce(v->>'requirements',''),refs,start_at,CASE WHEN k='weekly' THEN start_at+interval '168 hours' ELSE (v->>'deadline')::timestamptz END,
     coalesce(v->>'homepage'='on',false)) ON CONFLICT(id) DO NOTHING;
   RETURN '{}';
 END IF;
 SELECT * INTO b FROM identity.briefs WHERE author=a.profile_id AND id=(v->>'id')::uuid AND NOT withdrawn FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='UL404'; END IF;
 IF op='publish' AND b.post IS NULL AND b.deadline>now() THEN
   IF cardinality(b.clubs)<>(SELECT count(*) FROM community.clubs WHERE slug=ANY(b.clubs) AND NOT suspended AND NOT retired) THEN RAISE EXCEPTION USING ERRCODE='UL409'; END IF;
   SELECT id INTO item FROM community.publish_post(sid,'breakroom',b.title,b.description,b.id) WHERE created;
   IF item IS NULL THEN RAISE EXCEPTION USING ERRCODE='UL409'; END IF;
   UPDATE community.posts SET format=CASE WHEN b.kind='weekly' THEN 'Question' ELSE 'Challenge' END,club_slug=b.clubs[1],
     deadline=CASE WHEN b.kind='challenge' THEN b.deadline END WHERE id=item;
   UPDATE identity.briefs SET post=item WHERE id=b.id;
 ELSIF op='withdraw' THEN
   UPDATE identity.briefs SET withdrawn=true WHERE id=b.id;
   UPDATE community.posts SET listed=false WHERE id=b.post;
 ELSIF op='complete' AND b.kind='challenge' AND b.deadline<=now() AND b.completed IS NULL AND community.public_item_visible(b.post)
     AND nullif(btrim(v->>'outcome'),'') IS NOT NULL THEN
   UPDATE identity.briefs SET completed=now(),outcome=btrim(v->>'outcome') WHERE id=b.id;
 ELSIF op='archive' AND b.completed IS NOT NULL THEN UPDATE identity.briefs SET archived=true WHERE id=b.id;
 ELSE RAISE EXCEPTION USING ERRCODE='UL409'; END IF;
 RETURN '{}';
END $$;

CREATE FUNCTION community.brief_list() RETURNS SETOF jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('post',b.post,'title',b.title,'kind',b.kind,'clubs',b.clubs,'starts',b.starts,'deadline',b.deadline,
   'objective',b.objective,'requirements',b.requirements,'homepage',b.homepage,'outcome',b.outcome,
   'state',CASE WHEN b.archived THEN 'Archived' WHEN b.completed IS NOT NULL THEN 'Completed'
     WHEN b.starts>now() THEN 'Published' WHEN b.deadline>now() THEN 'Open' WHEN b.kind='weekly' THEN 'Previous' ELSE 'Review' END,
   'count',CASE WHEN b.kind='weekly' THEN (SELECT reply_count FROM community.item_totals(ARRAY[b.post])) ELSE
    (SELECT count(*) FROM identity.entries e WHERE e.brief=b.id AND community.public_item_visible(e.reply)) END)
 FROM identity.briefs b WHERE NOT b.withdrawn AND b.post IS NOT NULL AND community.public_item_visible(b.post)
 ORDER BY b.starts DESC LIMIT 52
$$;

CREATE FUNCTION community.review_list(item uuid) RETURNS SETOF jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('reply',q.id,'body',q.body,'club',e.club,'revision',r.revision,'lines',r.lines,'resolved',r.resolved)
 FROM community.posts q LEFT JOIN identity.entries e ON e.reply=q.id LEFT JOIN identity.reviews r ON r.reply=q.id
 WHERE q.root_post_id=item AND q.is_reply AND (e.reply IS NOT NULL OR r.reply IS NOT NULL) AND community.public_item_visible(q.id)
 ORDER BY q.created_at,q.id LIMIT 100
$$;
-- A snapshot records the time it was superseded. A revision began with the preceding snapshot, or publication.
CREATE OR REPLACE FUNCTION community.post_extras(item uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object(
 'versions',coalesce((SELECT jsonb_agg(body ORDER BY revision) FROM identity.snippet_versions WHERE post=item),'[]'),
 'times',ARRAY[p.created_at]||ARRAY(SELECT created_at FROM identity.snippet_versions WHERE post=item ORDER BY revision),
 'votes',coalesce((SELECT jsonb_object_agg(choice,n) FROM (SELECT choice,count(*) n FROM identity.ballots WHERE post=item GROUP BY choice) t),'{}'))
 FROM community.posts p WHERE p.id=item AND community.public_item_visible(item)
$$;

CREATE FUNCTION community.recap(sid uuid,days int) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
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
    SELECT reason,amount,earned_at FROM awards
    UNION ALL SELECT 'Operator adjustment',amount,created_at FROM identity.credit_adjustments WHERE person=a.profile_id
 ) x WHERE earned_at>=since ORDER BY earned_at DESC LIMIT 40),
 'referral',(SELECT CASE WHEN EXISTS(SELECT FROM awards WHERE reason='Referral contribution' AND earned_at>=r.created_at) THEN 'qualified'
   WHEN d.revoked THEN 'revoked' WHEN r.status='approved' AND d.redeemed IS NOT NULL THEN 'awaiting onboarding'
   WHEN r.status='approved' AND d.expires<=now() THEN 'expired' ELSE r.status END
 FROM identity.referrals r LEFT JOIN identity.admissions d ON d.referral=r.id WHERE r.person=a.profile_id ORDER BY r.created_at DESC LIMIT 1)
 ));
END $$;

-- One actor counts once across repeat responses and Signals in Trending.
CREATE FUNCTION community.trend(items uuid[]) RETURNS TABLE(id uuid,people bigint) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 WITH valid AS MATERIALIZED (
 SELECT p.id,p.profile_id FROM community.posts p WHERE cardinality(items)<=100 AND p.id=ANY(items)
 AND NOT p.is_reply AND p.listed AND community.public_item_visible(p.id)
 )
 SELECT p.id,count(DISTINCT x.actor) FROM valid p CROSS JOIN LATERAL (
 SELECT ap.profile_id AS actor FROM identity.item_likes l JOIN identity.account_profiles ap ON l.account_id=ap.account_id WHERE l.post_id=p.id AND l.created_at>now()-interval '7 days'
 UNION ALL SELECT q.profile_id FROM community.posts q JOIN identity.account_profiles ap ON q.profile_id=ap.profile_id WHERE q.root_post_id=p.id AND q.created_at>now()-interval '7 days'
 AND q.is_reply AND length(btrim(q.body))>=30 AND community.public_item_visible(q.id)
 ) x WHERE x.actor<>p.profile_id GROUP BY p.id
$$;
REVOKE ALL ON FUNCTION identity.unpublish_extras(),identity.earned(),identity.milestones(uuid),identity.referral_decision(uuid,text,text,text),
 identity.invite_available(text,text),identity.bind_admission(),identity.detach_invite(),community.showcase(uuid),community.contribute(uuid,text,jsonb),
 community.manage_brief(uuid,text,jsonb),community.brief_list(),community.review_list(uuid),community.recap(uuid,int),community.trend(uuid[]) FROM PUBLIC;
COMMIT;
