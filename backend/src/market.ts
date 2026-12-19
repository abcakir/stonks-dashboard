import { bitcoin, phaseAt, withTick, type DashboardData, type HistoryData, type Instrument, type Period,
  type Quote, type Tick } from '../../shared/market.ts'
import { AlpacaClient, MarketError, message, missingKeys } from './alpaca.ts'
import { Cache } from './cache.ts'
import { context, normalize, rangeFor, seconds, session, sipDelay, type CalendarRow, type Clock,
  type TradingContext } from './calendar.ts'
import { intraday } from './intraday.ts'
import { displayAsset, initialAsset, initialSymbols, validSymbol } from './stocks.ts'
import { bitcoinDay, bitcoinHistory, bitcoinQuote } from './bitcoin.ts'
import { Rankings } from './rankings.ts'
import type { Ranking, Region } from '../../shared/rankings.ts'

interface Asset extends Instrument { status: string; class: string }
type Trades = Record<string, { p: number; t: string }>
const day = 86_400_000

export interface MarketDataSource {
  readonly configured: boolean
  known(symbol: string): boolean
  search(query: string): Promise<{ results: Instrument[]; warning?: string }>
  dashboard(watchlist: string[], selected: string): Promise<DashboardData>
  history(symbol: string, period: Period): Promise<HistoryData>
  ranking(region: Region): Promise<Ranking>
}

export class AlpacaMarket implements MarketDataSource {
  private cache: Cache
  private api: AlpacaClient
  private rankings: Rankings
  private catalog = new Map<string, Instrument>()
  private catalogTime = 0
  private calendar?: { date: string; days: TradingContext['days'] }
  private trading?: TradingContext
  private nextClock = 0
  private pending = new Map<string, Promise<unknown>>()
  private updates = new Map<string, Quote>()
  private recent = new Map<string, number>()
  private lastIexCheck = 0

  constructor(api: AlpacaClient, cache: Cache, rankings = new Rankings(cache)) {
    this.api = api
    this.rankings = rankings
    this.cache = cache
    const saved = cache.get<Instrument[]>('assets')
    if (saved) {
      this.catalog = new Map(saved.value.map(a => [a.symbol, a]))
      this.catalogTime = saved.saved
    }
  }

  get configured() { return this.api.configured }

  known(symbol: string) {
    return initialSymbols.includes(symbol) || (validSymbol(symbol) && this.catalog.has(symbol))
  }

  private once<T>(id: string, load: () => Promise<T>): Promise<T> {
    const running = this.pending.get(id)
    if (running) return running as Promise<T>
    const task = load().finally(() => this.pending.delete(id))
    this.pending.set(id, task)
    return task
  }

  private async ensureCatalog() {
    let warning: string | undefined
    try {
      if (!this.configured) throw new MarketError(missingKeys)
      if (Date.now() - this.catalogTime >= day) {
        await this.once('assets', async () => {
          const raw = await this.api.get<Asset[]>('assets', { status: 'active', asset_class: 'us_equity' })
          const assets = raw.filter(a => a.class === 'us_equity' && a.status === 'active' &&
            a.exchange !== 'OTC' && validSymbol(a.symbol))
            .map(({ symbol, name, exchange }) => ({ symbol, name: name || symbol, exchange }))
          if (!assets.length) throw new MarketError('Alpaca liefert keine US-Aktien.')
          this.cache.put('assets', assets)
          this.catalog = new Map(assets.map(a => [a.symbol, a]))
          this.catalogTime = Date.now()
        })
      }
    } catch (error) { warning = message(error) }
    return warning
  }

  async ranking(region: Region) {
    return this.once('ranking:' + region, async () => {
      const [ranking, ctx] = await Promise.all([
        this.rankings.companies(region), this.schedule().catch(() => undefined), this.ensureCatalog(),
      ])
      ranking.companies = ranking.companies.map(company => {
        const exchange = this.catalog.get(company.symbol)?.exchange ?? initialAsset(company.symbol).exchange
        return { ...company, exchange: exchange || undefined }
      })
      return this.rankings.withPrices(ranking, this.api, ctx)
    })
  }

  async search(query: string) {
    const warning = await this.ensureCatalog()
    const assets = [...initialSymbols.map(initialAsset),
      ...Array.from(this.catalog.values()).filter(a => !initialSymbols.includes(a.symbol)).map(displayAsset)]
    const term = query.toUpperCase().trim()
    const rank = (a: Instrument) => a.symbol === term ? 0 : a.name.toUpperCase() === term ? 1
      : a.symbol.startsWith(term) ? 2 : 3
    const results = assets.filter(a => a.symbol.includes(term) || a.name.toUpperCase().includes(term) ||
      this.catalog.get(a.symbol)?.name.toUpperCase().includes(term))
      .sort((a, b) => rank(a) - rank(b)).slice(0, 40)
    return { results, warning }
  }

  private async schedule(): Promise<TradingContext> {
    if (!this.configured) throw new MarketError(missingKeys)
    if (this.trading && Date.now() < this.nextClock) return this.trading
    return this.once('clock', async () => {
      const clock = await this.api.get<Clock>('clock')
      const date = clock.timestamp.slice(0, 10)
      if (this.calendar?.date !== date) {
        let calendar = this.cache.get<{ date: string; days: TradingContext['days'] }>('calendar:extended')?.value
        if (calendar?.date !== date || !calendar.days.at(-1)?.preOpen) {
          const raw = await this.api.get<CalendarRow[]>('calendar', { start: '2016-01-01', end: date })
          const days = raw.map(session).filter(d => d.preOpen < d.open && d.close > d.open && d.postClose >= d.close)
            .sort((a, b) => a.open - b.open)
          if (!days.length) throw new MarketError('Kein US-Handelskalender verfügbar.')
          calendar = { date, days }
          this.cache.put('calendar:extended', calendar)
        }
        this.calendar = calendar
      }
      this.trading = context(this.calendar.days, clock)
      const boundary = Date.parse(clock.is_open ? clock.next_close : clock.next_open)
      this.nextClock = Date.now() + Math.min(20_000, boundary - Date.parse(clock.timestamp))
      return this.trading
    })
  }

  private quote(symbol: string): Quote {
    const saved = this.updates.get(symbol) ?? this.cache.get<Quote>('quote:' + symbol)?.value
    if (saved) return saved
    return { ...displayAsset(this.catalog.get(symbol) ?? initialAsset(symbol)), sparkline: [] }
  }

  accept(tick: Tick) {
    const today = tick.symbol === bitcoin ? bitcoinDay() : this.trading?.latest
    if (!today || phaseAt(today, tick.time) === 'closed') return false
    const old = this.quote(tick.symbol)
    if (old.updatedAt && old.updatedAt > tick.time) return false
    const current = old.updatedAt && old.updatedAt >= (today.preOpen ?? today.open)
      ? old : { symbol: old.symbol, name: old.name, exchange: old.exchange, previousClose: old.price, sparkline: [] }
    this.updates.set(tick.symbol, withTick(current, tick))
    return true
  }

  flush() {
    for (const [symbol, quote] of this.updates) this.cache.put('quote:' + symbol, quote)
    this.updates.clear()
  }

  private saveQuote(quote: Quote, sessionOpen: number) {
    const { symbol } = quote
    const old = this.quote(symbol)
    const merged = old.updatedAt && old.price && old.updatedAt > (quote.updatedAt ?? 0) && old.updatedAt >= sessionOpen
      ? { ...withTick(quote, { symbol, price: old.price, time: old.updatedAt }), feed: old.feed } : quote
    this.updates.delete(symbol)
    this.cache.put('quote:' + symbol, merged)
    this.recent.set(symbol, Date.now())
  }

  private async latestIex(symbols: string[]): Promise<Trades> {
    const list = symbols.join(',')
    return this.once('iex:' + list, async () => {
      const { trades } = await this.api.get<{ trades: Trades }>('stocks/trades/latest', { symbols: list })
      return trades ?? {}
    })
  }

  // Recover missed trades without waiting for a full dashboard refresh. One
  // batched read per five seconds at most, shared across all connected tabs.
  async checkIex(symbols: string[], connected: boolean, receive: (tick: Tick) => void) {
    const now = Date.now()
    const session = this.trading?.latest
    if (!this.configured || !session || phaseAt(session, now / 1000) === 'closed' ||
        now - this.lastIexCheck < 5000) return
    const due = symbols.filter(symbol => {
      if (symbol === bitcoin) return false
      const last = this.quote(symbol)
      return !connected || last.feed === 'sip' || (last.updatedAt ?? 0) * 1000 < now - 10_000
    }).slice(0, 30)
    if (!due.length) return
    this.lastIexCheck = now
    const trades = await this.latestIex(due)
    for (const symbol of due) {
      const trade = trades[symbol]
      if (!trade || !Number.isFinite(trade.p) || trade.p <= 0) continue
      const time = Date.parse(trade.t) / 1000
      if (time > (this.quote(symbol).updatedAt ?? 0) && phaseAt(session, time) !== 'closed') {
        receive({ symbol, price: trade.p, time })
      }
    }
  }

  private async refresh(symbols: string[], ctx: TradingContext) {
    const { latest, days, now } = ctx
    const start = seconds((days.at(-10) ?? days[0]).date)
    const [daily, minutesBySymbol, trades] = await Promise.all([
      this.api.bars(symbols, '1Day', start, Math.min(now, latest.close)),
      intraday(this.api, symbols, [latest], 60, now),
      // A failed supplementary trade lookup must not discard valid bars.
      this.latestIex(symbols).catch((): Trades => ({})),
    ])
    for (const symbol of symbols) {
      const bars = daily.get(symbol) ?? []
      const minutes = minutesBySymbol.result.get(symbol) ?? []
      const regular = minutes.filter(b => {
        const time = seconds(b.t)
        return time >= latest.open && time < latest.close
      })
      const last = minutes.at(-1)
      const trade = trades[symbol]
      const time = trade ? Date.parse(trade.t) / 1000 : 0
      const validTrade = trade && trade.p > 0 && time >= latest.preOpen && time < latest.postClose &&
        (!last || time >= seconds(last.t))
      const today = bars.find(b => b.t.startsWith(latest.date))
      const current = !!(last || validTrade || today)
      const closing = current ? today : bars.at(-1)
      const previous = bars.findLast(b => b.t.slice(0, 10) < latest.date)
      const price = validTrade ? trade.p : last?.c ?? closing?.c
      if (!price) continue
      const barDate = closing?.t.slice(0, 10)
      const asOf = days.findLast(d => d.date === barDate)?.close
      const updatedAt = validTrade ? time : last ? seconds(last.t) : Math.min(asOf ?? now, now)
      const quote: Quote = {
        ...(initialSymbols.includes(symbol) ? initialAsset(symbol) : displayAsset(this.catalog.get(symbol) ?? initialAsset(symbol))),
        price, updatedAt, previousClose: previous?.c, feed: validTrade ? 'iex' : last?.feed ?? 'iex',
        regularClose: now >= latest.close ? regular.at(-1)?.c ?? today?.c : undefined,
        open: regular[0]?.o ?? today?.o,
        high: minutes.length ? Math.max(price, ...minutes.map(b => b.h)) : today?.h,
        low: minutes.length ? Math.min(price, ...minutes.map(b => b.l)) : today?.l,
        volume: minutes.length ? minutes.reduce((sum, b) => sum + b.v, 0) : today?.v,
        sparkline: minutes.filter((_, i) => i % Math.ceil(minutes.length / 60) === 0).map(b => b.c),
      }
      if (quote.sparkline.length) quote.sparkline[quote.sparkline.length - 1] = price
      this.saveQuote(quote, latest.preOpen)
    }
    return minutesBySymbol.warning
  }

  async dashboard(watchlist: string[], selected: string): Promise<DashboardData> {
    const symbols = [...new Set([...watchlist, selected])]
    let ctx: TradingContext | undefined
    let warning: string | undefined
    let sipWarning: string | undefined
    let cryptoWarning: string | undefined
    const cryptoRefresh = async () => {
      if (!symbols.includes(bitcoin) || !this.configured) return
      const saved = this.recent.get(bitcoin) ?? 0
      const today = bitcoinDay()
      if (Date.now() - saved < 25_000 && saved >= today.open * 1000) return
      try {
        await this.once('quotes:' + bitcoin, async () => {
          this.saveQuote(await bitcoinQuote(this.api), today.open)
        })
      } catch (error) { cryptoWarning = 'Bitcoin · ' + message(error) }
    }
    const cryptoTask = cryptoRefresh()
    try {
      const current = await this.schedule()
      ctx = current
      const ttl = current.updating ? 25_000 : 300_000
      const boundary = current.updating ? current.latest.preOpen : current.latest.postClose + sipDelay
      const due = symbols.filter(s => {
        if (s === bitcoin) return false
        const saved = this.recent.get(s) ?? 0
        return Date.now() - saved >= ttl || saved < boundary * 1000
      })
      for (let i = 0; i < due.length; i += 30) {
        const batch = due.slice(i, i + 30)
        const notice = await this.once('quotes:' + batch.join(','), () => this.refresh(batch, current))
        sipWarning ??= notice
      }
    } catch (error) { warning = message(error) }
    await cryptoTask
    const quotes = symbols.map(symbol => {
      const quote = this.quote(symbol)
      const failed = symbol === bitcoin ? cryptoWarning : warning || (quote.feed === 'sip' && sipWarning)
      const open = symbol === bitcoin ? bitcoinDay().open : ctx?.latest.preOpen ?? 0
      const cached = !!quote.price && (!!failed || !this.recent.has(symbol) || (quote.updatedAt ?? 0) < open)
      // Keep the SIP source on completed sessions without suggesting an ongoing delay.
      const delayed = quote.feed === 'sip' && !cached && !!ctx?.updating
      return { ...quote, cached, delayed }
    })
    warning ??= sipWarning ?? cryptoWarning
    if (!warning && quotes.some(q => q.cached)) warning = ctx?.phase === 'pre'
      ? 'Bis zum ersten vorbörslichen Kurs wird der letzte verfügbare Kurs angezeigt.'
      : 'Für einzelne Werte liegt nur ein älterer Kurs vor.'
    if (warning && quotes.some(q => q.cached)) warning += ' Gespeicherte Kurse können veraltet sein.'
    return { quotes, watchlist, configured: this.configured, warning,
      isOpen: ctx?.isOpen ?? null, phase: ctx?.phase, session: ctx?.latest }
  }

  async history(symbol: string, period: Period): Promise<HistoryData> {
    const id = 'bars:' + symbol + ':' + period
    return this.once(id, async () => {
      const saved = this.cache.get<HistoryData & { checkedOn?: string }>(id)
      try {
        if (symbol === bitcoin) {
          if (!this.configured) throw new MarketError(missingKeys)
          if (saved && Date.now() - saved.saved < 55_000 && saved.value.session?.date === bitcoinDay().date) {
            return saved.value
          }
          const value = await bitcoinHistory(this.api, period)
          this.cache.put(id, value)
          return value
        }
        const ctx = await this.schedule()
        const ttl = ctx.updating ? 55_000 : 3600_000
        if (saved?.value.session?.preOpen && (saved.value.checkedOn ?? saved.value.session.date) === ctx.latest.date &&
            Date.now() - saved.saved < ttl && (ctx.updating || saved.saved >= (ctx.latest.postClose + sipDelay) * 1000)) {
          return saved.value
        }
        const { timeframe, sessions, interval, start } = rangeFor(ctx, period)
        const { result, warning } = interval
          ? await intraday(this.api, [symbol], sessions, interval, ctx.now)
          : { result: await this.api.bars([symbol], timeframe, start, Math.min(ctx.now, ctx.latest.close)),
            warning: undefined }
        let bars = normalize(result.get(symbol) ?? [], sessions, interval, ctx.now)
        // A thinly traded stock may have no IEX prints on the last market day.
        if (!bars.length && !ctx.isOpen && period === '1T') {
          const previous = await this.api.bars([symbol], '1Day',
            seconds(ctx.days[0].date), seconds(ctx.latest.date) - 1)
          const date = previous.get(symbol)?.at(-1)?.t.slice(0, 10)
          const prior = ctx.days.findLast(d => d.date === date)
          if (prior) {
            const raw = await intraday(this.api, [symbol], [prior], interval, ctx.now)
            bars = normalize(raw.result.get(symbol) ?? [], [prior], interval, ctx.now)
            if (bars.length) {
              const value = { bars, interval, session: prior, checkedOn: ctx.latest.date,
                warning: ctx.phase === 'pre' ? 'Noch keine vorbörslichen Kurse. Angezeigt wird der letzte verfügbare Handelstag.'
                  : 'Für diese Sitzung fehlen Kurse. Angezeigt wird der letzte verfügbare Handelstag.' }
              this.cache.put(id, value)
              return value
            }
          }
        }
        if (!bars.length) throw new MarketError('Keine Kurse für diesen Zeitraum verfügbar.')
        const value = { bars, interval, session: ctx.latest, warning }
        this.cache.put(id, value)
        return value
      } catch (error) {
        if (saved) return { ...saved.value, warning: message(error) + ' Gespeicherter Chart.' }
        return { bars: [], interval: 0, warning: message(error) }
      }
    })
  }
}
