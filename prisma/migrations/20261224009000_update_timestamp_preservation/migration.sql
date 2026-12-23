BEGIN;
CREATE OR REPLACE FUNCTION community.stamp_loop_updates() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE parts text[]; previous text[]; times jsonb:='[]'::jsonb; consumed integer[]:=ARRAY[]::integer[]; n integer; prior integer; stamp jsonb;
BEGIN
 IF NEW.note IS NULL THEN NEW.update_times:='[]'::jsonb; RETURN NEW; END IF;
 IF TG_OP='UPDATE' AND NEW.note IS NOT DISTINCT FROM OLD.note THEN RETURN NEW; END IF;
 parts:=ARRAY(SELECT btrim(x) FROM unnest(string_to_array(NEW.note,E'\n\n⋯\n\n')) x WHERE btrim(x)<>'');
 IF TG_OP='UPDATE' THEN
   previous:=ARRAY(SELECT btrim(x) FROM unnest(string_to_array(OLD.note,E'\n\n⋯\n\n')) x WHERE btrim(x)<>'');
 END IF;
 FOR n IN 1..cardinality(parts) LOOP
   prior:=NULL;
   IF TG_OP='UPDATE' THEN
     SELECT i INTO prior FROM generate_subscripts(previous,1) i
     WHERE previous[i]=parts[n] AND i<>ALL(consumed) ORDER BY (i=n) DESC,i LIMIT 1;
   END IF;
   IF prior IS NOT NULL THEN
     consumed:=array_append(consumed,prior);
     stamp:=coalesce(OLD.update_times->(prior-1),'null'::jsonb);
   ELSE stamp:=to_jsonb(NEW.updated_at); END IF;
   times:=times||jsonb_build_array(stamp);
 END LOOP;
 NEW.update_times:=times;
 RETURN NEW;
END;
$$;
COMMIT;
