BEGIN;
-- Only the local owner tool can append a catalog revision.
CREATE TABLE identity.library_edits (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), entry text NOT NULL, record text NOT NULL,
 changed_at timestamptz(3) NOT NULL DEFAULT clock_timestamp(), restoring boolean NOT NULL,
 digest text NOT NULL
);
ALTER TABLE identity.library_edits ENABLE ROW LEVEL SECURITY;
CREATE INDEX library_history ON identity.library_edits(entry,changed_at DESC);

ALTER TABLE identity.briefs ADD COLUMN version integer NOT NULL DEFAULT 0;
CREATE TABLE identity.brief_history(
 brief uuid NOT NULL REFERENCES identity.briefs(id) ON DELETE CASCADE,
 version integer NOT NULL, action text NOT NULL, changed_at timestamptz(3) NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(brief,version)
);
ALTER TABLE identity.brief_history ENABLE ROW LEVEL SECURITY;
CREATE FUNCTION identity.audit_brief() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF TG_WHEN='BEFORE' THEN NEW.version:=OLD.version+1;
 ELSE
   INSERT INTO identity.brief_history(brief,version,action) VALUES(NEW.id,NEW.version,
     CASE WHEN TG_OP='INSERT' THEN 'draft' WHEN NEW.withdrawn THEN 'withdraw'
     WHEN NEW.archived THEN 'archive' WHEN NEW.completed IS NOT NULL THEN 'complete'
     WHEN NEW.post IS NOT NULL AND OLD.post IS NULL THEN 'publish' ELSE 'edit' END);
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER bump_brief BEFORE UPDATE ON identity.briefs FOR EACH ROW EXECUTE FUNCTION identity.audit_brief();
CREATE TRIGGER audit_brief AFTER INSERT OR UPDATE ON identity.briefs FOR EACH ROW EXECUTE FUNCTION identity.audit_brief();
REVOKE ALL ON FUNCTION identity.audit_brief() FROM PUBLIC;
CREATE OR REPLACE FUNCTION community.manage_brief(sid uuid,op text,v jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE a record; b identity.briefs%ROWTYPE; item uuid; refs text[]; start_at timestamptz; k text:=v->>'kind';
BEGIN
 SELECT * INTO a FROM identity.community_actor(sid,true);
 IF op='list' THEN
   RETURN (SELECT coalesce(jsonb_agg(to_jsonb(t)),'[]') FROM
    (SELECT id,version,kind,title,description,objective,requirements,clubs,starts,deadline,post,completed,archived,withdrawn,homepage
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


-- Revision numbers are immutable within one snippet. Check ranges against
-- that snapshot, including a final empty line. Existing references are untouched.
CREATE FUNCTION identity.review_range() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE raw text; src text; first_line int; last_line int;
BEGIN
 IF NEW.lines='' THEN RETURN NEW; END IF;
 SELECT coalesce((SELECT body FROM identity.snippet_versions WHERE post=NEW.subject AND revision=NEW.revision),p.body)
 INTO raw FROM community.posts p WHERE p.id=NEW.subject;
 src:=coalesce(substring(raw FROM E'```[^\\n]+\\n(.*?)\\n```[[:space:]]*$'),raw);
 first_line:=split_part(NEW.lines,'-',1)::int;
 last_line:=coalesce(nullif(split_part(NEW.lines,'-',2),'')::int,first_line);
 IF last_line<first_line OR last_line>cardinality(string_to_array(src,E'\n')) THEN RAISE EXCEPTION USING ERRCODE='22023'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER check_review_range BEFORE INSERT ON identity.reviews FOR EACH ROW EXECUTE FUNCTION identity.review_range();
REVOKE ALL ON FUNCTION identity.review_range() FROM PUBLIC;

-- A blind request has no public post or profile reference in any review response.
-- Release creates a new public post only on a separate author action after feedback.
CREATE TABLE identity.blind_requests(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), request uuid NOT NULL UNIQUE,
 author uuid NOT NULL REFERENCES community.profiles(id) ON DELETE CASCADE,
 title text NOT NULL CHECK(length(title) BETWEEN 3 AND 140),
 body text NOT NULL CHECK(length(body) BETWEEN 60 AND 2000),
 created_at timestamptz(3) NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE identity.blind_notes(
 subject uuid NOT NULL REFERENCES identity.blind_requests(id) ON DELETE CASCADE,
 reviewer uuid NOT NULL REFERENCES community.profiles(id) ON DELETE CASCADE,
 body text NOT NULL CHECK(length(body) BETWEEN 60 AND 2000),
 PRIMARY KEY(subject,reviewer)
);
ALTER TABLE identity.blind_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity.blind_notes ENABLE ROW LEVEL SECURITY;
CREATE INDEX blind_recent ON identity.blind_requests(created_at DESC);
CREATE FUNCTION identity.eligible_reviewer(me uuid,author uuid) RETURNS boolean
 LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT me<>author AND NOT EXISTS(SELECT FROM identity.member_links WHERE (person,other) IN ((me,author),(author,me)))
 AND NOT EXISTS(SELECT FROM identity.club_people x JOIN identity.club_people y USING(club)
 WHERE x.person=me AND y.person=author AND x.role IN ('member','deputy','captain') AND y.role IN ('member','deputy','captain'))
$$;
CREATE FUNCTION community.blind(sid uuid,op text,v jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE a record; b identity.blind_requests%ROWTYPE; item uuid; message text:=btrim(v->>'body');
BEGIN
 SELECT * INTO a FROM identity.community_actor(sid,op IN ('inspect','remove'));
 IF op='inspect' THEN
   RETURN (SELECT coalesce(jsonb_agg(to_jsonb(t)),'[]') FROM
     (SELECT id,title,body,(SELECT jsonb_agg(n.body) FROM identity.blind_notes n WHERE subject=bq.id) notes
        FROM identity.blind_requests bq ORDER BY created_at LIMIT 50) t);
 ELSIF op='queue' THEN
   RETURN jsonb_build_object('mine',ARRAY(
    SELECT jsonb_build_object('id',id,'title',title,'notes',ARRAY(
     SELECT n.body FROM identity.blind_notes n WHERE n.subject=q.id AND identity.eligible_reviewer(n.reviewer,q.author)))
    FROM identity.blind_requests q WHERE q.author=a.profile_id ORDER BY created_at DESC LIMIT 20),
    'queue',ARRAY(SELECT jsonb_build_object('id',id,'title',title,'body',body)
    FROM identity.blind_requests q WHERE identity.eligible_reviewer(a.profile_id,q.author)
    AND NOT EXISTS(SELECT FROM identity.blind_notes n WHERE n.subject=q.id AND n.reviewer=a.profile_id)
    ORDER BY created_at LIMIT 12));
 END IF;
 PERFORM identity.interaction_quota(a.account_id);
 IF op IN ('submit-blind','note-blind') AND
   (coalesce(length(message),0) NOT BETWEEN 60 AND 2000 OR concat(v->>'title',' ',message) ~* '(@|://|www[.]|/u/|/posts/)')
   THEN RAISE EXCEPTION USING ERRCODE='22023'; END IF;
 IF op='submit-blind' THEN
   IF EXISTS(SELECT FROM identity.blind_requests WHERE request=(v->>'request')::uuid AND author=a.profile_id) THEN RETURN '{}'; END IF;
   IF (SELECT count(*) FROM identity.blind_requests WHERE author=a.profile_id)>=5 THEN RAISE EXCEPTION USING ERRCODE='UL409'; END IF;
   INSERT INTO identity.blind_requests(request,author,title,body) VALUES((v->>'request')::uuid,a.profile_id,btrim(v->>'title'),message);
   RETURN '{}';
 END IF;
 SELECT * INTO b FROM identity.blind_requests WHERE id=(v->>'id')::uuid FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='UL404'; END IF;
 IF op='note-blind' AND identity.eligible_reviewer(a.profile_id,b.author) THEN
   INSERT INTO identity.blind_notes VALUES(b.id,a.profile_id,message);
 ELSIF op='remove' OR (op='discard-blind' AND b.author=a.profile_id) THEN
   DELETE FROM identity.blind_requests WHERE id=b.id;
 ELSIF op='release-blind' AND b.author=a.profile_id AND EXISTS(
   SELECT FROM identity.blind_notes n WHERE n.subject=b.id AND identity.eligible_reviewer(n.reviewer,b.author)) THEN
   SELECT id INTO item FROM community.publish_post(sid,'breakroom',b.title,b.body,b.id) WHERE created;
   IF item IS NULL THEN RAISE EXCEPTION USING ERRCODE='UL409'; END IF;
   DELETE FROM identity.blind_requests WHERE id=b.id;
   RETURN jsonb_build_object('id',item);
 ELSE RAISE EXCEPTION USING ERRCODE='UL403'; END IF;
 RETURN '{}';
END $$;
REVOKE ALL ON FUNCTION community.blind(uuid,text,jsonb),identity.eligible_reviewer(uuid,uuid) FROM PUBLIC;
COMMIT;
