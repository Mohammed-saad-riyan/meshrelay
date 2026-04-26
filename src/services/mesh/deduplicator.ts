// Message Deduplicator - LRU Cache with TTL
// Inspired by BitChat's MessageDeduplicator

import { DEDUP_CACHE_SIZE, DEDUP_TTL_MS } from './protocol'

interface CacheEntry {
  hash: string
  timestamp: number
  ingressDeviceId?: string // Track which device sent this
}

/**
 * LRU Cache for message deduplication
 * - O(1) lookup and insertion
 * - Automatic expiration based on TTL
 * - Tracks ingress device to prevent echo
 */
export class MessageDeduplicator {
  private cache: Map<string, CacheEntry> = new Map()
  private maxSize: number
  private ttlMs: number
  private lastCleanup: number = 0
  private cleanupInterval: number = 30_000 // Clean every 30 seconds

  constructor(maxSize: number = DEDUP_CACHE_SIZE, ttlMs: number = DEDUP_TTL_MS) {
    this.maxSize = maxSize
    this.ttlMs = ttlMs
  }

  /**
   * Check if a message hash has been seen
   * Also performs cleanup if needed
   */
  isDuplicate(hash: string): boolean {
    this.maybeCleanup()

    const entry = this.cache.get(hash)
    if (!entry) return false

    // Check if expired
    if (Date.now() - entry.timestamp > this.ttlMs) {
      this.cache.delete(hash)
      return false
    }

    return true
  }

  /**
   * Mark a message hash as seen
   * @param hash - Message hash
   * @param ingressDeviceId - Device ID that sent this message (for echo prevention)
   */
  markSeen(hash: string, ingressDeviceId?: string): void {
    // If already exists, update timestamp (refresh TTL)
    if (this.cache.has(hash)) {
      const entry = this.cache.get(hash)!
      entry.timestamp = Date.now()
      // Move to end (most recently used)
      this.cache.delete(hash)
      this.cache.set(hash, entry)
      return
    }

    // Check capacity and evict if needed
    if (this.cache.size >= this.maxSize) {
      this.evictOldest()
    }

    // Add new entry
    this.cache.set(hash, {
      hash,
      timestamp: Date.now(),
      ingressDeviceId,
    })
  }

  /**
   * Pre-mark our own messages to prevent echo
   */
  markOwnMessage(hash: string): void {
    this.markSeen(hash, 'self')
  }

  /**
   * Get the ingress device ID for a message
   * Used to prevent relaying back to the sender
   */
  getIngressDevice(hash: string): string | undefined {
    const entry = this.cache.get(hash)
    return entry?.ingressDeviceId
  }

  /**
   * Check if we should relay to a specific device
   * Returns false if this device was the ingress for this message
   */
  shouldRelayTo(hash: string, targetDeviceId: string): boolean {
    const ingressDevice = this.getIngressDevice(hash)
    if (!ingressDevice) return true
    return ingressDevice !== targetDeviceId
  }

  /**
   * Evict the oldest entry (LRU eviction)
   */
  private evictOldest(): void {
    // Map maintains insertion order, so first key is oldest
    const oldestKey = this.cache.keys().next().value
    if (oldestKey) {
      this.cache.delete(oldestKey)
    }
  }

  /**
   * Perform cleanup of expired entries
   * Only runs periodically to avoid performance impact
   */
  private maybeCleanup(): void {
    const now = Date.now()
    if (now - this.lastCleanup < this.cleanupInterval) return

    this.lastCleanup = now
    const expireThreshold = now - this.ttlMs

    for (const [hash, entry] of this.cache) {
      if (entry.timestamp < expireThreshold) {
        this.cache.delete(hash)
      }
    }

    // If still over 75% capacity, evict more
    const targetSize = Math.floor(this.maxSize * 0.75)
    while (this.cache.size > targetSize) {
      this.evictOldest()
    }
  }

  /**
   * Get current cache size
   */
  size(): number {
    return this.cache.size
  }

  /**
   * Clear all entries
   */
  clear(): void {
    this.cache.clear()
  }

  /**
   * Get all known hashes (for gossip sync)
   */
  getKnownHashes(): string[] {
    const now = Date.now()
    const validHashes: string[] = []

    for (const [hash, entry] of this.cache) {
      if (now - entry.timestamp <= this.ttlMs) {
        validHashes.push(hash)
      }
    }

    return validHashes
  }
}

// Singleton instance for the app
export const messageDeduplicator = new MessageDeduplicator()
