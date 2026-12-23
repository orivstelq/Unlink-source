BEGIN;
-- Receipt keys may be reused after expiry. Give each successful post its own quota entry.
CREATE OR REPLACE FUNCTION identity.count_original()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE author uuid;
BEGIN
 SELECT profile_id INTO author FROM community.posts WHERE id=NEW.post_id AND NOT is_reply;
 IF author IS NULL THEN RETURN NEW; END IF;
 PERFORM 1 FROM identity.accounts WHERE id=NEW.account_id FOR UPDATE;
 DELETE FROM identity.originals WHERE person=author AND posted<=clock_timestamp()-interval '24 hours';
 IF (SELECT count(*) FROM identity.originals WHERE person=author)>=(SELECT daily_posts FROM identity.community_settings) THEN
   RAISE EXCEPTION USING ERRCODE='UL424',MESSAGE='Daily allowance reached';
 END IF;
 INSERT INTO identity.originals(person,request) VALUES(author,NEW.post_id);
 RETURN NEW;
END $function$;

COMMIT;
