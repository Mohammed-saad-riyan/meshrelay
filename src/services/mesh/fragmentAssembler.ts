// Fragment Assembler - Handles multi-part message reassembly
// Inspired by BitChat's NotificationStreamAssembler

import { DEFAULT_CHUNK_SIZE, MAX_MESSAGE_SIZE } from './protocol'

interface FragmentBuffer {
  fragmentId: string
  total: number
  originalSize: number
  receivedAt: number
  fragments: Map<number, Uint8Array>
}

/**
 * Assembles fragmented messages
 * - Supports out-of-order fragment arrival
 * - Automatic timeout and cleanup
 * - Memory-safe with hard caps
 */
export class FragmentAssembler {
  private buffers: Map<string, FragmentBuffer> = new Map()
  private maxBuffers: number = 50
  private fragmentTimeout: number = 30_000 // 30 seconds
  private lastCleanup: number = 0

  /**
   * Add a fragment to the assembler
   * Returns the complete message if all fragments received, null otherwise
   */
  addFragment(
    fragmentId: string,
    index: number,
    total: number,
    originalSize: number,
    data: Uint8Array
  ): Uint8Array | null {
    this.maybeCleanup()

    // Validate
    if (originalSize > MAX_MESSAGE_SIZE) {
      console.warn('[FragmentAssembler] Message too large, rejecting')
      return null
    }

    if (index >= total || total <= 0) {
      console.warn('[FragmentAssembler] Invalid fragment index/total')
      return null
    }

    // Get or create buffer
    let buffer = this.buffers.get(fragmentId)

    if (!buffer) {
      // Check capacity
      if (this.buffers.size >= this.maxBuffers) {
        this.evictOldest()
      }

      buffer = {
        fragmentId,
        total,
        originalSize,
        receivedAt: Date.now(),
        fragments: new Map(),
      }
      this.buffers.set(fragmentId, buffer)
    }

    // Validate consistency
    if (buffer.total !== total || buffer.originalSize !== originalSize) {
      console.warn('[FragmentAssembler] Fragment metadata mismatch')
      return null
    }

    // Add fragment (ignore duplicates)
    if (!buffer.fragments.has(index)) {
      buffer.fragments.set(index, data)
    }

    // Check if complete
    if (buffer.fragments.size === total) {
      const assembled = this.assemble(buffer)
      this.buffers.delete(fragmentId)
      return assembled
    }

    return null
  }

  /**
   * Assemble all fragments into the original message
   */
  private assemble(buffer: FragmentBuffer): Uint8Array {
    const result = new Uint8Array(buffer.originalSize)
    let offset = 0

    for (let i = 0; i < buffer.total; i++) {
      const fragment = buffer.fragments.get(i)
      if (!fragment) {
        console.error('[FragmentAssembler] Missing fragment', i)
        return new Uint8Array(0)
      }

      result.set(fragment, offset)
      offset += fragment.length
    }

    return result
  }

  /**
   * Evict the oldest buffer
   */
  private evictOldest(): void {
    let oldest: { id: string; time: number } | null = null

    for (const [id, buffer] of this.buffers) {
      if (!oldest || buffer.receivedAt < oldest.time) {
        oldest = { id, time: buffer.receivedAt }
      }
    }

    if (oldest) {
      this.buffers.delete(oldest.id)
    }
  }

  /**
   * Cleanup expired buffers
   */
  private maybeCleanup(): void {
    const now = Date.now()
    if (now - this.lastCleanup < 10_000) return

    this.lastCleanup = now
    const expireThreshold = now - this.fragmentTimeout

    for (const [id, buffer] of this.buffers) {
      if (buffer.receivedAt < expireThreshold) {
        console.log('[FragmentAssembler] Expiring incomplete fragment:', id)
        this.buffers.delete(id)
      }
    }
  }

  /**
   * Get status of pending fragments
   */
  getPendingCount(): number {
    return this.buffers.size
  }

  /**
   * Clear all buffers
   */
  clear(): void {
    this.buffers.clear()
  }
}

/**
 * Fragment a large message into chunks
 */
export function fragmentMessage(
  data: Uint8Array,
  chunkSize: number = DEFAULT_CHUNK_SIZE
): { fragmentId: string; fragments: Uint8Array[] } {
  const fragmentId = generateFragmentId()
  const fragments: Uint8Array[] = []
  const total = Math.ceil(data.length / chunkSize)

  for (let i = 0; i < total; i++) {
    const start = i * chunkSize
    const end = Math.min(start + chunkSize, data.length)
    fragments.push(data.slice(start, end))
  }

  return { fragmentId, fragments }
}

/**
 * Generate a random 8-byte fragment ID
 */
function generateFragmentId(): string {
  const bytes = new Uint8Array(8)
  crypto.getRandomValues(bytes)
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

/**
 * Encode fragment metadata header
 * Format: fragmentId(16 hex) | index(2B) | total(2B) | originalSize(4B)
 */
export function encodeFragmentHeader(
  fragmentId: string,
  index: number,
  total: number,
  originalSize: number
): Uint8Array {
  const header = new Uint8Array(24) // 16 hex chars (8 bytes) + 2 + 2 + 4

  // Fragment ID (8 bytes from 16 hex chars)
  for (let i = 0; i < 8; i++) {
    header[i] = parseInt(fragmentId.substr(i * 2, 2), 16)
  }

  // Index (2 bytes, big-endian)
  header[8] = (index >> 8) & 0xff
  header[9] = index & 0xff

  // Total (2 bytes, big-endian)
  header[10] = (total >> 8) & 0xff
  header[11] = total & 0xff

  // Original size (4 bytes, big-endian)
  header[12] = (originalSize >> 24) & 0xff
  header[13] = (originalSize >> 16) & 0xff
  header[14] = (originalSize >> 8) & 0xff
  header[15] = originalSize & 0xff

  return header
}

/**
 * Decode fragment metadata header
 */
export function decodeFragmentHeader(data: Uint8Array): {
  fragmentId: string
  index: number
  total: number
  originalSize: number
} | null {
  if (data.length < 16) return null

  // Fragment ID
  const fragmentId = Array.from(data.slice(0, 8))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')

  // Index
  const index = (data[8] << 8) | data[9]

  // Total
  const total = (data[10] << 8) | data[11]

  // Original size
  const originalSize =
    (data[12] << 24) | (data[13] << 16) | (data[14] << 8) | data[15]

  return { fragmentId, index, total, originalSize }
}

// Singleton instance
export const fragmentAssembler = new FragmentAssembler()
