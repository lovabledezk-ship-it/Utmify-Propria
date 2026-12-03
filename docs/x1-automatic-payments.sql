ALTER TABLE trackfy.integrations ADD COLUMN IF NOT EXISTS x1_phone_match boolean NOT NULL DEFAULT false;
ALTER TABLE trackfy.x1_leads ADD COLUMN IF NOT EXISTS payment_match text CHECK(payment_match IN ('reference','phone','manual'));
CREATE INDEX IF NOT EXISTS wa_payment_contact_idx ON trackfy.x1_leads(user_id,wa_contact_id) WHERE wa_connection_id IS NOT NULL;
