CREATE TABLE trackfy.ai_config (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton), secret_cipher text NOT NULL,
 model text NOT NULL, clients_enabled boolean NOT NULL DEFAULT false, daily_limit integer NOT NULL CHECK(daily_limit BETWEEN 1 AND 200),
 updated_at text NOT NULL
);
ALTER TABLE trackfy.ai_config ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON trackfy.ai_config FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON trackfy.ai_config TO trackfy_runtime;
CREATE POLICY trackfy_runtime_access ON trackfy.ai_config FOR ALL TO trackfy_runtime USING(true) WITH CHECK(true);
