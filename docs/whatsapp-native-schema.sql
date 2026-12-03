CREATE TABLE trackfy.wa_connections (
 id text PRIMARY KEY CHECK (id ~ '^[a-f0-9]{24}$'),
 user_id integer NOT NULL REFERENCES trackfy.users(id) ON DELETE CASCADE,
 phone_number_id text NOT NULL UNIQUE CHECK (phone_number_id ~ '^[0-9]{5,30}$'),
 label text NOT NULL CHECK (char_length(label) BETWEEN 1 AND 100),
 phone text NOT NULL CHECK (phone ~ '^[1-9][0-9]{7,14}$'),
 secret_cipher text NOT NULL,
 enabled boolean NOT NULL DEFAULT true,
 save_preview boolean NOT NULL DEFAULT true,
 verified_at text, last_event_at text, created_at text NOT NULL,
 FOREIGN KEY(user_id,id) REFERENCES trackfy.x1_links(user_id,slug)
);
ALTER TABLE trackfy.x1_leads
 ADD COLUMN wa_connection_id text REFERENCES trackfy.wa_connections(id),
 ADD COLUMN wa_contact_id text,
 ADD COLUMN wa_source_type text,
 ADD COLUMN wa_source_id text,
 ADD COLUMN wa_click_id text,
 ADD COLUMN wa_last_message_at text,
 ADD COLUMN wa_message_count integer NOT NULL DEFAULT 0;
CREATE INDEX wa_leads_contact_idx ON trackfy.x1_leads(wa_connection_id,wa_contact_id,created_at DESC);
CREATE INDEX wa_leads_activity_idx ON trackfy.x1_leads(user_id,wa_last_message_at);
CREATE UNIQUE INDEX wa_leads_click_idx ON trackfy.x1_leads(wa_connection_id,wa_contact_id,wa_click_id) WHERE wa_click_id IS NOT NULL;
CREATE TABLE trackfy.wa_events (
 connection_id text NOT NULL REFERENCES trackfy.wa_connections(id),
 message_id text NOT NULL,
 lead_code text NOT NULL REFERENCES trackfy.x1_leads(code),
 event_at text NOT NULL,
 kind text NOT NULL,
 preview text,
 received_at text NOT NULL,
 PRIMARY KEY(connection_id,message_id)
);
CREATE INDEX wa_events_lead_idx ON trackfy.wa_events(lead_code,event_at DESC);
CREATE INDEX wa_events_received_idx ON trackfy.wa_events(connection_id,event_at);
ALTER TABLE trackfy.wa_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE trackfy.wa_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON trackfy.wa_connections,trackfy.wa_events FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON trackfy.wa_connections,trackfy.wa_events TO trackfy_runtime;
CREATE POLICY trackfy_runtime_access ON trackfy.wa_connections FOR ALL TO trackfy_runtime USING(true) WITH CHECK(true);
CREATE POLICY trackfy_runtime_access ON trackfy.wa_events FOR ALL TO trackfy_runtime USING(true) WITH CHECK(true);
