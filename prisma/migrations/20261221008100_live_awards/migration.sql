BEGIN;
-- Keep the existing live awards contract. Historic deltas have a separate key.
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
 'events',ARRAY(SELECT jsonb_build_object('reason',reason,'amount',amount,'date',earned_at) FROM (
    SELECT CASE split_part(action,'.',1)
    WHEN 'posts' THEN 'Contribution or visibility' WHEN 'open_loops' THEN 'Discussion outcome'
    WHEN 'briefs' THEN 'Publication or challenge' WHEN 'credit_adjustments' THEN 'Operator adjustment'
    WHEN 'club_people' THEN 'Club eligibility' ELSE 'Community activity' END AS reason,
    amount,changed_at AS earned_at FROM identity.credit_events WHERE person=a.profile_id
 ) x WHERE earned_at>=since ORDER BY earned_at DESC LIMIT 40),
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

-- Use the same restricted root checks inside the bounded participation count.
CREATE OR REPLACE FUNCTION community.prominence() RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT least(starter_percent,greatest(0,100-2*(SELECT count(*)::int FROM (
   SELECT 1 FROM community.posts p JOIN identity.account_profiles a ON a.profile_id=p.profile_id
   JOIN community.rooms r ON r.id=p.room_id AND r.is_open
   WHERE p.created_at>now()-interval '14 days' AND NOT is_reply AND p.hidden_at IS NULL
   AND p.deleted_at IS NULL AND p.purged_at IS NULL AND NOT EXISTS(
     SELECT FROM identity.briefs b WHERE b.post=p.id AND (b.withdrawn OR (b.kind='weekly' AND b.starts>now()))) LIMIT 50
 ) r))) FROM identity.community_settings
$$;
ALTER FUNCTION community.public_item_visible(uuid) COST 500;
COMMIT;
