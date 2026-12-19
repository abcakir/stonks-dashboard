import { DatabaseSync } from 'node:sqlite'

interface Entry<T> {
  saved: number
  value: T
}

// Only store normalized market data. Request headers, keys and raw API errors never enter SQLite.
export class Cache {
  private db: DatabaseSync

  constructor(path: string) {
    this.db = new DatabaseSync(path)
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS iex_cache (
        id TEXT PRIMARY KEY, saved INTEGER NOT NULL, payload TEXT NOT NULL
      ) STRICT;
    `)
  }

  get<T>(key: string): Entry<T> | undefined {
    const row = this.db.prepare('SELECT saved, payload FROM iex_cache WHERE id = ?').get(key)
    if (row) return { saved: Number(row.saved), value: JSON.parse(String(row.payload)) }
  }

  put(key: string, value: unknown) {
    this.db.prepare('INSERT OR REPLACE INTO iex_cache VALUES (?, ?, ?)')
      .run(key, Date.now(), JSON.stringify(value))
  }

  close() {
    this.db.close()
  }
}
