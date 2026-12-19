import { phaseAt } from '../../shared/market.ts'
import type { AlpacaClient, RawBar } from './alpaca.ts'
import { seconds, sipDelay, type StockSession } from './calendar.ts'

export interface IntradayBar extends RawBar {
  feed: 'iex' | 'sip'
}

// Keep IEX during the regular session. Outside it, prefer consolidated, completed
// SIP bars and fill the most recent minutes with real IEX prints when available.
export async function intraday(api: AlpacaClient, symbols: string[], days: StockSession[],
  interval: number, now: number) {
  const start = days[0].preOpen
  const end = Math.min(days.at(-1)!.postClose - 1, now)
  const delayedEnd = Math.min(end, Math.floor((now - sipDelay) / interval) * interval - 1)
  const timeframe = interval / 60 + 'Min'
  let warning: string | undefined
  const empty = new Map<string, RawBar[]>()
  const [iex, sip] = await Promise.all([
    api.bars(symbols, timeframe, start, end),
    delayedEnd < start ? empty : api.bars(symbols, timeframe, start, delayedEnd, 'sip').catch(() => {
      warning = 'SIP-Daten fehlen. Vor- und Nachbörse sind nur über IEX verfügbar.'
      return empty
    }),
  ])
  const calendar = new Map(days.map(day => [day.date, day]))
  const result = new Map<string, IntradayBar[]>()
  for (const symbol of symbols) {
    const merged = new Map<number, IntradayBar>()
    for (const feed of ['iex', 'sip'] as const) {
      const source = feed === 'iex' ? iex : sip
      for (const bar of source.get(symbol) ?? []) {
        const time = seconds(bar.t)
        const day = calendar.get(bar.t.slice(0, 10))
        if (!day || time > end) continue
        const phase = phaseAt(day, time)
        if (phase === 'closed' || (feed === 'sip' && (phase === 'regular' || time > delayedEnd))) continue
        merged.set(time, { ...bar, feed })
      }
    }
    result.set(symbol, [...merged.values()].sort((a, b) => a.t.localeCompare(b.t)))
  }
  return { result, warning }
}
