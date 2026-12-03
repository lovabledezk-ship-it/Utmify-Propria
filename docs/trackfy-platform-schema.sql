ALTER TABLE trackfy.users ADD COLUMN role text NOT NULL DEFAULT 'client' CHECK (role IN ('admin','client'));
UPDATE trackfy.users SET role='admin' WHERE id=(SELECT min(id) FROM trackfy.users);
CREATE UNIQUE INDEX trackfy_single_admin_idx ON trackfy.users(role) WHERE role='admin';
ALTER TABLE trackfy.wa_apps ADD COLUMN platform_app boolean NOT NULL DEFAULT false;
UPDATE trackfy.wa_apps SET platform_app=true WHERE user_id=(SELECT id FROM trackfy.users WHERE role='admin');
CREATE UNIQUE INDEX wa_single_platform_app_idx ON trackfy.wa_apps(platform_app) WHERE platform_app;
ALTER TABLE trackfy.wa_connections DROP CONSTRAINT wa_app_owner_fk;
ALTER TABLE trackfy.wa_connections ADD CONSTRAINT wa_app_ref_fk FOREIGN KEY(app_ref) REFERENCES trackfy.wa_apps(id);
CREATE TABLE trackfy.wa_waba_owners (
 app_ref text NOT NULL REFERENCES trackfy.wa_apps(id),
 waba_id text NOT NULL CHECK(waba_id ~ '^[0-9]{5,30}$'),
 user_id integer NOT NULL REFERENCES trackfy.users(id),
 created_at text NOT NULL,
 PRIMARY KEY(app_ref,waba_id),
 UNIQUE(app_ref,waba_id,user_id)
);
INSERT INTO trackfy.wa_waba_owners(app_ref,waba_id,user_id,created_at)
 SELECT DISTINCT app_ref,waba_id,user_id,'2026-12-03T12:00:00.000Z' FROM trackfy.wa_connections WHERE app_ref IS NOT NULL AND waba_id IS NOT NULL;
ALTER TABLE trackfy.wa_connections ADD CONSTRAINT wa_waba_owner_fk FOREIGN KEY(app_ref,waba_id,user_id) REFERENCES trackfy.wa_waba_owners(app_ref,waba_id,user_id);
CREATE TABLE trackfy.client_invites (
 token_hash text PRIMARY KEY CHECK(token_hash ~ '^[a-f0-9]{64}$'),
 email text NOT NULL,
 created_by integer NOT NULL REFERENCES trackfy.users(id),
 created_at text NOT NULL,
 expires_ms bigint NOT NULL,
 used_at text
);
CREATE INDEX client_invites_email_idx ON trackfy.client_invites(email);
ALTER TABLE trackfy.wa_waba_owners ENABLE ROW LEVEL SECURITY;
ALTER TABLE trackfy.client_invites ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON trackfy.wa_waba_owners,trackfy.client_invites FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON trackfy.wa_waba_owners,trackfy.client_invites TO trackfy_runtime;
CREATE POLICY trackfy_runtime_access ON trackfy.wa_waba_owners FOR ALL TO trackfy_runtime USING(true) WITH CHECK(true);
CREATE POLICY trackfy_runtime_access ON trackfy.client_invites FOR ALL TO trackfy_runtime USING(true) WITH CHECK(true);
