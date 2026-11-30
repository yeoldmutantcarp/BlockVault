import session from 'express-session';

export class SQLiteSessionStore extends session.Store {
  constructor(database, options = {}) {
    super();
    this.db = database;
    this.ttlMs = options.ttlMs ?? 7 * 24 * 60 * 60 * 1000;
    this.statements = {
      get: database.prepare('SELECT sess, expires_at FROM sessions WHERE sid = ?'),
      set: database.prepare(`
        INSERT INTO sessions(sid, sess, expires_at) VALUES (?, ?, ?)
        ON CONFLICT(sid) DO UPDATE SET sess = excluded.sess, expires_at = excluded.expires_at
      `),
      destroy: database.prepare('DELETE FROM sessions WHERE sid = ?'),
      touch: database.prepare('UPDATE sessions SET expires_at = ? WHERE sid = ?'),
      prune: database.prepare('DELETE FROM sessions WHERE expires_at <= ?'),
    };
  }

  get(sid, callback) {
    try {
      const row = this.statements.get.get(sid);
      if (!row) return callback(null, null);
      if (row.expires_at <= Date.now()) {
        this.statements.destroy.run(sid);
        return callback(null, null);
      }
      return callback(null, JSON.parse(row.sess));
    } catch (error) {
      return callback(error);
    }
  }

  set(sid, sessionData, callback = () => {}) {
    try {
      const expires = sessionData.cookie?.expires
        ? new Date(sessionData.cookie.expires).getTime()
        : Date.now() + this.ttlMs;
      this.statements.set.run(sid, JSON.stringify(sessionData), expires);
      callback(null);
    } catch (error) {
      callback(error);
    }
  }

  destroy(sid, callback = () => {}) {
    try {
      this.statements.destroy.run(sid);
      callback(null);
    } catch (error) {
      callback(error);
    }
  }

  touch(sid, sessionData, callback = () => {}) {
    try {
      const expires = sessionData.cookie?.expires
        ? new Date(sessionData.cookie.expires).getTime()
        : Date.now() + this.ttlMs;
      this.statements.touch.run(expires, sid);
      callback(null);
    } catch (error) {
      callback(error);
    }
  }

  pruneExpired() {
    this.statements.prune.run(Date.now());
  }
}
