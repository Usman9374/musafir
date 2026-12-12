// Form checks shown before anything is sent. The backend runs the same checks (app/schemas.py)
// and answers 422 with a plain sentence if something still slips through.

export const LIMITS = { maxBudget: 10_000_000, maxDays: 30, maxTravellers: 20, maxDestinations: 6, maxDaysAhead: 365 }

const PLACE = /^[A-Za-z][A-Za-z .'-]{1,59}$/
const todayIso = () => new Date().toLocaleDateString('en-CA') // YYYY-MM-DD in local time

export function checkPlace(v: string, what: string): string | null {
  if (!v.trim()) return null
  return PLACE.test(v.trim()) ? null : `${what} should be a place name (letters only, 2 to 60 characters).`
}

export function checkWhole(v: string, what: string, min: number, max: number): string | null {
  if (v === '') return null
  const n = Number(v)
  if (!Number.isInteger(n)) return `${what} must be a whole number.`
  if (n < min || n > max) return `${what} must be between ${min.toLocaleString()} and ${max.toLocaleString()}.`
  return null
}

export function checkDate(v: string): string | null {
  if (!v) return null
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v))) return 'Start date is not a real date.'
  if (v < todayIso()) return 'Start date cannot be in the past.'
  const max = new Date()
  max.setDate(max.getDate() + LIMITS.maxDaysAhead)
  if (v > max.toLocaleDateString('en-CA')) return 'Start date must be within a year from today.'
  return null
}

export interface TripFormValues {
  goal: string
  origin: string
  dests: string[]
  days: string
  budget: string
  travellers: string
  startDate: string
}

/** All problems with the New Trip form, in the order the fields appear. */
export function checkTripForm(f: TripFormValues): string[] {
  const out: (string | null)[] = []
  if (f.goal.trim() && !/[A-Za-z]/.test(f.goal)) out.push('Describe the trip in words, like "5 days to Hunza".')
  if (f.goal.length > 2000) out.push('Keep the description under 2,000 characters.')
  out.push(checkPlace(f.origin, 'From'))
  f.dests.forEach((d) => out.push(checkPlace(d, `"${d}"`)))
  if (f.dests.length > LIMITS.maxDestinations) out.push(`Pick at most ${LIMITS.maxDestinations} places to visit.`)
  if (f.origin.trim() && f.dests.length && f.dests.every((d) => d.toLowerCase() === f.origin.trim().toLowerCase()))
    out.push('Where you go should be different from where you start.')
  out.push(checkWhole(f.days, 'Days', 1, LIMITS.maxDays))
  out.push(checkWhole(f.travellers, 'People', 1, LIMITS.maxTravellers))
  out.push(checkWhole(f.budget, 'Budget', 0, LIMITS.maxBudget))
  if (f.budget !== '' && Number(f.budget) > 0 && Number(f.budget) < 1000) out.push('Budget looks too small. Enter it in rupees, like 80000.')
  out.push(checkDate(f.startDate))
  return out.filter((x): x is string => !!x)
}

/** Checks one preference before it is saved on the Preferences page. */
export function checkPreference(key: string, raw: string): string | null {
  const v = raw.trim()
  if (!v) return 'Enter a value.'
  switch (key) {
    case 'home_city': return checkPlace(v, 'Home city')
    case 'stay_tier': return ['budget', 'standard', 'comfort', 'luxury'].includes(v.toLowerCase()) ? null : 'Use budget, standard, comfort or luxury.'
    case 'transport_mode': return ['own_car', 'hired_car', 'bus', 'flight'].includes(v.toLowerCase()) ? null : 'Use own_car, hired_car, bus or flight.'
    case 'travellers': return checkWhole(v, 'Travellers', 1, LIMITS.maxTravellers)
    case 'max_drive_hours': {
      const n = Number(v)
      return Number.isFinite(n) && n >= 1 && n <= 16 ? null : 'Drive hours must be a number from 1 to 16.'
    }
    case 'interests': {
      const items = v.split(',').map((s) => s.trim()).filter(Boolean)
      if (!items.length || items.length > 10) return 'Add 1 to 10 interests, separated by commas.'
      return items.some((s) => s.length > 30) ? 'Each interest must be 30 characters or less.' : null
    }
  }
  return null
}
