BEGIN;

-- Track intentional subscriptions, not every page visit. The date for existing
-- subscriptions is the start of this new tracking system, not an inferred history.
ALTER TABLE identity.discussion_follows ADD COLUMN followed_at timestamptz(3) NOT NULL DEFAULT now();
CREATE TABLE identity.discussion_reply_reads (
  account_id uuid NOT NULL REFERENCES identity.accounts(id) ON DELETE CASCADE,
  reply_id uuid NOT NULL REFERENCES community.posts(id) ON DELETE CASCADE,
  read_at timestamptz(3) NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, reply_id)
);
CREATE INDEX discussion_reply_reads_expiry ON identity.discussion_reply_reads(read_at);
ALTER TABLE identity.discussion_reply_reads ENABLE ROW LEVEL SECURITY;

CREATE TABLE identity.discovery_preferences (
  account_id uuid PRIMARY KEY REFERENCES identity.accounts(id) ON DELETE CASCADE,
  dismissed uuid[] NOT NULL DEFAULT ARRAY[]::uuid[] CHECK (cardinality(dismissed)<=100),
  muted text[] NOT NULL DEFAULT ARRAY[]::text[] CHECK (cardinality(muted)<=30)
);
ALTER TABLE identity.discovery_preferences ENABLE ROW LEVEL SECURITY;

-- Only genuine visible replies associated with the member's own contribution
-- or an explicit subscription are eligible for durable unread state.
CREATE FUNCTION identity.eligible_discussion_replies(actor uuid, person uuid, root uuid)
RETURNS TABLE(id uuid,created_at timestamptz,unread boolean)
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT q.id,q.created_at,NOT EXISTS(SELECT FROM identity.discussion_reply_reads x WHERE x.account_id=actor AND x.reply_id=q.id)
 FROM community.posts p JOIN community.posts q ON q.root_post_id=p.id
 JOIN community.profiles a ON a.id=q.profile_id
 LEFT JOIN identity.discussion_follows f ON f.account_id=actor AND f.post_id=p.id
 WHERE p.id=root AND NOT p.is_reply AND q.is_reply AND q.catalog_key IS NULL AND q.profile_id<>person
 AND q.created_at>=statement_timestamp()-interval '90 days'
 AND community.public_item_visible(p.id) AND community.public_item_visible(q.id)
 AND NOT a.example AND NOT a.archived
 AND NOT EXISTS(SELECT FROM identity.member_links b WHERE b.person=person AND b.other IN(q.profile_id,p.profile_id) AND b.blocked)
 AND (p.profile_id=person OR q.created_at>=f.followed_at OR EXISTS(
   SELECT FROM community.posts parent WHERE parent.id=q.parent_id AND parent.profile_id=person AND community.public_item_visible(parent.id)))
 ORDER BY q.created_at,q.id
$$;

CREATE FUNCTION community.discussion_reply_state(sid uuid,root uuid,page_replies uuid[])
RETURNS TABLE(first_reply uuid,latest_reply uuid,unread integer,visible_unread uuid[])
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor record;
BEGIN
 SELECT * INTO actor FROM identity.community_actor(sid,false);
 IF page_replies IS NULL OR cardinality(page_replies)>50 THEN RAISE EXCEPTION USING ERRCODE='22023'; END IF;
 RETURN QUERY WITH eligible AS MATERIALIZED (SELECT * FROM identity.eligible_discussion_replies(actor.account_id,actor.profile_id,root))
 SELECT (array_agg(e.id ORDER BY e.created_at,e.id) FILTER(WHERE e.unread))[1],
 (array_agg(e.id ORDER BY e.created_at DESC,e.id DESC))[1],
 count(*) FILTER(WHERE e.unread)::integer,
 coalesce(array_agg(e.id) FILTER(WHERE e.unread AND e.id=ANY(page_replies)),ARRAY[]::uuid[]) FROM eligible e;
END;
$$;

CREATE FUNCTION community.acknowledge_discussion_replies(sid uuid,root uuid,replies uuid[],mark_all boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor record;
BEGIN
 SELECT * INTO actor FROM identity.community_actor(sid,false);
 IF replies IS NULL OR cardinality(replies)>50 OR mark_all IS NULL THEN RAISE EXCEPTION USING ERRCODE='22023'; END IF;
 INSERT INTO identity.discussion_reply_reads(account_id,reply_id)
 SELECT actor.account_id,q.id FROM identity.eligible_discussion_replies(actor.account_id,actor.profile_id,root) q
 WHERE q.unread AND (mark_all OR q.id=ANY(replies)) ON CONFLICT DO NOTHING;
END;
$$;

CREATE FUNCTION community.discussion_reply_inbox(sid uuid)
RETURNS TABLE(post_id uuid,title varchar,first_reply uuid,latest_reply uuid,unread integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor record;
BEGIN
 SELECT * INTO actor FROM identity.community_actor(sid,false);
 RETURN QUERY WITH roots AS (
   SELECT f.post_id id FROM identity.discussion_follows f WHERE f.account_id=actor.account_id
   UNION SELECT p.id FROM community.posts p WHERE p.profile_id=actor.profile_id AND NOT p.is_reply
   UNION SELECT p.root_post_id FROM community.posts p WHERE p.profile_id=actor.profile_id AND p.is_reply AND p.root_post_id IS NOT NULL
 ), recent AS (
   SELECT p.id,p.title,q.id reply,q.created_at FROM roots r JOIN community.posts p ON p.id=r.id
   CROSS JOIN LATERAL identity.eligible_discussion_replies(actor.account_id,actor.profile_id,p.id) q
   WHERE q.unread
 )
 SELECT r.id,r.title,(array_agg(r.reply ORDER BY r.created_at,r.reply))[1],
 (array_agg(r.reply ORDER BY r.created_at DESC,r.reply DESC))[1],count(*)::int
 FROM recent r GROUP BY r.id,r.title ORDER BY max(r.created_at) DESC,r.id LIMIT 30;
END;
$$;

CREATE FUNCTION community.discovery_preferences(sid uuid)
RETURNS TABLE(dismissed uuid[],muted text[])
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid;
BEGIN
 SELECT a.account_id INTO actor FROM identity.community_actor(sid,false) a;
 RETURN QUERY SELECT coalesce(p.dismissed,ARRAY[]::uuid[]),coalesce(p.muted,ARRAY[]::text[])
 FROM (SELECT actor id) a LEFT JOIN identity.discovery_preferences p ON p.account_id=a.id;
END;
$$;

CREATE FUNCTION community.change_discovery_preferences(sid uuid,operation text,item uuid,topic text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid;
BEGIN
 SELECT a.account_id INTO actor FROM identity.community_actor(sid,false) a;
 IF operation NOT IN ('dismiss','restore','mute','unmute','reset') OR operation IS NULL THEN RAISE EXCEPTION USING ERRCODE='22023'; END IF;
 IF operation='reset' THEN
   DELETE FROM identity.discovery_preferences WHERE account_id=actor;
   RETURN;
 END IF;
 IF operation IN ('dismiss','restore') AND (item IS NULL OR topic IS NOT NULL) THEN RAISE EXCEPTION USING ERRCODE='22023'; END IF;
 IF operation IN ('mute','unmute') AND (topic IS NULL OR item IS NOT NULL OR topic !~ '^(club|room):[a-z0-9-]{1,64}$') THEN RAISE EXCEPTION USING ERRCODE='22023'; END IF;
 IF operation='dismiss' AND NOT EXISTS(SELECT FROM community.posts p WHERE p.id=item AND NOT p.is_reply AND community.public_item_visible(p.id)) THEN RAISE EXCEPTION USING ERRCODE='UL404'; END IF;
 IF operation='mute' AND NOT (EXISTS(SELECT FROM community.clubs c WHERE topic='club:'||c.slug) OR EXISTS(SELECT FROM community.rooms r WHERE topic='room:'||r.slug AND r.is_open)) THEN RAISE EXCEPTION USING ERRCODE='UL404'; END IF;
 INSERT INTO identity.discovery_preferences(account_id) VALUES(actor) ON CONFLICT DO NOTHING;
 PERFORM identity.interaction_quota(actor);
 UPDATE identity.discovery_preferences p SET
 dismissed=CASE operation WHEN 'dismiss' THEN (ARRAY[item]||array_remove(p.dismissed,item))[1:100] WHEN 'restore' THEN array_remove(p.dismissed,item) ELSE p.dismissed END,
 muted=CASE operation WHEN 'mute' THEN (ARRAY[topic]||array_remove(p.muted,topic))[1:30] WHEN 'unmute' THEN array_remove(p.muted,topic) ELSE p.muted END
 WHERE p.account_id=actor;
END;
$$;

-- New receipts expire with the unread window; explicit preferences stay until
-- reset or account deletion. The scheduled retention job is already bounded.
CREATE FUNCTION identity.prune_discussion_reply_reads(p_limit integer,p_dry boolean)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE n integer;
BEGIN
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 1000 OR p_dry IS NULL THEN RAISE EXCEPTION USING ERRCODE='22023'; END IF;
 IF p_dry THEN
   SELECT count(*) INTO n FROM (SELECT 1 FROM identity.discussion_reply_reads WHERE read_at<now()-interval '90 days' LIMIT p_limit) old;
 ELSE
   WITH old AS (SELECT account_id,reply_id FROM identity.discussion_reply_reads WHERE read_at<now()-interval '90 days' ORDER BY read_at LIMIT p_limit FOR UPDATE SKIP LOCKED)
   DELETE FROM identity.discussion_reply_reads r USING old WHERE r.account_id=old.account_id AND r.reply_id=old.reply_id;
   GET DIAGNOSTICS n=ROW_COUNT;
 END IF;
 RETURN n;
END;
$$;

CREATE OR REPLACE FUNCTION identity.run_retention(p_limit integer,p_dry_run boolean,p_scope text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE result jsonb;
BEGIN
 result:=identity.retention_batch(p_limit,p_dry_run,clock_timestamp(),p_scope);
 IF result->>'status'='completed' AND p_scope='all' THEN
   result:=jsonb_set(result,'{counts,expiredReplyReads}',to_jsonb(identity.prune_discussion_reply_reads(p_limit,p_dry_run)),true);
 END IF;
 RETURN result;
END;
$$;

REVOKE ALL ON FUNCTION identity.eligible_discussion_replies(uuid,uuid,uuid),
 community.discussion_reply_state(uuid,uuid,uuid[]),community.acknowledge_discussion_replies(uuid,uuid,uuid[],boolean),
 community.discussion_reply_inbox(uuid),community.discovery_preferences(uuid),
 community.change_discovery_preferences(uuid,text,uuid,text),identity.prune_discussion_reply_reads(integer,boolean)
 FROM PUBLIC;
COMMIT;
