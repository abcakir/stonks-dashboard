import { bitcoin } from '../../shared/market.ts'

export interface Credentials {
  key: string
  secret: string
}

export const missingKeys = 'Alpaca-Schlüssel fehlen. Trage beide Schlüssel in die .env neben compose.yaml ein und starte Docker Compose erneut.'
export class MarketError extends Error {}

export function message(error: unknown) {
  return error instanceof MarketError ? error.message : 'Alpaca ist momentan nicht erreichbar.'
}

export interface RawBar {
  t: string
  o: number
  h: number
  l: number
  c: number
  v: number
}

interface Page {
  bars: Record<string, RawBar[]> | null
  next_page_token?: string | null
}

type Route = 'assets' | 'calendar' | 'clock' | 'stocks/bars' | 'stocks/trades/latest' |
  'crypto/bars' | 'crypto/snapshots'

export class AlpacaClient {
  private config: Credentials
  private reference: string
  private fetcher: typeof fetch
  private requests: number[] = []
  private blockedUntil = 0

  constructor(config: Credentials, environment = 'paper', fetcher = fetch) {
    this.config = config
    this.reference = environment === 'live' ? 'https://api.alpaca.markets' : 'https://paper-api.alpaca.markets'
    this.fetcher = fetcher
  }

  get configured() {
    return Boolean(this.config.key && this.config.secret)
  }

  async get<T>(route: Route, params: Record<string, string> = {}): Promise<T> {
    if (!this.configured) throw new MarketError(missingKeys)
    const now = Date.now()
    this.requests = this.requests.filter(time => now - time < 60_000)
    if (now < this.blockedUntil || this.requests.length >= 180) {
      throw new MarketError('Alpaca-Anfragelimit erreicht. Automatischer Neuversuch in Kürze.')
    }
    const market = route.startsWith('stocks/')
    const crypto = route.startsWith('crypto/')
    const path = crypto ? '/v1beta3/crypto/us/' + route.slice(7) : '/v2/' + route
    const url = new URL(path, market || crypto ? 'https://data.alpaca.markets' : this.reference)
    url.search = new URLSearchParams(market ? { feed: 'iex', ...params } : params).toString()
    this.requests.push(now)
    const response = await this.fetcher(url, {
      method: 'GET', redirect: 'error', signal: AbortSignal.timeout(12_000),
      headers: {
        'APCA-API-KEY-ID': this.config.key,
        'APCA-API-SECRET-KEY': this.config.secret,
      },
    })
    if (response.status === 401 || response.status === 403) {
      throw new MarketError('Alpaca verweigert den Zugriff. Prüfe Schlüssel, IEX-Berechtigung und ALPACA_ENV in der .env.')
    }
    if (response.status === 429) {
      const reset = Number(response.headers.get('X-RateLimit-Reset')) * 1000
      const wait = Number(response.headers.get('Retry-After')) * 1000
      this.blockedUntil = Math.max(reset, now + (wait || 60_000))
      throw new MarketError('Alpaca-Anfragelimit erreicht. Automatischer Neuversuch in Kürze.')
    }
    if (!response.ok) throw new MarketError('Alpaca konnte die Marktdaten nicht liefern.')
    return response.json()
  }

  async bars(symbols: string[], timeframe: string, start: number, end: number, feed: 'iex' | 'sip' = 'iex') {
    const crypto = symbols.includes(bitcoin)
    if (crypto && symbols.length !== 1) throw new MarketError('Getrennte Kursabfragen erforderlich.')
    const result = new Map<string, RawBar[]>(symbols.map(s => [s, []]))
    const tokens = new Set<string>()
    let token: string | null | undefined
    do {
      const page: Page = await this.get<Page>(crypto ? 'crypto/bars' : 'stocks/bars', {
        symbols: symbols.join(','), timeframe, sort: 'asc', limit: '10000',
        ...(crypto ? {} : { adjustment: 'split', feed }),
        start: new Date(start * 1000).toISOString(), end: new Date(end * 1000).toISOString(),
        ...(token ? { page_token: token } : {}),
      })
      for (const [symbol, bars] of Object.entries(page.bars ?? {})) {
        const series = result.get(symbol)
        if (!series) continue
        for (const bar of bars) {
          if (Number.isFinite(Date.parse(bar.t)) && Number.isFinite(bar.c) && bar.c > 0 &&
              Number.isFinite(bar.v) && bar.v >= 0) series.push(bar)
        }
      }
      token = page.next_page_token
      if (token && tokens.has(token)) throw new MarketError('Unvollständige Kursdaten von Alpaca.')
      if (token) tokens.add(token)
    } while (token)
    return result
  }
}
