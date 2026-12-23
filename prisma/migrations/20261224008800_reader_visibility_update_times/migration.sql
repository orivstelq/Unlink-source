BEGIN;

CREATE OR REPLACE FUNCTION identity.eligible_discussion_replies(actor uuid, person uuid, root uuid)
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
 AND NOT EXISTS(SELECT FROM identity.member_links b WHERE b.blocked AND ((b.person=$2 AND b.other IN(q.profile_id,p.profile_id)) OR (b.other=$2 AND b.person IN(q.profile_id,p.profile_id))))
 AND (p.profile_id=person OR q.created_at>=f.followed_at OR EXISTS(
   SELECT FROM community.posts parent WHERE parent.id=q.parent_id AND parent.profile_id=person AND community.public_item_visible(parent.id)))
 ORDER BY q.created_at,q.id
$$;

-- Only dates of updates observed from this migration onwards are recorded.
-- Legacy notes retain their real overall update date; missing part dates stay null.
ALTER TABLE community.open_loops ADD COLUMN update_times jsonb NOT NULL DEFAULT '[]'::jsonb;

CREATE FUNCTION community.stamp_loop_updates() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE parts text[]; previous text[]; times jsonb:='[]'::jsonb; n integer; stamp jsonb;
BEGIN
 IF NEW.note IS NULL THEN NEW.update_times:='[]'::jsonb; RETURN NEW; END IF;
 IF TG_OP='UPDATE' AND NEW.note IS NOT DISTINCT FROM OLD.note THEN RETURN NEW; END IF;
 parts:=ARRAY(SELECT btrim(x) FROM unnest(string_to_array(NEW.note,E'\n\n⋯\n\n')) x WHERE btrim(x)<>'');
 IF TG_OP='UPDATE' THEN
   previous:=ARRAY(SELECT btrim(x) FROM unnest(string_to_array(OLD.note,E'\n\n⋯\n\n')) x WHERE btrim(x)<>'');
 END IF;
 FOR n IN 1..cardinality(parts) LOOP
   IF TG_OP='UPDATE' AND parts[n]=previous[n] THEN stamp:=coalesce(OLD.update_times->(n-1),'null'::jsonb);
   ELSE stamp:=to_jsonb(NEW.updated_at); END IF;
   times:=times||jsonb_build_array(stamp);
 END LOOP;
 NEW.update_times:=times;
 RETURN NEW;
END;
$$;
CREATE TRIGGER open_loop_update_times BEFORE INSERT OR UPDATE OF note ON community.open_loops
FOR EACH ROW EXECUTE FUNCTION community.stamp_loop_updates();

CREATE FUNCTION community.read_loop_update_times(item uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT l.update_times FROM community.open_loops l WHERE l.post_id=item AND community.public_item_visible(item)
$$;
REVOKE ALL ON FUNCTION community.stamp_loop_updates(),community.read_loop_update_times(uuid) FROM PUBLIC;
COMMIT;
