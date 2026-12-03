CREATE TABLE trackfy.x1_links (
 slug text PRIMARY KEY CHECK (slug ~ '^[a-f0-9]{24}$'),
 user_id integer NOT NULL REFERENCES trackfy.users(id) ON DELETE CASCADE,
 name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 100),
 phone text NOT NULL CHECK (phone ~ '^[1-9][0-9]{7,14}$'),
 message text NOT NULL CHECK (char_length(message) BETWEEN 1 AND 500),
 utm_source text, utm_campaign text, utm_medium text, utm_content text, utm_term text,
 active boolean NOT NULL DEFAULT true,
 created_at text NOT NULL,
 UNIQUE(user_id,slug)
);
CREATE TABLE trackfy.x1_leads (
 code text PRIMARY KEY CHECK (code ~ '^TF-[A-F0-9]{16}$'),
 user_id integer NOT NULL REFERENCES trackfy.users(id) ON DELETE CASCADE,
 link_slug text NOT NULL,
 stage text NOT NULL DEFAULT 'clicked' CHECK(stage IN ('clicked','confirmed','negotiating','lost')),
 utm_source text, utm_campaign text, utm_medium text, utm_content text, utm_term text,
 alias text,
 order_id integer UNIQUE REFERENCES trackfy.orders(id) ON DELETE SET NULL,
 created_at text NOT NULL,
 updated_at text NOT NULL,
 FOREIGN KEY(user_id,link_slug) REFERENCES trackfy.x1_links(user_id,slug)
);
CREATE INDEX x1_links_user_idx ON trackfy.x1_links(user_id,created_at);
CREATE INDEX x1_leads_user_date_idx ON trackfy.x1_leads(user_id,created_at);
CREATE INDEX x1_leads_link_idx ON trackfy.x1_leads(link_slug);
ALTER TABLE trackfy.x1_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE trackfy.x1_leads ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON trackfy.x1_links,trackfy.x1_leads FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON trackfy.x1_links,trackfy.x1_leads TO trackfy_runtime;
CREATE POLICY trackfy_runtime_access ON trackfy.x1_links FOR ALL TO trackfy_runtime USING(true) WITH CHECK(true);
CREATE POLICY trackfy_runtime_access ON trackfy.x1_leads FOR ALL TO trackfy_runtime USING(true) WITH CHECK(true);
