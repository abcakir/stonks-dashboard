import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { Watchlist } from '../src/watchlist.ts'

test('Eigene Reihenfolge übersteht Migration, Entfernen, Hinzufügen und Neustart', t => {
  const dir = mkdtempSync(join(tmpdir(), 'stonks-order-'))
  t.after(() => rmSync(dir, { recursive: true }))
  const path = join(dir, 'watchlist.db')
  const legacy = new DatabaseSync(path)
  legacy.exec(`
    CREATE TABLE watchlist (symbol TEXT PRIMARY KEY, enabled INTEGER NOT NULL DEFAULT 1) STRICT;
    INSERT INTO watchlist VALUES ('MU', 1), ('AMD', 0), ('NVDA', 1), ('BTC/USD', 1);
  `)
  legacy.close()
  const initial = ['NVDA', 'AMD', 'MU', 'BTC/USD']
  const list = new Watchlist(path, initial)
  assert.deepEqual(list.list(), ['MU', 'NVDA', 'BTC/USD'])
  assert.ok(list.reorder(['NVDA', 'BTC/USD', 'MU']))
  list.set('NVDA', false)
  assert.ok(list.reorder(['MU', 'BTC/USD']))
  list.set('AMD', true)
  list.set('NVDA', true)
  list.set('TSM', true)
  const expected = ['NVDA', 'AMD', 'MU', 'BTC/USD', 'TSM']
  assert.deepEqual(list.list(), expected)
  list.close()
  const reopened = new Watchlist(path, initial)
  assert.deepEqual(reopened.list(), expected)
  reopened.close()
})

test('Die Watchlist behält auch eine leere Auswahl beim nächsten Start', t => {
  const dir = mkdtempSync(join(tmpdir(), 'stonks-test-'))
  const path = join(dir, 'watchlist.db')
  const symbols = ['NVDA', 'AMD']
  t.after(() => rmSync(dir, { recursive: true }))
  const watchlist = new Watchlist(path, symbols)
  assert.deepEqual(watchlist.list(), ['NVDA', 'AMD'])
  watchlist.set('NVDA', false)
  watchlist.set('AMD', false)
  assert.deepEqual(watchlist.list(), [])
  watchlist.close()
  const reopened = new Watchlist(path, symbols)
  assert.deepEqual(reopened.list(), [])
  reopened.set('AMD', true)
  reopened.set('AMD', true)
  assert.deepEqual(reopened.list(), ['AMD'])
  reopened.close()
})
