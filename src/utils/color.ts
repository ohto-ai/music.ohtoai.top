const cache = new Map<string, string | null>()

export function cachedCoverColor(url: string | null | undefined): string | null | undefined {
  if (!url) return null
  return cache.get(url)
}

export async function extractCoverColor(url: string | null | undefined): Promise<string | null> {
  if (!url) return null
  if (cache.has(url)) return cache.get(url) ?? null

  try {
    const image = new Image()
    image.crossOrigin = 'anonymous'
    image.decoding = 'async'
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve()
      image.onerror = () => reject(new Error('image load failed'))
      image.src = url
    })

    const size = 24
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return null
    ctx.drawImage(image, 0, 0, size, size)
    const data = ctx.getImageData(0, 0, size, size).data

    let r = 0
    let g = 0
    let b = 0
    let weightSum = 0
    for (let i = 0; i < data.length; i += 4) {
      const rr = data[i]
      const gg = data[i + 1]
      const bb = data[i + 2]
      const max = Math.max(rr, gg, bb)
      const min = Math.min(rr, gg, bb)
      if (max < 32 || min > 232) continue // 跳过过暗/过亮的像素
      const saturation = max - min
      const weight = 1 + saturation / 48
      r += rr * weight
      g += gg * weight
      b += bb * weight
      weightSum += weight
    }

    if (!weightSum) {
      cache.set(url, null)
      return null
    }
    const color = `rgb(${Math.round(r / weightSum)}, ${Math.round(g / weightSum)}, ${Math.round(
      b / weightSum,
    )})`
    cache.set(url, color)
    return color
  } catch {
    cache.set(url, null)
    return null
  }
}