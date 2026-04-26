// Message types - simplified
export type MessageType = 'news' | 'alert' | 'dm' | 'voice' | 'announce'

export type MessagePriority = 'critical' | 'high' | 'normal' | 'low'

export interface MeshMessage {
  id: string
  type: MessageType
  content: string
  timestamp: number
  expiresAt: number
  hopCount: number
  maxHops: number
  senderId: string // Ephemeral session ID
  recipientId?: string // For DMs - target user ID
  audioData?: string // Base64 encoded audio for voice notes
  hash: string // SHA-256 hash for deduplication
  signature?: string // For signed alerts
  encrypted?: boolean // True if content is encrypted (DMs)
  senderPublicKey?: string // For key exchange
}

// Peer in the mesh network
export interface MeshPeer {
  id: string // User's session ID
  publicKey: string // For encrypting DMs to this peer
  displayName?: string // Optional nickname
  lastSeen: number
  firstSeen: number
  messageCount: number // Messages relayed through/from this peer
}

// Compressed/encrypted envelope for transport
export interface MessageEnvelope {
  version: number
  payload: string // Compressed + encrypted message
  iv: string // Initialization vector for AES-GCM
  hash: string
  hopCount: number
  maxHops: number
  timestamp: number
  expiresAt: number
}

// Fragment for large messages (QR chunking)
export interface MessageFragment {
  parentId: string // Original message ID (6 chars)
  index: number
  total: number
  checksum: string // CRC32
  data: string
}

// Connection types
export type TransportType = 'bluetooth' | 'local' | 'local-network' | 'qr'

export type ConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'error'

export interface Peer {
  id: string
  displayName?: string
  transport: TransportType
  status: ConnectionStatus
  lastSeen: number
  rssi?: number // For Bluetooth
  messageCount: number
}

// Voice types
export type CallState = 'idle' | 'calling' | 'ringing' | 'connecting' | 'connected' | 'ended' | 'failed'

export interface VoiceNote {
  id: string
  messageId: string
  duration: number // in seconds
  audioData: string // Base64
  timestamp: number
}

// App state
export type AppScreen = 'feed' | 'alerts' | 'dm' | 'qr' | 'voice' | 'settings'

export interface AppState {
  currentScreen: AppScreen
  sessionId: string
  isOnboarded: boolean
  relayEnabled: boolean
  maxHops: number
  messageExpiry: number // in hours
}

// Direct Message conversation
export interface DMConversation {
  peerId: string
  peerName?: string
  lastMessage?: string
  lastTimestamp: number
  unreadCount: number
}

// QR Board types
export type QRBoardType = 'changeable' | 'fixed'

export interface QRBoardMessage {
  id: string
  content: string
  timestamp: number
  senderId: string // Who added this message
}

export interface QRBoard {
  id: string // Unique board ID (short, for QR efficiency)
  type: QRBoardType
  title: string // Board title/name
  messages: QRBoardMessage[]
  createdAt: number
  createdBy: string // Session ID of creator
  expiresAt?: number // Optional expiry for the whole board
}

// Compact QR data structure (for efficient encoding)
export interface QRData {
  v: number // Version
  t: 'b' | 'm' // Type: 'b' = board, 'm' = single message
  d: QRBoard | MeshMessage // Data
}
