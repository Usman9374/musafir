import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export const pkr = (n: number | null | undefined) =>
  n == null ? '—' : `PKR ${Math.round(n).toLocaleString('en-PK')}`

export const shortPkr = (n: number) =>
  n >= 1000 ? `${+(n / 1000).toFixed(n >= 100000 ? 0 : 1)}k` : `${n}`

export function fmtDate(s?: string | null) {
  if (!s) return ''
  const d = new Date(s.length <= 10 ? `${s}T00:00:00` : s)
  return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
}

export function fmtDateTime(s?: string | null) {
  if (!s) return ''
  return new Date(s).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}

export const titleCase = (s: string) => s.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
