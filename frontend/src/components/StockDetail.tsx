import { useEffect, useMemo, useState } from 'react'
import { ArrowDownRight, ArrowUpRight, Bookmark, ChartNoAxesColumn, KeyRound, Maximize, Minimize, Plus } from 'lucide-react'
import { bitcoin, periods, phaseAt, type Period, type Bar, type Quote, type HistoryData,
  type EuroRate, type Session, type TradingPhase } from '../../../shared/market'
import { captions, change, price, percent, pointLabel, sign, volume } from '../lib/format'
import { historyFor } from '../lib/api'
import { PriceChart } from './PriceChart'
import { StockLogo } from './StockLogo'

interface Props {
  quote: Quote
  configured: boolean
  warning?: string
  phase?: TradingPhase
  session?: Session
  euro?: EuroRate
  live: boolean
  saved: boolean
  saving: boolean
  onSave: () => void
  light: boolean
}

const euroFormat = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' })
const hours = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' })
const labels = { pre: 'Vorbörse', regular: 'Haupthandel', post: 'Nachbörse', closed: 'Geschlossen' }

function EuroValue({ usd, rate }: { usd: number; rate?: EuroRate }) {
  if (!rate) return <span className="muted text-xs">EUR-Kurs nicht verfügbar</span>
  const date = rate.date.split('-').reverse().join('.')
  const title = 'Umrechnung zum EZB-Referenzkurs vom ' + date + ' · 1 € = ' +
    rate.usdPerEuro.toLocaleString('de-DE', { minimumFractionDigits: 4 }) + ' $'
  return <span className="euro-value muted tabular-nums" title={title}>
    ≈ {euroFormat.format(usd / rate.usdPerEuro)}
    <small>EZB {date}{rate.cached ? ' · gespeichert' : ''}</small>
  </span>
}

function TradingHours({ day, active }: { day: Session; active?: TradingPhase }) {
  if (!day.preOpen || !day.postClose) return null
  const edges = [day.preOpen, day.open, day.close, day.postClose].map(t => hours.format(t * 1000))
  return <div className="trading-hours muted" aria-label="Handelszeiten in deutscher Ortszeit">
    {(['pre', 'regular', 'post'] as const).map((phase, i) => (
      <span key={phase} data-active={active === phase}>
        <b>{labels[phase]}</b> {edges[i]}–{edges[i + 1]}
      </span>
    ))}
  </div>
}

function DailyStats({ quote }: { quote: Quote }) {
  const stats = [
    ['Eröffnung', price(quote.open)], ['Tageshoch', price(quote.high)],
    ['Tagestief', price(quote.low)],
    ...(quote.regularClose ? [['Schluss (IEX)', price(quote.regularClose)]] : []),
    ['Vortag', price(quote.previousClose)],
    [quote.symbol === bitcoin ? 'Volumen (BTC)' : 'Volumen',
      quote.symbol === bitcoin ? quote.volume?.toLocaleString('de-DE', { maximumFractionDigits: 6 }) ?? '—' : volume(quote.volume)],
  ]
  return (
    <dl className="daily-stats" data-close={!!quote.regularClose}>
      {stats.map(([label, value]) => (
        <div key={label}>
          <dt className="muted">{label}</dt>
          <dd className="tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

function liveBar(history: HistoryData | undefined, quote: Quote): Bar | undefined {
  const last = history?.bars.at(-1)
  const session = history?.session
  const { price, updatedAt } = quote
  if (!last || !history || !session || !price || !updatedAt || quote.cached ||
      phaseAt(session, updatedAt) === 'closed') return
  const start = session.preOpen ?? session.open
  const bucket = history.interval
    ? start + Math.floor((updatedAt - start) / history.interval) * history.interval
    : last.time >= start ? last.time : start
  if (bucket < last.time) return
  return { time: bucket, price, updatedAt, volume: bucket === last.time ? last.volume : 0,
    feed: quote.feed, phase: phaseAt(session, updatedAt) }
}

export function StockDetail({ quote, configured, warning, phase, session, euro, live, saved, saving, onSave, light }: Props) {
  const [period, setPeriod] = useState<Period>('1M')
  const isBitcoin = quote.symbol === bitcoin
  const [showVolume, setVolume] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [hover, setHover] = useState<Bar>()
  const [history, setHistory] = useState<{ key: string; result: HistoryData }>()
  const [retry, setRetry] = useState(0)
  const key = quote.symbol + period + retry
  const result = history?.key === key ? history.result : undefined
  const bars = result?.bars
  const latest = useMemo(() => liveBar(result, quote), [result, quote])

  useEffect(() => {
    const controller = new AbortController()
    setHover(undefined)
    let timer: number
    async function refresh() {
      try {
        const result = await historyFor(quote.symbol, period, controller.signal)
        if (!controller.signal.aborted) setHistory({ key, result })
      } catch {
        if (!controller.signal.aborted) setHistory(previous => ({
          key, result: { bars: previous?.key === key ? previous.result.bars : [], interval: 0,
            warning: 'Der Chart konnte nicht aktualisiert werden.' },
        }))
      } finally {
        if (!controller.signal.aborted && configured) timer = window.setTimeout(refresh, 60_000)
      }
    }
    refresh()
    return () => { controller.abort(); clearTimeout(timer) }
  }, [quote.symbol, period, key, phase, configured])

  useEffect(() => {
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') setExpanded(false) }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [])

  const last = bars?.at(-1)
  const current = (bars && hover?.price) ?? quote.price ?? last?.price
  const base = bars?.[0]?.price
  const delta = current && base ? current - base : 0
  const updated = quote.updatedAt ?? last?.time
  const pricePhase = hover?.phase ?? (session && updated ? phaseAt(session, updated) : undefined)
  const feed = hover?.feed ?? quote.feed ?? last?.feed
  const delayed = !hover && feed === 'sip' && quote.delayed
  const realtime = live && !hover && !quote.cached && feed !== 'sip' &&
    (isBitcoin || (phase && phase !== 'closed' && pricePhase === phase))
  const setup = !configured && !last && !quote.price
  const notice = warning && result?.warning?.startsWith(warning)
    ? result.warning : [warning, result?.warning].filter(Boolean).join(' ')
  const Arrow = delta >= 0 ? ArrowUpRight : ArrowDownRight
  return (
    <main className={expanded ? 'detail expanded' : 'detail'}>
      <div className="flex items-center gap-3.5">
        <StockLogo symbol={quote.symbol} large />
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <h1 className="truncate">{quote.name}</h1>
            <span className="ticker-tag">{quote.symbol}</span>
          </div>
          <div className="exchange muted">
            {isBitcoin ? 'Alpaca Crypto · USD' : <>
              {quote.exchange && <>{quote.exchange} · </>}USD · {feed === 'sip' ? 'SIP' : 'IEX'}
              {(pricePhase === 'pre' || pricePhase === 'post') && ' · ' + labels[pricePhase]}
              {!hover && !quote.cached && !delayed && phase === 'closed' && quote.price && ' · Letzter Kurs'}
              {delayed && <span title="Alpaca Basic liefert SIP-Kurse mit mindestens 15 Minuten Verzögerung"> · ≥ 15 Min. verzögert</span>}
            </>}
            {realtime && <span className="gain"> · Live</span>}
          </div>
        </div>
        <button className="watch-toggle ml-auto flex items-center justify-center gap-2"
          disabled={saving} aria-pressed={saved}
          aria-label={saved ? 'Aus Watchlist entfernen' : 'Zur Watchlist hinzufügen'}
          title={saved ? 'Aus Watchlist entfernen' : 'Zur Watchlist hinzufügen'} onClick={onSave}>
          {saved ? <Bookmark size={17} fill="currentColor" className="gain" /> : <Plus size={17} />}
          <span>{saved ? 'In Watchlist' : 'Zur Watchlist'}</span>
        </button>
      </div>
      <div className="quote">
        <div className="price-pair flex items-center flex-wrap">
          <div className="headline-price tabular-nums">{price(current)}</div>
          {current !== undefined && <EuroValue usd={current} rate={euro} />}
        </div>
        <div className="performance flex items-center flex-wrap gap-y-1">
          {current && base ? <>
            <span className={`flex items-center gap-1 tabular-nums ${delta >= 0 ? 'gain' : 'loss'}`}>
              <Arrow size={19} strokeWidth={2.4} />{sign(delta)}{price(delta)} ({percent(change(current, base))})
            </span>
            <span className="muted">{hover ? pointLabel(hover.updatedAt ?? hover.time) :
              isBitcoin && period === '1T' ? '24 Stunden' : captions[period]}</span>
          </> : null}
          {updated && <span className="muted last-update">{quote.cached ? 'Gespeichert' : 'Stand'} · {pointLabel(updated)}</span>}
        </div>
      </div>
      {!setup && notice && <div role="status" className="market-warning">{notice}</div>}
      {!isBitcoin && period === '1T' && result?.session &&
        <TradingHours day={result.session} active={hover?.phase ?? phase} />}
      <div className="chart-area relative">
        {bars?.length ? (
          <PriceChart bars={bars} latest={latest} period={period} light={light} showVolume={showVolume} onHover={setHover} />
        ) : setup ? (
          <section className="setup absolute inset-0 flex flex-col items-center justify-center text-center" role="status">
            <KeyRound size={25} className="gain" />
            <h2>Alpaca verbinden</h2>
            <p>Die API-Schlüssel fehlen. Trage sie in die Datei <code>.env</code> neben <code>compose.yaml</code> ein und starte das Dashboard erneut.</p>
            <code className="command">docker compose up --build -d</code>
          </section>
        ) : (
          <div className="absolute inset-0 grid place-items-center muted text-sm">
            {bars ? <button onClick={() => setRetry(retry + 1)}>Keine Kurse verfügbar. Erneut versuchen</button>
              : 'Kursdaten laden …'}
          </div>
        )}
      </div>
      <div className="chart-tools flex items-center justify-between">
        <div className="periods flex" role="group" aria-label="Zeitraum">
          {periods.map(value => (
            <button key={value} aria-pressed={value === period} onClick={() => setPeriod(value)}>
              {value}
            </button>
          ))}
        </div>
        <div className="toggles flex items-center">
          <button role="switch" aria-checked={showVolume} onClick={() => setVolume(!showVolume)}
            className="flex items-center gap-2" aria-label="Handelsvolumen">
            <ChartNoAxesColumn size={17} /> Volumen <span className="switch" />
          </button>
          <span className="divider" />
          <button className="icon-btn" onClick={() => setExpanded(!expanded)}
            aria-label={expanded ? 'Chart verkleinern' : 'Chart vergrößern'}
            title={expanded ? 'Chart verkleinern (Esc)' : 'Chart vergrößern'}>
            {expanded ? <Minimize size={18} /> : <Maximize size={18} />}
          </button>
        </div>
      </div>
      {!expanded && <DailyStats quote={quote} />}
    </main>
  )
}
