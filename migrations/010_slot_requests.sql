CREATE TABLE slot_requests (
 id INTEGER PRIMARY KEY, response_id INTEGER NOT NULL REFERENCES form_responses(id),
 requested_at INTEGER NOT NULL, requested_by TEXT NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('Pending','Approved','Rejected','Used')),
 decided_at INTEGER, decided_by TEXT, used_at INTEGER
);
CREATE UNIQUE INDEX single_open_request ON slot_requests(response_id) WHERE state IN ('Pending','Approved');
CREATE INDEX request_history ON slot_requests(response_id,id DESC);
CREATE INDEX pending_requests ON slot_requests(state,id);
-- An unscheduled absence is a planning decision, with no calendar or mail side effect.
CREATE TABLE planning_absences (
 window_id INTEGER NOT NULL REFERENCES schedule_windows(id), team_id INTEGER NOT NULL REFERENCES teams(id),
 actor TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY(window_id,team_id)
);
