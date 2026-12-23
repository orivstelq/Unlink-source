BEGIN;

CREATE TABLE identity.community_settings (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 daily_posts integer NOT NULL DEFAULT 4 CHECK(daily_posts BETWEEN 1 AND 100),
 club_limit integer NOT NULL DEFAULT 8 CHECK(club_limit BETWEEN 1 AND 100),
 starter_percent integer NOT NULL DEFAULT 100 CHECK(starter_percent BETWEEN 0 AND 100),
 weights integer[] NOT NULL DEFAULT '{30,20,15,20,10,5}' CHECK(cardinality(weights)=6 AND 0<=ALL(weights))
);
INSERT INTO identity.community_settings DEFAULT VALUES;
CREATE TABLE community.clubs (
 slug text PRIMARY KEY CHECK(slug ~ '^[a-z][a-z0-9-]{1,39}$'),
 name text NOT NULL UNIQUE CHECK(length(name) BETWEEN 2 AND 60),
 interests text NOT NULL CHECK(length(interests) BETWEEN 1 AND 200),
 description text NOT NULL CHECK(length(description) BETWEEN 1 AND 500),
 admission text NOT NULL DEFAULT 'open' CHECK(admission IN ('open','apply','invite')),
 capacity integer NOT NULL DEFAULT 8 CHECK(capacity BETWEEN 1 AND 100),
 created_at timestamptz(3) NOT NULL DEFAULT now(),
 founding boolean NOT NULL DEFAULT false,
 suspended boolean NOT NULL DEFAULT false,
 retired boolean NOT NULL DEFAULT false
);
ALTER TABLE community.profiles
 ADD COLUMN example boolean NOT NULL DEFAULT false,
 ADD COLUMN archived boolean NOT NULL DEFAULT false CHECK(NOT archived OR example),
 ADD COLUMN portfolio jsonb NOT NULL DEFAULT '{}',
 ADD COLUMN affiliation text REFERENCES community.clubs(slug);
ALTER TABLE community.posts
 ADD COLUMN catalog_key text UNIQUE,
 ADD COLUMN listed boolean NOT NULL DEFAULT true,
 ADD COLUMN club_slug text REFERENCES community.clubs(slug),
 ADD COLUMN format text CHECK(format IN ('Discussion','Question','Research','Career','Snippet','Challenge','Editorial','Story','Build log','Peer review','Time capsule','Poll')),
 ADD COLUMN deadline timestamptz(3),
 ADD COLUMN reviewed boolean NOT NULL DEFAULT false;
CREATE INDEX posts_club_page ON community.posts(club_slug,created_at DESC,id DESC);
CREATE INDEX posts_format_page ON community.posts(format,created_at DESC,id DESC);
ALTER TABLE community.pulse_polls ADD COLUMN catalog_key text UNIQUE;
ALTER TABLE identity.saved_posts ADD COLUMN finished boolean NOT NULL DEFAULT false;

CREATE TABLE identity.club_people (
 club text NOT NULL REFERENCES community.clubs(slug) ON DELETE CASCADE,
 person uuid NOT NULL REFERENCES community.profiles(id) ON DELETE CASCADE,
 role text NOT NULL CHECK(role IN ('captain','deputy','member','pending','invited','removed')),
 joined timestamptz(3) NOT NULL DEFAULT now(),
 PRIMARY KEY(club, person)
);
CREATE UNIQUE INDEX one_competitive_club ON identity.club_people(person) WHERE role IN ('captain','deputy','member');
CREATE UNIQUE INDEX one_leader ON identity.club_people(club,role) WHERE role IN ('captain','deputy');
CREATE TABLE identity.member_links (
 person uuid NOT NULL REFERENCES community.profiles(id) ON DELETE CASCADE,
 other uuid NOT NULL REFERENCES community.profiles(id) ON DELETE CASCADE,
 blocked boolean NOT NULL DEFAULT false,
 PRIMARY KEY(person,other), CHECK(person<>other)
);
CREATE INDEX member_links_in ON identity.member_links(other);
CREATE TABLE identity.club_links (
 person uuid NOT NULL REFERENCES community.profiles(id) ON DELETE CASCADE,
 club text NOT NULL REFERENCES community.clubs(slug) ON DELETE CASCADE,
 PRIMARY KEY(person,club)
);
CREATE TABLE identity.relays (
 person uuid NOT NULL REFERENCES community.profiles(id) ON DELETE CASCADE,
 post uuid NOT NULL REFERENCES community.posts(id) ON DELETE CASCADE,
 club text REFERENCES community.clubs(slug) ON DELETE CASCADE,
 room text REFERENCES community.rooms(slug) ON DELETE CASCADE,
 comment_id uuid REFERENCES community.posts(id) ON DELETE SET NULL,
 created_at timestamptz(3) NOT NULL DEFAULT now(),
 PRIMARY KEY(person,post), CHECK(club IS NULL OR room IS NULL)
);
CREATE INDEX relays_by_post ON identity.relays(post);
CREATE TABLE identity.originals (
 person uuid NOT NULL REFERENCES community.profiles(id) ON DELETE CASCADE,
 request uuid NOT NULL,
 posted timestamptz(3) NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(person,request)
);
CREATE INDEX originals_by_time ON identity.originals(person,posted);
CREATE TABLE identity.club_reports (
 person uuid NOT NULL REFERENCES community.profiles(id) ON DELETE CASCADE,
 club text NOT NULL REFERENCES community.clubs(slug) ON DELETE CASCADE,
 reason text NOT NULL CHECK(length(reason) BETWEEN 1 AND 500),
 created_at timestamptz(3) NOT NULL DEFAULT now(),
 PRIMARY KEY(person,club)
);
CREATE TABLE identity.referrals (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 person uuid NOT NULL REFERENCES community.profiles(id) ON DELETE CASCADE,
 status text NOT NULL DEFAULT 'requested' CHECK(status IN ('requested','approved','declined','redeemed','qualified')),
 recipient uuid UNIQUE REFERENCES community.profiles(id) ON DELETE SET NULL,
 created_at timestamptz(3) NOT NULL DEFAULT now(),
 CHECK(person<>recipient)
);
CREATE UNIQUE INDEX pending_referral ON identity.referrals(person) WHERE status IN ('requested','approved');
CREATE TABLE identity.credit_adjustments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 person uuid NOT NULL REFERENCES community.profiles(id) ON DELETE CASCADE,
 amount integer NOT NULL CHECK(amount BETWEEN -100 AND 100),
 reason text NOT NULL CHECK(length(reason) BETWEEN 1 AND 300),
 created_at timestamptz(3) NOT NULL DEFAULT now()
);
CREATE TABLE identity.ballots (
 person uuid NOT NULL REFERENCES community.profiles(id) ON DELETE CASCADE,
 post uuid NOT NULL REFERENCES community.posts(id) ON DELETE CASCADE,
 choice integer NOT NULL CHECK(choice BETWEEN 1 AND 4),
 PRIMARY KEY(person,post)
);
CREATE TABLE identity.member_insights (
 person uuid PRIMARY KEY REFERENCES community.profiles(id) ON DELETE CASCADE,
 visits jsonb NOT NULL DEFAULT '{}'
);
CREATE TABLE identity.snippet_versions (
 post uuid NOT NULL REFERENCES community.posts(id) ON DELETE CASCADE,
 revision integer NOT NULL,
 body text NOT NULL CHECK(length(body) BETWEEN 1 AND 5000),
 created_at timestamptz(3) NOT NULL DEFAULT now(),
 PRIMARY KEY(post,revision)
);
ALTER TABLE community.clubs ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity.community_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity.club_people ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity.member_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity.club_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity.relays ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity.originals ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity.club_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity.referrals ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity.credit_adjustments ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity.ballots ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity.member_insights ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity.snippet_versions ENABLE ROW LEVEL SECURITY;

-- Publishing receipts are written only on successful first submissions, including
-- Stories and structured posts. The account is already locked by the publisher.
CREATE FUNCTION identity.count_original() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE author uuid;
BEGIN
 SELECT profile_id INTO author FROM community.posts WHERE id=NEW.post_id AND NOT is_reply;
 IF author IS NULL THEN RETURN NEW; END IF;
 PERFORM 1 FROM identity.accounts WHERE id=NEW.account_id FOR UPDATE;
 DELETE FROM identity.originals WHERE person=author AND posted<=clock_timestamp()-interval '24 hours';
 IF (SELECT count(*) FROM identity.originals WHERE person=author)>=(SELECT daily_posts FROM identity.community_settings) THEN
   RAISE EXCEPTION USING ERRCODE='UL424',MESSAGE='Daily allowance reached';
 END IF;
 INSERT INTO identity.originals(person,request) VALUES(author,NEW.request_id);
 RETURN NEW;
END $$;
CREATE TRIGGER count_original AFTER INSERT ON identity.post_submissions FOR EACH ROW EXECUTE FUNCTION identity.count_original();

CREATE FUNCTION identity.no_example_login() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 IF EXISTS(SELECT FROM community.profiles WHERE id=NEW.profile_id AND example) THEN RAISE EXCEPTION 'Example profile is reserved'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER prevent_example_login BEFORE INSERT OR UPDATE ON identity.account_profiles FOR EACH ROW EXECUTE FUNCTION identity.no_example_login();

CREATE FUNCTION identity.community_redact() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 DELETE FROM identity.snippet_versions WHERE post=NEW.id;
 DELETE FROM identity.relays WHERE post=NEW.id;
 DELETE FROM identity.ballots WHERE post=NEW.id;
 RETURN NEW;
END $$;
CREATE TRIGGER community_redact AFTER UPDATE OF deleted_at,purged_at ON community.posts
 FOR EACH ROW WHEN(NEW.deleted_at IS NOT NULL OR NEW.purged_at IS NOT NULL) EXECUTE FUNCTION identity.community_redact();

-- A vacancy caused by account erasure goes to a deputy, then the oldest member.
CREATE FUNCTION identity.club_succession() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 IF OLD.role='captain' THEN
   PERFORM 1 FROM community.clubs WHERE slug=OLD.club FOR UPDATE;
   UPDATE identity.club_people SET role='captain' WHERE club=OLD.club AND person=(
     SELECT person FROM identity.club_people WHERE club=OLD.club AND role IN ('deputy','member')
     ORDER BY role='deputy' DESC,joined,person LIMIT 1);
 END IF;
 RETURN OLD;
END $$;
CREATE TRIGGER club_succession AFTER DELETE ON identity.club_people FOR EACH ROW EXECUTE FUNCTION identity.club_succession();

-- Member replies are counted separately from illustrated exchanges.
CREATE OR REPLACE FUNCTION community.item_totals(p_ids uuid[])
RETURNS TABLE(id uuid,like_count bigint,reply_count bigint) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF p_ids IS NULL OR cardinality(p_ids)>100 THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Invalid item batch'; END IF;
 RETURN QUERY SELECT p.id,(SELECT count(*) FROM identity.item_likes l WHERE l.post_id=p.id),
 (SELECT count(*) FROM community.posts q WHERE q.is_reply AND q.catalog_key IS NULL AND
   ((p.is_reply AND q.parent_id=p.id) OR (NOT p.is_reply AND q.root_post_id=p.id)) AND community.public_item_visible(q.id))
 FROM community.posts p WHERE p.id=ANY(p_ids) AND community.public_item_visible(p.id);
END $$;
CREATE OR REPLACE FUNCTION community.rank_discussions(p_actor uuid, p_view text)
 RETURNS TABLE(id uuid, state character varying, updated_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog'
AS $function$
BEGIN
  IF p_view IS NULL OR p_view NOT IN ('ranked','pending','updates') THEN
    RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Unknown discussion view';
  END IF;
  IF p_view<>'ranked' THEN
    RETURN QUERY SELECT l.post_id,l.state,l.updated_at FROM community.open_loops l
      WHERE (CASE p_view WHEN 'pending' THEN l.state='pending' ELSE l.state IN ('updated','resolved') END)
        AND community.public_item_visible(l.post_id) AND EXISTS(SELECT FROM community.posts z WHERE z.id=l.post_id AND z.listed)
      ORDER BY l.updated_at DESC,l.post_id DESC LIMIT 16;
    RETURN;
  END IF;
  RETURN QUERY
    WITH candidates AS MATERIALIZED (
      SELECT p.id,p.created_at,p.room_id,p.profile_id,p.catalog_key
        FROM community.posts p WHERE p.listed AND NOT p.is_reply AND (p.catalog_key IS NOT NULL OR p.created_at>=statement_timestamp()-interval '45 days')
          AND community.public_item_visible(p.id)
        ORDER BY p.catalog_key IS NOT NULL,p.created_at DESC,p.id DESC LIMIT 120
    ), signals AS (
      SELECT c.*, l.state,l.updated_at,
        coalesce(topic.field_id::text,c.room_id::text) AS topic_key,
        row_number() OVER(ORDER BY c.created_at DESC,c.id DESC) AS new_rank,
        120-2*floor(extract(epoch FROM (statement_timestamp()-c.created_at))/86400)
          + least(3,coalesce(replies.total,0))*4
          + CASE WHEN p_actor IS NOT NULL AND EXISTS (
              SELECT 1 FROM identity.field_follows f WHERE f.account_id=p_actor
              AND (f.field_id=topic.field_id OR EXISTS (
                SELECT 1 FROM community.room_fields rf JOIN community.fields active ON active.id=rf.field_id
                WHERE rf.room_id=c.room_id AND rf.field_id=f.field_id AND active.status='active'))
            ) THEN 20 ELSE 0 END
          + CASE WHEN p_actor IS NOT NULL AND EXISTS (
              SELECT 1 FROM identity.discussion_follows f WHERE f.account_id=p_actor AND f.post_id=c.id
            ) THEN 4 ELSE 0 END AS score
      FROM candidates c LEFT JOIN community.open_loops l ON l.post_id=c.id
      LEFT JOIN LATERAL (
        SELECT f.id AS field_id FROM community.fields f
        WHERE f.status='active' AND (EXISTS(SELECT 1 FROM community.structured_posts s WHERE s.post_id=c.id AND s.field_id=f.id)
          OR EXISTS(SELECT 1 FROM community.room_fields rf WHERE rf.room_id=c.room_id AND rf.field_id=f.id))
        ORDER BY EXISTS(SELECT 1 FROM community.structured_posts s WHERE s.post_id=c.id AND s.field_id=f.id) DESC,f.display_order,f.id LIMIT 1
      ) topic ON true
      LEFT JOIN LATERAL (
        SELECT count(DISTINCT r.profile_id) AS total FROM (
          SELECT q.profile_id FROM community.posts q
          WHERE q.root_post_id=c.id AND q.is_reply AND q.catalog_key IS NULL AND q.profile_id<>c.profile_id AND community.public_item_visible(q.id)
          ORDER BY q.created_at DESC,q.id DESC LIMIT 12
        ) r
      ) replies ON true
    ), balanced AS (
      SELECT s.*,row_number() OVER(PARTITION BY s.topic_key ORDER BY s.score DESC,s.created_at DESC,s.id DESC) AS topic_rank
      FROM signals s
    )
    SELECT b.id,b.state,b.updated_at FROM balanced b WHERE b.catalog_key IS NULL OR b.new_rank <= greatest(0,16*(SELECT starter_percent FROM identity.community_settings)/100)
    ORDER BY b.catalog_key IS NOT NULL,CASE WHEN b.new_rank<=3 THEN 0 WHEN b.topic_rank<=2 THEN 1 ELSE 2 END,
      CASE WHEN b.new_rank<=3 THEN b.new_rank END,b.score DESC,b.created_at DESC,b.id DESC LIMIT 16;
END; $function$;

CREATE OR REPLACE FUNCTION community.story_page(p_category text, p_before timestamp with time zone, p_post uuid, p_limit integer)
 RETURNS TABLE(id uuid, created_at timestamp with time zone, category character varying)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
  SELECT s.post_id,s.created_at,s.category FROM community.stories s
  WHERE p_limit BETWEEN 1 AND 7 AND (p_before IS NULL)=(p_post IS NULL)
    AND (p_category IS NULL OR s.category=p_category)
    AND (p_before IS NULL OR (s.created_at,s.post_id)<(p_before,p_post))
    AND community.public_item_visible(s.post_id) AND EXISTS(SELECT FROM community.posts z WHERE z.id=s.post_id AND z.listed)
  ORDER BY s.created_at DESC,s.post_id DESC LIMIT greatest(0,least(coalesce(p_limit,0),7))
$function$;

CREATE OR REPLACE FUNCTION community.structured_page(p_query text, p_kind text, p_field text, p_room text, p_before timestamp with time zone, p_before_id uuid, p_limit integer)
 RETURNS TABLE(id uuid, created_at timestamp with time zone, title text, summary text, slug text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog'
 SET plan_cache_mode TO 'force_custom_plan'
AS $function$
DECLARE terms tsquery;f uuid;
BEGIN
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 51 OR (p_before IS NULL)<>(p_before_id IS NULL) OR (p_kind IS NOT NULL AND p_kind NOT IN('field-note','crossroads')) OR length(p_query)>512 OR (p_field IS NOT NULL AND (length(p_field)>64 OR p_field !~ '^[a-z0-9]+(-[a-z0-9]+)*$')) OR (p_room IS NOT NULL AND (length(p_room)>40 OR p_room !~ '^[a-z0-9]+(-[a-z0-9]+)*$')) THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Bounded post filters required';END IF;
 IF p_query IS NOT NULL THEN terms:=to_tsquery('simple'::regconfig,p_query);IF numnode(terms) NOT BETWEEN 1 AND 32 THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Bounded terms required';END IF;END IF;
 IF p_field IS NOT NULL THEN SELECT x.id INTO f FROM community.fields x WHERE x.slug=p_field AND x.status='active';IF f IS NULL THEN RETURN;END IF;END IF;
 RETURN QUERY SELECT p.id,p.created_at,p.title::text,left(p.body,240),p.id::text FROM community.posts p JOIN community.rooms r ON r.id=p.room_id
 WHERE p.listed AND NOT p.is_reply AND p.hidden_at IS NULL AND p.deleted_at IS NULL AND p.purged_at IS NULL AND r.is_open AND (p_room IS NULL OR r.slug=p_room)
 AND (p_kind IS NULL OR EXISTS(SELECT 1 FROM community.structured_posts s WHERE s.post_id=p.id AND s.kind=p_kind))
 AND (f IS NULL OR r.is_shared OR EXISTS(SELECT 1 FROM community.room_fields rf WHERE rf.room_id=r.id AND rf.field_id=f))
 AND (terms IS NULL OR p.id IN(
  SELECT q.id FROM community.posts q WHERE to_tsvector('simple'::regconfig,q.title||' '||q.body)@@terms
  UNION SELECT s.post_id FROM community.structured_posts s WHERE s.search_document@@terms))
 AND community.public_item_visible(p.id) AND(p_before IS NULL OR(p.created_at,p.id)<(p_before,p_before_id))
 ORDER BY p.created_at DESC,p.id DESC LIMIT p_limit;
END;$function$;
COMMIT;
