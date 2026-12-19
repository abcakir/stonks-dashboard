import { DatabaseSync } from 'node:sqlite'

export class Watchlist {
  private db: DatabaseSync

  constructor(path: string, symbols: string[]) {
    this.db = new DatabaseSync(path)
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS watchlist (
        symbol TEXT PRIMARY KEY,
        position INTEGER,
        enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1))
      ) STRICT;
    `)
    if (!this.db.prepare('PRAGMA table_info(watchlist)').all().some(column => column.name === 'position')) {
      this.db.exec('ALTER TABLE watchlist ADD COLUMN position INTEGER')
    }
    // Keep disabled rows so a restart never re-adds a removed symbol.
    const add = this.db.prepare('INSERT OR IGNORE INTO watchlist (symbol) VALUES (?)')
    for (const symbol of symbols) add.run(symbol)
  }

  list(): string[] {
    return this.db.prepare('SELECT symbol FROM watchlist WHERE enabled = 1 ORDER BY COALESCE(position, rowid)')
      .all().map(row => String(row.symbol))
  }

  reorder(symbols: string[]): boolean {
    // Reuse only active slots so removed entries keep their place when re-enabled.
    const slots = this.db.prepare(`
      SELECT COALESCE(position, rowid) AS slot, symbol FROM watchlist WHERE enabled = 1 ORDER BY slot
    `).all()
    const requested = new Set(symbols)
    if (symbols.length !== slots.length || !slots.every(row => requested.has(String(row.symbol)))) return false

    const positions = Object.fromEntries(symbols.map((symbol, index) => [symbol, slots[index].slot]))
    this.db.prepare(`
      UPDATE watchlist SET position = entry.value
      FROM json_each(?) AS entry WHERE watchlist.symbol = entry.key
    `).run(JSON.stringify(positions))
    return true
  }

  set(symbol: string, enabled: boolean): boolean {
    if (enabled) {
      this.db.prepare('INSERT OR IGNORE INTO watchlist (symbol) VALUES (?)').run(symbol)
    }
    const result = this.db.prepare('UPDATE watchlist SET enabled = ? WHERE symbol = ?')
      .run(Number(enabled), symbol)
    return result.changes === 1
  }

  close() {
    this.db.close()
  }
}
