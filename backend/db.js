import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { dirname } from 'node:path';

export function openDB(path) {
  mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;');
  const cache = new Map();
  function sql(query) {
    if (!cache.has(query)) cache.set(query, db.prepare(query));
    return cache.get(query);
  }
  // All transaction callbacks are synchronous. Never wait for mail or other I/O here.
  function tx(fn) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const value = fn();
      db.exec('COMMIT');
      return value;
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }
  db.exec('CREATE TABLE IF NOT EXISTS migrations(name TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)');
  const folder = new URL('../migrations/', import.meta.url);
  for (const name of readdirSync(folder).filter(n=>n.endsWith('.sql')).sort()) {
    tx(() => {
      if (sql('SELECT 1 FROM migrations WHERE name=?').get(name)) return;
      db.exec(readFileSync(new URL(name, folder),'utf8'));
      sql('INSERT INTO migrations VALUES(?,?)').run(name,Date.now());
    });
  }
  return {db, sql, tx};
}

export function seed({sql,tx}, path) {
  return tx(() => {
    if (sql('SELECT 1 FROM judges LIMIT 1').get() || sql('SELECT 1 FROM teams LIMIT 1').get()) return false;
    const data = typeof path==='object' ? path : JSON.parse(readFileSync(path,'utf8'));
    for (const j of data.judges) {
      sql('INSERT INTO judges VALUES(?,?,?,?,?,?,?)').run(j.id,j.external,j.name,j.email.trim().toLowerCase(),j.organisation,j.domain,+j.active);
    }
    for (const p of data.problems) sql('INSERT INTO problems VALUES(?,?,?,?)').run(p.id,p.domain,p.title,p.description);
    for (const t of data.teams) {
      if (t.url && new URL(t.url).protocol!=='https:') throw Error('Only https links are allowed');
      sql('INSERT INTO teams VALUES(?,?,?,?,?,?,?,?,?)').run(t.id,t.external,t.name,t.college,t.problem,t.abstract,t.url||null,+t.registered,+t.paid);
      for (const m of t.members) sql('INSERT INTO team_members(team_id,name,role,email,phone) VALUES(?,?,?,?,?)').run(t.id,m.name,m.role,m.email,m.phone||null);
      for (const f of t.files) {
        if (!/^[a-z0-9][a-z0-9_.-]{0,149}$/i.test(f.key)) throw Error('Invalid storage key');
        sql('INSERT INTO submissions(team_id,file_key,kind,uploaded_at) VALUES(?,?,?,?)').run(t.id,f.key,f.kind,Date.now());
      }
    }
    for (const [judge,team] of data.assignments) {
      sql("INSERT INTO assignments(judge_id,team_id,assigned_by,assigned_at) VALUES(?,?,'seed',?)").run(judge,team,Date.now());
    }
    return true;
  });
}
