import { useId, useLayoutEffect, useRef, useState } from 'react'
import { ArrowDownWideNarrow, Clock3, GripVertical, Plus, X } from 'lucide-react'
import { bitcoin, type Quote } from '../../../shared/market'
import { change, percent, pointLabel, price } from '../lib/format'
import { useWatchlistOrder } from '../lib/useWatchlistOrder'
import { StockLogo } from './StockLogo'

export function Sparkline({ prices }: { prices: number[] }) {
  const id = useId()
  const low = Math.min(...prices)
  const range = Math.max(...prices) - low || 1
  const line = prices.map((value, i) =>
    `${i * 66 / (prices.length - 1)},${25 - (value - low) / range * 22}`).join(' ')
  return (
    <svg className="sparkline" viewBox="0 0 66 30" aria-hidden="true" fill="none">
      <defs>
        <linearGradient id={id} x2="0" y2="1">
          <stop stopColor="currentColor" stopOpacity=".24" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      <polygon points={`0,30 ${line} 66,30`} fill={`url(#${id})`} />
      <polyline points={line} stroke="currentColor" strokeWidth="1.55" strokeLinejoin="round" />
    </svg>
  )
}

interface Props {
  quotes: Quote[]
  selected: string
  onSelect: (ticker: string) => void
  onReorder: (symbols: string[]) => void
  onAdd: () => void
  saving: boolean
  onClose?: () => void
}

const dailyChange = (q: Quote) => q.price && q.previousClose ? change(q.price, q.previousClose) : undefined
const shortNames: Record<string, string> = {
  META: 'Meta', AMD: 'Adv. Micro', MU: 'Micron', SPY: 'S&P 500', QQQ: 'Nasdaq 100',
}

export function Watchlist({ quotes, selected, onSelect, onAdd, onClose, onReorder, saving }: Props) {
  const [sort, setSort] = useState('default')
  const manual = sort === 'default' && quotes.length > 1
  const rowProps = useWatchlistOrder(quotes.map(q => q.symbol), manual && !saving, onReorder)
  const selectedRow = useRef<HTMLButtonElement>(null)
  const listed = quotes.some(q => q.symbol === selected)
  useLayoutEffect(() => {
    if (listed) selectedRow.current?.scrollIntoView({ block: 'nearest' })
  }, [listed, selected, sort])
  const rows = [...quotes]
  if (sort === 'symbol') rows.sort((a, b) => a.symbol.localeCompare(b.symbol))
  if (sort === 'up') rows.sort((a, b) => (dailyChange(b) ?? -Infinity) - (dailyChange(a) ?? -Infinity))
  if (sort === 'down') rows.sort((a, b) => (dailyChange(a) ?? Infinity) - (dailyChange(b) ?? Infinity))

  return (
    <div className="watchlist">
      <div className="watch-header flex items-center">
        <h2 className="mr-auto">Watchlist</h2>
        <label className="icon-btn relative" title="Watchlist sortieren">
          <ArrowDownWideNarrow size={19} />
          <select aria-label="Watchlist sortieren" value={sort} onChange={e => setSort(e.target.value)}
            className="absolute inset-0 w-full opacity-0 cursor-pointer">
            <option value="default">Standard</option>
            <option value="symbol">Ticker A–Z</option>
            <option value="up">Größte Gewinner</option>
            <option value="down">Größte Verlierer</option>
          </select>
        </label>
        <button className="icon-btn" onClick={onAdd} disabled={saving} title="Wert suchen und hinzufügen"
          aria-label="Wert suchen und hinzufügen"><Plus size={21} /></button>
        {onClose && <button className="icon-btn" aria-label="Watchlist schließen" onClick={onClose}><X size={20} /></button>}
      </div>
      <div className="watch-rows" data-manual={manual}>
        {rows.map((quote, index) => {
          const delta = dailyChange(quote)
          const tone = delta === undefined ? 'muted' : delta >= 0 ? 'gain' : 'loss'
          return (
            <button key={quote.symbol} className="watch-row" data-symbol={quote.symbol} aria-current={selected === quote.symbol}
              {...rowProps(index)}
              ref={selected === quote.symbol ? selectedRow : undefined}
              onClick={() => onSelect(quote.symbol)} title={quote.name + (quote.cached ? ' · Gespeicherter Kurs' : ' · Tagesveränderung') +
                (quote.feed ? ' · ' + quote.feed.toUpperCase() : '') +
                (quote.delayed ? ' · Mindestens 15 Min. verzögert' : '') +
                (quote.updatedAt ? ' · Stand ' + pointLabel(quote.updatedAt) : '')}>
              <span className="watch-handle" title={manual ? 'Ziehen oder mit Alt + ↑ / ↓ verschieben' : undefined}>
                {manual && <GripVertical size={14} aria-hidden="true" />}
                <StockLogo symbol={quote.symbol} />
              </span>
              <span className="flex flex-col gap-0.5 min-w-0">
                <strong>{quote.symbol === bitcoin ? 'BTC' : quote.symbol}
                  {['SPY', 'QQQ'].includes(quote.symbol) && <small className="muted text-[10px]"> ETF</small>}
                </strong>
                <span className="muted text-xs truncate">
                  {shortNames[quote.symbol] ?? quote.name}
                </span>
              </span>
              <span className={tone}>{quote.sparkline.length > 1 && <Sparkline prices={quote.sparkline} />}</span>
              <span className="flex flex-col text-right gap-0.5 tabular-nums">
                <span className="row-price">{quote.cached && <span className="cached-dot" />}{price(quote.price)}</span>
                <span className={`row-change flex items-center justify-end gap-1 ${tone}`}>
                  {quote.delayed && <Clock3 size={11} className="muted" aria-label="Mindestens 15 Minuten verzögert" />}
                  {delta === undefined ? '—' : percent(delta)}
                </span>
              </span>
            </button>
          )
        })}
        {!rows.length && <button className="muted p-4 text-left" onClick={onAdd}>
          Suche einen Wert und füge ihn deiner Watchlist hinzu.
        </button>}
      </div>
    </div>
  )
}
