export const periods = ['1T', '1W', '1M', '3M', '6M', 'YTD', '1J', '5J', 'MAX'] as const
export type Period = typeof periods[number]
export const bitcoin = 'BTC/USD'

export interface Instrument {
  symbol: string
  name: string
  exchange: string
}

export interface Quote extends Instrument {
  price?: number
  feed?: 'iex' | 'sip'
  /** SIP is still catching up with the current trading window. */
  delayed?: boolean
  regularClose?: number
  previousClose?: number
  open?: number
  high?: number
  low?: number
  volume?: number
  sparkline: number[]
  updatedAt?: number
  cached?: boolean
}

export interface Tick {
  symbol: string
  price: number
  time: number
}

export interface Bar {
  /** UTC seconds, start of the intraday bar or end of the daily session. */
  time: number
  price: number
  volume: number
  updatedAt?: number
  feed?: 'iex' | 'sip'
  phase?: TradingPhase
}

export interface Session {
  date: string
  preOpen?: number
  open: number
  close: number
  postClose?: number
}

export type TradingPhase = 'pre' | 'regular' | 'post' | 'closed'

export function phaseAt(day: Session, time: number): TradingPhase {
  if (time < (day.preOpen ?? day.open) || time >= (day.postClose ?? day.close)) return 'closed'
  if (time < day.open) return 'pre'
  return time >= day.close ? 'post' : 'regular'
}

export interface EuroRate {
  date: string
  usdPerEuro: number
  cached?: boolean
}

export interface HistoryData {
  bars: Bar[]
  session?: Session
  /** Seconds per intraday bar, zero for daily bars. */
  interval: number
  warning?: string
}

export interface DashboardData {
  configured: boolean
  quotes: Quote[]
  watchlist: string[]
  isOpen: boolean | null
  phase?: TradingPhase
  euro?: EuroRate
  session?: Session
  warning?: string
}

export interface StreamStatus {
  state: 'offline' | 'connecting' | 'live' | 'auth' | 'retry'
  symbols: string[]
}

export function withTick(quote: Quote, tick: Tick): Quote {
  if (tick.symbol !== quote.symbol || (quote.updatedAt ?? 0) > tick.time) return quote
  return {
    ...quote, price: tick.price, updatedAt: tick.time, cached: false, delayed: false,
    feed: tick.symbol === bitcoin ? undefined : 'iex',
    high: quote.high === undefined ? undefined : Math.max(quote.high, tick.price),
    low: quote.low === undefined ? undefined : Math.min(quote.low, tick.price),
    sparkline: [...quote.sparkline.slice(0, -1), tick.price],
  }
}
