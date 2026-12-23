BEGIN;
-- Expand the existing optional public portfolio text whitelist, using the same
-- length validation, session actor, quota, and safe link rules as other fields.
DO $patch$
DECLARE original text:=pg_get_functiondef('community.member_command(uuid,text,jsonb)'::regprocedure); revised text;
BEGIN
 revised:=replace(original,$old$'focus','ask','skills','projects','interests','research'$old$,
                           $new$'focus','ask','figuring_out','collaboration','skills','projects','interests','research'$new$);
 IF revised=original THEN RAISE EXCEPTION 'Unexpected portfolio validator'; END IF;
 EXECUTE revised;
END
$patch$;
COMMIT;
