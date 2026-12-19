import { bitcoin, type Instrument } from '../../shared/market.ts'

// Display metadata only, also available before the first Alpaca request.
const names: Record<string, string> = {
  NVDA: 'NVIDIA', AMD: 'Advanced Micro Devices', AAPL: 'Apple', MSFT: 'Microsoft',
  TSLA: 'Tesla', AMZN: 'Amazon', META: 'Meta Platforms', GOOGL: 'Alphabet',
  AVGO: 'Broadcom', ANT: 'Anthropic', MU: 'Micron Technology', NET: 'Cloudflare',
  [bitcoin]: 'Bitcoin', SPCX: 'SpaceX', SPY: 'S&P 500 ETF', QQQ: 'Nasdaq 100 ETF',
}
const exchanges: Record<string, string> = { NET: 'NYSE', SPY: 'ARCA', [bitcoin]: 'Alpaca Crypto' }
export const initialSymbols = Object.keys(names)
// Short names for catalog entries without adding them to the default watchlist.
const aliases: Record<string, string> = { TSM: 'TSMC' }

export function displayAsset(asset: Instrument): Instrument {
  const alias = aliases[asset.symbol]
  return alias ? { ...asset, name: alias } : asset
}

export const validSymbol = (symbol: string) => /^[A-Z][A-Z0-9.-]{0,15}$/.test(symbol)
export function initialAsset(symbol: string): Instrument {
  return { symbol, name: names[symbol] ?? symbol, exchange: exchanges[symbol] ?? (names[symbol] ? 'NASDAQ' : '') }
}
