import { test } from 'node:test'
import assert from 'node:assert/strict'
import { periods } from '../../shared/market.ts'
import { AlpacaClient, message } from '../src/alpaca.ts'
import { Cache } from '../src/cache.ts'
import { context, normalize, rangeFor, seconds, session } from '../src/calendar.ts'
import { AlpacaMarket } from '../src/market.ts'

// Isolated transport fixtures. AAPL bar from https://docs.alpaca.markets/us/docs/market-data-faq
const sample = { t: '2023-09-29T04:00:00Z', o: 172.015, h: 173.06, l: 170.36, c: 171.29, v: 923134 }
const keys = { key: 'test-only', secret: 'never-forward' }
const clock = {
  timestamp: '2023-09-30T12:00:00-04:00', is_open: false,
  next_open: '2023-10-02T09:30:00-04:00', next_close: '2023-10-02T16:00:00-04:00',
}
const calendar = ['2022-12-30', '2023-01-03', '2023-09-25', '2023-09-26',
  '2023-09-27', '2023-09-28', '2023-09-29'].map(date => ({ date, open: '09:30', close: '16:00' }))

test('Neun Zeiträume, YTD, Wochenende, Sommerzeit und verkürzter Handel', () => {
  const ctx = context(calendar.map(session), clock)
  assert.equal(ctx.latest.date, '2023-09-29')
  assert.equal(rangeFor(ctx, '1W').sessions[0].date, '2023-09-25')
  assert.equal(rangeFor(ctx, 'YTD').sessions[0].date, '2022-12-30')
  assert.deepEqual(periods.map(p => rangeFor(ctx, p).timeframe),
    ['1Min', '5Min', '15Min', '30Min', '1Day', '1Day', '1Day', '1Day', '1Day'])
  assert.equal(ctx.days[0].open, seconds('2022-12-30T14:30:00Z'))
  assert.equal(ctx.latest.open, seconds('2023-09-29T13:30:00Z'))
  const early = session({ date: '2023-11-24', open: '09:30', close: '13:00' })
  const raw = ['14:29', '14:30', '17:59', '18:00'].map(time => ({...sample, t: '2023-11-24T' + time + ':00Z'}))
  assert.deepEqual(normalize(raw, [early], 60, early.close).map(b => b.phase),
    ['pre', 'regular', 'regular', 'post'])
  assert.equal(normalize([sample], ctx.days, 0, ctx.now)[0].time, ctx.latest.close)
})

test('Nur GET, IEX, Splitbereinigung und Pagination auch bei symbolübergreifenden Seiten', async () => {
  const urls: URL[] = []
  const api = new AlpacaClient(keys, 'paper', async (input, init) => {
    assert.equal(init?.method, 'GET')
    const url = new URL(String(input))
    urls.push(url)
    assert.equal(url.origin, 'https://data.alpaca.markets')
    assert.equal(url.searchParams.get('feed'), 'iex')
    assert.equal(url.searchParams.get('adjustment'), 'split')
    assert.ok(!url.href.includes(keys.secret))
    return Response.json(urls.length === 1 ? { bars: {}, next_page_token: 'a/b+c=' } : { bars: { AAPL: [sample] } })
  })
  const bars = await api.bars(['NVDA', 'AAPL'], '1Day', 0, 1)
  assert.equal(urls[1].searchParams.get('page_token'), 'a/b+c=')
  assert.deepEqual(bars.get('AAPL'), [sample])
})

test('TSMC, TSM und der Firmenname finden dieselbe NYSE-Aktie außerhalb der Standardwatchlist', async t => {
  const cache = new Cache(':memory:')
  t.after(() => cache.close())
  const api = new AlpacaClient(keys, 'paper', async () => Response.json([
    { symbol: 'TSME', name: 'Thrivent Small-Mid Cap Equity ETF', class: 'us_equity', status: 'active', exchange: 'ARCA' },
    { symbol: 'TSM', name: 'Taiwan Semiconductor Manufacturing Company Ltd.', class: 'us_equity', status: 'active', exchange: 'NYSE' },
  ]))
  const market = new AlpacaMarket(api, cache)
  assert.equal(market.known('TSM'), false)
  for (const term of ['  tSmC ', 'TSM', 'Taiwan Semiconductor']) {
    const { results } = await market.search(term)
    assert.deepEqual(results[0], { symbol: 'TSM', name: 'TSMC', exchange: 'NYSE' })
    assert.equal(results.filter(a => a.symbol === 'TSM').length, 1)
  }
  assert.equal(market.known('TSM'), true)
  assert.equal(market.known('TSMC'), false)
})

test('Watchlist, Suche, Cache und Ausfall ohne Preis- oder Schlüsselersatz', async t => {
  const cache = new Cache(':memory:')
  t.after(() => cache.close())
  let pages = 0
  const api = new AlpacaClient(keys, 'paper', async input => {
    const url = new URL(String(input))
    switch (url.pathname) {
      case '/v2/assets': return Response.json([
        { symbol: 'IBM', name: 'International Business Machines', class: 'us_equity', status: 'active', exchange: 'NYSE' },
        { symbol: 'OTHER', class: 'us_equity', status: 'active', exchange: 'OTC' },
      ])
      case '/v2/clock': return Response.json(clock)
      case '/v2/calendar': return Response.json(calendar)
      case '/v2/stocks/trades/latest': return Response.json({ trades: {} })
      case '/v2/stocks/bars':
        pages++
        return Response.json({ bars: { AAPL: url.searchParams.get('timeframe') === '1Day' ? [sample] : [] } })
      default: throw Error('Unexpected request')
    }
  })
  const market = new AlpacaMarket(api, cache)
  assert.equal((await market.search('business')).results[0].symbol, 'IBM')
  assert.ok(market.known('IBM') && !market.known('OTHER'))
  const first = await market.history('AAPL', '1J')
  assert.equal(first.bars[0].price, sample.c)
  await market.history('AAPL', '1J')
  assert.equal(pages, 1)
  const data = await market.dashboard(['AAPL'], 'AAPL')
  assert.equal(data.quotes[0].price, sample.c)
  assert.equal(data.isOpen, false)
  const offline = new AlpacaMarket(new AlpacaClient(keys, 'paper', async () => {
    throw Error(keys.secret)
  }), cache)
  const fallback = await offline.history('AAPL', '1J')
  assert.deepEqual(fallback.bars, first.bars)
  assert.match(fallback.warning!, /Gespeicherter Chart/)
  const cached = await offline.dashboard(['AAPL'], 'AAPL')
  assert.equal(cached.quotes[0].cached, true)
  assert.equal(cached.quotes[0].price, sample.c)
  assert.equal(cached.isOpen, null)
  assert.ok(!JSON.stringify([cached, fallback]).includes(keys.secret))
  assert.equal((await offline.search('ibm')).results[0].symbol, 'IBM')
})

test('429 bremst auch nachfolgende REST-Anfragen und Fehlertexte sind bereinigt', async () => {
  let calls = 0
  const client = new AlpacaClient(keys, 'paper', async () => {
    calls++
    return new Response(keys.secret, { status: 429 })
  })
  await assert.rejects(client.get('clock'), /Anfragelimit/)
  await assert.rejects(client.get('calendar'), /Anfragelimit/)
  assert.equal(calls, 1)
  assert.ok(!message(Error(keys.secret)).includes(keys.secret))
})

test('1T überspringt geschlossene Tage und Sitzungen ohne IEX-Umsatz', async t => {
  const cache = new Cache(':memory:')
  t.after(() => cache.close())
  const api = new AlpacaClient(keys, 'paper', async input => {
    const url = new URL(String(input))
    switch (url.pathname) {
      case '/v2/clock': return Response.json({ ...clock, timestamp: '2023-10-02T18:00:00-04:00' })
      case '/v2/calendar': return Response.json([...calendar, { date: '2023-10-02', open: '09:30', close: '16:00' }])
      default: {
        const daily = url.searchParams.get('timeframe') === '1Day'
        const prior = url.searchParams.get('start')?.startsWith('2023-09-29')
        return Response.json({ bars: { AAPL: daily ? [sample] :
          prior ? [{ ...sample, t: '2023-09-29T19:59:00Z' }] : [] } })
      }
    }
  })
  const history = await new AlpacaMarket(api, cache).history('AAPL', '1T')
  assert.equal(history.session?.date, '2023-09-29')
  assert.equal(history.bars.length, 1)
  assert.match(history.warning!, /letzte verfügbare Handelstag/)
})
