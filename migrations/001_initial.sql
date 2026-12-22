CREATE TABLE judges (
 id INTEGER PRIMARY KEY, external_judge_id TEXT NOT NULL UNIQUE,
 name TEXT NOT NULL, email TEXT COLLATE NOCASE NOT NULL UNIQUE,
 organisation TEXT NOT NULL, domain TEXT NOT NULL, active INTEGER NOT NULL CHECK(active IN (0,1))
);
CREATE TABLE problems (
 id TEXT PRIMARY KEY, domain TEXT NOT NULL, title TEXT NOT NULL, description TEXT NOT NULL
);
CREATE TABLE teams (
 id INTEGER PRIMARY KEY, external_team_id TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
 college TEXT NOT NULL, problem_id TEXT NOT NULL REFERENCES problems(id),
 abstract TEXT NOT NULL, project_url TEXT, registration_verified INTEGER NOT NULL CHECK(registration_verified IN (0,1)),
 payment_verified INTEGER NOT NULL CHECK(payment_verified IN (0,1))
);
CREATE VIEW profiles AS SELECT t.*, p.title, p.description, p.domain FROM teams t JOIN problems p ON p.id=t.problem_id;
CREATE TABLE team_members (
 id INTEGER PRIMARY KEY, team_id INTEGER NOT NULL REFERENCES teams(id), name TEXT NOT NULL,
 role TEXT NOT NULL, email TEXT NOT NULL, phone TEXT
);
CREATE INDEX by_team ON team_members(team_id);
CREATE TABLE submissions (
 id INTEGER PRIMARY KEY, team_id INTEGER NOT NULL REFERENCES teams(id),
 file_key TEXT NOT NULL UNIQUE, kind TEXT NOT NULL CHECK(kind IN ('ppt','preview','file')),
 uploaded_at INTEGER NOT NULL
);
CREATE INDEX team_files ON submissions(team_id,kind);
CREATE TABLE assignments (
 id INTEGER PRIMARY KEY AUTOINCREMENT, judge_id INTEGER NOT NULL REFERENCES judges(id),
 team_id INTEGER NOT NULL REFERENCES teams(id), assigned_by TEXT NOT NULL, assigned_at INTEGER NOT NULL,
 UNIQUE(judge_id,team_id)
);
CREATE INDEX reverse_assignment ON assignments(team_id,judge_id);
CREATE TABLE assignment_audit (
 id INTEGER PRIMARY KEY, batch_id TEXT NOT NULL, actor_id TEXT NOT NULL, action TEXT NOT NULL,
 team_id INTEGER NOT NULL REFERENCES teams(id), old_judge INTEGER REFERENCES judges(id),
 new_judge INTEGER REFERENCES judges(id), old_assignment INTEGER, new_assignment INTEGER, created_at INTEGER NOT NULL
);
CREATE TABLE email_jobs (
 id INTEGER PRIMARY KEY, audit_id INTEGER REFERENCES assignment_audit(id), recipient TEXT NOT NULL,
 subject TEXT NOT NULL, body TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('pending','sending','failed','sent','simulated')),
 attempts INTEGER NOT NULL DEFAULT 0, last_error TEXT, updated_at INTEGER NOT NULL, dedupe_key TEXT UNIQUE NOT NULL
);
CREATE INDEX queue ON email_jobs(status,id);
CREATE TABLE otp_sessions (
 id TEXT PRIMARY KEY, email TEXT NOT NULL COLLATE NOCASE, role TEXT NOT NULL,
 judge_id INTEGER REFERENCES judges(id), otp_hash TEXT NOT NULL, expires_at INTEGER NOT NULL,
 attempts INTEGER DEFAULT 0 NOT NULL, used_at INTEGER, created_at INTEGER NOT NULL
);
CREATE INDEX challenges ON otp_sessions(email,created_at);
CREATE TABLE sessions (
 token_hash TEXT PRIMARY KEY, role TEXT NOT NULL CHECK(role IN ('admin','judge','team')),
 judge_id INTEGER REFERENCES judges(id), email TEXT NOT NULL, expires_at INTEGER NOT NULL, revoked_at INTEGER,
 CHECK((role IN ('admin','team') AND judge_id IS NULL) OR (role='judge' AND judge_id IS NOT NULL))
);
CREATE INDEX session_expiry ON sessions(expires_at);
CREATE TABLE previews (
 id TEXT PRIMARY KEY, token_hash TEXT NOT NULL REFERENCES sessions(token_hash) ON DELETE CASCADE,
 plan TEXT NOT NULL, snapshot TEXT NOT NULL, expires_at INTEGER NOT NULL
);
CREATE TABLE throttle (key TEXT PRIMARY KEY, expires_at INTEGER NOT NULL, hits INTEGER NOT NULL);
