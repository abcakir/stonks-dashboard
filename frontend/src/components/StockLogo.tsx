import nvidia from 'simple-icons/icons/nvidia.svg'
import amd from 'simple-icons/icons/amd.svg'
import apple from 'simple-icons/icons/apple.svg'
import tesla from 'simple-icons/icons/tesla.svg'
import amazon from 'simple-icons/icons/amazon.svg'
import meta from 'simple-icons/icons/meta.svg'
import broadcom from 'simple-icons/icons/broadcom.svg'
import palantir from 'simple-icons/icons/palantir.svg'
import anthropic from 'simple-icons/icons/anthropic.svg'
import cloudflare from 'simple-icons/icons/cloudflare.svg'
import btc from 'simple-icons/icons/bitcoin.svg'
import spacex from 'simple-icons/icons/spacex.svg'
import walmart from 'simple-icons/icons/walmart.svg'
import visa from 'simple-icons/icons/visa.svg'
import cisco from 'simple-icons/icons/cisco.svg'
import abbvie from 'simple-icons/icons/abbvie.svg'
import cola from 'simple-icons/icons/cocacola.svg'
import paloalto from 'simple-icons/icons/paloaltonetworks.svg'
import oracle from 'simple-icons/icons/oracle.svg'
import boa from 'simple-icons/icons/bankofamerica.svg'
import intel from 'simple-icons/icons/intel.svg'
import cat from 'simple-icons/icons/caterpillar.svg'
import netflix from 'simple-icons/icons/netflix.svg'
import goldman from 'simple-icons/icons/goldmansachs.svg'
import wells from 'simple-icons/icons/wellsfargo.svg'
import samsung from 'simple-icons/icons/samsung.svg'
import micron from '../micron.svg'

const logos: Record<string, [string, string, string]> = {
  NVDA: [nvidia, '#76b900', 'white'],
  AMD: [amd, 'white', '#18191b'],
  AAPL: [apple, '#111', 'white'],
  TSLA: [tesla, 'white', '#e52036'],
  AMZN: [amazon, '#15191f', 'white'],
  META: [meta, '#0879f6', 'white'],
  AVGO: [broadcom, '#d5103c', 'white'],
  PLTR: [palantir, '#10141b', 'white'],
  ANT: [anthropic, '#191713', '#f3e8d8'],
  MU: [micron, '#101114', 'white'],
  NET: [cloudflare, '#f48120', 'white'],
  'BTC/USD': [btc, 'white', '#f7931a'],
  SPCX: [spacex, 'white', '#11151b'],
  WMT: [walmart, '#ffc220', '#0053e2'], V: [visa, '#16379a', 'white'],
  CSCO: [cisco, '#079dd8', 'white'], ABBV: [abbvie, 'white', '#071d49'],
  KO: [cola, 'white', '#e31d2b'], PANW: [paloalto, 'white', '#fa582d'],
  ORCL: [oracle, '#c74634', 'white'], BAC: [boa, '#d72738', 'white'],
  INTC: [intel, '#0068b5', 'white'], CAT: [cat, '#ffcd11', '#18191c'],
  NFLX: [netflix, '#e50914', '#111'], GS: [goldman, 'white', '#567eaf'],
  WFC: [wells, 'white', '#cf132c'], '005930.KS': [samsung, 'white', '#132896'],
}

const badges: Record<string, [string, string]> = {
  SPY: ['S&P', '#15664c'], QQQ: ['QQQ', '#254597'],
  'BRK.B': ['BRK', '#283a66'], LLY: ['Lilly', '#da2636'], JPM: ['JPM', '#493e37'],
  XOM: ['XOM', '#cf1b34'], JNJ: ['J&J', '#d21a23'], COST: ['C', '#005da4'],
  PG: ['P&G', '#004ed1'], CVX: ['CVX', '#116aad'], GE: ['GE', '#395dce'],
  MRK: ['M', '#00877a'], HD: ['HD', '#f77516'], UNH: ['U', '#003990'],
  ANET: ['A', '#154476'], PM: ['PM', '#3676a6'], TXN: ['TI', '#b51329'],
  RTX: ['RTX', '#ce1a21'], TMO: ['T', '#de1529'], CRWD: ['CS', '#d01220'],
  MS: ['MS', '#294475'], IBM: ['IBM', '#1657d9'], AMAT: ['AM', '#27768d'],
  AMGN: ['AM', '#0063c3'], LRCX: ['L', '#2352a7'], ASML: ['ASML', '#1756de'],
  TSM: ['TSM', '#ad2830'],
}

export function StockLogo({ symbol, name, large = false }: { symbol: string; name?: string; large?: boolean }) {
  const [mask, color, background = 'white'] = logos[symbol] ?? []
  const badge = badges[symbol]
  return (
    <span aria-hidden="true" className={'stock-logo ' + (large ? 'large' : '')} style={{ background: badge?.[1] ?? background }}>
      {badge ? (
        <span className="font-bold text-white" style={{ fontSize: '30cqw', letterSpacing: '-.05em' }}>{badge[0]}</span>
      ) : symbol === 'MSFT' ? (
        <svg viewBox="0 0 21 21" width="54%">
          <path fill="#f35325" d="M0 0h10v10H0z"/><path fill="#81bc06" d="M11 0h10v10H11z"/>
          <path fill="#05a6f0" d="M0 11h10v10H0z"/><path fill="#ffba08" d="M11 11h10v10H11z"/>
        </svg>
      ) : symbol === 'MA' ? (
        <svg viewBox="0 0 32 20" width="70%">
          <circle cx="10" cy="10" r="10" fill="#eb001b" />
          <circle cx="22" cy="10" r="10" fill="#f79e1b" />
          <path d="M16 2a10 10 0 0 1 0 16 10 10 0 0 1 0-16" fill="#ff5f00" />
        </svg>
      ) : symbol === 'GOOGL' || symbol === 'GOOG' ? (
        <svg viewBox="0 0 24 24" width="62%" fill="none" strokeWidth="4.3">
          <path stroke="#4285f4" d="M12 12h9a9 9 0 0 1-3.2 7"/>
          <path stroke="#34a853" d="M17.9 18.9A9 9 0 0 1 4 16"/>
          <path stroke="#fbbc05" d="M4 16a9 9 0 0 1 0-8"/>
          <path stroke="#ea4335" d="M4 8a9 9 0 0 1 14.3-2.4"/>
        </svg>
      ) : mask ? (
        <span className="block size-[59%]" style={{
          background: color, mask: `url("${mask}") center/contain no-repeat`,
          width: symbol === 'SPCX' || symbol === 'MU' ? '88%' : symbol === 'NVDA' ? '72%' : undefined,
          ...(symbol === 'AVGO' && { width: '100%', height: '100%' }),
        }} />
      ) : <span className="text-black font-semibold">{name?.[0] ?? symbol[0]}</span>}
    </span>
  )
}
