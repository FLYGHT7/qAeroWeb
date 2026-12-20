import { formatNumber } from './language.ts'

const format = (value: number, digits: number) =>
  formatNumber(value, { minimumFractionDigits: digits, maximumFractionDigits: digits })

/** Distance in meters or kilometers, and in nautical miles. */
export function distanceText(meters: number): string {
  const metric = meters < 1000 ? `${format(meters, 0)} m` : `${format(meters / 1000, meters < 100_000 ? 2 : 1)} km`
  return `${metric} · ${format(meters / 1852, meters < 185_200 ? 2 : 1)} NM`
}
