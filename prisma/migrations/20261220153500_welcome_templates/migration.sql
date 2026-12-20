-- Default wording. Staff can edit these rows later.
INSERT INTO message_templates (id, key, channel, subject, body) VALUES
  (gen_random_uuid(), 'welcome', 'WHATSAPP', NULL, 'Hi {{name}}, welcome to Alcovia.'),
  (gen_random_uuid(), 'welcome', 'SMS', NULL, 'Hi {{name}}, welcome to Alcovia.'),
  (gen_random_uuid(), 'welcome', 'EMAIL', 'Welcome to Alcovia', 'Hi {{name}}, welcome to Alcovia.')
ON CONFLICT (key, channel) DO NOTHING;
