import { phaseAt, type Bar, type Period, type Session, type TradingPhase } from '../../shared/market.ts'
import { MarketError, type RawBar } from './alpaca.ts'

export interface CalendarRow { date: string; open: string; close: string; session_close?: string }
export interface Clock { timestamp: string; is_open: boolean; next_open: string; next_close: string }

export interface StockSession extends Session {
  preOpen: number
  postClose: number
}
export const sipDelay = 15 * 60 + 5

export interface TradingContext {
  days: StockSession[]
  latest: StockSession
  now: number
  isOpen: boolean
  phase: TradingPhase
  updating: boolean
}

export const seconds = (value: string) => Math.floor(Date.parse(value) / 1000)
const easternHour = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', hourCycle: 'h23', hour: '2-digit',
})
const berlinHour = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Europe/Berlin', hourCycle: 'h23', hour: '2-digit',
})

// Noon UTC is after any US daylight-saving transition and before the regular session.
export function session(row: CalendarRow): StockSession {
  const midnight = seconds(row.date + 'T00:00:00Z')
  const noon = (midnight + 12 * 3600) * 1000
  const offset = 12 - Number(easternHour.format(noon))
  const berlin = midnight + (12 - Number(berlinHour.format(noon))) * 3600
  function instant(time: string) {
    const [hour, minute] = time.replace(/^(\d\d)(\d\d)$/, '$1:$2').split(':').map(Number)
    return midnight + (hour + offset) * 3600 + minute * 60
  }
  return { date: row.date, open: instant(row.open), close: instant(row.close),
    preOpen: berlin + 7 * 3600 + 30 * 60,
    postClose: Math.min(berlin + 23 * 3600, instant(row.session_close ?? '20:00')) }
}

export function context(days: StockSession[], clock: Clock): TradingContext {
  const now = seconds(clock.timestamp)
  const started = days.filter(d => d.preOpen <= now)
  const latest = started.at(-1)
  if (!latest || typeof clock.is_open !== 'boolean' || (clock.is_open && now > latest.close)) {
    throw new MarketError('Der US-Handelskalender ist nicht verfügbar.')
  }
  const phase = phaseAt(latest, now)
  return { days: started, latest, now, isOpen: clock.is_open,
    phase: !clock.is_open && phase === 'regular' ? 'closed' : phase,
    updating: now < latest.postClose + sipDelay }
}

const intervals = { '1T': 1, '1W': 5, '1M': 15, '3M': 30 }
const months = { '1M': 1, '3M': 3, '6M': 6, '1J': 12, '5J': 60 }

export function rangeFor({ days, latest }: TradingContext, period: Period) {
  const interval = period in intervals ? intervals[period as keyof typeof intervals] * 60 : 0
  let first = 0
  if (period === '1T' || period === '1W') {
    first = days.length - (period === '1T' ? 1 : 5)
  } else if (period === 'YTD') {
    first = days.findLastIndex(d => d.date.slice(0, 4) < latest.date.slice(0, 4))
  } else if (period !== 'MAX') {
    const start = new Date(latest.date)
    const day = start.getUTCDate()
    start.setUTCMonth(start.getUTCMonth() - months[period], 1)
    const last = new Date(start)
    last.setUTCMonth(last.getUTCMonth() + 1, 0)
    start.setUTCDate(Math.min(day, last.getUTCDate()))
    const boundary = start.toISOString().slice(0, 10)
    first = days.findIndex(d => d.date >= boundary)
  }
  const sessions = days.slice(Math.max(first, 0))
  return {
    interval, sessions, timeframe: interval ? (interval / 60) + 'Min' : '1Day',
    start: interval ? sessions[0].preOpen : seconds(sessions[0].date),
  }
}

export function normalize(raw: (RawBar & { feed?: 'iex' | 'sip' })[], sessions: Session[], interval: number, now: number): Bar[] {
  const calendar = new Map(sessions.map(day => [day.date, day]))
  const bars = new Map<number, Bar>()
  for (const bar of raw) {
    const time = seconds(bar.t)
    const day = calendar.get(bar.t.slice(0, 10))
    if (!day || time > now) continue
    if (interval && phaseAt(day, time) === 'closed') continue
    if (!interval && day.open > now) continue
    const timestamp = interval ? time : Math.min(day.close, now)
    bars.set(timestamp, { time: timestamp, price: bar.c, volume: bar.v,
      feed: bar.feed ?? 'iex', phase: interval ? phaseAt(day, time) : 'regular' })
  }
  return [...bars.values()].sort((a, b) => a.time - b.time)
}
