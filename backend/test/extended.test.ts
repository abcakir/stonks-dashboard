import { test } from 'node:test'
import assert from 'node:assert/strict'
import { phaseAt } from '../../shared/market.ts'
import { AlpacaClient } from '../src/alpaca.ts'
import { Cache } from '../src/cache.ts'
import { context, seconds, session } from '../src/calendar.ts'
import { EuroRates } from '../src/euro.ts'
import { intraday } from '../src/intraday.ts'
import { AlpacaMarket } from '../src/market.ts'

const row = { date: '2026-12-18', open: '09:30', close: '16:00', session_close: '2000' }
const friday = session(row)
const utc = (hm: string) => seconds(row.date + 'T' + hm + ':00Z')

test('07:30–23:00 Berliner Zeit, US-Zeitumstellung und Wochenende', () => {
  const phases = ['06:29', '06:30', '14:29', '14:30', '20:59', '21:00', '21:59', '22:00']
  assert.deepEqual(phases.map(time => phaseAt(friday, utc(time))),
    ['closed', 'pre', 'pre', 'regular', 'regular', 'post', 'post', 'closed'])
  const march = session({ ...row, date: '2026-03-16' })
  assert.equal(march.preOpen, seconds('2026-03-16T06:30:00Z'))
  assert.equal(march.open, seconds('2026-03-16T13:30:00Z'))
  assert.equal(march.close, seconds('2026-03-16T20:00:00Z'))
  assert.equal(march.postClose, seconds('2026-03-16T22:00:00Z'))
  const clock = { is_open: false, next_open: '', next_close: '' }
  const state = (timestamp: string) => context([march, friday], { ...clock, timestamp })
  assert.equal(state('2026-12-18T06:29:00Z').latest.date, march.date)
  assert.equal(state('2026-12-18T06:30:00Z').phase, 'pre')
  assert.equal(state('2026-12-18T21:59:00Z').phase, 'post')
  assert.equal(state('2026-12-18T22:01:00Z').updating, true)
  assert.equal(state('2026-12-19T13:00:00Z').phase, 'closed')
  assert.equal(state('2026-12-19T13:00:00Z').updating, false)
})

test('SIP nur außerhalb des Haupthandels und mit Verzögerung, keine doppelten Balken', async () => {
  const calls: URL[] = []
  const api = new AlpacaClient({ key: 'test', secret: 'test' }, 'paper', async input => {
    const url = new URL(String(input))
    calls.push(url)
    const sip = url.searchParams.get('feed') === 'sip'
    const bars = ['06:29', '06:30', '14:30', '21:00', '21:20', '22:00'].map(hm => ({
      t: new Date(utc(hm) * 1000).toISOString(), c: sip ? 2 : 1, v: 1,
    }))
    return Response.json({ bars: { NVDA: bars } })
  })
  const data = await intraday(api, ['NVDA'], [friday], 60, utc('21:30'))
  assert.deepEqual(data.result.get('NVDA')?.map(b => b.feed), ['sip', 'iex', 'sip', 'iex'])
  const delayed = calls.find(url => url.searchParams.get('feed') === 'sip')!
  assert.ok(seconds(delayed.searchParams.get('end')!) < utc('21:15'))
  calls.length = 0
  await intraday(api, ['NVDA'], [friday], 60, utc('06:40'))
  assert.equal(calls.length, 1)
  assert.equal(calls[0].searchParams.get('feed'), 'iex')
})

test('EZB-Tageskurs ohne Zugangsdaten, Cache und Ausfall ohne erfundenen Umrechnungskurs', async t => {
  const cache = new Cache(':memory:')
  t.after(() => cache.close())
  const offline = new EuroRates(cache, async () => new Response('unavailable', { status: 503 }))
  assert.equal(await offline.current(), undefined)
  let calls = 0
  const rates = new EuroRates(cache, async (input, init) => {
    calls++
    assert.equal(new URL(String(input)).hostname, 'www.ecb.europa.eu')
    assert.equal(init?.headers, undefined)
    return new Response("<Cube time='2026-12-18'><Cube currency='USD' rate='1.0704'/></Cube>")
  })
  const rate = await rates.current()
  assert.deepEqual(rate, { date: '2026-12-18', usdPerEuro: 1.0704 })
  assert.equal((await rates.current())!.usdPerEuro, rate.usdPerEuro)
  assert.equal(calls, 1)
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 3600000 })
  const invalid = new EuroRates(cache, async () => new Response('<Cube/>'))
  assert.deepEqual(await invalid.current(), { ...rate, cached: true })
})

test('SIP bleibt bis zur letzten Nachlieferung als verzögert gekennzeichnet, am Wochenende als letzter Kurs', async t => {
  const cache = new Cache(':memory:')
  t.after(() => cache.close())
  let timestamp = '2026-12-18T17:05:00-05:00'
  const api = new AlpacaClient({ key: 'test', secret: 'test' }, 'paper', async input => {
    const url = new URL(String(input))
    if (url.pathname === '/v2/clock') return Response.json({ timestamp, is_open: false })
    if (url.pathname === '/v2/calendar') return Response.json([row])
    if (url.pathname === '/v2/stocks/trades/latest') {
      return Response.json({ trades: { NVDA: { t: '2026-12-18T21:15:00Z', p: 2 } } })
    }
    const sip = url.searchParams.get('feed') === 'sip'
    return Response.json({ bars: { NVDA: sip ? [{ t: '2026-12-18T21:40:00Z', c: 3, v: 1 }] : [] } })
  })
  const load = async () => (await new AlpacaMarket(api, cache).dashboard(['NVDA'], 'NVDA')).quotes[0]
  const pending = await load()
  assert.equal(pending.feed, 'sip')
  assert.equal(pending.delayed, true)
  timestamp = '2026-12-19T13:00:00-05:00'
  const closed = await load()
  assert.equal(closed.feed, 'sip')
  assert.equal(closed.price, 3)
  assert.equal(closed.delayed, false)
  assert.equal(closed.cached, false)
})

test('Bei einer Lücke im Stream holt IEX neuere Kurse direkt nach, ältere ersetzen sie nicht', async t => {
  const cache = new Cache(':memory:')
  t.after(() => cache.close())
  t.mock.timers.enable({ apis: ['Date'], now: utc('15:00') * 1000 })
  let latest = '2026-12-18T14:00:00Z'
  let calls = 0
  const api = new AlpacaClient({ key: 'test', secret: 'test' }, 'paper', async input => {
    const url = new URL(String(input))
    if (url.pathname === '/v2/clock') return Response.json({ timestamp: '2026-12-18T10:00:00-05:00', is_open: true })
    if (url.pathname === '/v2/calendar') return Response.json([row])
    if (url.pathname === '/v2/stocks/trades/latest') {
      calls++
      assert.equal(url.searchParams.get('feed'), 'iex')
      assert.equal(url.searchParams.get('symbols'), 'NVDA')
      return Response.json({ trades: { NVDA: { t: latest, p: 2 } } })
    }
    const sip = url.searchParams.get('feed') === 'sip'
    return Response.json({ bars: { NVDA: sip ? [{ t: '2026-12-18T14:28:00Z', c: 1, v: 1 }] : [] } })
  })
  const market = new AlpacaMarket(api, cache)
  const load = async () => (await market.dashboard(['NVDA'], 'NVDA')).quotes[0]
  assert.equal((await load()).delayed, true)
  latest = '2026-12-18T14:59:59Z'
  await market.checkIex(['NVDA', 'BTC/USD'], false, tick => assert.ok(market.accept(tick)))
  const quote = await load()
  assert.equal(quote.feed, 'iex')
  assert.equal(quote.delayed, false)
  assert.equal(quote.price, 2)
  assert.equal(calls, 2)
  assert.ok(market.accept({ symbol: 'NVDA', time: utc('15:00'), price: 4 }))
  t.mock.timers.tick(6000)
  await market.checkIex(['NVDA'], true, () => assert.fail('Frischer Stream'))
  assert.equal(calls, 2)
  await market.checkIex(['NVDA'], false, () => assert.fail('Veraltete IEX-Antwort'))
  assert.equal(calls, 3)
  assert.equal((await load()).price, 4)
})
