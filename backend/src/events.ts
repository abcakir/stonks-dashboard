import type { Response } from 'express'
import { bitcoin, type Tick } from '../../shared/market.ts'
import type { Credentials } from './alpaca.ts'
import type { AlpacaMarket } from './market.ts'
import type { Watchlist } from './watchlist.ts'
import { AlpacaStream } from './stream.ts'

// All browser tabs share one upstream connection per feed.
export class Events {
  private clients = new Map<Response, string>()
  private changes = new Map<string, Tick>()
  private stream: AlpacaStream
  private crypto: AlpacaStream
  private watchlist: Watchlist
  private timer: NodeJS.Timeout
  private iexFallback: NodeJS.Timeout
  private stocks: string[] = []
  private heartbeat: NodeJS.Timeout
  private idle?: NodeJS.Timeout

  constructor(keys: Credentials, market: AlpacaMarket, watchlist: Watchlist,
    connect?: (url: string) => WebSocket) {
    this.watchlist = watchlist
    const receive = (tick: Tick) => {
      if (market.accept(tick)) this.changes.set(tick.symbol, tick)
    }
    this.stream = new AlpacaStream(keys, receive, () => this.broadcast('status', this.stream.status()), connect)
    this.crypto = new AlpacaStream(keys, receive, () => this.broadcast('crypto', this.crypto.status()), connect, 'crypto')
    let checking = false
    this.iexFallback = setInterval(async () => {
      if (checking || !this.clients.size || !this.stocks.length) return
      checking = true
      try {
        await market.checkIex(this.stocks, this.stream.status().state === 'live', tick => {
          if (this.clients.size && this.stocks.includes(tick.symbol)) receive(tick)
        })
      } catch {
        // A failed supplementary lookup leaves the stream and stored prices intact.
      } finally { checking = false }
    }, 5000)
    this.timer = setInterval(() => {
      if (!this.changes.size) return
      this.broadcast('prices', [...this.changes.values()])
      this.changes.clear()
      market.flush()
    }, 500)
    this.heartbeat = setInterval(() => {
      for (const res of this.clients.keys()) res.write(': keep-alive\n\n')
    }, 15_000)
  }

  private broadcast(event: string, payload: unknown) {
    const data = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`
    for (const res of this.clients.keys()) {
      if (!res.write(data)) res.end()
    }
  }

  attach(res: Response, symbol: string) {
    res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store, no-transform',
      'X-Accel-Buffering': 'no' })
    res.flushHeaders()
    this.clients.set(res, symbol)
    this.sync()
    res.write(`event: status\ndata: ${JSON.stringify(this.stream.status())}\n\n`)
    res.write(`event: crypto\ndata: ${JSON.stringify(this.crypto.status())}\n\n`)
    res.once('close', () => {
      if (this.clients.delete(res)) this.sync()
    })
  }

  sync() {
    clearTimeout(this.idle)
    if (!this.clients.size) {
      // Short grace period while the browser switches its selected symbol.
      this.idle = setTimeout(() => this.stopStreams(), 5000)
      return
    }
    const symbols = [...Array.from(this.clients.values()).reverse(), ...this.watchlist.list()]
    this.stocks = [...new Set(symbols.filter(symbol => symbol !== bitcoin))].slice(0, 30)
    this.stream.setSymbols(this.stocks)
    this.crypto.setSymbols(symbols.includes(bitcoin) ? [bitcoin] : [])
  }

  private stopStreams() {
    this.stream.stop()
    this.crypto.stop()
  }

  close() {
    clearTimeout(this.idle)
    clearInterval(this.timer)
    clearInterval(this.iexFallback)
    clearInterval(this.heartbeat)
    this.stopStreams()
    for (const res of this.clients.keys()) res.end()
    this.clients.clear()
  }
}
