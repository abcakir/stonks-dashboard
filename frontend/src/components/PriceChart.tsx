import { useLayoutEffect, useRef } from 'react'
import {
  BaselineSeries, ColorType, createChart, HistogramSeries, LastPriceAnimationMode,
  LineStyle, TickMarkType, type Time, type UTCTimestamp,
} from 'lightweight-charts'
import type { Bar, Period } from '../../../shared/market'
import { change, pointLabel, sign } from '../lib/format'

interface Props {
  bars: Bar[]
  latest?: Bar
  period: Period
  light: boolean
  showVolume: boolean
  onHover: (bar?: Bar) => void
}

const dateFormat = (options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', ...options })
const hour = dateFormat({ hour: '2-digit', minute: '2-digit' })
const day = dateFormat({ day: 'numeric', month: 'short' })
const month = dateFormat({ month: 'short', year: '2-digit' })
const year = dateFormat({ year: 'numeric' })
const axis = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 2 })

export function PriceChart({ bars, latest, period, light, showVolume, onHover }: Props) {
  const element = useRef<HTMLDivElement>(null)
  const toggleVolume = useRef<(show: boolean) => void>(null)
  const load = useRef<(bars: Bar[]) => void>(null)
  const update = useRef<(bar: Bar) => void>(null)

  useLayoutEffect(() => {
    const css = getComputedStyle(element.current!)
    const color = (key: string) => css.getPropertyValue('--' + key).trim()
    const chart = createChart(element.current!, {
      layout: {
        background: { type: ColorType.Solid, color: color('bg') },
        textColor: color('axis'), fontFamily: 'Inter Variable, sans-serif', fontSize: 12,
      },
      grid: {
        vertLines: { visible: false },
        horzLines: { color: color('grid') },
      },
      rightPriceScale: {
        borderVisible: false, entireTextOnly: true,
      },
      timeScale: {
        borderVisible: false, timeVisible: ['1T', '1W', '1M'].includes(period), secondsVisible: false,
        minBarSpacing: 0.01, rightOffsetPixels: 14, fixLeftEdge: true,
        allowBoldLabels: false,
        tickMarkFormatter: (time: Time, type: TickMarkType) => {
          const instant = Number(time) * 1000
          if (period === '1T' || type === TickMarkType.Time) return hour.format(instant)
          if (type === TickMarkType.Year) return year.format(instant)
          if (type === TickMarkType.Month && ['1J', '5J', 'MAX'].includes(period)) return month.format(instant)
          return day.format(instant)
        },
      },
      localization: {
        locale: 'de-DE',
        timeFormatter: (time: Time) => pointLabel(Number(time)),
      },
      crosshair: {
        vertLine: { color: color('guide'), style: LineStyle.Dashed, labelVisible: false },
        horzLine: { visible: false, labelVisible: false },
      },
      handleScroll: { vertTouchDrag: false },
    })

    const baseline = chart.addSeries(BaselineSeries, {
      baseValue: { type: 'price', price: 0 },
      topLineColor: color('green'), bottomLineColor: color('red'),
      topFillColor1: 'rgba(20, 214, 149, 0.27)', topFillColor2: 'rgba(20, 214, 149, 0.008)',
      bottomFillColor1: 'rgba(255, 75, 96, 0.01)', bottomFillColor2: 'rgba(255, 75, 96, 0.24)',
      relativeGradient: true, lineWidth: 2, priceLineVisible: false, lastValueVisible: false,
      lastPriceAnimation: matchMedia('(prefers-reduced-motion: reduce)').matches
        ? LastPriceAnimationMode.Disabled : LastPriceAnimationMode.Continuous,
      priceFormat: {
        type: 'custom', minMove: 0.01,
        formatter: (value: number) => sign(value) + axis.format(value) + ' %',
      },
    })
    baseline.createPriceLine({
      price: 0, color: color('guide'), lineWidth: 1,
      lineStyle: LineStyle.Dashed, axisLabelVisible: false,
    })
    const histogram = chart.addSeries(HistogramSeries, {
      priceScaleId: 'volume', visible: false, lastValueVisible: false,
      priceLineVisible: false, priceFormat: { type: 'volume' },
    })
    histogram.priceScale().applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } })
    let start: number
    const byTime = new Map<number, Bar>()
    load.current = values => {
      const initial = !byTime.size
      byTime.clear()
      start = values[0].price
      values.forEach(bar => byTime.set(bar.time, bar))
      baseline.setData(values.map(bar => ({
        time: bar.time as UTCTimestamp, value: change(bar.price, start),
      })))
      histogram.setData(values.map((bar, i) => ({
        time: bar.time as UTCTimestamp, value: bar.volume,
        color: bar.price >= (values[i - 1]?.price ?? start)
          ? 'rgba(20, 201, 140, 0.40)' : 'rgba(255, 81, 103, 0.40)',
      })))
      if (initial) chart.timeScale().fitContent()
    }
    update.current = bar => {
      byTime.set(bar.time, bar)
      baseline.update({ time: bar.time as UTCTimestamp, value: change(bar.price, start) })
    }
    toggleVolume.current = visible => {
      histogram.applyOptions({ visible })
      baseline.priceScale().applyOptions({ scaleMargins: { top: 0.1, bottom: visible ? 0.23 : 0.125 } })
    }
    chart.subscribeCrosshairMove(event => onHover(byTime.get(Number(event.time))))
    const reset = () => {
      baseline.priceScale().applyOptions({ autoScale: true })
      chart.timeScale().fitContent()
    }
    chart.subscribeDblClick(reset)
    const resize = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      chart.resize(width, height)
      reset()
    })
    resize.observe(element.current!)
    return () => {
      resize.disconnect()
      toggleVolume.current = null
      update.current = null
      load.current = null
      chart.remove()
    }
  }, [period, light, onHover])

  useLayoutEffect(() => { load.current?.(bars) }, [bars, period, light])
  useLayoutEffect(() => { if (latest) update.current?.(latest) }, [bars, latest, period, light])
  useLayoutEffect(() => {
    toggleVolume.current?.(showVolume)
  }, [bars, period, light, showVolume])

  return <div ref={element} className="absolute inset-0" aria-label="Kursverlauf in Prozent" />
}
