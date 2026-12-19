import { rankingSources, type Company, type Ranking, type Region } from '../../shared/rankings.ts'
import type { Cache } from './cache.ts'
import type { AlpacaClient } from './alpaca.ts'
import { seconds, type TradingContext } from './calendar.ts'

// The public export quotes every field. Commas and escaped quotes can occur in names.
function fields(line: string) {
  if (!/^"(?:""|[^"])*"(?:,"(?:""|[^"])*")*$/.test(line)) throw Error('CSV-Format')
  return Array.from(line.matchAll(/"((?:""|[^"])*)"(?:,|$)/g), match => match[1].replaceAll('""', '"'))
}

export function parseCompanies(csv: string, region: Region): Company[] {
  const [header, ...lines] = csv.trim().split(/\r?\n/, 51)
  if (fields(header).join('|').toLowerCase() !== 'rank|name|symbol|marketcap|price (usd)|country' ||
      lines.length !== 50) throw Error('Unvollständige Rangliste')
  const companies: Company[] = []
  for (const line of lines) {
    const [position, name, ticker, cap, value, country] = fields(line)
    const symbol = ticker?.replace(/^([A-Z]+)-([A-Z])$/, '$1.$2')
    const rank = Number(position)
    const marketCap = Number(cap)
    const referencePrice = Number(value)
    if (rank !== companies.length + 1 || !symbol || !name || !country ||
        (region === 'us' && country !== 'United States') ||
        companies.some(c => c.symbol === symbol) || !Number.isFinite(marketCap) || marketCap <= 0 ||
        marketCap > (companies.at(-1)?.marketCap ?? Infinity) ||
        !Number.isFinite(referencePrice) || referencePrice <= 0) throw Error('Ungültiger Ranglisteneintrag')
    companies.push({ rank, symbol, name, country, marketCap, referencePrice })
  }
  return companies
}

interface Prices {
  sessionDate: string
  pricesAt: number
  bySymbol: Record<string, { prices: number[]; volume: number }>
}

export class Rankings {
  private cache: Cache
  private fetcher: typeof fetch

  constructor(cache: Cache, fetcher = fetch) {
    this.cache = cache
    this.fetcher = fetcher
  }

  async companies(region: Region): Promise<Ranking> {
    const key = 'marketcap:' + region
    const saved = this.cache.get<Company[]>(key)
    if (saved && Date.now() - saved.saved < 6 * 3600_000) {
      return { region, companies: saved.value, fetchedAt: saved.saved }
    }
    try {
      // Separate public download, never pass Alpaca credentials or the user's watchlist.
      const response = await this.fetcher(rankingSources[region] + '?download=csv',
        { redirect: 'error', signal: AbortSignal.timeout(8000) })
      if (!response.ok) throw Error()
      const companies = parseCompanies(await response.text(), region)
      this.cache.put(key, companies)
      return { region, companies, fetchedAt: Date.now() }
    } catch {
      if (!saved) throw Error('Rangliste nicht verfügbar')
      return { region, companies: saved.value, fetchedAt: saved.saved,
        warning: 'Rangliste derzeit nicht erreichbar. Letzter gespeicherter Stand.' }
    }
  }

  async withPrices(ranking: Ranking, api: AlpacaClient, ctx?: TradingContext): Promise<Ranking> {
    const key = 'marketcap:prices:' + ranking.region
    const saved = this.cache.get<Prices>(key)
    let data = saved?.value
    const warnings = [ranking.warning]
    try {
      if (!ctx) throw Error()
      const days = ctx.days.filter(d => d.open <= ctx.now)
      const latest = days.at(-1)!
      const symbols = ranking.companies.filter(c => c.exchange).map(c => c.symbol)
      if (!latest || !symbols.length) throw Error()
      const ttl = ctx.isOpen ? 55_000 : 3600_000
      if (!saved || saved.saved < ranking.fetchedAt || Date.now() - saved.saved >= ttl ||
          saved.value.sessionDate !== latest.date || (!ctx.isOpen && saved.saved < latest.close * 1000)) {
        // One batch of regular daily bars. Do not allocate any extra WebSocket subscriptions.
        const start = days.at(-22) ?? days[0]
        const bars = await api.bars(symbols, '1Day', seconds(start.date), Math.min(ctx.now, latest.close))
        const bySymbol: Prices['bySymbol'] = {}
        for (const [symbol, list] of bars) {
          const last = list.at(-1)
          if (last && last.t.startsWith(latest.date)) {
            bySymbol[symbol] = { prices: list.slice(-22).map(b => b.c), volume: last.v }
          }
        }
        if (!Object.keys(bySymbol).length) throw Error()
        data = { sessionDate: latest.date, pricesAt: Date.now(), bySymbol }
        this.cache.put(key, data)
      }
    } catch {
      warnings.push(data ? 'IEX-Kurse aus dem Speicher.' : 'IEX derzeit nicht verfügbar. Kurse aus der Rangliste.')
    }
    return { ...ranking, sessionDate: data?.sessionDate, pricesAt: data?.pricesAt,
      companies: ranking.companies.map(c => ({ ...c, ...data?.bySymbol[c.symbol] })),
      warning: warnings.filter(Boolean).join(' ') || undefined }
  }
}
