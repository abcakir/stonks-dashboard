import type { DashboardData, HistoryData, Instrument, Period } from '../../../shared/market'
import type { Ranking, Region } from '../../../shared/rankings'

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch('/api/' + path, options)
  if (!response.ok) throw new Error('Daten konnten nicht geladen werden.')
  return response.json()
}

export const dashboard = (symbol: string, signal: AbortSignal) =>
  request<DashboardData>('dashboard?symbol=' + encodeURIComponent(symbol), { signal })

export const ranking = (region: Region, signal: AbortSignal) =>
  request<Ranking>('top-50/' + region, { signal })

export const searchStocks = (query: string, signal: AbortSignal) =>
  request<{ results: Instrument[]; warning?: string }>('search?q=' + encodeURIComponent(query), { signal })

export const historyFor = (symbol: string, period: Period, signal: AbortSignal) =>
  request<HistoryData>(`history/${encodeURIComponent(symbol)}/${period}`, { signal })

export const updateWatchlist = (symbol: string, add: boolean) =>
  request<string[]>('watchlist/' + encodeURIComponent(symbol), { method: add ? 'PUT' : 'DELETE' })

export const reorderWatchlist = (symbols: string[]) =>
  request<string[]>('watchlist', {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(symbols),
  })
