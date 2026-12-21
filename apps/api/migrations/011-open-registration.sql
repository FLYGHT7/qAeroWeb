-- Activate registrations that were still waiting when self-service signup opened.
UPDATE users SET role = 'web_editor', active = true, requested = false WHERE requested;
