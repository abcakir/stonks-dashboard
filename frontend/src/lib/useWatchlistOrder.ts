import { useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react'

interface Drag {
  from: number
  to: number
  offset: number
  step: number
}

export function useWatchlistOrder(symbols: string[], enabled: boolean, onReorder: (order: string[]) => void) {
  const [drag, setDrag] = useState<Drag>()
  const cancel = useRef<() => void>(undefined)
  const suppressClick = useRef(false)
  const order = symbols.join(',')

  // Price updates may re-render the list while dragging. Only a changed order invalidates the indices.
  useLayoutEffect(() => () => cancel.current?.(), [enabled, order])

  function move(from: number, to: number) {
    if (from === to || to < 0 || to >= symbols.length) return
    const next = [...symbols]
    next.splice(from, 1)
    next.splice(to, 0, symbols[from])
    onReorder(next)
  }

  function start(event: PointerEvent<HTMLButtonElement>, from: number) {
    if (!event.isPrimary || event.button !== 0 || cancel.current) return
    suppressClick.current = false
    if (!enabled || (event.pointerType === 'touch' && !(event.target as Element).closest('.watch-handle'))) return
    const row: HTMLButtonElement = event.currentTarget
    const list = row.parentElement!
    const step = list.children[1].getBoundingClientRect().top - list.children[0].getBoundingClientRect().top
    const startY = event.clientY
    const startScroll = list.scrollTop
    const controller = new AbortController()
    const { signal } = controller
    const id = event.pointerId
    let y = startY
    let to = from
    let frame = 0
    row.setPointerCapture(id)

    function update() {
      cancelAnimationFrame(frame)
      const { top, bottom } = list.getBoundingClientRect()
      const previous = list.scrollTop
      if (y < top + 32) list.scrollTop -= 8
      else if (y > bottom - 32) list.scrollTop += 8
      if (previous !== list.scrollTop) frame = requestAnimationFrame(update)
      const distance = y - startY + list.scrollTop - startScroll
      const offset = Math.max(-from * step, Math.min(distance, (symbols.length - 1 - from) * step))
      to = from + Math.round(offset / step)
      setDrag({ from, to, offset, step })
    }

    function stop() {
      controller.abort()
      cancelAnimationFrame(frame)
      cancel.current = undefined
      if (row.hasPointerCapture(id)) row.releasePointerCapture(id)
      setDrag(undefined)
    }

    cancel.current = stop
    row.addEventListener('pointermove', e => {
      if (e.pointerId !== id) return
      y = e.clientY
      if (!suppressClick.current && Math.abs(y - startY) < 5) return
      suppressClick.current = true
      update()
    }, { signal })
    row.addEventListener('pointerup', e => {
      if (e.pointerId !== id) return
      stop()
      if (suppressClick.current) move(from, to)
    }, { signal })
    row.addEventListener('lostpointercapture', stop, { signal })
    row.addEventListener('pointercancel', stop, { signal })
    window.addEventListener('blur', stop, { signal })
    window.addEventListener('keydown', e => {
      if (e.key === 'Escape') { e.preventDefault(); stop() }
    }, { signal })
  }

  return function rowProps(index: number) {
    const moving = drag?.from === index
    let offset = 0
    if (drag) {
      if (moving) offset = drag.offset
      else if (drag.from < index && index <= drag.to) offset = -drag.step
      else if (drag.to <= index && index < drag.from) offset = drag.step
    }
    return {
      'aria-keyshortcuts': enabled ? 'Alt+ArrowUp Alt+ArrowDown' : undefined,
      'data-moving': moving || undefined,
      style: drag ? { transform: 'translateY(' + offset + 'px)' } : undefined,
      onPointerDown: (e: PointerEvent<HTMLButtonElement>) => start(e, index),
      onClickCapture: (e: MouseEvent) => {
        if (e.detail && suppressClick.current) e.stopPropagation()
      },
      onKeyDown: (e: KeyboardEvent<HTMLButtonElement>) => {
        if (!enabled || !e.altKey || !['ArrowUp', 'ArrowDown'].includes(e.key)) return
        e.preventDefault()
        if (cancel.current) return
        const row = e.currentTarget
        move(index, index + (e.key === 'ArrowUp' ? -1 : 1))
        requestAnimationFrame(() => { row.focus({ preventScroll: true }); row.scrollIntoView({ block: 'nearest' }) })
      },
    }
  }
}
