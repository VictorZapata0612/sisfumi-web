export type RecurrencePreviewConfig = {
  unit?: string
  interval?: number
  startDate?: string
  visitsPerPeriod?: number
  preferredDays?: number[]
  allowWeekends?: boolean
}

export function getRecurrencePreviewDates(recurrence?: RecurrencePreviewConfig, limit = 5) {
  if (!recurrence?.startDate || !/^\d{4}-\d{2}-\d{2}$/.test(recurrence.startDate)) return []
  const anchor = new Date(`${recurrence.startDate}T00:00:00Z`)
  const todayLabel = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date())
  const today = new Date(`${todayLabel}T00:00:00Z`)
  if (Number.isNaN(anchor.getTime())) return []
  const unit = recurrence.unit === 'WEEK' ? 'WEEK' : 'MONTH'
  const interval = Math.max(1, Number(recurrence.interval) || 1)
  const countPerPeriod = Math.max(1, Math.min(20, Number(recurrence.visitsPerPeriod) || 1))
  const allowWeekends = recurrence.allowWeekends === true
  const preferredDays = recurrence.preferredDays || []
  const floorPeriod = (date: Date) => unit === 'MONTH'
    ? new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1))
    : new Date(date.getTime() - ((date.getUTCDay() + 6) % 7) * 86400000)
  const first = floorPeriod(anchor)
  const preview: string[] = []
  for (let periodIndex = 0; periodIndex < 24 && preview.length < limit; periodIndex++) {
    const period = unit === 'MONTH'
      ? new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + periodIndex * interval, 1))
      : new Date(first.getTime() + periodIndex * interval * 7 * 86400000)
    if (period > new Date(today.getTime() + 370 * 86400000)) break
    const end = unit === 'MONTH' ? new Date(Date.UTC(period.getUTCFullYear(), period.getUTCMonth() + 1, 0)) : new Date(period.getTime() + 6 * 86400000)
    const days = Math.round((end.getTime() - period.getTime()) / 86400000) + 1
    const available = Array.from({ length: days }, (_, index) => new Date(period.getTime() + index * 86400000))
      .filter((day) => day >= anchor && (allowWeekends || ![0, 6].includes(day.getUTCDay())))
    for (let visitIndex = 0; visitIndex < countPerPeriod && available.length && preview.length < limit; visitIndex++) {
      const preferred = preferredDays[visitIndex]
      const offset = preferred === undefined
        ? Math.round(((visitIndex + 1) * (days + 1)) / (countPerPeriod + 1)) - 1
        : Math.min(days - 1, preferred - (unit === 'MONTH' ? 1 : 0))
      let target = period.getTime() + offset * 86400000
      const weekday = new Date(target).getUTCDay()
      if (!allowWeekends && [0, 6].includes(weekday)) {
        const monday = target + (weekday === 6 ? 2 : 1) * 86400000
        if (monday <= end.getTime()) target = monday
      }
      const nearestIndex = available.reduce((best, day, index) => Math.abs(day.getTime() - target) <= Math.abs(available[best]!.getTime() - target) ? index : best, 0)
      const [chosen] = available.splice(nearestIndex, 1)
      if (chosen && chosen >= today) preview.push(chosen.toISOString().slice(0, 10))
    }
  }
  return preview
}
