import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, Check, Menu, Moon, Search as SearchIcon, Sun, Trophy, X } from 'lucide-react'
import { bitcoin, type Instrument } from '../../shared/market'
import type { Region } from '../../shared/rankings'
import { Search } from './components/Search'
import { Watchlist } from './components/Watchlist'
import { StockDetail } from './components/StockDetail'
import { Top50 } from './components/Top50'
import { reorderWatchlist, updateWatchlist } from './lib/api'
import { useDashboard } from './lib/useDashboard'
import mark from './mark.svg'

function currentRegion(): Region | undefined {
  if (location.hash === '#top-50' || location.hash === '#top-50/weltweit') return 'world'
  if (location.hash === '#top-50/usa') return 'us'
}

export default function App() {
  const [region, setRegion] = useState(currentRegion)
  const [filter, setFilter] = useState('')
  const [light, setLight] = useState(() => localStorage.getItem('theme') === 'light')
  const [selected, setSelected] = useState('NVDA')
  const { data, setWatchlist, stream, cryptoStream, networkError } = useDashboard(selected)
  const [notice, setNotice] = useState<{ text: string; error?: boolean }>()
  const [adding, setAdding] = useState(false)
  const [saving, setSaving] = useState(false)
  const [pendingOrder, setPendingOrder] = useState<string[]>()
  const search = useRef<HTMLInputElement>(null)
  const drawer = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    if (!notice || notice.error) return
    const timer = window.setTimeout(() => setNotice(undefined), 3500)
    return () => clearTimeout(timer)
  }, [notice])

  useEffect(() => {
    function navigate() {
      setRegion(currentRegion())
      setFilter('')
      setAdding(false)
      window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', navigate)
    return () => window.removeEventListener('hashchange', navigate)
  }, [])

  if (!data) return (
    <div className="grid min-h-dvh place-content-center gap-4 text-center">
      {networkError ? 'Das Dashboard konnte nicht geladen werden.' : 'Kurse laden …'}
      {networkError && <button className="gain" onClick={() => location.reload()}>Erneut versuchen</button>}
    </div>
  )
  const quote = data.quotes.find(item => item.symbol === selected) ??
    { symbol: selected, name: selected, exchange: '', sparkline: [] }
  const saved = data.watchlist.includes(selected)
  const isBitcoin = !region && selected === bitcoin
  const isOpen = networkError ? null : isBitcoin || data.isOpen
  const phase = networkError || isBitcoin ? undefined : data.phase
  const extendedLabel = phase === 'pre' ? 'Vorbörse' : phase === 'post' ? 'Nachbörse' : undefined
  const feed = isBitcoin ? cryptoStream : stream
  const streamWarning = feed.state === 'auth' ? 'Alpaca-Anmeldung fehlgeschlagen. Prüfe deine Schlüssel.'
    : feed.state === 'retry' ? 'Live-Verbindung unterbrochen. Neuer Verbindungsversuch läuft.'
    : !isBitcoin && stream.state === 'live' && data.quotes.some(q => q.symbol !== bitcoin && !stream.symbols.includes(q.symbol))
      ? 'Für Titel außerhalb der 30 Live-Abos werden Kurse regelmäßig abgerufen.' : undefined
  const warning = networkError ? 'Backend nicht erreichbar. Kurse können veraltet sein.' : data.warning || streamWarning

  async function changeWatchlist(symbol: string, add: boolean, instrument?: Instrument) {
    if (!data || saving) return
    if (add && data.watchlist.includes(symbol)) {
      setNotice({ text: symbol + ' ist schon in deiner Watchlist.' })
      return
    }
    setSaving(true)
    setNotice(undefined)
    try {
      const watchlist = await updateWatchlist(symbol, add)
      setWatchlist(watchlist, add ? instrument : undefined)
      setNotice({ text: symbol + (add ? ' zur Watchlist hinzugefügt' : ' aus der Watchlist entfernt') })
    } catch {
      setNotice({ text: 'Watchlist konnte nicht gespeichert werden. Bitte erneut versuchen.', error: true })
    } finally {
      setSaving(false)
    }
  }

  function toggleStock(symbol: string) {
    return changeWatchlist(symbol, !data?.watchlist.includes(symbol))
  }

  async function changeOrder(order: string[]) {
    if (saving) return
    setSaving(true)
    setPendingOrder(order)
    setNotice(undefined)
    try {
      setWatchlist(await reorderWatchlist(order))
    } catch {
      setNotice({ text: 'Reihenfolge konnte nicht gespeichert werden. Bitte erneut versuchen.', error: true })
    } finally {
      setPendingOrder(undefined)
      setSaving(false)
    }
  }

  function select(symbol: string) {
    setSelected(symbol)
    drawer.current?.close()
    if (region) location.hash = 'markt'
  }

  const watchProps = {
    quotes: (pendingOrder ?? data.watchlist).map(symbol => data.quotes.find(item => item.symbol === symbol) ??
      { symbol, name: symbol, exchange: '', sparkline: [] }),
    selected, onSelect: select, onReorder: changeOrder,
    onAdd: () => {
      drawer.current?.close()
      setAdding(true)
      search.current?.focus()
    },
    saving,
  }
  const themeLabel = light ? 'Dunklen Modus aktivieren' : 'Hellen Modus aktivieren'
  return (
    <div className={region ? 'app ranking-view' : 'app'} data-theme={light ? 'light' : 'dark'}>
      <header className="topbar flex items-center">
        <a href="#markt" className="brand flex items-center gap-2" aria-label="Zum Dashboard">
          <img src={mark} width={34} height={34} alt="" />Stonks
        </a>
        {region ? (
          <div className="search relative">
            <div className="search-field flex items-center gap-3">
              <SearchIcon size={18} />
              <input aria-label="Top 50 filtern" placeholder="Top 50 filtern" value={filter}
                onChange={event => setFilter(event.target.value)} onKeyDown={event => {
                  if (event.key === 'Escape') setFilter('')
                }} />
              {filter && <button onClick={() => setFilter('')} aria-label="Filter löschen"><X size={16} /></button>}
            </div>
          </div>
        ) : <>
          <button className="mobile-menu icon-btn" aria-label="Watchlist öffnen"
            onClick={() => {
              drawer.current?.showModal()
              drawer.current?.querySelector('[aria-current=true]')?.scrollIntoView({ block: 'nearest' })
            }}><Menu size={22} /></button>
          <Search input={search} quotes={data.quotes} adding={adding} watchlist={data.watchlist}
            onClose={() => setAdding(false)} onSelect={instrument => {
              select(instrument.symbol)
              if (adding) void changeWatchlist(instrument.symbol, true, instrument)
            }} />
        </>}
        <div className="top-actions ml-auto flex items-center">
          <a className="ranking-link" href={region ? '#markt' : '#top-50'}
            aria-label={region ? 'Zurück zum Dashboard' : 'Top 50 nach Marktkapitalisierung'}>
            {region ? <><ArrowLeft size={16} /><span>Dashboard</span></> : <><Trophy size={15} />Top 50</>}
          </a>
          <span className="market-status" data-open={extendedLabel ? 'extended' : isOpen ?? 'unknown'}
            title={isBitcoin ? 'Bitcoin handelt rund um die Uhr' : 'US-Handel mit Vor- und Nachbörse von 07:30 bis 23:00 Uhr deutscher Zeit'}>
            {isBitcoin ? 'Krypto 24/7' : extendedLabel ?? <><span>Markt&nbsp;</span>{isOpen === null ? 'unbekannt' : isOpen ? 'geöffnet' : 'geschlossen'}</>}
          </span>
          <span className="divider" />
          <button className="icon-btn" aria-label={themeLabel} title={themeLabel} onClick={() => {
            localStorage.setItem('theme', light ? 'dark' : 'light')
            setLight(!light)
          }}>
            {light ? <Moon size={20} /> : <Sun size={21} />}
          </button>
        </div>
      </header>
      {region ? <Top50 region={region} filter={filter} euro={data.euro} watchlist={data.watchlist}
        onSelect={select} onToggle={toggleStock} saving={saving} /> : <>
        <aside><Watchlist {...watchProps} /></aside>
        <dialog ref={drawer} aria-label="Watchlist" onClick={e => {
          if (e.target === e.currentTarget) drawer.current?.close()
        }}>
          <Watchlist {...watchProps} onClose={() => drawer.current?.close()} />
        </dialog>
        <StockDetail quote={quote} saved={saved} saving={saving} onSave={() => toggleStock(selected)}
          light={light} configured={data.configured} warning={warning} phase={phase}
          session={isBitcoin ? undefined : data.session} euro={data.euro}
          live={feed.state === 'live' && feed.symbols.includes(selected)} />
      </>}
      {notice && <div className="watch-notice" role={notice.error ? 'alert' : 'status'}>
        {!notice.error && <Check size={17} className="gain" />}
        {notice.text}
        <button aria-label="Meldung schließen" className="muted" onClick={() => setNotice(undefined)}><X size={15} /></button>
      </div>}
    </div>
  )
}
