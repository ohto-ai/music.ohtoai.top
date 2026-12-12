import type { SongSource } from '../types'

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00'
  const total = Math.floor(seconds)
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const secs = total % 60
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
  }
  return `${minutes}:${String(secs).padStart(2, '0')}`
}

export function formatTimeFromMs(ms: number): string {
  return formatTime((ms || 0) / 1000)
}

export function formatLongDuration(ms: number): string {
  if (!ms) return '0 分钟'
  const minutes = Math.round(ms / 60000)
  if (minutes < 60) return `${minutes} 分钟`
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return rest ? `${hours} 小时 ${rest} 分钟` : `${hours} 小时`
}

export function formatDate(timestamp: number): string {
  if (!timestamp) return ''
  const date = new Date(timestamp)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate(),
  ).padStart(2, '0')}`
}

export function sourceLabel(source: SongSource): string {
  if (source === 'netease') return '网易云'
  if (source === 'kugou') return '酷狗'
  return '本地'
}

export function sourceClass(source: SongSource): string {
  return `source-${source}`
}

export function normalizeText(value: string): string {
  return (value || '').toLowerCase().replace(/\s+/g, ' ').trim()
}

export function songSearchText(title: string, artist: string, album: string): string {
  return normalizeText(`${title} ${artist} ${album}`)
}

export function joinArtists(artists: string[]): string {
  return [...new Set(artists.filter(Boolean))].join(' / ')
}

export const NETEASE_QUALITY_LABELS: Record<string, string> = {
  standard: '标准 128K',
  higher: '较高 192K',
  exhigh: '极高 320K',
  lossless: '无损 FLAC',
  hires: 'Hi-Res',
}

export const KUGOU_QUALITY_LABELS: Record<string, string> = {
  '128': '标准 128K',
  '320': '高品质 320K',
  flac: '无损 FLAC',
}