import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { AlpacaClient } from '../src/alpaca.ts'
import { Cache } from '../src/cache.ts'
import { Rankings, parseCompanies } from '../src/rankings.ts'
import { AlpacaMarket } from '../src/market.ts'
import { Watchlist } from '../src/watchlist.ts'
import { Events } from '../src/events.ts'
import { createApp } from '../src/app.ts'

// Transport fixtures only. No dashboard state or network services are used.
const header = '"Rank","Name","Symbol","marketcap","price (USD)","country"'
const lines = Array.from({ length: 51 }, (_, i) =>
  ['' + (i + 1), 'Test, "A"', i === 0 ? 'BRK-B' : 'ABC' + i, '' + (100 - i), '10', 'United States']
    .map(field => '"' + field.replaceAll('"', '""') + '"').join(','))
const csv = [header, ...lines].join('\r\n')

test('Exakt 50 eindeutige Unternehmen, korrekte CSV-Felder und Alpaca-Aktienklasse', () => {
  const rows = parseCompanies(csv, 'us')
  assert.equal(rows.length, 50)
  assert.equal(rows[0].name, 'Test, "A"')
  assert.equal(rows[0].symbol, 'BRK.B')
  assert.equal(rows[49].rank, 50)
  assert.throws(() => parseCompanies(csv.replace('ABC1"', 'BRK-B"'), 'us'))
  assert.throws(() => parseCompanies(csv.replace('"99"', '"101"'), 'us'))
  assert.throws(() => parseCompanies(csv.replace('United States', 'Japan'), 'us'))
  assert.throws(() => parseCompanies([header, ...lines.slice(0, 49)].join('\n'), 'us'))
})

test('Ranglisten bleiben regional getrennt und überstehen einen Ausfall der Quelle', async t => {
  const cache = new Cache(':memory:')
  t.after(() => cache.close())
  let calls = 0
  const rankings = new Rankings(cache, async (input, init) => {
    calls++
    assert.equal(init?.headers, undefined)
    if (calls > 2) return new Response('unavailable', { status: 503 })
    return new Response(String(input).includes('/usa/') ? csv : csv.replace('United States', 'Japan'))
  })
  assert.equal((await rankings.companies('us')).companies[0].country, 'United States')
  assert.equal((await rankings.companies('world')).companies[0].country, 'Japan')
  await rankings.companies('us')
  assert.equal(calls, 2)
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 7 * 3600_000 })
  const fallback = await rankings.companies('us')
  assert.equal(calls, 3)
  assert.equal(fallback.companies.length, 50)
  assert.match(fallback.warning!, /gespeicherter Stand/)
})

test('Top 50 nutzt eine IEX-Sammelabfrage und unterstützt den Wechsel in die Watchlist', async t => {
  const cache = new Cache(':memory:')
  const keys = { key: 'test', secret: 'test' }
  const watch = new Watchlist(':memory:', ['NVDA'])
  let batches = 0
  const market = new AlpacaMarket(new AlpacaClient(keys, 'paper', async input => {
    const url = new URL(String(input))
    switch (url.pathname) {
      case '/v2/assets': return Response.json([
        { symbol: 'BRK.B', name: 'Berkshire', exchange: 'NYSE', class: 'us_equity', status: 'active' },
      ])
      case '/v2/clock': return Response.json({ timestamp: '2026-12-19T13:00:00-05:00', is_open: false })
      case '/v2/calendar': return Response.json([{ date: '2026-12-18', open: '09:30', close: '16:00' }])
      case '/v2/stocks/bars':
        batches++
        assert.equal(url.searchParams.get('symbols'), 'BRK.B')
        assert.equal(url.searchParams.get('feed'), 'iex')
        return Response.json({ bars: { 'BRK.B': [{ t: '2026-12-18T05:00:00Z', c: 10, v: 50 }] } })
      default: throw Error()
    }
  }), cache, new Rankings(cache, async () => new Response(csv)))
  const events = new Events(keys, market, watch)
  const server = createApp(market, watch, events).listen(0, '127.0.0.1')
  t.after(() => { events.close(); server.close(); watch.close(); cache.close() })
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const api = 'http://127.0.0.1:' + address.port + '/api/'
  const result = await (await fetch(api + 'top-50/us')).json()
  assert.equal(result.companies.length, 50)
  assert.deepEqual(result.companies[0].prices, [10])
  assert.equal(result.companies[1].exchange, undefined)
  assert.equal((await fetch(api + 'top-50/unknown')).status, 404)
  await fetch(api + 'top-50/us')
  assert.equal(batches, 1)
  assert.deepEqual(watch.list(), ['NVDA'])
  const saved = await fetch(api + 'watchlist/BRK.B', { method: 'PUT' })
  assert.deepEqual(await saved.json(), ['NVDA', 'BRK.B'])
})
