BEGIN;
CREATE OR REPLACE FUNCTION identity.bind_admission() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE d identity.admissions%ROWTYPE;
BEGIN
 IF TG_TABLE_NAME='accounts' THEN
   SELECT * INTO d FROM identity.admissions WHERE address_hash=encode(sha256(convert_to(lower(btrim(NEW.email)),'UTF8')),'hex') FOR UPDATE;
   IF FOUND THEN
     IF d.revoked OR d.expires<=clock_timestamp() OR d.referral IS NULL OR d.redeemed IS NOT NULL THEN RAISE EXCEPTION USING ERRCODE='UL403'; END IF;
     UPDATE identity.admissions SET enrolled=NEW.id,redeemed=clock_timestamp(),address_hash=NULL WHERE digest=d.digest;
   END IF;
 ELSE
   UPDATE identity.referrals r SET status='redeemed',recipient=NEW.profile_id FROM identity.admissions candidate
   WHERE candidate.referral=r.id AND NOT candidate.revoked AND candidate.enrolled=NEW.account_id AND r.status='approved'
     AND EXISTS(SELECT FROM identity.accounts WHERE id=NEW.account_id AND email_verified);
 END IF;
 RETURN NEW;
END $$;

-- Store one independent, written assessment per entry and reviewer. The
-- assessment itself is a reportable reply. Never expose private vote counts.
CREATE TABLE identity.assessments (
 entry uuid NOT NULL REFERENCES identity.entries(reply) ON DELETE CASCADE,
 reviewer uuid NOT NULL REFERENCES community.profiles(id) ON DELETE CASCADE,
 reply uuid UNIQUE NOT NULL REFERENCES community.posts(id) ON DELETE CASCADE,
 PRIMARY KEY(entry,reviewer)
);
ALTER TABLE identity.assessments ENABLE ROW LEVEL SECURITY;
CREATE FUNCTION community.assess(sid uuid,v jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE a record; target uuid; comment uuid;
BEGIN
 SELECT * INTO a FROM identity.community_actor(sid,false);
 PERFORM identity.interaction_quota(a.account_id);
 SELECT b.post INTO target FROM identity.entries e JOIN identity.briefs b ON b.id=e.brief
 WHERE e.reply=(v->>'reply')::uuid AND e.person<>a.profile_id AND b.deadline<=now() AND b.completed IS NULL AND NOT b.withdrawn
 AND community.public_item_visible(e.reply) AND NOT EXISTS(SELECT FROM identity.member_links WHERE blocked AND
   (person,other) IN ((e.person,a.profile_id),(a.profile_id,e.person))) FOR SHARE OF b,e;
 IF target IS NULL OR coalesce(length(btrim(v->>'body')),0)<60 THEN RAISE EXCEPTION USING ERRCODE='UL403'; END IF;
 SELECT id INTO comment FROM community.publish_reply(sid,target,(v->>'reply')::uuid,v->>'body',(v->>'request')::uuid);
 INSERT INTO identity.assessments VALUES((v->>'reply')::uuid,a.profile_id,comment) ON CONFLICT(reply) DO NOTHING;
 RETURN '{}';
END $$;
REVOKE ALL ON FUNCTION community.assess(uuid,jsonb) FROM PUBLIC;

-- A public feedback request belongs to a specific snippet revision.
CREATE TABLE identity.review_requests (
 post uuid PRIMARY KEY REFERENCES community.posts(id) ON DELETE CASCADE,
 revision integer NOT NULL CHECK(revision BETWEEN 1 AND 26),
 prompt text NOT NULL CHECK(length(btrim(prompt)) BETWEEN 10 AND 400)
);
ALTER TABLE identity.review_requests ENABLE ROW LEVEL SECURITY;
CREATE FUNCTION community.ask_review(sid uuid,v jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE a record; item uuid:=(v->>'id')::uuid;
BEGIN
 SELECT * INTO a FROM identity.social_actor(sid,item,true);
 PERFORM identity.interaction_quota(a.account_id);
 IF NOT EXISTS(SELECT FROM community.posts p WHERE p.id=item AND p.profile_id=a.profile_id AND p.format='Snippet' AND p.listed)
 THEN RAISE EXCEPTION USING ERRCODE='UL403'; END IF;
 IF v->>'body'='' THEN DELETE FROM identity.review_requests WHERE post=item;
 ELSE INSERT INTO identity.review_requests VALUES(item,(SELECT count(*)+1 FROM identity.snippet_versions WHERE post=item),v->>'body')
   ON CONFLICT(post) DO UPDATE SET prompt=excluded.prompt,revision=excluded.revision;
 END IF;
 RETURN '{}';
END $$;
CREATE FUNCTION community.code_requests() RETURNS TABLE(id uuid,title text,prompt text,revision int)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT p.id,p.title::text,r.prompt,r.revision FROM identity.review_requests r JOIN community.posts p ON p.id=r.post
 WHERE p.listed AND community.public_item_visible(p.id) AND r.revision=(SELECT count(*)+1 FROM identity.snippet_versions WHERE post=p.id)
 ORDER BY p.created_at DESC LIMIT 20
$$;
REVOKE ALL ON FUNCTION community.ask_review(uuid,jsonb),community.code_requests() FROM PUBLIC;
CREATE OR REPLACE FUNCTION identity.unpublish_extras() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 DELETE FROM identity.pins WHERE post=NEW.id;
 IF NEW.deleted_at IS NOT NULL OR NEW.purged_at IS NOT NULL THEN
   DELETE FROM identity.review_requests WHERE post=NEW.id;
   DELETE FROM identity.reviews WHERE subject=NEW.id OR reply=NEW.id;
   DELETE FROM identity.entries WHERE reply=NEW.id;
   DELETE FROM identity.briefs WHERE post=NEW.id;
 END IF;
 RETURN NEW;
END $$;
-- Restrict profile fields that may contain URLs even on direct writer calls.
CREATE FUNCTION identity.validate_public_links() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 IF EXISTS(SELECT FROM jsonb_each_text(NEW.portfolio) WHERE key IN('github','professional','website','orcid') AND
    value<>'' AND value !~ '^https://[A-Za-z0-9.-]+([/?#][^[:space:]]*)?$')
    OR (nullif(NEW.portfolio->>'github','') IS NOT NULL AND NEW.portfolio->>'github' !~ '^https://github[.]com/[A-Za-z0-9-]+/?$')
 THEN RAISE EXCEPTION USING ERRCODE='22023'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER validate_public_links BEFORE UPDATE OF portfolio ON community.profiles FOR EACH ROW EXECUTE FUNCTION identity.validate_public_links();
REVOKE ALL ON FUNCTION identity.validate_public_links() FROM PUBLIC;

COMMIT;
