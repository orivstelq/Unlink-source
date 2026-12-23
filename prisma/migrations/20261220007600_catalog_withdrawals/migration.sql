BEGIN;
-- The publication tool may only resume items its own rollback withdrew.
-- These keys identify catalog entries, never genuine member records.
CREATE TABLE identity.starter_withdrawals (
  kind text NOT NULL CHECK(kind IN ('profile','club','pulse')),
  entry text NOT NULL,
  PRIMARY KEY(kind,entry)
);
ALTER TABLE identity.starter_withdrawals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON identity.starter_withdrawals FROM PUBLIC;
COMMIT;
