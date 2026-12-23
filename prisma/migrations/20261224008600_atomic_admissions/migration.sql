BEGIN;
-- A signup must present the same admission at account insertion that the
-- HTTP boundary checked. The proof is consumed before the account is written.
ALTER TABLE identity.accounts ADD COLUMN admission_digest text
  CHECK (admission_digest IS NULL);

CREATE OR REPLACE FUNCTION identity.invite_available(code_digest text,recipient_hash text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT FROM identity.admissions d
 WHERE d.digest=code_digest AND d.address_hash=recipient_hash
 AND d.referral IS NOT NULL AND NOT d.revoked AND d.redeemed IS NULL AND d.expires>now())
$$;

CREATE FUNCTION identity.guard_admission() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE candidate identity.admissions%ROWTYPE;
BEGIN
 IF NEW.admission_digest IS NULL THEN
   IF current_database() !~ '^unlinked_(dev|test|rehearsal_[a-f0-9]{12}_(dev|test))$' AND session_user<>current_database()||'_owner' THEN
     RAISE EXCEPTION USING ERRCODE='UL403';
   END IF;
   RETURN NEW;
 END IF;
 SELECT * INTO candidate FROM identity.admissions
 WHERE digest=NEW.admission_digest AND address_hash=encode(sha256(convert_to(lower(btrim(NEW.email)),'UTF8')),'hex')
 FOR UPDATE;
 IF NOT FOUND OR candidate.revoked OR candidate.redeemed IS NOT NULL OR candidate.referral IS NULL
 OR candidate.expires<=clock_timestamp() THEN RAISE EXCEPTION USING ERRCODE='UL403'; END IF;
 NEW.admission_digest:=NULL;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION identity.guard_admission() FROM PUBLIC;
CREATE TRIGGER guard_admission BEFORE INSERT ON identity.accounts FOR EACH ROW EXECUTE FUNCTION identity.guard_admission();
COMMIT;
