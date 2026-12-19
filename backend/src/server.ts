import { createApp } from './app.ts'
import { AlpacaClient } from './alpaca.ts'
import { Cache } from './cache.ts'
import { Events } from './events.ts'
import { EuroRates } from './euro.ts'
import { AlpacaMarket } from './market.ts'
import { initialSymbols } from './stocks.ts'
import { Watchlist } from './watchlist.ts'

const path = '/data/stock-dashboard.db'
const keys = {
  key: process.env.APCA_API_KEY_ID?.trim() ?? '',
  secret: process.env.APCA_API_SECRET_KEY?.trim() ?? '',
}
const cache = new Cache(path)
const market = new AlpacaMarket(new AlpacaClient(keys, process.env.ALPACA_ENV), cache)
const watchlist = new Watchlist(path, initialSymbols)
const events = new Events(keys, market, watchlist)
const server = createApp(market, watchlist, events, new EuroRates(cache)).listen(3000, '0.0.0.0', () => {
  console.log('Stonks API · Port 3000 · SQLite · Alpaca IEX')
})

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    events.close()
    server.close(() => {
      market.flush()
      cache.close()
      watchlist.close()
    })
  })
}
