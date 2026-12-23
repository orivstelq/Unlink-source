BEGIN;

CREATE OR REPLACE FUNCTION identity.eligible_discussion_replies(actor uuid, person uuid, root uuid)
RETURNS TABLE(id uuid,created_at timestamptz,unread boolean)
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT q.id,q.created_at,NOT EXISTS(SELECT FROM identity.discussion_reply_reads x WHERE x.account_id=actor AND x.reply_id=q.id)
 FROM community.posts p JOIN community.profiles root_author ON root_author.id=p.profile_id AND NOT root_author.archived
 JOIN community.posts q ON q.root_post_id=p.id
 JOIN community.profiles a ON a.id=q.profile_id
 LEFT JOIN identity.discussion_follows f ON f.account_id=actor AND f.post_id=p.id
 WHERE p.id=root AND NOT p.is_reply AND p.listed AND p.thread_removed_at IS NULL AND q.is_reply AND q.listed AND q.thread_removed_at IS NULL AND q.catalog_key IS NULL AND q.profile_id<>person
 AND q.created_at>=statement_timestamp()-interval '90 days'
 AND community.public_item_visible(p.id) AND community.public_item_visible(q.id)
 AND NOT a.example AND NOT a.archived
 AND NOT EXISTS(SELECT FROM identity.member_links b WHERE b.blocked AND ((b.person=$2 AND b.other IN(q.profile_id,p.profile_id)) OR (b.other=$2 AND b.person IN(q.profile_id,p.profile_id))))
 AND (p.profile_id=person OR q.created_at>=f.followed_at OR EXISTS(
   SELECT FROM community.posts parent WHERE parent.id=q.parent_id AND parent.profile_id=person AND community.public_item_visible(parent.id)))
 ORDER BY q.created_at,q.id
$$;


CREATE OR REPLACE FUNCTION community.read_loop_update_times(item uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT l.update_times FROM community.open_loops l JOIN community.posts p ON p.id=l.post_id
 JOIN community.profiles a ON a.id=p.profile_id
 WHERE l.post_id=item AND p.listed AND p.thread_removed_at IS NULL AND NOT a.archived
 AND community.public_item_visible(item)
$$;
COMMIT;
