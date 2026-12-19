import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { bitcoin, type Tick } from '../../shared/market.ts'
import { AlpacaClient } from '../src/alpaca.ts'
import { createApp } from '../src/app.ts'
import { Cache } from '../src/cache.ts'
import { Events } from '../src/events.ts'
import { AlpacaMarket } from '../src/market.ts'
import { Watchlist } from '../src/watchlist.ts'
import { AlpacaStream } from '../src/stream.ts'

class Socket {
  onopen?: () => void
  onmessage?: (event: { data: string }) => void
  onclose?: () => void
  sent: { action: string; trades: string[] }[] = []
  send(text: string) { this.sent.push(JSON.parse(text)) }
  message(data: object) { this.onmessage?.({ data: JSON.stringify([data]) }) }
  close() { this.onclose?.() }
  auth() {
    this.onopen?.()
    this.message({ T: 'success', msg: 'authenticated' })
  }
}

test('Ein Stream, 30 Titel, Abmelden vor Anmelden, Ticks und erneutes Abonnieren nach Reconnect', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const sockets: Socket[] = []
  const ticks: Tick[] = []
  const stream = new AlpacaStream({ key: 'test', secret: 'test' }, tick => ticks.push(tick), () => {}, url => {
    assert.equal(url, 'wss://stream.data.alpaca.markets/v2/iex')
    const socket = new Socket()
    sockets.push(socket)
    return socket as unknown as WebSocket
  })
  const symbols = Array.from({ length: 31 }, (_, i) => 'S' + i)
  stream.setSymbols(symbols)
  const socket = sockets[0]
  socket.auth()
  assert.equal(socket.sent[0].action, 'auth')
  assert.equal(socket.sent[1].trades.length, 30)
  socket.message({ T: 'subscription', trades: symbols.slice(0, 30) })
  stream.setSymbols(symbols.slice(1))
  assert.deepEqual(socket.sent[2], { action: 'unsubscribe', trades: ['S0'] })
  assert.equal(socket.sent.length, 3)
  socket.message({ T: 'subscription', trades: symbols.slice(1, 30) })
  assert.deepEqual(socket.sent[3], { action: 'subscribe', trades: ['S30'] })
  socket.message({ T: 'subscription', trades: symbols.slice(1) })
  socket.message({ T: 't', S: 'S1', p: 171.29, t: '2023-09-29T19:59:00Z' })
  assert.equal(ticks.length, 1)
  assert.equal(sockets.length, 1)
  socket.close()
  assert.equal(stream.status().state, 'retry')
  t.mock.timers.tick(2000)
  sockets[1].auth()
  assert.deepEqual(sockets[1].sent[1].trades, symbols.slice(1))
  stream.stop()
  t.mock.timers.tick(60_000)
  assert.equal(sockets.length, 2)
})

test('IEX und Bitcoin haben getrennte Abos und teilen sich einen SSE-Kanal und SQLite', async t => {
  const keys = { key: 'test-only', secret: 'private-test-value' }
  const cache = new Cache(':memory:')
  const watchlist = new Watchlist(':memory:', ['AAPL', bitcoin])
  const api = new AlpacaClient(keys, 'paper', async input => {
    switch (new URL(String(input)).pathname) {
      case '/v2/clock': return Response.json({
        is_open: true, timestamp: '2023-09-29T15:59:00-04:00', next_close: '2023-09-29T16:00:00-04:00',
      })
      case '/v2/calendar': return Response.json([{ date: '2023-09-29', open: '09:30', close: '16:00' }])
      default: return Response.json({})
    }
  })
  const market = new AlpacaMarket(api, cache)
  const socket = new Socket()
  const crypto = new Socket()
  const events = new Events(keys, market, watchlist, url => {
    if (url === 'wss://stream.data.alpaca.markets/v2/iex') return socket as unknown as WebSocket
    assert.equal(url, 'wss://stream.data.alpaca.markets/v1beta3/crypto/us')
    return crypto as unknown as WebSocket
  })
  const server = createApp(market, watchlist, events).listen(0, '127.0.0.1')
  const controller = new AbortController()
  t.after(() => {
    controller.abort()
    events.close()
    server.close()
    cache.close()
    watchlist.close()
  })
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const data = await market.dashboard(['AAPL'], 'AAPL')
  assert.equal(data.isOpen, true)
  const response = await fetch(`http://127.0.0.1:${address.port}/api/events/AAPL`,
    { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(4000)]) })
  assert.match(response.headers.get('content-type')!, /text\/event-stream/)
  socket.auth()
  crypto.auth()
  assert.deepEqual(socket.sent[1].trades, ['AAPL'])
  assert.deepEqual(crypto.sent[1].trades, [bitcoin])
  crypto.message({ T: 'subscription', trades: [bitcoin] })
  crypto.message({ T: 't', S: bitcoin, p: 100, t: new Date().toISOString() })
  socket.message({ T: 'subscription', trades: ['AAPL'] })
  socket.message({ T: 't', S: 'AAPL', p: 171.29, t: '2023-09-29T19:59:59.001Z' })
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader()
  let contents = ''
  while (!contents.includes('event: prices')) {
    const chunk = await reader.read()
    assert.ok(!chunk.done)
    contents += chunk.value
  }
  assert.ok(!contents.includes(keys.secret))
  assert.match(contents, /"price":171.29/)
  assert.ok(contents.includes(bitcoin))
  assert.equal(cache.get<{ price: number }>('quote:' + bitcoin)?.value.price, 100)
  assert.equal(cache.get<{ price: number }>('quote:AAPL')?.value.price, 171.29)
  assert.equal(market.accept({ symbol: 'AAPL', price: 171.29, time: Date.parse('2023-09-29T20:01:00Z') / 1000 }), true)
  assert.equal(market.accept({ symbol: 'AAPL', price: 171.29, time: Date.parse('2023-09-29T21:00:00Z') / 1000 }), false)
})
