// MeshRelay BLE Protocol - Inspired by BitChat
// Production-grade packet format and constants

// ============================================
// SERVICE & CHARACTERISTIC UUIDs
// ============================================
export const MESH_SERVICE_UUID = 'f47b5e2d-4a9e-4c5a-9b3f-8e1d2c3a4b5e'
export const MESSAGE_CHAR_UUID = 'a1b2c3d4-e5f6-4a5b-8c9d-0e1f2a3b4c5e'

// ============================================
// PROTOCOL CONSTANTS
// ============================================
export const PROTOCOL_VERSION = 1
export const DEFAULT_TTL = 7
export const MAX_TTL = 10
export const DEFAULT_CHUNK_SIZE = 480 // ~512 MTU minus overhead
export const MAX_MESSAGE_SIZE = 8 * 1024 * 1024 // 8MB hard cap
export const DEDUP_CACHE_SIZE = 1000
export const DEDUP_TTL_MS = 300_000 // 5 minutes
export const CLOCK_SKEW_TOLERANCE_MS = 120_000 // 2 minutes

// Connection constants
export const MAX_CONCURRENT_PEERS = 6
export const CONNECTION_TIMEOUT_MS = 8_000
export const RECONNECT_COOLDOWN_MS = 30_000
export const SCAN_INTERVAL_MS = 5_000
export const SCAN_DURATION_MS = 25_000
export const RSSI_THRESHOLD = -90

// Sync intervals (inspired by BitChat)
export const ANNOUNCE_INTERVAL_MS = 4_000
export const MESSAGE_SYNC_INTERVAL_MS = 15_000
export const FRAGMENT_SYNC_INTERVAL_MS = 30_000
export const MAINTENANCE_INTERVAL_MS = 5_000

// Store-and-forward
export const SPOOL_WINDOW_MS = 15_000

// Adaptive relay jitter (based on peer count)
export const JITTER_SPARSE = { min: 10, max: 40 }      // 0-2 peers
export const JITTER_NORMAL = { min: 60, max: 150 }     // 3-5 peers
export const JITTER_DENSE = { min: 80, max: 180 }      // 6-9 peers
export const JITTER_VERY_DENSE = { min: 100, max: 220 } // 10+ peers

// ============================================
// MESSAGE TYPES
// ============================================
export const MessageType = {
  ANNOUNCE: 0x01,      // Peer presence announcement
  LEAVE: 0x02,         // Disconnect notification
  MESSAGE: 0x03,       // Public broadcast message
  FRAGMENT: 0x04,      // Multi-part message segment
  REQUEST_SYNC: 0x06,  // Gossip sync request
  DIRECT: 0x07,        // Direct/private message
  ALERT: 0x08,         // Emergency alert
} as const

export type MessageType = typeof MessageType[keyof typeof MessageType]

// ============================================
// PACKET FLAGS
// ============================================
export const PacketFlags = {
  NONE: 0x00,
  HAS_RECIPIENT: 0x01,    // Directed message
  HAS_SIGNATURE: 0x02,    // Message is signed
  IS_COMPRESSED: 0x04,    // Payload is compressed
  IS_ENCRYPTED: 0x08,     // Payload is encrypted
  IS_SYNC_RESPONSE: 0x10, // Response to sync request
} as const

export type PacketFlags = typeof PacketFlags[keyof typeof PacketFlags]

// ============================================
// PACKET HEADER FORMAT (14 bytes)
// ============================================
// | Version (1B) | Type (1B) | TTL (1B) | Flags (1B) |
// | Timestamp (8B) | PayloadLength (2B) |
// | SenderId (8B) | [RecipientId (8B)] | Payload... |
// ============================================

export interface PacketHeader {
  version: number
  type: MessageType
  ttl: number
  flags: number
  timestamp: number
  payloadLength: number
}

export interface MeshPacket {
  header: PacketHeader
  senderId: string
  recipientId?: string
  payload: Uint8Array
  signature?: Uint8Array
  hash: string // For deduplication
}

// ============================================
// FRAGMENT METADATA
// ============================================
export interface FragmentMetadata {
  fragmentId: string   // 8-byte random ID for this fragmented message
  index: number        // Fragment index (0-based)
  total: number        // Total fragments
  originalSize: number // Original message size
}

// ============================================
// PEER STATE
// ============================================
export const PeerConnectionState = {
  DISCOVERED: 'discovered',
  CONNECTING: 'connecting',
  CONNECTED: 'connected',
  DISCONNECTED: 'disconnected',
  COOLDOWN: 'cooldown',
} as const

export type PeerConnectionState = typeof PeerConnectionState[keyof typeof PeerConnectionState]

export interface PeerState {
  id: string
  deviceId: string
  name: string
  state: PeerConnectionState
  rssi: number
  lastSeen: number
  lastConnectionAttempt?: number
  messageCount: number
  knownHashes: Set<string> // For gossip sync
}

// ============================================
// UTILITY FUNCTIONS
// ============================================

// Generate packet hash for deduplication
export function generatePacketHash(senderId: string, timestamp: number, type: number): string {
  return `${senderId.slice(0, 16)}-${timestamp}-${type}`
}

// Calculate relay jitter based on peer count
export function calculateJitter(peerCount: number): number {
  let jitter: { min: number; max: number }

  if (peerCount <= 2) {
    jitter = JITTER_SPARSE
  } else if (peerCount <= 5) {
    jitter = JITTER_NORMAL
  } else if (peerCount <= 9) {
    jitter = JITTER_DENSE
  } else {
    jitter = JITTER_VERY_DENSE
  }

  return jitter.min + Math.random() * (jitter.max - jitter.min)
}

// Check if timestamp is within acceptable range
export function isTimestampValid(timestamp: number): boolean {
  const now = Date.now()
  const diff = Math.abs(now - timestamp)
  return diff <= CLOCK_SKEW_TOLERANCE_MS
}

// Encode packet header to bytes
export function encodeHeader(header: PacketHeader): Uint8Array {
  const buffer = new ArrayBuffer(14)
  const view = new DataView(buffer)

  view.setUint8(0, header.version)
  view.setUint8(1, header.type)
  view.setUint8(2, header.ttl)
  view.setUint8(3, header.flags)
  // Timestamp as 64-bit (we use 48-bit for JS safety)
  const high = Math.floor(header.timestamp / 0x100000000)
  const low = header.timestamp >>> 0
  view.setUint32(4, high, false) // Big-endian
  view.setUint32(8, low, false)
  view.setUint16(12, header.payloadLength, false)

  return new Uint8Array(buffer)
}

// Decode packet header from bytes
export function decodeHeader(data: Uint8Array): PacketHeader | null {
  if (data.length < 14) return null

  const view = new DataView(data.buffer, data.byteOffset)

  const high = view.getUint32(4, false)
  const low = view.getUint32(8, false)
  const timestamp = high * 0x100000000 + low

  return {
    version: view.getUint8(0),
    type: view.getUint8(1) as MessageType,
    ttl: view.getUint8(2),
    flags: view.getUint8(3),
    timestamp,
    payloadLength: view.getUint16(12, false),
  }
}

// Encode string to 8-byte ID
export function encodeId(id: string): Uint8Array {
  const bytes = new Uint8Array(8)
  const encoder = new TextEncoder()
  const encoded = encoder.encode(id.slice(0, 8).padEnd(8, '\0'))
  bytes.set(encoded.slice(0, 8))
  return bytes
}

// Decode 8-byte ID to string
export function decodeId(data: Uint8Array): string {
  const decoder = new TextDecoder()
  return decoder.decode(data).replace(/\0+$/, '')
}

// Simple compression placeholder - can be implemented later if needed
// Currently disabled due to TypeScript compatibility issues with CompressionStream
export async function compressPayload(data: Uint8Array): Promise<Uint8Array> {
  // Compression disabled for now - return as-is
  return data
}

// Decompress payload placeholder
export async function decompressPayload(data: Uint8Array): Promise<Uint8Array> {
  // Decompression disabled for now - return as-is
  return data
}
