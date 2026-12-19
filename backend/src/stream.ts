import type { StreamStatus, Tick } from '../../shared/market.ts'
import type { Credentials } from './alpaca.ts'

interface Message {
  T: string
  msg?: string
  code?: number
  trades?: string[]
  S?: string
  p?: number
  t?: string
}

const endpoints = {
  iex: 'wss://stream.data.alpaca.markets/v2/iex',
  crypto: 'wss://stream.data.alpaca.markets/v1beta3/crypto/us',
}
const limit = 30

export class AlpacaStream {
  private endpoint: string
  private socket?: WebSocket
  private retry?: NodeJS.Timeout
  private timeout?: NodeJS.Timeout
  private failures = 0
  private wanted: string[] = []
  private active: string[] = []
  private pending = false
  private authenticated = false
  private state: StreamStatus['state'] = 'offline'
  private config: Credentials
  private tick: (tick: Tick) => void
  private changed: () => void
  private connect: (url: string) => WebSocket

  constructor(config: Credentials, tick: (tick: Tick) => void, changed: () => void,
    connect = (url: string) => new WebSocket(url), feed: keyof typeof endpoints = 'iex') {
    this.endpoint = endpoints[feed]
    this.config = config
    this.tick = tick
    this.changed = changed
    this.connect = connect
  }

  status(): StreamStatus {
    return { state: this.state, symbols: this.active }
  }

  setSymbols(symbols: string[]) {
    this.wanted = [...new Set(symbols)].slice(0, limit)
    if (!this.wanted.length) return this.stop()
    if (!this.config.key || !this.config.secret || this.state === 'auth') return
    if (!this.socket && !this.retry) this.open()
    else this.sync()
  }

  private open() {
    this.state = 'connecting'
    this.changed()
    const socket = this.socket = this.connect(this.endpoint)
    socket.binaryType = 'arraybuffer'
    this.timeout = setTimeout(() => socket.close(), 12_000)
    socket.onopen = () => {
      if (this.socket !== socket) return
      socket.send(JSON.stringify({ action: 'auth', key: this.config.key, secret: this.config.secret }))
    }
    socket.onmessage = event => {
      if (this.socket !== socket) return
      try {
        const text = typeof event.data === 'string' ? event.data : new TextDecoder().decode(event.data)
        for (const msg of JSON.parse(text) as Message[]) this.receive(msg)
      } catch {
        socket.close()
      }
    }
    socket.onerror = () => socket.close()
    socket.onclose = () => {
      if (this.socket !== socket) return
      this.clear()
      if (this.state !== 'auth' && this.wanted.length) {
        this.state = 'retry'
        const delay = Math.min(60_000, 1000 * 2 ** this.failures++) + Math.random() * 500
        this.retry = setTimeout(() => { this.retry = undefined; this.open() }, delay)
      }
      this.changed()
    }
  }

  private receive(msg: Message) {
    if (msg.T === 'success' && msg.msg === 'authenticated') {
      clearTimeout(this.timeout)
      this.authenticated = true
      this.sync()
    } else if (msg.T === 'subscription') {
      clearTimeout(this.timeout)
      this.active = msg.trades ?? []
      this.pending = false
      this.failures = 0
      this.state = 'live'
      this.changed()
      this.sync()
    } else if (msg.T === 'error') {
      if (msg.code === 402 || msg.code === 409) this.state = 'auth'
      this.socket?.close()
    } else if (msg.T === 't' && msg.S && this.active.includes(msg.S) && msg.p && msg.p > 0 && msg.t) {
      const time = Date.parse(msg.t) / 1000
      if (Number.isFinite(time)) this.tick({ symbol: msg.S, price: msg.p, time })
    }
  }

  // Wait for Alpaca to confirm removals before adding symbols at the subscription limit.
  private sync() {
    if (!this.authenticated || !this.socket || this.pending) return
    const remove = this.active.filter(s => !this.wanted.includes(s))
    const add = this.wanted.filter(s => !this.active.includes(s))
    if (!remove.length && !add.length) return
    this.pending = true
    this.socket.send(JSON.stringify({
      action: remove.length ? 'unsubscribe' : 'subscribe', trades: remove.length ? remove : add,
    }))
    this.timeout = setTimeout(() => this.socket?.close(), 12_000)
  }

  private clear() {
    clearTimeout(this.timeout)
    clearTimeout(this.retry)
    this.retry = undefined
    this.socket = undefined
    this.active = []
    this.pending = false
    this.authenticated = false
  }

  stop() {
    const socket = this.socket
    this.clear()
    this.wanted = []
    this.state = 'offline'
    socket?.close()
  }
}
