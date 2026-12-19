import { useEffect, useState } from 'react'
import { ArrowDown, ArrowUp, Bookmark, ChevronDown, Globe2, RefreshCw } from 'lucide-react'
import { rankingSources, type RankedCompany, type Ranking, type Region } from '../../../shared/rankings'
import type { EuroRate } from '../../../shared/market'
import { ranking } from '../lib/api'
import { change, percent, price, volume } from '../lib/format'
import { Sparkline } from './Watchlist'
import { StockLogo } from './StockLogo'
import './top50.css'

interface Props {
  region: Region
  filter: string
  euro?: EuroRate
  watchlist: string[]
  onSelect: (symbol: string) => void
  onToggle: (symbol: string) => void
  saving: boolean
}

const countries: Record<string, string> = {
  'United States': 'USA', 'South Korea': 'Südkorea', 'Saudi Arabia': 'Saudi-Arabien',
  Switzerland: 'Schweiz', Netherlands: 'Niederlande', Germany: 'Deutschland',
  Japan: 'Japan', France: 'Frankreich', Canada: 'Kanada', 'United Kingdom': 'Großbritannien',
}
const usd = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })
const eur = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' })
const number = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const stamp = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', dateStyle: 'medium', timeStyle: 'short' })
const capLabel = (value: number) => value >= 1e12 ? number.format(value / 1e12) + ' Bio. $' : number.format(value / 1e9) + ' Mrd. $'

function details(company: RankedCompany) {
  const { prices = [], referencePrice } = company
  const close = prices.at(-1) ?? referencePrice
  return { ...company, close, country: countries[company.country] ?? company.country,
    daily: prices.length >= 2 ? change(close, prices.at(-2)!) : undefined,
    trend: prices.length === 22 ? change(close, prices[0]) : undefined }
}

const columns = {
  name: 'Unternehmen', marketCap: 'Marktkapitalisierung', close: 'Kurs', daily: '1 Tag',
  trend: '21 Handelstage', volume: 'Volumen',
}
type SortKey = keyof typeof columns
const keys = Object.keys(columns) as SortKey[]

function Delta({ value }: { value?: number }) {
  if (value === undefined) return <span className="muted">—</span>
  return <span className={value === 0 ? 'muted' : value > 0 ? 'gain' : 'loss'}>{percent(value)}</span>
}

export function Top50({ region, filter, euro, watchlist, onSelect, onToggle, saving }: Props) {
  const [data, setData] = useState<Ranking>()
  const [failed, setFailed] = useState(false)
  const [retry, setRetry] = useState(0)
  const [sort, setSort] = useState<SortKey>('marketCap')
  const [ascending, setAscending] = useState(false)
  const result = data?.region === region ? data : undefined

  useEffect(() => {
    const controller = new AbortController()
    let timer: number
    async function refresh() {
      try {
        const next = await ranking(region, controller.signal)
        if (!controller.signal.aborted) { setData(next); setFailed(false) }
      } catch {
        if (!controller.signal.aborted) setFailed(true)
      } finally {
        if (!controller.signal.aborted) timer = window.setTimeout(refresh, 60_000)
      }
    }
    setFailed(false)
    refresh()
    return () => { controller.abort(); clearTimeout(timer) }
  }, [region, retry])

  const term = filter.trim().toLowerCase()
  const rows = (result?.companies ?? []).map(details).filter(c =>
    [c.name, c.symbol, c.country, c.exchange].some(value => value?.toLowerCase().includes(term)))
  rows.sort((a, b) => {
    const x = a[sort], y = b[sort]
    if (x === undefined || y === undefined) return Number(x === undefined) - Number(y === undefined)
    const order = typeof x === 'string' ? x.localeCompare(String(y), 'de') : x - Number(y)
    return (ascending ? order : -order) || a.rank - b.rank
  })

  return (
    <main className="rankings">
      <div className="ranking-heading">
        <div>
          <h1>Top 50 nach Marktkapitalisierung</h1>
          <div className="ranking-meta muted">
            {result && <>
              <a href={rankingSources[region]} target="_blank" rel="noreferrer">CompaniesMarketCap</a>
              <span>Abgerufen am {stamp.format(result.fetchedAt)}</span>
              {result.sessionDate && <span title={result.pricesAt ? 'Kursabruf am ' + stamp.format(result.pricesAt) : undefined}>
                IEX · Haupthandel · {result.sessionDate.split('-').reverse().join('.')}
              </span>}
            </>}
          </div>
        </div>
        <nav className="region-switch" aria-label="Region">
          <a href="#top-50" aria-current={region === 'world' ? 'page' : undefined}><Globe2 size={15} />Weltweit</a>
          <a href="#top-50/usa" aria-current={region === 'us' ? 'page' : undefined}>USA</a>
        </nav>
      </div>
      {(failed || result?.warning) && <div className="market-warning flex items-center flex-wrap gap-3" role="status">
        {failed ? 'Die Rangliste konnte nicht aktualisiert werden.' : result?.warning}
        <button className="gain flex items-center gap-1" onClick={() => setRetry(n => n + 1)}>
          <RefreshCw size={14} /> Erneut versuchen
        </button>
      </div>}
      {!result && !failed && <div className="ranking-loading muted" role="status">Rangliste wird geladen …</div>}
      {result && <>
        <div className="ranking-sort-mobile">
          <label>Sortieren nach
            <select value={sort} onChange={event => {
              setSort(event.target.value as SortKey)
              setAscending(event.target.value === 'name')
            }}>
              {keys.map(key => <option key={key} value={key}>{columns[key]}</option>)}
            </select>
            <ChevronDown size={14} />
          </label>
          <button onClick={() => setAscending(!ascending)} aria-label={ascending ? 'Absteigend sortieren' : 'Aufsteigend sortieren'}>
            {ascending ? <ArrowUp size={15} /> : <ArrowDown size={15} />}
          </button>
        </div>
        <table className="ranking-table tabular-nums" aria-label="Unternehmen nach Marktkapitalisierung">
          <thead>
            <tr>
              <th scope="col" className="rank-number">#</th>
              {keys.map(key => <th key={key} scope="col" className={'rank-' + key}
                aria-sort={sort === key ? ascending ? 'ascending' : 'descending' : 'none'}>
                <button onClick={() => {
                  setAscending(key === sort ? !ascending : key === 'name')
                  setSort(key)
                }}>
                  {key === 'marketCap' ? <><span className="cap-long">{columns[key]}</span><span className="cap-short">Börsenwert</span></> : columns[key]}
                  {key === sort && (ascending ? <ArrowUp size={14} /> : <ArrowDown size={14} />)}
                </button>
              </th>)}
              <th scope="col" className="rank-save"><span className="sr-only">Watchlist</span></th>
            </tr>
          </thead>
          <tbody>
            {rows.map(c => {
              const saved = watchlist.includes(c.symbol)
              const listing = c.exchange
              const label = c.name + (saved ? ' aus der Watchlist entfernen' : ' zur Watchlist hinzufügen')
              const identity = <>
                <StockLogo symbol={c.symbol} name={c.name} />
                <span className="rank-identity">
                  <strong>{c.name}</strong>
                  <small>{c.symbol} · {region === 'world' ? c.country : listing ?? 'USA'}</small>
                </span>
              </>
              return <tr key={c.symbol} data-listed={!!listing}
                onClick={listing ? () => onSelect(c.symbol) : undefined}>
                <td className="rank-number muted">{c.rank}</td>
                <th scope="row" className="rank-name">
                  {listing ? <button className="rank-company" title={c.name + ' im Dashboard öffnen'}
                    onClick={e => { e.stopPropagation(); onSelect(c.symbol) }}>{identity}</button>
                    : <div className="rank-company" title="Kein passendes US-Listing bei Alpaca">{identity}</div>}
                </th>
                <td className="rank-marketCap" title={usd.format(c.marketCap)}>
                  {capLabel(c.marketCap)}
                  <span className="cap-track"><i style={{ width: (100 * c.marketCap / result.companies[0].marketCap) + '%' }} /></span>
                </td>
                <td className="rank-close" title={c.prices ? 'IEX · reguläre Sitzung' : 'Verzögerter Kurs der Rangliste'}>
                  {price(c.close)}{!c.prices && <sup>*</sup>}
                  {euro && <small className="rank-eur" title={'EZB vom ' + euro.date}>{eur.format(c.close / euro.usdPerEuro)}</small>}
                  <small className="rank-change-mobile">
                    {sort === 'volume' ? volume(c.volume) : <Delta value={sort === 'trend' ? c.trend : c.daily} />}
                  </small>
                </td>
                <td className="rank-daily"><Delta value={c.daily} /></td>
                <td className="rank-trend">
                  <div className="rank-chart">
                    {c.trend !== undefined && c.prices && <span className={c.trend >= 0 ? 'gain' : 'loss'}>
                      <Sparkline prices={c.prices} />
                    </span>}
                    <Delta value={c.trend} />
                  </div>
                </td>
                <td className="rank-volume" title={c.volume?.toLocaleString('de-DE')}>{volume(c.volume)}</td>
                <td className="rank-save">
                  {listing && <button className="icon-btn" disabled={saving} aria-label={label} title={label}
                    aria-pressed={saved} onClick={event => { event.stopPropagation(); onToggle(c.symbol) }}>
                    {saved ? <Bookmark size={17} fill="currentColor" className="gain" /> : <Bookmark size={17} />}
                  </button>}
                </td>
              </tr>
            })}
          </tbody>
        </table>
        {!rows.length && <p className="ranking-loading muted">Keine Treffer in diesen Top 50.</p>}
        <p className="ranking-notes muted">
          Börsenwerte in USD. Kurse, Veränderung und Volumen beziehen sich auf den regulären IEX-Handel.
          {euro && ' Euro-Gegenwert zum EZB-Kurs vom ' + euro.date.split('-').reverse().join('.') + '.'}
          {result.companies.some(c => !c.prices) && ' * Verzögerter USD-Kurs von CompaniesMarketCap. Ohne passendes US-Listing sind Chart und Watchlist nicht verfügbar.'}
        </p>
      </>}
    </main>
  )
}
