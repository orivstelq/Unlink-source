BEGIN;
-- Existing login roles receive EXECUTE grants only. No identity table is exposed.
CREATE FUNCTION community.club_directory() RETURNS SETOF jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('slug',c.slug,'name',c.name,'description',c.description,'interests',c.interests,
 'created',c.created_at,'capacity',least(c.capacity,s.club_limit),'admission',c.admission,
 'links',(SELECT count(*) FROM identity.club_links WHERE club=c.slug),
 'members',coalesce((SELECT jsonb_agg(jsonb_build_object('name',p.username,'role',m.role) ORDER BY m.role,m.joined)
 FROM identity.club_people m JOIN community.profiles p ON p.id=m.person
 WHERE m.club=c.slug AND m.role IN ('captain','deputy','member') AND NOT p.example),'[]'))
 FROM community.clubs c CROSS JOIN identity.community_settings s WHERE NOT c.suspended AND NOT c.retired ORDER BY c.name LIMIT 100
$$;

CREATE FUNCTION community.member_state(sid uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE a record; allowance integer; used integer; next_time timestamptz;
BEGIN
 SELECT * INTO a FROM identity.community_actor(sid,false);
 SELECT daily_posts INTO allowance FROM identity.community_settings;
 SELECT count(*),min(posted)+interval '24 hours' INTO used,next_time FROM identity.originals
 WHERE person=a.profile_id AND posted>clock_timestamp()-interval '24 hours';
 RETURN jsonb_build_object(
 'left',greatest(0,allowance-used),'limit',allowance,'next',next_time,
 'linked',ARRAY(SELECT p.username FROM identity.member_links l JOIN community.profiles p ON l.other=p.id
    WHERE l.person=a.profile_id AND NOT l.blocked AND NOT p.archived ORDER BY p.username LIMIT 500),
 'incoming',ARRAY(SELECT p.username FROM identity.member_links l JOIN community.profiles p ON l.person=p.id
    WHERE l.other=a.profile_id AND NOT l.blocked AND NOT p.archived ORDER BY p.username LIMIT 500),
 'blocked',ARRAY(SELECT p.username FROM identity.member_links l JOIN community.profiles p ON l.other=p.id
    WHERE l.person=a.profile_id AND l.blocked LIMIT 500),
 'clubs',ARRAY(SELECT club FROM identity.club_links WHERE person=a.profile_id LIMIT 200),
 'roles',coalesce((SELECT jsonb_object_agg(club,role) FROM identity.club_people WHERE person=a.profile_id),'{}'),
 'pending',coalesce((SELECT jsonb_agg(jsonb_build_object('club',m.club,'name',p.username,'role',m.role))
 FROM identity.club_people m JOIN community.profiles p ON p.id=m.person JOIN identity.club_people me ON me.club=m.club
 WHERE me.person=a.profile_id AND me.role IN ('captain','deputy') AND m.role IN ('invited','pending','removed')),'[]'),
 'referral',(SELECT status FROM identity.referrals WHERE person=a.profile_id ORDER BY created_at DESC LIMIT 1),
 'insights',(SELECT visits FROM identity.member_insights WHERE person=a.profile_id));
END $$;

CREATE FUNCTION community.personal_items(sid uuid,items uuid[]) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE a record;
BEGIN
 IF cardinality(items)>100 THEN RAISE EXCEPTION USING ERRCODE='22023'; END IF;
 SELECT * INTO a FROM identity.community_actor(sid,false);
 RETURN jsonb_build_object('relayed',ARRAY(SELECT post FROM identity.relays WHERE person=a.profile_id AND post=ANY(items)),
 'finished',ARRAY(SELECT post_id FROM identity.saved_posts WHERE account_id=a.account_id AND post_id=ANY(items) AND finished));
END $$;

CREATE FUNCTION community.member_command(sid uuid,op text,v jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE a record; me uuid; dest uuid; item uuid; k text:=nullif(v->>'club',''); who text:=v->>'name';
 c community.clubs%ROWTYPE; mine text; theirs text; n integer; lim integer; chosen text; comment uuid; p community.posts%ROWTYPE;
 request uuid; receipt record; fmt text; moment timestamptz; oldrev integer; today text:=(now() AT TIME ZONE 'UTC')::date::text;
BEGIN
 IF v IS NULL OR jsonb_typeof(v)<>'object' OR octet_length(v::text)>30000 OR op IS NULL THEN RAISE EXCEPTION USING ERRCODE='22023'; END IF;
 SELECT * INTO a FROM identity.community_actor(sid,false);
 me:=a.profile_id;
 PERFORM identity.interaction_quota(a.account_id);
 IF who IS NOT NULL THEN
   SELECT id INTO dest FROM community.profiles WHERE username_normalized=lower(who) AND NOT archived;
   IF dest IS NULL OR dest=me THEN RAISE EXCEPTION USING ERRCODE='UL404'; END IF;
 END IF;
 IF op='create' THEN
   IF EXISTS(SELECT FROM identity.club_people WHERE person=me AND role IN ('captain','deputy','member')) THEN RAISE EXCEPTION USING ERRCODE='UL409'; END IF;
   INSERT INTO community.clubs(slug,name,interests,description) VALUES(k,btrim(v->>'title'),btrim(v->>'interests'),btrim(v->>'body'));
   INSERT INTO identity.club_people VALUES(k,me,'captain',now());
 ELSIF op IN ('link','unlink','block','unblock') AND dest IS NOT NULL THEN
   PERFORM pg_advisory_xact_lock(hashtextextended(least(me,dest)::text||greatest(me,dest)::text,17));
   IF op='block' THEN
     DELETE FROM identity.member_links WHERE person=dest AND other=me AND NOT blocked;
     INSERT INTO identity.member_links VALUES(me,dest,true) ON CONFLICT(person,other) DO UPDATE SET blocked=true;
   ELSIF op='link' THEN
     IF EXISTS(SELECT FROM identity.member_links WHERE blocked AND (person,other) IN ((me,dest),(dest,me))) THEN RAISE EXCEPTION USING ERRCODE='UL403'; END IF;
     INSERT INTO identity.member_links VALUES(me,dest,false) ON CONFLICT DO NOTHING;
   ELSE DELETE FROM identity.member_links WHERE person=me AND other=dest AND blocked=(op='unblock'); END IF;
 ELSIF op='referral' THEN
   IF NOT EXISTS(SELECT FROM identity.referrals WHERE person=me AND created_at>now()-interval '7 days') THEN
     INSERT INTO identity.referrals(person) VALUES(me) ON CONFLICT DO NOTHING;
   END IF;
 ELSIF op='insights-on' THEN
   INSERT INTO identity.member_insights(person) VALUES(me) ON CONFLICT DO NOTHING;
 ELSIF op='insights-off' THEN DELETE FROM identity.member_insights WHERE person=me;
 ELSIF op='visit' THEN
   UPDATE identity.member_insights SET visits=coalesce((SELECT jsonb_object_agg(key,value) FROM jsonb_each(visits) WHERE key::date>today::date-90),'{}') ||
     jsonb_build_object(today,coalesce((visits->>today)::int,0)+1) WHERE person=me;
 ELSIF op='portfolio' THEN
   IF EXISTS(SELECT FROM jsonb_each(v) e WHERE e.key NOT IN ('skills','projects','interests','research','honors','achievements','github','website','orcid','professional')
     OR jsonb_typeof(e.value)<>'string' OR length(e.value#>>'{}')>400) THEN RAISE EXCEPTION USING ERRCODE='22023'; END IF;
   UPDATE community.profiles SET portfolio=v WHERE id=me;
 ELSIF op IN ('finish','unfinish') THEN
   UPDATE identity.saved_posts SET finished=(op='finish') WHERE account_id=a.account_id AND post_id=(v->>'id')::uuid;
 ELSIF op IN ('relay','unrelay','revise','vote') THEN
   item:=(v->>'id')::uuid;
   IF op='unrelay' THEN DELETE FROM identity.relays WHERE person=me AND post=item; RETURN '{}'; END IF;
   PERFORM identity.social_actor(sid,item,true);
   SELECT * INTO p FROM community.posts WHERE id=item;
   IF EXISTS(SELECT FROM identity.member_links WHERE blocked AND (person,other) IN ((me,p.profile_id),(p.profile_id,me))) THEN RAISE EXCEPTION USING ERRCODE='UL403'; END IF;
   IF op='revise' THEN
     IF p.profile_id<>me OR p.format IS DISTINCT FROM 'Snippet' OR p.hidden_at IS NOT NULL OR
       EXISTS(SELECT FROM identity.post_reports WHERE post_id=item) OR coalesce(length(btrim(v->>'body')),0) NOT BETWEEN 1 AND 5000 THEN RAISE EXCEPTION USING ERRCODE='UL403'; END IF;
     SELECT coalesce(max(revision),0) INTO oldrev FROM identity.snippet_versions WHERE post=item;
     IF oldrev IS DISTINCT FROM (v->>'revision')::int OR oldrev>=25 THEN RAISE EXCEPTION USING ERRCODE='UL409'; END IF;
     INSERT INTO identity.snippet_versions(post,revision,body) VALUES(item,oldrev+1,p.body);
     UPDATE community.posts SET body=v->>'body',reviewed=false WHERE id=item;
   ELSIF op='vote' THEN
     IF p.format IS DISTINCT FROM 'Poll' OR (v->>'choice')::int>cardinality(string_to_array(p.body,E'\n')) THEN RAISE EXCEPTION USING ERRCODE='22023'; END IF;
     INSERT INTO identity.ballots VALUES(me,item,(v->>'choice')::int) ON CONFLICT DO NOTHING;
   ELSE
     IF k IS NOT NULL AND NOT EXISTS(SELECT FROM identity.club_people m JOIN community.clubs b ON b.slug=m.club
       WHERE m.person=me AND m.club=k AND m.role IN ('member','captain','deputy') AND NOT b.suspended AND NOT b.retired) THEN RAISE EXCEPTION USING ERRCODE='UL403'; END IF;
     IF nullif(v->>'room','') IS NOT NULL AND NOT EXISTS(SELECT FROM community.rooms WHERE slug=v->>'room' AND is_open) THEN RAISE EXCEPTION USING ERRCODE='UL403'; END IF;
     IF NOT EXISTS(SELECT FROM identity.relays WHERE person=me AND post=item) THEN
       IF length(btrim(v->>'body'))>0 THEN
         SELECT id INTO comment FROM community.publish_reply(sid,item,NULL,v->>'body',(v->>'request')::uuid);
       END IF;
       INSERT INTO identity.relays(person,post,club,room,comment_id) VALUES(me,item,k,nullif(v->>'room',''),comment);
     END IF;
   END IF;
 ELSIF op='write' THEN
   fmt:=v->>'format'; request:=(v->>'request')::uuid; moment:=nullif(v->>'deadline','')::timestamptz;
   IF fmt IS NULL OR fmt NOT IN ('Discussion','Question','Research','Snippet','Challenge','Build log','Peer review','Time capsule','Poll')
     OR (fmt='Challenge' AND k IS NULL) OR (fmt IN ('Time capsule','Challenge') AND (moment IS NULL OR moment<=now()))
     OR (fmt='Poll' AND (cardinality(string_to_array(v->>'body',E'\n')) NOT BETWEEN 2 AND 4 OR
       EXISTS(SELECT FROM unnest(string_to_array(v->>'body',E'\n')) option WHERE length(btrim(option)) NOT BETWEEN 1 AND 120)))
     THEN RAISE EXCEPTION USING ERRCODE='22023'; END IF;
   IF k IS NOT NULL THEN
     PERFORM 1 FROM community.clubs WHERE slug=k AND NOT suspended AND NOT retired FOR UPDATE;
     IF NOT FOUND OR NOT EXISTS(SELECT FROM identity.club_people WHERE club=k AND person=me AND role IN ('captain','deputy','member')) THEN RAISE EXCEPTION USING ERRCODE='UL403'; END IF;
   END IF;
   SELECT * INTO receipt FROM community.publish_post(sid,v->>'room',v->>'title',v->>'body',request);
   IF receipt.created THEN
     UPDATE community.posts SET format=fmt,club_slug=k,deadline=moment WHERE id=receipt.id;
   ELSIF NOT EXISTS(SELECT FROM community.posts WHERE id=receipt.id AND format=fmt AND club_slug IS NOT DISTINCT FROM k AND deadline IS NOT DISTINCT FROM moment) THEN
     RAISE EXCEPTION USING ERRCODE='UL409';
   END IF;
   RETURN jsonb_build_object('id',receipt.id);
 ELSE
   -- Every seat change takes the same club lock. The partial unique index
   -- arbitrates two different captains approving the same person concurrently.
   SELECT * INTO c FROM community.clubs WHERE slug=k AND NOT retired FOR UPDATE;
   IF NOT FOUND OR (c.suspended AND op NOT IN ('leave','unfollow')) THEN RAISE EXCEPTION USING ERRCODE='UL404'; END IF;
   SELECT role INTO mine FROM identity.club_people WHERE club=k AND person=me;
   SELECT role INTO theirs FROM identity.club_people WHERE club=k AND person=dest;
   SELECT least(c.capacity,club_limit) INTO lim FROM identity.community_settings;
   SELECT count(*) INTO n FROM identity.club_people WHERE club=k AND role IN ('captain','deputy','member');
   IF op='follow' THEN INSERT INTO identity.club_links VALUES(me,k) ON CONFLICT DO NOTHING;
   ELSIF op='unfollow' THEN DELETE FROM identity.club_links WHERE person=me AND club=k;
   ELSIF op='report' THEN INSERT INTO identity.club_reports(person,club,reason) VALUES(me,k,btrim(v->>'body')) ON CONFLICT DO NOTHING;
   ELSIF op='leave' AND mine IS DISTINCT FROM 'removed' THEN
     DELETE FROM identity.club_people WHERE person=me AND club=k;
     IF mine='captain' AND n=1 THEN UPDATE community.clubs SET admission='open' WHERE slug=k; END IF;
   ELSIF op='join' OR (op='approve' AND mine IN ('captain','deputy') AND theirs='pending') THEN
     IF op='join' THEN
       IF mine IN ('captain','deputy','member') THEN RETURN '{}'; END IF;
       IF mine='removed' OR (c.admission='invite' AND mine IS DISTINCT FROM 'invited') THEN RAISE EXCEPTION USING ERRCODE='UL403'; END IF;
       dest:=me;
     END IF;
     IF n>=lim THEN RAISE EXCEPTION USING ERRCODE='UL409'; END IF;
     chosen:=CASE WHEN op='join' AND c.admission='apply' AND mine IS DISTINCT FROM 'invited' THEN 'pending'
       WHEN n=0 THEN 'captain' ELSE 'member' END;
     INSERT INTO identity.club_people VALUES(k,dest,chosen,now()) ON CONFLICT(club,person) DO UPDATE SET role=excluded.role,joined=now();
   ELSIF op='policy' AND mine='captain' AND (v->>'capacity')::int BETWEEN greatest(1,n) AND (SELECT club_limit FROM identity.community_settings) THEN
     UPDATE community.clubs SET admission=v->>'admission',capacity=(v->>'capacity')::int WHERE slug=k;
   ELSIF mine IN ('captain','deputy') AND dest IS NOT NULL AND op='invite'
     AND EXISTS(SELECT FROM identity.account_profiles WHERE profile_id=dest)
     AND NOT EXISTS(SELECT FROM identity.member_links WHERE blocked AND (person,other) IN ((me,dest),(dest,me))) THEN
     INSERT INTO identity.club_people VALUES(k,dest,'invited',now()) ON CONFLICT(club,person) DO UPDATE SET role='invited' WHERE club_people.role IN ('removed','pending');
   ELSIF mine IN ('captain','deputy') AND op='reject' AND theirs IN ('pending','invited') THEN
     DELETE FROM identity.club_people WHERE person=dest AND club=k;
   ELSIF mine='captain' AND theirs IN ('deputy','member') AND op IN ('transfer','deputy','demote','remove') THEN
     IF op='transfer' THEN UPDATE identity.club_people SET role='member' WHERE person=me AND club=k; END IF;
     IF op='deputy' THEN UPDATE identity.club_people SET role='member' WHERE role='deputy' AND club=k; END IF;
     UPDATE identity.club_people SET role=CASE op WHEN 'transfer' THEN 'captain' WHEN 'deputy' THEN 'deputy' WHEN 'remove' THEN 'removed' ELSE 'member' END WHERE club=k AND person=dest;
   ELSE RAISE EXCEPTION USING ERRCODE='UL403'; END IF;
 END IF;
 RETURN '{}';
END $$;
ALTER FUNCTION identity.no_example_login() SECURITY DEFINER;

CREATE FUNCTION community.shares(scope text,subject text) RETURNS TABLE(id uuid,by_name text,comment_id uuid)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT x.post,p.username::text,CASE WHEN community.public_item_visible(x.comment_id) THEN x.comment_id END
 FROM identity.relays x JOIN community.profiles p ON p.id=x.person JOIN community.posts t ON t.id=x.post
 WHERE (CASE scope WHEN 'member' THEN p.username_normalized=lower(subject) WHEN 'club' THEN x.club=subject WHEN 'room' THEN x.room=subject ELSE false END)
 AND community.public_item_visible(x.post) AND NOT EXISTS(SELECT FROM identity.member_links WHERE blocked AND (person,other) IN ((x.person,t.profile_id),(t.profile_id,x.person)))
 AND (x.club IS NULL OR EXISTS(SELECT FROM community.clubs WHERE slug=x.club AND NOT suspended AND NOT retired))
 AND (x.room IS NULL OR EXISTS(SELECT FROM community.rooms WHERE slug=x.room AND is_open))
 ORDER BY x.created_at DESC LIMIT 25
$$;
CREATE FUNCTION community.post_extras(item uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object(
 'versions',coalesce((SELECT jsonb_agg(body ORDER BY revision) FROM identity.snippet_versions WHERE post=item),'[]'),
 'votes',coalesce((SELECT jsonb_object_agg(choice,n) FROM (SELECT choice,count(*) n FROM identity.ballots WHERE post=item GROUP BY choice) t),'{}'))
 WHERE community.public_item_visible(item)
$$;

CREATE FUNCTION community.prominence() RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT least(starter_percent,greatest(0,100-2*(SELECT count(*)::int FROM (
   SELECT 1 FROM community.posts p JOIN identity.account_profiles a ON a.profile_id=p.profile_id
   WHERE p.created_at>now()-interval '14 days' AND NOT is_reply AND community.public_item_visible(p.id) LIMIT 50
 ) r))) FROM identity.community_settings
$$;

-- Eligibility is evaluated at read time so moderation and erasure revoke credit.
CREATE FUNCTION community.credit_table(period text,field text)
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
 WHERE p.created_at>=w.start AND p.created_at<w.stop AND community.public_item_visible(p.id)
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
 coalesce((SELECT sum(x.amount)::int FROM identity.credit_adjustments x CROSS JOIN bounds w WHERE x.person=m.id AND x.created_at>=w.start AND x.created_at<w.stop),0)),
 f.h,f.d,coalesce(b.likes,0),f.r FROM effort f JOIN members m ON m.id=f.profile_id LEFT JOIN support b ON b.receiver=m.id CROSS JOIN identity.community_settings s
 ORDER BY 4 DESC,3 DESC,1 LIMIT 500
$$;
REVOKE ALL ON FUNCTION community.member_command(uuid,text,jsonb),community.member_state(uuid),community.personal_items(uuid,uuid[]),
 community.club_directory(),community.shares(text,text),community.post_extras(uuid),community.prominence(),community.credit_table(text,text) FROM PUBLIC;
COMMIT;
