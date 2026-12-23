BEGIN;
ALTER TABLE community.stories DROP CONSTRAINT stories_category_check,
 ADD CONSTRAINT stories_category_check CHECK (category IN
 ('confessions','interviews','culture','decisions','day-in-the-life','observations','discoveries','mishaps','experiments','wins'));
-- Preserve all ownership, quota and replay checks in the installed publisher.
DO $patch$
DECLARE
 original text := pg_get_functiondef('community.publish_story(uuid,text,text,text,text,uuid)'::regprocedure);
 revised text;
BEGIN
 revised := replace(original, $old$'decisions','day-in-the-life')$old$,
                              $new$'decisions','day-in-the-life','observations','discoveries','mishaps','experiments','wins')$new$);
 IF revised=original THEN RAISE EXCEPTION 'Unexpected story validator'; END IF;
 EXECUTE revised;
END
$patch$;
COMMIT;
