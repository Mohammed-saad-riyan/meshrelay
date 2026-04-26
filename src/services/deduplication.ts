// LRU Deduplication Cache - Based on bitchat's pattern
// Efficient O(1) lookup with automatic eviction of old entries

interface CacheEntry<T> {
  value: T
  timestamp: number
}

export class LRUDeduplicationCache<T = boolean> {
  private map: Map<string, CacheEntry<T>> = new Map()
  private order: string[] = []
  private head = 0
  private readonly capacity: number
  private readonly ttlMs: number // Time-to-live in milliseconds

  constructor(capacity = 500, ttlMs = 24 * 60 * 60 * 1000) {
    this.capacity = capacity
    this.ttlMs = ttlMs
  }

  get count(): number {
    return this.map.size
  }

  has(key: string): boolean {
    const entry = this.map.get(key)
    if (!entry) return false

    // Check if entry has expired
    if (Date.now() - entry.timestamp > this.ttlMs) {
      this.map.delete(key)
      return false
    }

    return true
  }

  get(key: string): T | undefined {
    const entry = this.map.get(key)
    if (!entry) return undefined

    // Check if entry has expired
    if (Date.now() - entry.timestamp > this.ttlMs) {
      this.map.delete(key)
      return undefined
    }

    return entry.value
  }

  set(key: string, value: T): void {
    const now = Date.now()

    if (!this.map.has(key)) {
      this.order.push(key)
    }

    this.map.set(key, { value, timestamp: now })
    this.trimIfNeeded()
  }

  // Convenience method for boolean dedup
  record(key: string): void {
    this.set(key, true as T)
  }

  delete(key: string): void {
    this.map.delete(key)
  }

  clear(): void {
    this.map.clear()
    this.order = []
    this.head = 0
  }

  // Clean up expired entries
  prune(): number {
    const now = Date.now()
    let pruned = 0

    for (const [key, entry] of this.map) {
      if (now - entry.timestamp > this.ttlMs) {
        this.map.delete(key)
        pruned++
      }
    }

    return pruned
  }

  private trimIfNeeded(): void {
    while (this.map.size > this.capacity) {
      const oldest = this.popOldest()
      if (oldest) {
        this.map.delete(oldest)
      } else {
        break
      }
    }
  }

  private popOldest(): string | null {
    while (this.head < this.order.length) {
      const key = this.order[this.head]
      this.head++

      // Compact the array periodically
      if (this.head >= 32 && this.head * 2 >= this.order.length) {
        this.order = this.order.slice(this.head)
        this.head = 0
      }

      if (this.map.has(key)) {
        return key
      }
    }
    return null
  }
}

// Content normalizer for near-duplicate detection
export function normalizeContent(content: string, prefixLength = 100): string {
  // Lowercase
  let normalized = content.toLowerCase()

  // Trim and collapse whitespace
  normalized = normalized.trim().replace(/\s+/g, ' ')

  // Take prefix
  normalized = normalized.slice(0, prefixLength)

  // Simple hash (DJB2)
  let hash = 5381
  for (let i = 0; i < normalized.length; i++) {
    hash = ((hash << 5) + hash) + normalized.charCodeAt(i)
    hash = hash >>> 0 // Convert to unsigned 32-bit
  }

  return `h:${hash.toString(16).padStart(8, '0')}`
}

// Message deduplication service
class MessageDeduplicationService {
  // Hash-based exact duplicate detection
  private hashCache: LRUDeduplicationCache<number>

  // Content-based near-duplicate detection
  private contentCache: LRUDeduplicationCache<number>

  constructor() {
    // 1000 entries, 24 hour TTL
    this.hashCache = new LRUDeduplicationCache(1000, 24 * 60 * 60 * 1000)
    // 500 entries for content dedup
    this.contentCache = new LRUDeduplicationCache(500, 24 * 60 * 60 * 1000)
  }

  // Check if we've seen this exact message (by hash)
  hasSeenHash(hash: string): boolean {
    return this.hashCache.has(hash)
  }

  // Record that we've seen this hash
  recordHash(hash: string): void {
    this.hashCache.set(hash, Date.now())
  }

  // Check for near-duplicate content
  hasSeenContent(content: string): boolean {
    const key = normalizeContent(content)
    return this.contentCache.has(key)
  }

  // Record content
  recordContent(content: string): void {
    const key = normalizeContent(content)
    this.contentCache.set(key, Date.now())
  }

  // Check and record in one operation - returns true if duplicate
  checkAndRecordHash(hash: string): boolean {
    if (this.hasSeenHash(hash)) {
      return true // Duplicate
    }
    this.recordHash(hash)
    return false // New message
  }

  // Get stats
  getStats(): { hashCount: number; contentCount: number } {
    return {
      hashCount: this.hashCache.count,
      contentCount: this.contentCache.count
    }
  }

  // Prune old entries
  prune(): { hashPruned: number; contentPruned: number } {
    return {
      hashPruned: this.hashCache.prune(),
      contentPruned: this.contentCache.prune()
    }
  }

  // Clear all
  clear(): void {
    this.hashCache.clear()
    this.contentCache.clear()
  }
}

// Singleton
export const deduplicationService = new MessageDeduplicationService()
