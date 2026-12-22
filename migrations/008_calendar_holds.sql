-- When Google is behind the local schedule, keep the previous time reserved.
CREATE TABLE calendar_holds(
  meeting_id INTEGER NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  slot_id INTEGER NOT NULL REFERENCES slots(id),
  starts_at INTEGER NOT NULL,
  ends_at INTEGER NOT NULL,
  buffer INTEGER NOT NULL,
  PRIMARY KEY(meeting_id,slot_id)
);
CREATE INDEX holds_by_time ON calendar_holds(starts_at,ends_at);
CREATE INDEX sync_due ON meetings(sync_status,last_check);
CREATE INDEX responses_by_window ON form_responses(window_id,kind,participant);
CREATE INDEX pending_otp_expiry ON otp_sessions(expires_at);
