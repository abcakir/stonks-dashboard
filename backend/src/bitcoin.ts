import { bitcoin, type HistoryData, type Period, type Quote, type Session } from '../../shared/market.ts'
import { MarketError, type AlpacaClient, type RawBar } from './alpaca.ts'
import { seconds } from './calendar.ts'

const day = 86_400
const months = { '1M': 1, '3M': 3, '6M': 6, '1J': 12, '5J': 60 }
const intervals = { '1T': 60, '1W': 300, '1M': 900, '3M': 1800 }

export function bitcoinDay(now = Math.floor(Date.now() / 1000)): Session {
  const open = Math.floor(now / day) * day
  return { date: new Date(open * 1000).toISOString().slice(0, 10), open, close: open + day }
}

// Crypto trades continuously. UTC midnight is the boundary used by Alpaca daily bars.
export function bitcoinRange(period: Period, now: number) {
  const interval = period in intervals ? intervals[period as keyof typeof intervals] : 0
  const timeframe = interval ? interval / 60 + 'Min' : '1Day'
  const date = new Date(bitcoinDay(now).open * 1000)
  let start: number
  if (period === '1T' || period === '1W') {
    start = now - (period === '1T' ? 1 : 7) * day
  } else if (period === 'YTD') {
    start = Date.UTC(date.getUTCFullYear(), 0, 0) / 1000
  } else if (period === 'MAX') {
    start = seconds('2016-01-01')
  } else {
    const target = date.getUTCMonth() - months[period]
    const last = new Date(Date.UTC(date.getUTCFullYear(), target + 1, 0)).getUTCDate()
    start = date.setUTCMonth(target, Math.min(last, date.getUTCDate())) / 1000
  }
  return { start, interval, timeframe }
}

export async function bitcoinHistory(api: AlpacaClient, period: Period): Promise<HistoryData> {
  const now = Math.floor(Date.now() / 1000)
  const { start, interval, timeframe } = bitcoinRange(period, now)
  const raw = await api.bars([bitcoin], timeframe, start, now)
  const bars = raw.get(bitcoin)!.map(b => ({ time: seconds(b.t), price: b.c, volume: b.v }))
  if (!bars.length) throw new MarketError('Keine Bitcoin-Kurse für diesen Zeitraum verfügbar.')
  return { session: bitcoinDay(now), interval, bars }
}

interface CryptoSnapshot {
  dailyBar?: RawBar
  prevDailyBar?: RawBar
  latestTrade?: { t: string; p: number }
  minuteBar?: RawBar
}

export async function bitcoinQuote(api: AlpacaClient): Promise<Quote> {
  const now = Math.floor(Date.now() / 1000)
  const [response, bars] = await Promise.all([
    api.get<{ snapshots: Record<string, CryptoSnapshot> }>('crypto/snapshots', { symbols: bitcoin }),
    api.bars([bitcoin], '30Min', now - day, now),
  ])
  const snapshot = response.snapshots?.[bitcoin]
  const trade = snapshot?.latestTrade
  const daily = snapshot?.dailyBar
  const price = trade?.p ?? snapshot?.minuteBar?.c
  const timestamp = trade?.t ?? snapshot?.minuteBar?.t
  if (!price || !timestamp) throw new MarketError('Kein aktueller Bitcoin-Kurs verfügbar.')
  const sparkline = bars.get(bitcoin)!.map(b => b.c)
  if (sparkline.length) sparkline[sparkline.length - 1] = price
  return {
    symbol: bitcoin, name: 'Bitcoin', exchange: 'Alpaca Crypto', price,
    updatedAt: Date.parse(timestamp) / 1000, previousClose: snapshot.prevDailyBar?.c,
    open: daily?.o, high: daily?.h, low: daily?.l, volume: daily?.v, sparkline,
  }
}
