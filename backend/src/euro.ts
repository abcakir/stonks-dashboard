import type { EuroRate } from '../../shared/market.ts'
import type { Cache } from './cache.ts'

const endpoint = 'https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml'

export class EuroRates {
  private cache: Cache
  private fetcher: typeof fetch
  private pending?: Promise<EuroRate | undefined>
  private retryAt = 0

  constructor(cache: Cache, fetcher = fetch) {
    this.cache = cache
    this.fetcher = fetcher
  }

  async current(): Promise<EuroRate | undefined> {
    const saved = this.cache.get<EuroRate>('ecb:EURUSD')
    if (saved && Date.now() - saved.saved < 30 * 60_000) return saved.value
    if (this.pending) return this.pending
    const fallback = saved && { ...saved.value, cached: true }
    if (Date.now() < this.retryAt) return fallback
    this.pending = this.load().catch(() => {
      this.retryAt = Date.now() + 5 * 60_000
      return fallback
    }).finally(() => { this.pending = undefined })
    return this.pending
  }

  private async load(): Promise<EuroRate> {
    // Public, daily ECB publication. Never forward Alpaca credentials or symbols.
    const response = await this.fetcher(endpoint, { redirect: 'error', signal: AbortSignal.timeout(3500) })
    if (!response.ok) throw Error()
    const xml = await response.text()
    const date = xml.match(/\btime=['"](\d{4}-\d{2}-\d{2})['"]/)?.[1]
    const usdPerEuro = Number(xml.match(/\bcurrency=['"]USD['"]\s+rate=['"]([\d.]+)['"]/)?.[1])
    if (!date || !Number.isFinite(Date.parse(date)) || !Number.isFinite(usdPerEuro) || usdPerEuro <= 0) throw Error()
    const rate = { date, usdPerEuro }
    this.cache.put('ecb:EURUSD', rate)
    return rate
  }
}
