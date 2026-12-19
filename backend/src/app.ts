import express, { type ErrorRequestHandler } from 'express'
import { periods } from '../../shared/market.ts'
import type { MarketDataSource } from './market.ts'
import type { Watchlist } from './watchlist.ts'
import type { Events } from './events.ts'
import type { EuroRates } from './euro.ts'

export function createApp(market: MarketDataSource, watchlist: Watchlist, events: Events, rates?: EuroRates) {
  const app = express()
  app.disable('x-powered-by')
  app.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store')
    next()
  })
  const known = (symbol: string) => market.known(symbol) || watchlist.list().includes(symbol)

  app.get('/api/health', (_req, res) => {
    watchlist.list()
    res.json({ status: 'ok', database: 'sqlite', configured: market.configured, feed: 'iex' })
  })

  app.get('/api/dashboard', async (req, res) => {
    const symbol = String(req.query.symbol ?? 'NVDA')
    if (!known(symbol)) return res.status(404).json({ error: 'Unbekannte Aktie.' })
    const [data, euro] = await Promise.all([market.dashboard(watchlist.list(), symbol), rates?.current()])
    res.json({ ...data, euro })
  })

  app.get('/api/search', async (req, res) => {
    res.json(await market.search(String(req.query.q ?? '').slice(0, 100)))
  })

  app.get('/api/top-50/:region', async (req, res) => {
    const region = req.params.region
    if (region !== 'us' && region !== 'world') return res.sendStatus(404)
    try {
      res.json(await market.ranking(region))
    } catch {
      res.status(503).json({ error: 'Top 50 derzeit nicht verfügbar.' })
    }
  })

  app.get('/api/events/:symbol', (req, res) => {
    if (!known(req.params.symbol)) return res.sendStatus(404)
    events.attach(res, req.params.symbol)
  })

  app.get('/api/history/:symbol/:period', async (req, res) => {
    const period = periods.find(value => value === req.params.period)
    if (!period) return res.status(400).json({ error: 'Ungültiger Zeitraum.' })
    if (!known(req.params.symbol)) return res.status(404).json({ error: 'Unbekannte Aktie.' })
    res.json(await market.history(req.params.symbol, period))
  })

  app.put('/api/watchlist', express.json(), (req, res) => {
    if (!Array.isArray(req.body) || !req.body.every(symbol => typeof symbol === 'string')) {
      return res.status(400).json({ error: 'Eine Liste von Wertpapierkürzeln ist erforderlich.' })
    }
    if (!watchlist.reorder(req.body)) {
      return res.status(409).json({ error: 'Die Reihenfolge passt nicht zur aktuellen Watchlist.' })
    }
    events.sync()
    res.json(watchlist.list())
  })

  for (const method of ['put', 'delete'] as const) {
    app[method]('/api/watchlist/:symbol', (req, res) => {
      const symbol = req.params.symbol
      if (!known(symbol) || !watchlist.set(symbol, method === 'put')) {
        return res.status(404).json({ error: 'Unbekannte Aktie.' })
      }
      events.sync()
      res.json(watchlist.list())
    })
  }

  const handleError: ErrorRequestHandler = (_error, _req, res, _next) => {
    res.status(500).json({ error: 'Daten konnten nicht verarbeitet werden.' })
  }
  app.use(handleError)
  return app
}
