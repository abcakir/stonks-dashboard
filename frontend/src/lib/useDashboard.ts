import { useEffect, useState } from 'react'
import { withTick, type DashboardData, type Instrument, type StreamStatus, type Tick } from '../../../shared/market'
import { dashboard } from './api'

const offline: StreamStatus = { state: 'offline', symbols: [] }

export function useDashboard(selected: string) {
  const [data, setData] = useState<DashboardData>()
  const [stream, setStream] = useState(offline)
  const [cryptoStream, setCryptoStream] = useState(offline)
  const [networkError, setNetworkError] = useState(false)
  const configured = data?.configured
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    let timer: number
    async function refresh() {
      try {
        const response = await dashboard(selected, controller.signal)
        if (controller.signal.aborted) return
        setData(current => {
          const quotes = response.quotes.map(quote => {
            const previous = current?.quotes.find(q => q.symbol === quote.symbol)
            return previous?.updatedAt && previous.updatedAt > (quote.updatedAt ?? 0)
              ? { ...previous, cached: quote.cached } : quote
          })
          return { ...response, quotes }
        })
        setNetworkError(false)
      } catch {
        if (!controller.signal.aborted) setNetworkError(true)
      } finally {
        if (!controller.signal.aborted) timer = window.setTimeout(refresh, 30_000)
      }
    }
    refresh()
    return () => { controller.abort(); clearTimeout(timer) }
  }, [selected, revision])

  useEffect(() => {
    if (!configured) return
    const events = new EventSource('/api/events/' + encodeURIComponent(selected))
    events.addEventListener('status', event => setStream(JSON.parse(event.data)))
    events.addEventListener('crypto', event => setCryptoStream(JSON.parse(event.data)))
    events.addEventListener('prices', event => {
      const updates = new Map((JSON.parse(event.data) as Tick[]).map(t => [t.symbol, t]))
      setData(current => current && {
        ...current,
        quotes: current.quotes.map(quote => {
          const tick = updates.get(quote.symbol)
          return tick ? withTick(quote, tick) : quote
        }),
      })
    })
    events.onerror = () => {
      setStream({ state: 'retry', symbols: [] })
      setCryptoStream({ state: 'retry', symbols: [] })
    }
    return () => { events.close(); setStream(offline); setCryptoStream(offline) }
  }, [configured, selected])

  function setWatchlist(watchlist: string[], added?: Instrument) {
    setData(current => {
      if (!current) return current
      const quotes = added && !current.quotes.some(q => q.symbol === added.symbol)
        ? [...current.quotes, { ...added, sparkline: [] }] : current.quotes
      return { ...current, watchlist, quotes }
    })
    setRevision(value => value + 1)
  }
  return { data, setWatchlist, stream, cryptoStream, networkError }
}
