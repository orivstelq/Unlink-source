BEGIN;
-- Keep illustrative replies out of Weekly Reveal eligibility and metrics.
CREATE OR REPLACE FUNCTION community.weekly_reveal_source(p_week date,p_kind text,p_id uuid)
RETURNS TABLE(title text,excerpt text,options text[],shares integer[],version integer,size integer,outcome_version integer)
LANGUAGE plpgsql STABLE SET search_path=pg_catalog AS $$
BEGIN
  IF p_kind='poll' THEN
    RETURN QUERY
    SELECT p.question::text,NULL::text,p.options,tally.shares,p.version,tally.total::integer,NULL::integer
    FROM community.pulse_polls p
    CROSS JOIN LATERAL (
      SELECT sum(counted.n) AS total,min(counted.n) FILTER (WHERE counted.n>0) AS smallest,
        array_agg((5*round(20*counted.n::numeric/nullif(counted.total,0)))::integer ORDER BY counted.choice) AS shares
      FROM (
        SELECT c.choice,count(v.choice) AS n,sum(count(v.choice)) OVER () AS total
        FROM generate_series(1,cardinality(p.options)) c(choice)
        LEFT JOIN identity.pulse_votes v ON v.poll_id=p.id AND v.choice=c.choice GROUP BY c.choice
      ) counted
    ) tally
    WHERE p.id=p_id AND NOT p.withdrawn AND p.day>=p_week AND p.day<p_week+7
      AND p.day<(statement_timestamp() AT TIME ZONE 'UTC')::date AND tally.total>=10 AND tally.smallest>=3;
    RETURN;
  END IF;

  RETURN QUERY
  SELECT p.title::text,
    CASE WHEN p_kind='outcome' THEN left(coalesce(l.note,s.metadata->'followUp'->>'narrative'),240)
      ELSE left(p.body,240) END,
    NULL::text[],NULL::integer[],p.moderation_version,NULL::integer,
    CASE WHEN p_kind='outcome' THEN l.version END
  FROM community.posts p
  LEFT JOIN community.open_loops l ON l.post_id=p.id AND p_kind='outcome'
  LEFT JOIN community.structured_posts s ON s.post_id=p.id AND p_kind='outcome' AND s.kind='crossroads'
  WHERE p.catalog_key IS NULL AND p.id=p_id AND NOT p.is_reply AND community.public_item_visible(p.id)
    AND NOT EXISTS (SELECT 1 FROM identity.post_reports pr WHERE pr.post_id=p.id AND pr.status='pending')
    AND CASE p_kind
      WHEN 'outcome' THEN l.state='resolved' AND (l.updated_at AT TIME ZONE 'UTC')::date>=p_week
        AND (l.updated_at AT TIME ZONE 'UTC')::date<p_week+7
      WHEN 'story' THEN EXISTS (SELECT 1 FROM community.stories st WHERE st.post_id=p.id
        AND st.created_at>=(p_week::timestamp AT TIME ZONE 'UTC')
        AND st.created_at<((p_week+7)::timestamp AT TIME ZONE 'UTC'))
      WHEN 'insight' THEN (
        SELECT count(*) FROM (
          SELECT DISTINCT r.profile_id FROM community.posts r
          WHERE r.catalog_key IS NULL AND r.root_post_id=p.id AND r.is_reply AND r.profile_id<>p.profile_id
            AND r.created_at>=(p_week::timestamp AT TIME ZONE 'UTC')
            AND r.created_at<((p_week+7)::timestamp AT TIME ZONE 'UTC')
            AND community.public_item_visible(r.id)
            AND NOT EXISTS (SELECT 1 FROM identity.post_reports pr WHERE pr.post_id=r.id AND pr.status='pending')
          LIMIT 3
        ) participants
      )=3
      ELSE false
    END;
END; $$;
CREATE OR REPLACE FUNCTION community.weekly_reveal_candidates(p_session uuid,p_week date)
RETURNS TABLE(kind text,source uuid,title text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  PERFORM 1 FROM identity.community_actor(p_session,true);
  IF p_week IS NULL OR p_week NOT BETWEEN (statement_timestamp() AT TIME ZONE 'UTC')::date-84
    AND (statement_timestamp() AT TIME ZONE 'UTC')::date+84 OR extract(isodow FROM p_week)<>1 THEN
    RETURN;
  END IF;
  RETURN QUERY
  WITH pool AS (
    (SELECT 'insight'::text AS kind,r.root_post_id AS id,max(r.created_at) AS created
      FROM community.posts r WHERE r.catalog_key IS NULL AND r.is_reply AND r.root_post_id IS NOT NULL
      AND r.created_at>=(p_week::timestamp AT TIME ZONE 'UTC') AND r.created_at<((p_week+7)::timestamp AT TIME ZONE 'UTC')
      AND community.public_item_visible(r.id)
      GROUP BY r.root_post_id HAVING count(DISTINCT r.profile_id)>=3 ORDER BY max(r.created_at) DESC,r.root_post_id LIMIT 50)
    UNION ALL
    (SELECT 'story',s.post_id,s.created_at FROM community.stories s
      WHERE EXISTS(SELECT FROM community.posts p WHERE p.id=s.post_id AND p.catalog_key IS NULL) AND s.created_at>=(p_week::timestamp AT TIME ZONE 'UTC') AND s.created_at<((p_week+7)::timestamp AT TIME ZONE 'UTC')
      ORDER BY s.created_at DESC,s.post_id LIMIT 50)
    UNION ALL
    (SELECT 'outcome',l.post_id,l.updated_at FROM community.open_loops l
      WHERE l.state='resolved' AND l.updated_at>=(p_week::timestamp AT TIME ZONE 'UTC')
        AND l.updated_at<((p_week+7)::timestamp AT TIME ZONE 'UTC') ORDER BY l.updated_at DESC,l.post_id LIMIT 50)
    UNION ALL
    (SELECT 'poll',p.id,p.day::timestamp AT TIME ZONE 'UTC' FROM community.pulse_polls p WHERE p.day>=p_week AND p.day<p_week+7)
  ), visible AS (
    SELECT p.kind,p.id,s.title,row_number() OVER(PARTITION BY p.kind ORDER BY p.created DESC,p.id) AS position
      FROM pool p CROSS JOIN LATERAL community.weekly_reveal_source(p_week,p.kind,p.id) s
  )
  SELECT v.kind,v.id,v.title FROM visible v WHERE v.position<=15 ORDER BY v.kind,v.position;
END; $$;
CREATE OR REPLACE FUNCTION community.weekly_reveal_metrics(p_session uuid,p_week date)
RETURNS TABLE(volunteers integer,return_share integer,participants integer,meaningful_discussions integer,resolved_outcomes integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  PERFORM 1 FROM identity.community_actor(p_session,true);
  RETURN QUERY
  WITH eligible AS MATERIALIZED (
    SELECT w.week,w.release_day FROM community.weekly_reveals w WHERE w.week=p_week AND w.status='published'
      AND (statement_timestamp() AT TIME ZONE 'UTC')::date>=w.release_day+7
  ), selected AS MATERIALIZED (
    SELECT src.* FROM eligible e CROSS JOIN LATERAL community.weekly_reveal_projection(e.week) src
  ), visits AS (
    SELECT count(*) AS total,count(*) FILTER(WHERE v.last_day>v.first_day) AS returning
    FROM eligible e JOIN identity.weekly_reveal_visits v ON v.week=e.week
    WHERE (statement_timestamp() AT TIME ZONE 'UTC')::date<e.release_day+35
  ), visible_posts AS MATERIALIZED (
    SELECT p.id,p.profile_id,p.root_post_id,p.is_reply
    FROM eligible e JOIN community.posts p ON p.created_at>=(e.week::timestamp AT TIME ZONE 'UTC')
      AND p.created_at<((e.week+7)::timestamp AT TIME ZONE 'UTC')
    WHERE p.catalog_key IS NULL AND community.public_item_visible(p.id)
      AND NOT EXISTS (SELECT 1 FROM identity.post_reports pr WHERE pr.post_id=p.id AND pr.status='pending')
  ), participant_accounts AS (
    SELECT ap.account_id FROM visible_posts p JOIN identity.account_profiles ap ON ap.profile_id=p.profile_id
    UNION
    SELECT pv.account_id FROM selected s JOIN identity.pulse_votes pv ON pv.poll_id=s.source WHERE s.kind='poll'
  ), meaningful AS (
    SELECT count(*) AS total FROM (
      SELECT r.root_post_id FROM visible_posts r JOIN community.posts root ON root.id=r.root_post_id
      WHERE r.is_reply AND r.profile_id<>root.profile_id AND community.public_item_visible(root.id)
        AND NOT EXISTS (SELECT 1 FROM identity.post_reports pr WHERE pr.post_id=root.id AND pr.status='pending')
      GROUP BY r.root_post_id HAVING count(DISTINCT r.profile_id)>=3
    ) roots
  ), outcomes AS (
    SELECT count(*) AS total FROM eligible e JOIN community.open_loops l ON l.state='resolved'
      AND l.updated_at>=(e.week::timestamp AT TIME ZONE 'UTC') AND l.updated_at<((e.week+7)::timestamp AT TIME ZONE 'UTC')
    WHERE community.public_item_visible(l.post_id)
      AND NOT EXISTS (SELECT 1 FROM identity.post_reports pr WHERE pr.post_id=l.post_id AND pr.status='pending')
  ), participation AS (SELECT count(*) AS total FROM participant_accounts)
  SELECT CASE WHEN v.total>=10 THEN (v.total/5*5)::integer END,
    CASE WHEN v.total>=10 AND v.returning>=3 AND v.total-v.returning>=3 THEN (5*round(20*v.returning::numeric/v.total))::integer END,
    CASE WHEN p.total>=10 THEN (p.total/5*5)::integer END,
    CASE WHEN p.total>=10 AND m.total>=5 THEN (m.total/5*5)::integer END,
    CASE WHEN p.total>=10 AND o.total>=5 THEN (o.total/5*5)::integer END
  FROM visits v CROSS JOIN participation p CROSS JOIN meaningful m CROSS JOIN outcomes o
  WHERE EXISTS (SELECT 1 FROM selected);
END; $$;
-- The club owner has no moderation authority. Keep individual report authors
-- private from moderators and audit actions independently of club membership.
CREATE TABLE identity.club_decisions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 club text NOT NULL REFERENCES community.clubs(slug) ON DELETE CASCADE,
 actor uuid REFERENCES community.profiles(id) ON DELETE SET NULL,
 decision text NOT NULL CHECK(decision IN ('pause','restore','dismiss')),
 reason text NOT NULL CHECK(length(reason) BETWEEN 1 AND 500),
 created_at timestamptz(3) NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE identity.club_decisions ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION community.club_review(sid uuid,k text,op text,note text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE a record;
BEGIN
 SELECT * INTO a FROM identity.community_actor(sid,true);
 IF op='queue' THEN
   RETURN coalesce((SELECT jsonb_agg(row_to_json(item)) FROM (
    SELECT c.slug,c.name,c.suspended,r.reason,r.created_at
    FROM community.clubs c LEFT JOIN identity.club_reports r ON r.club=c.slug
    WHERE c.suspended OR r.club IS NOT NULL ORDER BY r.created_at,c.slug LIMIT 100
   ) item),'[]');
 END IF;
 IF op IS NULL OR op NOT IN ('pause','restore','dismiss') OR coalesce(length(btrim(note)),0) NOT BETWEEN 1 AND 500 THEN
   RAISE EXCEPTION USING ERRCODE='22023';
 END IF;
 PERFORM 1 FROM community.clubs WHERE slug=k FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='UL404'; END IF;
 INSERT INTO identity.club_decisions(club,actor,decision,reason) VALUES(k,a.profile_id,op,btrim(note));
 IF op<>'dismiss' THEN UPDATE community.clubs SET suspended=(op='pause') WHERE slug=k; END IF;
 DELETE FROM identity.club_reports WHERE club=k;
 RETURN '{}';
END $$;
REVOKE ALL ON FUNCTION community.club_review(uuid,text,text,text) FROM PUBLIC;

-- A paused club stops distribution through its own page. Only public Room
-- content may still be reached through canonical URLs and moderation.
CREATE FUNCTION community.feed_ids(room_key text,at_time timestamptz,after_id uuid,page_size integer)
 RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 WITH setting AS MATERIALIZED (SELECT community.prominence() AS pct)
 SELECT p.id FROM community.posts p JOIN community.rooms r ON p.room_id=r.id CROSS JOIN setting
 WHERE page_size BETWEEN 1 AND 51 AND (room_key IS NULL OR r.slug=room_key) AND r.is_open AND NOT p.is_reply AND p.listed
 AND (at_time IS NULL OR (p.created_at,p.id)<(at_time,after_id))
 AND (p.catalog_key IS NULL OR mod(abs(hashtext(p.catalog_key)::bigint),100)<setting.pct)
 AND community.public_item_visible(p.id)
 ORDER BY p.created_at DESC,p.id DESC LIMIT least(51,greatest(page_size,0))
$$;
REVOKE ALL ON FUNCTION community.feed_ids(text,timestamptz,uuid,integer) FROM PUBLIC;

-- Handle a sole captain whose account is erased while admission is closed.
CREATE FUNCTION identity.reopen_vacancy() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 IF OLD.role='captain' AND NOT EXISTS(SELECT FROM identity.club_people WHERE club=OLD.club AND role IN ('captain','deputy','member')) THEN
   UPDATE community.clubs SET admission='open' WHERE slug=OLD.club;
 END IF;
 RETURN OLD;
END $$;
CREATE TRIGGER reopen_vacancy AFTER DELETE ON identity.club_people FOR EACH ROW EXECUTE FUNCTION identity.reopen_vacancy();
COMMIT;
