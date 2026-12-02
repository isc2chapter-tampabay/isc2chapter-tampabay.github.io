import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';

export function createDB(schema = readFileSync(new URL('../../schema.sql', import.meta.url), 'utf8')) {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON');
  sqlite.exec(schema);
  const wrap = (sql, args = []) => ({
    bind: (...values) => wrap(sql, values),
    async first(column) {
      const row = sqlite.prepare(sql).get(...args);
      return row ? (column ? row[column] : { ...row }) : null;
    },
    async all() { return { results: sqlite.prepare(sql).all(...args).map(row => ({ ...row })) }; },
    async run() {
      const result = sqlite.prepare(sql).run(...args);
      return { success: true, meta: { changes: Number(result.changes), last_row_id: Number(result.lastInsertRowid) } };
    }
  });
  return {
    sqlite,
    prepare: sql => wrap(sql),
    async batch(statements) {
      sqlite.exec('BEGIN');
      try {
        const results = [];
        for (const statement of statements) results.push(await statement.run());
        sqlite.exec('COMMIT');
        return results;
      } catch (error) { sqlite.exec('ROLLBACK'); throw error; }
    },
    close: () => sqlite.close()
  };
}

export function seedEvent(DB, overrides = {}) {
  const event = { id: 'event-1', title: 'Chapter meeting', date: '2099-01-01', start_time: '10:00 AM', end_time: '2:00 PM', location: 'Tampa', type: 'chapter', ...overrides };
  DB.sqlite.prepare(`INSERT INTO events (${Object.keys(event).join(',')}) VALUES (${Object.keys(event).map(() => '?').join(',')})`).run(...Object.values(event));
  return event;
}
