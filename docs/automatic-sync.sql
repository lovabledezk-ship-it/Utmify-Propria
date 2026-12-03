ALTER TABLE trackfy.ad_accounts ADD COLUMN IF NOT EXISTS sync_attempt_at text;
ALTER TABLE trackfy.ad_accounts ADD COLUMN IF NOT EXISTS sync_lease_until_ms bigint NOT NULL DEFAULT 0;
ALTER TABLE trackfy.ad_accounts ADD COLUMN IF NOT EXISTS sync_lease_id text;
CREATE INDEX IF NOT EXISTS trackfy_ad_sync_due_idx ON trackfy.ad_accounts(sync_attempt_at,user_id,id) WHERE enabled=1 AND profile_id IS NOT NULL;
