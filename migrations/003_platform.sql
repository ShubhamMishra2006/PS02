CREATE UNIQUE INDEX unique_member_email ON team_members(email COLLATE NOCASE);
CREATE TABLE IF NOT EXISTS mail_quota(day TEXT PRIMARY KEY, used INTEGER NOT NULL);
ALTER TABLE email_jobs ADD COLUMN category TEXT NOT NULL DEFAULT 'assignment';
ALTER TABLE email_jobs ADD COLUMN reference_id INTEGER;
ALTER TABLE email_jobs ADD COLUMN sent_at INTEGER;
CREATE INDEX mail_category ON email_jobs(category,reference_id);
CREATE INDEX assignment_team ON assignments(team_id);
