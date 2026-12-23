BEGIN;
-- One site question and one per club in each Monday UTC slot.
CREATE UNIQUE INDEX scoped_weekly_slot ON identity.briefs
 ((coalesce(clubs[1],'')),date_trunc('week',starts AT TIME ZONE 'UTC'))
 WHERE kind='weekly' AND post IS NOT NULL AND NOT withdrawn;
DROP INDEX identity.weekly_slot;
CREATE TABLE identity.club_features (
 club text PRIMARY KEY REFERENCES community.clubs(slug) ON DELETE CASCADE,
 post uuid NOT NULL UNIQUE REFERENCES community.posts(id) ON DELETE CASCADE
);
ALTER TABLE identity.club_features ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION community.club_feature(sl text) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT p.id FROM identity.club_features f JOIN community.posts p ON p.id=f.post
 JOIN community.clubs c ON c.slug=f.club JOIN community.profiles a ON a.id=p.profile_id
 WHERE f.club=sl AND p.club_slug=sl AND NOT c.retired AND NOT c.suspended AND NOT a.archived
 AND p.listed AND NOT p.is_reply AND p.thread_removed_at IS NULL AND community.public_item_visible(p.id)
$$;

CREATE FUNCTION community.club_editor(sid uuid,op text,v jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE a record; b identity.briefs%ROWTYPE; sl text:=v->>'club'; item uuid; week_start timestamptz;
BEGIN
 SELECT * INTO a FROM identity.community_actor(sid,false);
 PERFORM 1 FROM community.clubs c JOIN identity.club_people m ON c.slug=m.club
 WHERE c.slug=sl AND m.person=a.profile_id AND m.role IN ('captain','deputy') AND NOT c.retired AND NOT c.suspended FOR SHARE OF c,m;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='UL403'; END IF;
 IF op='club-list' THEN
   RETURN (SELECT coalesce(jsonb_agg(to_jsonb(t)),'[]') FROM
    (SELECT id,version,title,description,starts,post FROM identity.briefs
     WHERE kind='weekly' AND author=a.profile_id AND clubs=ARRAY[sl] AND NOT withdrawn AND (post IS NULL OR starts>now())
     ORDER BY starts DESC,id LIMIT 30) t);
 END IF;
 PERFORM identity.interaction_quota(a.account_id);
 IF op='club-feature' THEN
   item:=(v->>'id')::uuid;
   IF NOT EXISTS(SELECT FROM community.posts p JOIN community.profiles u ON u.id=p.profile_id
     WHERE p.id=item AND p.club_slug=sl AND NOT p.is_reply AND p.listed AND NOT u.archived
     AND p.thread_removed_at IS NULL AND community.public_item_visible(p.id)) THEN RAISE EXCEPTION USING ERRCODE='UL404'; END IF;
   INSERT INTO identity.club_features VALUES(sl,item) ON CONFLICT(club) DO UPDATE SET post=excluded.post;
   RETURN '{}';
 ELSIF op='club-unfeature' THEN
   DELETE FROM identity.club_features WHERE club=sl AND post=(v->>'id')::uuid;
   RETURN '{}';
 END IF;
 IF op IN ('club-draft','club-edit') THEN
   week_start:=date_trunc('week',(v->>'starts')::timestamptz AT TIME ZONE 'UTC') AT TIME ZONE 'UTC';
   IF week_start IS NULL OR NOT isfinite(week_start) OR week_start+interval '168 hours'<=now()
     OR week_start>now()+interval '1 year' THEN RAISE EXCEPTION USING ERRCODE='22023'; END IF;
 END IF;
 IF op='club-draft' THEN
   INSERT INTO identity.briefs(id,author,kind,title,description,clubs,starts,deadline)
   VALUES((v->>'request')::uuid,a.profile_id,'weekly',btrim(v->>'title'),btrim(v->>'description'),ARRAY[sl],week_start,week_start+interval '168 hours')
   ON CONFLICT(id) DO NOTHING;
   IF NOT FOUND AND NOT EXISTS(SELECT FROM identity.briefs WHERE id=(v->>'request')::uuid AND author=a.profile_id
     AND clubs=ARRAY[sl] AND title=btrim(v->>'title') AND description=btrim(v->>'description') AND starts=week_start AND NOT withdrawn)
     THEN RAISE EXCEPTION USING ERRCODE='UL409'; END IF;
   RETURN '{}';
 END IF;
 SELECT * INTO b FROM identity.briefs WHERE (id=(v->>'id')::uuid OR (op='club-withdraw' AND post=(v->>'id')::uuid)) AND clubs=ARRAY[sl] AND kind='weekly' AND NOT withdrawn
   AND (author=a.profile_id OR (op='club-withdraw' AND post IS NOT NULL)) FOR UPDATE;
 IF NOT FOUND OR b.version IS DISTINCT FROM (v->>'version')::int THEN RAISE EXCEPTION USING ERRCODE='UL409'; END IF;
 IF op='club-publish' AND b.post IS NULL AND b.deadline>now() THEN
   SELECT id INTO item FROM community.publish_post(sid,'breakroom',b.title,b.description,b.id) WHERE created;
   IF item IS NULL THEN RAISE EXCEPTION USING ERRCODE='UL409'; END IF;
   UPDATE community.posts SET format='Question',club_slug=sl WHERE id=item;
   UPDATE identity.briefs SET post=item WHERE id=b.id;
 ELSIF op='club-edit' THEN
   IF b.post IS NOT NULL THEN
     UPDATE community.posts SET title=btrim(v->>'title'),body=btrim(v->>'description'),updated_at=clock_timestamp()
       WHERE id=b.post AND profile_id=a.profile_id AND listed AND deleted_at IS NULL AND hidden_at IS NULL AND purged_at IS NULL
         AND NOT EXISTS(SELECT FROM community.posts WHERE root_post_id=b.post AND is_reply);
     IF NOT FOUND OR least(b.starts,week_start)<=clock_timestamp() THEN RAISE EXCEPTION USING ERRCODE='UL409'; END IF;
   END IF;
   UPDATE identity.briefs SET title=btrim(v->>'title'),description=btrim(v->>'description'),starts=week_start,deadline=week_start+interval '168 hours' WHERE id=b.id;
 ELSIF op='club-withdraw' THEN
   UPDATE identity.briefs SET withdrawn=true WHERE id=b.id;
   UPDATE community.posts SET listed=false WHERE id=b.post;
 ELSE RAISE EXCEPTION USING ERRCODE='UL409'; END IF;
 RETURN '{}';
END $$;
REVOKE ALL ON FUNCTION community.club_editor(uuid,text,jsonb),community.club_feature(text) FROM PUBLIC;
CREATE OR REPLACE FUNCTION community.brief_list() RETURNS SETOF jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('post',b.post,'title',b.title,'kind',b.kind,'clubs',b.clubs,'starts',b.starts,'deadline',b.deadline,
   'objective',b.objective,'requirements',b.requirements,'homepage',b.homepage,'outcome',b.outcome,
   'state',CASE WHEN b.archived THEN 'Archived' WHEN b.completed IS NOT NULL THEN 'Completed'
     WHEN b.starts>now() THEN 'Published' WHEN b.deadline>now() THEN 'Open' WHEN b.kind='weekly' THEN 'Previous' ELSE 'Review' END,
   'count',CASE WHEN b.kind='weekly' THEN (SELECT reply_count FROM community.item_totals(ARRAY[b.post])) ELSE
    (SELECT count(*) FROM identity.entries e WHERE e.brief=b.id AND community.public_item_visible(e.reply)) END)
 FROM identity.briefs b WHERE (kind<>'weekly' OR cardinality(clubs)=0) AND NOT b.withdrawn AND b.post IS NOT NULL AND community.public_item_visible(b.post)
 ORDER BY b.starts DESC LIMIT 52
$$;
CREATE FUNCTION community.club_weeks(sl text) RETURNS TABLE(post_id uuid,version int,active boolean)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT b.post,b.version,b.deadline>now() FROM identity.briefs b JOIN community.clubs c ON c.slug=sl
 WHERE b.kind='weekly' AND b.clubs=ARRAY[sl] AND NOT b.withdrawn AND b.starts<=now() AND NOT c.retired AND NOT c.suspended
 AND community.public_item_visible(b.post)
 ORDER BY b.starts DESC LIMIT 12
$$;
REVOKE ALL ON FUNCTION community.club_weeks(text) FROM PUBLIC;
-- Keep club schedules outside the global moderator workflow.
CREATE OR REPLACE FUNCTION community.manage_brief(sid uuid,op text,v jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE a record; b identity.briefs%ROWTYPE; item uuid; refs text[]; start_at timestamptz; k text:=v->>'kind';
BEGIN
 SELECT * INTO a FROM identity.community_actor(sid,true);
 IF op='list' THEN
   RETURN (SELECT coalesce(jsonb_agg(to_jsonb(t)),'[]') FROM
    (SELECT id,version,kind,title,description,objective,requirements,clubs,starts,deadline,post,completed,archived,withdrawn,homepage
      FROM identity.briefs WHERE (kind<>'weekly' OR cardinality(clubs)=0) AND author=a.profile_id ORDER BY starts DESC LIMIT 50) t);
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
 SELECT * INTO b FROM identity.briefs WHERE (kind<>'weekly' OR cardinality(clubs)=0) AND author=a.profile_id AND id=(v->>'id')::uuid AND NOT withdrawn FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='UL404'; END IF;
 IF op IN ('edit-week','publish','withdraw') AND
    (coalesce((v->>'version')::integer,0)<>b.version AND (op='edit-week' OR v?'version' OR (op='publish' AND b.version>0)))
 THEN RAISE EXCEPTION USING ERRCODE='UL409'; END IF;
 IF op='edit-week' THEN
   start_at:=date_trunc('week',(v->>'starts')::timestamptz AT TIME ZONE 'UTC') AT TIME ZONE 'UTC';
   IF b.kind<>'weekly' OR NOT (v?'version') OR start_at IS NULL OR NOT isfinite(start_at)
       OR start_at+interval '168 hours'<=clock_timestamp()
       OR (b.post IS NOT NULL AND (b.starts<=clock_timestamp() OR start_at<=clock_timestamp()))
   THEN RAISE EXCEPTION USING ERRCODE='UL409'; END IF;
   IF b.post IS NOT NULL THEN
     UPDATE community.posts SET title=btrim(v->>'title'),body=btrim(v->>'description'),updated_at=clock_timestamp()
       WHERE id=b.post AND profile_id=a.profile_id AND listed AND deleted_at IS NULL AND hidden_at IS NULL
       AND purged_at IS NULL AND NOT EXISTS(SELECT FROM community.posts WHERE root_post_id=b.post AND is_reply);
     IF NOT FOUND OR b.starts<=clock_timestamp() THEN RAISE EXCEPTION USING ERRCODE='UL409'; END IF;
   END IF;
   UPDATE identity.briefs SET title=btrim(v->>'title'),description=btrim(v->>'description'),starts=start_at,
     deadline=start_at+interval '168 hours',homepage=coalesce(v->>'homepage'='on',false) WHERE id=b.id;
 ELSIF op='publish' AND b.post IS NULL AND b.deadline>now() THEN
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
COMMIT;
