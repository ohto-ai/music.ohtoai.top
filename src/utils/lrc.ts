export interface LrcLine {
  timeMs: number
  text: string
  translation?: string
}

interface RawLine {
  timeMs: number
  text: string
}

function parseTimestamp(minutes: string, seconds: string, fraction?: string): number {
  const min = Number(minutes) || 0
  const sec = Number(seconds) || 0
  let ms = 0
  if (fraction) {
    if (fraction.length === 1) ms = Number(fraction) * 100
    else if (fraction.length === 2) ms = Number(fraction) * 10
    else ms = Number(fraction.slice(0, 3))
  }
  return min * 60_000 + sec * 1000 + ms
}

function parseRaw(text: string): { lines: RawLine[]; offset: number } {
  const lines: RawLine[] = []
  let offset = 0
  if (!text) return { lines, offset }

  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) continue

    const offsetMatch = /^\[offset:([+-]?\d+)\]$/i.exec(line)
    if (offsetMatch) {
      offset = Number(offsetMatch[1]) || 0
      continue
    }

    const stamps: number[] = []
    const stampRegex = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g
    let match: RegExpExecArray | null
    let textStart = 0
    while ((match = stampRegex.exec(line))) {
      stamps.push(parseTimestamp(match[1], match[2], match[3]))
      textStart = stampRegex.lastIndex
    }
    if (!stamps.length) continue
    const content = line.slice(textStart).trim()
    if (!content) continue
    for (const stamp of stamps) lines.push({ timeMs: stamp, text: content })
  }

  return { lines, offset }
}

function findNearest(lines: RawLine[], timeMs: number, tolerance = 450): string | undefined {
  let best: RawLine | null = null
  let bestDiff = Infinity
  for (const line of lines) {
    const diff = Math.abs(line.timeMs - timeMs)
    if (diff < bestDiff) {
      bestDiff = diff
      best = line
    }
  }
  return best && bestDiff <= tolerance ? best.text : undefined
}

export function parseLrc(lrc: string, translation?: string): LrcLine[] {
  const main = parseRaw(lrc)
  if (!main.lines.length) return []
  const sub = parseRaw(translation || '')

  const lines: LrcLine[] = main.lines.map((line) => ({
    timeMs: Math.max(0, line.timeMs + main.offset),
    text: line.text,
    translation: sub.lines.length ? findNearest(sub.lines, line.timeMs) : undefined,
  }))

  lines.sort((a, b) => a.timeMs - b.timeMs)

  const seen = new Set<string>()
  return lines.filter((line) => {
    const key = `${line.timeMs}:${line.text}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

export function activeLineIndex(lines: LrcLine[], timeMs: number): number {
  if (!lines.length) return -1
  let low = 0
  let high = lines.length - 1
  let result = -1
  while (low <= high) {
    const mid = (low + high) >> 1
    if (lines[mid].timeMs <= timeMs) {
      result = mid
      low = mid + 1
    } else {
      high = mid - 1
    }
  }
  return result
}

export function isSyncedLrc(lrc: string): boolean {
  return /\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?\]/.test(lrc || '')
}