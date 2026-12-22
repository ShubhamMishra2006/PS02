-- Keep the receipt for the current admin session, without the OTP or email content.
ALTER TABLE otp_sessions ADD COLUMN provider_id TEXT;
CREATE TABLE IF NOT EXISTS mail_receipts(
  session_key TEXT PRIMARY KEY REFERENCES sessions(token_hash) ON DELETE CASCADE,
  provider_id TEXT NOT NULL
);
