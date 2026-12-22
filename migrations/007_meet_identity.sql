-- Keep issued Meet codes reserved even after a cancellation or panel change.
CREATE TABLE conference_codes(
 code TEXT PRIMARY KEY,
 meeting_id INTEGER NOT NULL REFERENCES meetings(id)
);
INSERT OR IGNORE INTO conference_codes(code,meeting_id)
 SELECT lower(rtrim(substr(meet_url,1,instr(meet_url||'?','?')-1),'/')),id
 FROM meetings WHERE meet_url IS NOT NULL ORDER BY id;
