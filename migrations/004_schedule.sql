CREATE TABLE schedule_windows(
 id INTEGER PRIMARY KEY,name TEXT NOT NULL,round TEXT NOT NULL,starts_at INTEGER NOT NULL,ends_at INTEGER NOT NULL,
 slot_minutes INTEGER NOT NULL,buffer INTEGER NOT NULL,deadline INTEGER NOT NULL,reminder INTEGER NOT NULL,timezone TEXT DEFAULT 'Asia/Kolkata'
);
CREATE TABLE slots(id INTEGER PRIMARY KEY,window_id INTEGER NOT NULL REFERENCES schedule_windows(id), start_at INTEGER NOT NULL,end_at INTEGER NOT NULL,UNIQUE(window_id,start_at));
CREATE TABLE form_responses(
 id INTEGER PRIMARY KEY,window_id INTEGER NOT NULL REFERENCES schedule_windows(id),
 kind TEXT NOT NULL CHECK(kind IN ('judge','team')),participant INTEGER NOT NULL,notes TEXT NOT NULL,
 submitted_at INTEGER NOT NULL,UNIQUE(window_id,kind,participant)
);
CREATE TABLE preferences(
 response_id INTEGER NOT NULL REFERENCES form_responses(id),slot_id INTEGER NOT NULL REFERENCES slots(id),
 rank INTEGER NOT NULL,preferred INTEGER NOT NULL,PRIMARY KEY(response_id,slot_id)
);
CREATE TABLE meetings(
 id INTEGER PRIMARY KEY,team_id INTEGER NOT NULL REFERENCES teams(id),round TEXT NOT NULL,
 slot_id INTEGER NOT NULL REFERENCES slots(id),starts_at INTEGER NOT NULL,ends_at INTEGER NOT NULL,buffer INTEGER NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('Pending sync','Scheduled','Completed','Team absent','Cancelled')),
 sync_status TEXT NOT NULL,calendar_id TEXT NOT NULL,google_event_id TEXT NOT NULL UNIQUE,
 request_id TEXT NOT NULL UNIQUE,meet_url TEXT,revision INTEGER NOT NULL,operation TEXT NOT NULL,
 error TEXT,last_check INTEGER NOT NULL DEFAULT 0,attendees TEXT NOT NULL
);
CREATE UNIQUE INDEX booking_per_round ON meetings(team_id,round) WHERE status!='Cancelled';
CREATE INDEX timed_bookings ON meetings(starts_at,ends_at);
CREATE TABLE meeting_judges(meeting_id INTEGER NOT NULL REFERENCES meetings(id),judge_id INTEGER NOT NULL REFERENCES judges(id),PRIMARY KEY(meeting_id,judge_id));
CREATE INDEX judge_meetings ON meeting_judges(judge_id,meeting_id);
CREATE TABLE schedule_audit(id INTEGER PRIMARY KEY,meeting_id INTEGER REFERENCES meetings(id),actor TEXT NOT NULL,action TEXT NOT NULL,detail TEXT NOT NULL,created_at INTEGER NOT NULL);
CREATE TABLE oauth_states(state TEXT PRIMARY KEY,session_key TEXT NOT NULL,expires_at INTEGER NOT NULL);
CREATE TABLE organizer(id INTEGER PRIMARY KEY CHECK(id=1),encrypted TEXT NOT NULL,updated_at INTEGER NOT NULL);
CREATE TABLE schedule_seed(id INTEGER PRIMARY KEY);
