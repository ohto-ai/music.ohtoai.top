// 轻量级单 isolate 限流。Cloudflare 会在多个 isolate 间分流，
// 所以它不是全局精确限流，但可以挡住明显的脚本刷接口。
// 真正的保护还依赖搜索缓存、结果数量上限和平台自身限流。

interface Bucket {
  count: number
  reset: number
}

const buckets = new Map<string, Bucket>()
let lastCleanup = 0

function cleanup(now: number) {
  if (now - lastCleanup < 60_000 && buckets.size < 5000) return
  lastCleanup = now
  for (const [key, bucket] of buckets) {
    if (bucket.reset <= now) buckets.delete(key)
  }
}

export function allowRequest(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now()
  cleanup(now)
  const bucket = buckets.get(key)
  if (!bucket || bucket.reset <= now) {
    buckets.set(key, { count: 1, reset: now + windowMs })
    return true
  }
  if (bucket.count >= limit) return false
  bucket.count += 1
  return true
}