CREATE TABLE trackfy.ai_usage (
 user_id integer NOT NULL REFERENCES trackfy.users(id) ON DELETE CASCADE,
 day text NOT NULL, requests integer NOT NULL DEFAULT 0,
 PRIMARY KEY(user_id,day)
);
CREATE TABLE trackfy.ai_actions (
 id text PRIMARY KEY, user_id integer NOT NULL REFERENCES trackfy.users(id) ON DELETE CASCADE,
 kind text NOT NULL CHECK(kind IN ('campaign','pixel')), account_id text NOT NULL,
 payload text NOT NULL, state text NOT NULL CHECK(state IN ('ready','sending','created','uncertain')),
 external_id text, created_at text NOT NULL, updated_at text NOT NULL
);
CREATE INDEX ai_actions_user_idx ON trackfy.ai_actions(user_id,created_at DESC);
CREATE TABLE trackfy.sites (
 id text PRIMARY KEY CHECK(id ~ '^[a-f0-9]{32}$'),
 user_id integer NOT NULL REFERENCES trackfy.users(id) ON DELETE CASCADE,
 label text NOT NULL, origin text NOT NULL, pixel_id text,
 capi_cipher text, enabled boolean NOT NULL DEFAULT true,
 created_at text NOT NULL, UNIQUE(user_id,origin)
);
CREATE TABLE trackfy.site_events (
 site_id text NOT NULL REFERENCES trackfy.sites(id) ON DELETE CASCADE,
 event_id text NOT NULL, event_name text NOT NULL,
 event_at text NOT NULL, received_at text NOT NULL, day text NOT NULL,
 source text NOT NULL CHECK(source IN ('browser','server')),
 utm_source text, utm_campaign text, utm_medium text, utm_content text, utm_term text,
 order_id integer REFERENCES trackfy.orders(id) ON DELETE SET NULL,
 amount_cents bigint, capi_status text, PRIMARY KEY(site_id,event_name,event_id)
);
CREATE INDEX site_events_report_idx ON trackfy.site_events(site_id,day,event_name);
CREATE INDEX site_events_retention_idx ON trackfy.site_events(received_at);
CREATE TABLE trackfy.site_daily_usage (
 site_id text NOT NULL REFERENCES trackfy.sites(id) ON DELETE CASCADE, day text NOT NULL,
 events integer NOT NULL DEFAULT 0, PRIMARY KEY(site_id,day)
);
ALTER TABLE trackfy.ai_usage ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON trackfy.ai_usage FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON trackfy.ai_usage TO trackfy_runtime;
CREATE POLICY trackfy_runtime_access ON trackfy.ai_usage FOR ALL TO trackfy_runtime USING(true) WITH CHECK(true);
ALTER TABLE trackfy.ai_actions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON trackfy.ai_actions FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON trackfy.ai_actions TO trackfy_runtime;
CREATE POLICY trackfy_runtime_access ON trackfy.ai_actions FOR ALL TO trackfy_runtime USING(true) WITH CHECK(true);
ALTER TABLE trackfy.sites ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON trackfy.sites FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON trackfy.sites TO trackfy_runtime;
CREATE POLICY trackfy_runtime_access ON trackfy.sites FOR ALL TO trackfy_runtime USING(true) WITH CHECK(true);
ALTER TABLE trackfy.site_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON trackfy.site_events FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON trackfy.site_events TO trackfy_runtime;
CREATE POLICY trackfy_runtime_access ON trackfy.site_events FOR ALL TO trackfy_runtime USING(true) WITH CHECK(true);
ALTER TABLE trackfy.site_daily_usage ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON trackfy.site_daily_usage FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON trackfy.site_daily_usage TO trackfy_runtime;
CREATE POLICY trackfy_runtime_access ON trackfy.site_daily_usage FOR ALL TO trackfy_runtime USING(true) WITH CHECK(true);
