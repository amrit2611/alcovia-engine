ALTER TABLE "notifications" ADD COLUMN "stage" "Stage";

-- Default wording, the same text on every channel. Staff can edit each row later.
INSERT INTO message_templates (id, key, channel, subject, body)
SELECT gen_random_uuid(), t.key, c.channel, CASE WHEN c.channel = 'EMAIL' THEN t.subject END, t.body
FROM (VALUES
  ('form_link', 'Welcome to Alcovia: one short form', 'Hi {{name}}, welcome to Alcovia. Please fill in this short form to get started: {{form_link}}'),
  ('form_reminder', 'Reminder: your Alcovia form', 'Hi {{name}}, we are still waiting for your onboarding form. It takes 2 minutes: {{form_link}}'),
  ('app_link', 'Your Alcovia app link', 'Hi {{name}}, the form is done. {{student_name}} can now install the Alcovia app and log in: {{app_link}}'),
  ('app_reminder', 'Reminder: log in to the Alcovia app', 'Hi {{name}}, {{student_name}} has not logged in to the Alcovia app yet: {{app_link}}'),
  ('cro_new_student', 'New student', 'Hi {{name}}, a new student has joined. Parent: {{parent_name}}, {{parent_phone}}. The form link is on its way to them.'),
  ('cro_reminder', 'Student still waiting', 'Hi {{name}}, reminder {{n}} is going to {{parent_name}}, {{parent_phone}}. Waiting for {{waiting_for}}.'),
  ('cro_call', 'Please call a parent', 'Hi {{name}}, please call {{parent_name}} on {{parent_phone}}. No response after {{n}} reminders. Waiting for {{waiting_for}}.')
) AS t(key, subject, body)
CROSS JOIN unnest(enum_range(NULL::"Channel")) AS c(channel)
ON CONFLICT (key, channel) DO NOTHING;

-- After 3 reminders a person calls.
INSERT INTO escalation_rules (id, stage, after_reminders, notify_role, template_key, flag_attention) VALUES
  (gen_random_uuid(), 'FORM_PENDING', 3, 'CRO', 'cro_call', true),
  (gen_random_uuid(), 'APP_LOGIN_PENDING', 3, 'CRO', 'cro_call', true);

-- Two made-up staff members, so a fresh copy works straight away.
INSERT INTO cros (id, name, phone, email) VALUES
  (gen_random_uuid(), 'Demo CRO 1', '+919800000101', 'cro1@example.com'),
  (gen_random_uuid(), 'Demo CRO 2', '+919800000102', 'cro2@example.com')
ON CONFLICT (email) DO NOTHING;
