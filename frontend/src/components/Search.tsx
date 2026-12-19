import { useEffect, useRef, useState, type RefObject } from 'react'
import { Check, Plus, Search as SearchIcon, X } from 'lucide-react'
import type { Instrument, Quote } from '../../../shared/market'
import { searchStocks } from '../lib/api'
import { price } from '../lib/format'
import { StockLogo } from './StockLogo'

interface Props {
  quotes: Quote[]
  adding: boolean
  watchlist: string[]
  onSelect: (instrument: Instrument) => void
  onClose: () => void
  input: RefObject<HTMLInputElement | null>
}

export function Search({ quotes, onSelect, input, adding, watchlist, onClose }: Props) {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const list = useRef<HTMLDivElement>(null)
  const [results, setResults] = useState<Instrument[]>([])
  const [loading, setLoading] = useState(false)
  const [warning, setWarning] = useState('')
  const pendingEnter = useRef(false)
  const matches = query.trim() ? results : adding ? quotes.filter(q => !watchlist.includes(q.symbol)) : quotes

  useEffect(() => {
    if (!query.trim() || !open) return
    const controller = new AbortController()
    setLoading(true)
    const timer = setTimeout(async () => {
      try {
        const response = await searchStocks(query, controller.signal)
        if (controller.signal.aborted) return
        const first = response.results[0]
        const term = query.trim().toUpperCase()
        if (pendingEnter.current && first && (first.symbol === term || first.name.toUpperCase() === term)) {
          select(first)
          return
        }
        pendingEnter.current = false
        setResults(response.results)
        setWarning(response.warning ?? '')
      } catch {
        if (!controller.signal.aborted) setWarning('Suche nicht erreichbar.')
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }, 200)
    return () => { controller.abort(); clearTimeout(timer) }
  }, [query, open])

  useEffect(() => {
    function focusSearch(e: KeyboardEvent) {
      if ((e.key === '/' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k'))
        && !document.querySelector('dialog[open]') && document.activeElement !== input.current) {
        e.preventDefault()
        input.current?.focus()
      }
    }
    window.addEventListener('keydown', focusSearch)
    return () => window.removeEventListener('keydown', focusSearch)
  }, [input])

  useEffect(() => {
    if (open) list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' })
  }, [active, open])

  function close() {
    pendingEnter.current = false
    onClose()
    setOpen(false)
    setQuery('')
    setWarning('')
    setResults([])
    setLoading(false)
    setActive(0)
  }

  function select(quote: Instrument) {
    onSelect(quote)
    input.current?.blur()
    close()
  }

  return (
    <div className="search relative" onBlur={e => {
      if (!e.currentTarget.contains(e.relatedTarget)) close()
    }}>
      <div className="search-field flex items-center gap-3">
        <SearchIcon size={18} />
        <input ref={input} type="text" role="combobox" aria-label="Aktien suchen"
          aria-expanded={open} aria-controls="results" autoComplete="off" spellCheck={false}
          aria-activedescendant={open && matches[active] ? 'result-' + active : undefined}
          placeholder={adding ? 'Name oder Ticker' : 'Aktien, ETFs, Bitcoin'} value={query} onFocus={() => setOpen(true)}
          onChange={e => {
            pendingEnter.current = false
            setResults([]); setWarning(''); setQuery(e.target.value); setActive(0); setOpen(true)
          }}
          onKeyDown={e => {
            if (e.key === 'Escape') input.current?.blur()
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault()
              if (matches[active]) select(matches[active])
              else if (query.trim()) pendingEnter.current = true
            }
            if (matches.length && ['ArrowDown', 'ArrowUp'].includes(e.key)) {
              e.preventDefault()
              const step = e.key === 'ArrowDown' ? 1 : -1
              setActive((active + step + matches.length) % matches.length)
            }
          }}
        />
        {open ? (
          <button aria-label="Suche schließen" onClick={() => { input.current?.blur(); close() }}>
            <X size={16} />
          </button>
        ) : <kbd>/</kbd>}
      </div>
      {open && (
        <div className="search-list" id="results" role="listbox" ref={list}>
          {adding && <div className="search-add-heading">
            <strong>Zur Watchlist hinzufügen</strong>
            {!query.trim() && <p className="muted">Suche nach Name oder Ticker und wähle einen Treffer aus.</p>}
          </div>}
          {matches.map((quote, i) => (
            <button type="button" role="option" key={quote.symbol} tabIndex={-1}
              id={'result-' + i} aria-selected={i === active}
              onMouseDown={e => e.preventDefault()} onClick={() => select(quote)}
              className="flex items-center w-full text-left gap-3 p-3 rounded-lg">
              <StockLogo symbol={quote.symbol} />
              <span className="min-w-0 flex-1 truncate"><b>{quote.symbol}</b> {quote.name}</span>
              {adding ? watchlist.includes(quote.symbol)
                ? <span className="search-action muted"><Check size={16} />In Watchlist</span>
                : <span className="search-action gain"><Plus size={16} />Hinzufügen</span>
                : <span>{query.trim() ? quote.exchange : price(quotes.find(q => q.symbol === quote.symbol)?.price)}</span>}
            </button>
          ))}
          {query.trim() && (warning || !matches.length) &&
            <p className="p-4 muted">{warning || (loading ? 'Suche läuft …' : 'Keine Treffer.')}</p>}
        </div>
      )}
    </div>
  )
}
