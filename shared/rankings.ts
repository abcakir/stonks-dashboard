export const rankingSources = {
  us: 'https://companiesmarketcap.com/usa/largest-companies-in-the-usa-by-market-cap/',
  world: 'https://companiesmarketcap.com/',
}

export type Region = keyof typeof rankingSources

export interface Company {
  rank: number
  symbol: string
  name: string
  country: string
  marketCap: number
  referencePrice: number
}

export interface RankedCompany extends Company {
  exchange?: string
  prices?: number[]
  volume?: number
}

export interface Ranking {
  region: Region
  companies: RankedCompany[]
  fetchedAt: number
  sessionDate?: string
  pricesAt?: number
  warning?: string
}
