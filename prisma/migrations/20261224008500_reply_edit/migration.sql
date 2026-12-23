BEGIN;
CREATE FUNCTION community.edit_reply(sid uuid,item uuid,prior text,replacement text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor record; current_reply community.posts%ROWTYPE;
BEGIN
 SELECT * INTO actor FROM identity.social_actor(sid,item,false);
 SELECT * INTO current_reply FROM community.posts WHERE id=item;
 IF NOT current_reply.is_reply OR current_reply.profile_id IS DISTINCT FROM actor.profile_id OR current_reply.catalog_key IS NOT NULL
 THEN RAISE EXCEPTION USING ERRCODE='UL403'; END IF;
 IF replacement IS NULL OR length(replacement) NOT BETWEEN 1 AND 2000 OR replacement !~ '[^[:space:]]'
 THEN RAISE EXCEPTION USING ERRCODE='22023'; END IF;
 IF replacement=current_reply.body THEN RETURN '{}'; END IF;
 IF prior IS DISTINCT FROM current_reply.body THEN RAISE EXCEPTION USING ERRCODE='UL409'; END IF;
 PERFORM identity.interaction_quota(actor.account_id);
 UPDATE community.posts SET body=replacement,moderation_version=moderation_version+1 WHERE id=item;
 RETURN '{}';
END;
$$;
REVOKE ALL ON FUNCTION community.edit_reply(uuid,uuid,text,text) FROM PUBLIC;
COMMIT;
