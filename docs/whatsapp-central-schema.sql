CREATE TABLE trackfy.wa_apps (
 id text PRIMARY KEY CHECK (id ~ '^[a-f0-9]{24}$'),
 user_id integer NOT NULL UNIQUE REFERENCES trackfy.users(id) ON DELETE CASCADE,
 app_id text NOT NULL UNIQUE CHECK (app_id ~ '^[0-9]{5,30}$'),
 config_id text CHECK (config_id IS NULL OR config_id ~ '^[0-9]{5,30}$'),
 label text NOT NULL CHECK (char_length(label) BETWEEN 1 AND 100),
 secret_cipher text NOT NULL,
 verified_at text, last_event_at text, created_at text NOT NULL,
 UNIQUE(user_id,id)
);
ALTER TABLE trackfy.wa_connections ADD COLUMN app_ref text, ADD COLUMN waba_id text CHECK (waba_id IS NULL OR waba_id ~ '^[0-9]{5,30}$');
ALTER TABLE trackfy.wa_connections ADD CONSTRAINT wa_app_owner_fk FOREIGN KEY(user_id,app_ref) REFERENCES trackfy.wa_apps(user_id,id);
CREATE INDEX wa_connections_app_idx ON trackfy.wa_connections(app_ref,waba_id,phone_number_id);
ALTER TABLE trackfy.wa_apps ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON trackfy.wa_apps FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON trackfy.wa_apps TO trackfy_runtime;
CREATE POLICY trackfy_runtime_access ON trackfy.wa_apps FOR ALL TO trackfy_runtime USING(true) WITH CHECK(true);
