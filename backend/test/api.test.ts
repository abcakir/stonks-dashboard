import assert from 'node:assert/strict'
import { once } from 'node:events'
import { test } from 'node:test'
import { createApp } from '../src/app.ts'
import { AlpacaClient } from '../src/alpaca.ts'
import { Cache } from '../src/cache.ts'
import { Events } from '../src/events.ts'
import { AlpacaMarket } from '../src/market.ts'
import { initialSymbols } from '../src/stocks.ts'
import { Watchlist } from '../src/watchlist.ts'

test('Ohne Schlüssel gibt es keine erfundenen Kurse und keine externen Anfragen', async t => {
  const keys = { key: '', secret: '' }
  const cache = new Cache(':memory:')
  let called = false
  const client = new AlpacaClient(keys, 'paper', async () => { called = true; throw Error() })
  const market = new AlpacaMarket(client, cache)
  const watchlist = new Watchlist(':memory:', initialSymbols)
  const events = new Events(keys, market, watchlist)
  const server = createApp(market, watchlist, events).listen(0, '127.0.0.1')
  t.after(() => {
    events.close()
    server.close()
    watchlist.close()
    cache.close()
  })
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const request = (path: string, method = 'GET') =>
    fetch(`http://127.0.0.1:${address.port}/api/${path}`, { method })
  const data = await (await request('dashboard')).json()
  assert.equal(data.configured, false)
  assert.equal(data.isOpen, null)
  assert.match(data.warning, /\.env/)
  assert.deepEqual(data.watchlist, initialSymbols)
  assert.ok(!data.watchlist.includes('PLTR'))
  assert.ok(data.watchlist.includes('BTC/USD'))
  assert.ok(data.quotes.every((q: object) => !('price' in q)))
  assert.deepEqual((await (await request('history/NVDA/YTD')).json()).bars, [])
  assert.equal((await request('history/NVDA/2W')).status, 400)
  assert.equal((await request('history/UNKNOWN/1M')).status, 404)
  assert.equal((await request('watchlist/UNKNOWN', 'PUT')).status, 404)
  const removed = await (await request('watchlist/AMD', 'DELETE')).json()
  assert.ok(!removed.includes('AMD'))
  assert.deepEqual(await (await request('watchlist/AMD', 'PUT')).json(), data.watchlist)
  const reorder = (body: unknown) => fetch(`http://127.0.0.1:${address.port}/api/watchlist`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })
  const sorted = [...initialSymbols].reverse()
  assert.deepEqual(await (await reorder(sorted)).json(), sorted)
  assert.equal((await reorder({})).status, 400)
  assert.equal((await reorder([1])).status, 400)
  assert.equal((await reorder(sorted.slice(1))).status, 409)
  assert.equal((await reorder([...sorted, 'TSM'])).status, 409)
  assert.equal((await reorder([sorted[1], ...sorted.slice(1)])).status, 409)
  assert.equal((await reorder(['UNKNOWN', ...sorted.slice(1)])).status, 409)
  assert.deepEqual((await (await request('dashboard')).json()).watchlist, sorted)
  assert.equal(called, false)
})
