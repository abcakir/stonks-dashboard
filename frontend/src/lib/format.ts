import type { Period } from '../../../shared/market'

const decimals = new Intl.NumberFormat('de-DE', {
  minimumFractionDigits: 2, maximumFractionDigits: 2,
})
const millions = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 2 })
export const price = (value?: number) => value === undefined ? '—' : decimals.format(value) + ' $'
export const sign = (value: number) => value > 0 ? '+' : ''
export const percent = (value: number) => sign(value) + decimals.format(value) + ' %'
export const change = (value: number, base: number) => (value - base) / base * 100
export function volume(value?: number) {
  if (value === undefined) return '—'
  return value >= 1e6 ? millions.format(value / 1e6) + ' Mio.' : value.toLocaleString('de-DE')
}

export const captions: Record<Period, string> = {
  '1T': '1 Handelstag', '1W': '1 Woche', '1M': '1 Monat', '3M': '3 Monate',
  '6M': '6 Monate', YTD: 'Seit Jahresbeginn', '1J': '1 Jahr', '5J': '5 Jahre', MAX: 'Maximal',
}

const timestamp = new Intl.DateTimeFormat('de-DE', {
  timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric',
  hour: '2-digit', minute: '2-digit', second: '2-digit', timeZoneName: 'short',
})

export const pointLabel = (time: number) => timestamp.format(time * 1000)
