// Message processor: handles compression, encryption, and relay logic
import LZString from 'lz-string'
import type { MeshMessage, MessageEnvelope, MessageFragment } from '@/types'
import * as crypto from './crypto'
import * as storage from './storage'
import { useAppStore } from '@/stores/appStore'
import { useMessageStore } from '@/stores/messageStore'
import { useConnectionStore } from '@/stores/connectionStore'

// Session key management
let sessionKey: CryptoKey | null = null

export async function initializeProcessor(): Promise<void> {
  // Try to restore key from session storage
  const storedKey = sessionStorage.getItem('meshrelay-key')
  if (storedKey) {
    sessionKey = await crypto.importKey(storedKey)
  } else {
    sessionKey = await crypto.generateSessionKey()
    const exported = await crypto.exportKey(sessionKey)
    sessionStorage.setItem('meshrelay-key', exported)
  }
}

export async function getSessionKey(): Promise<CryptoKey> {
  if (!sessionKey) {
    await initializeProcessor()
  }
  return sessionKey!
}

// Compress message for transport
export function compress(data: string): string {
  return LZString.compressToBase64(data)
}

// Decompress message
export function decompress(data: string): string {
  const result = LZString.decompressFromBase64(data)
  if (!result) {
    throw new Error('Failed to decompress data')
  }
  return result
}

// Package message into envelope for transport
export async function packageMessage(message: MeshMessage): Promise<MessageEnvelope> {
  const key = await getSessionKey()

  // Serialize and compress
  const serialized = JSON.stringify(message)
  const compressed = compress(serialized)

  // Encrypt
  const { ciphertext, iv } = await crypto.encrypt(compressed, key)

  return {
    version: 1,
    payload: ciphertext,
    iv,
    hash: message.hash,
    hopCount: message.hopCount,
    maxHops: message.maxHops,
    timestamp: message.timestamp,
    expiresAt: message.expiresAt
  }
}

// Unpackage envelope back to message
export async function unpackageMessage(envelope: MessageEnvelope): Promise<MeshMessage> {
  const key = await getSessionKey()

  // Decrypt
  const compressed = await crypto.decrypt(envelope.payload, envelope.iv, key)

  // Decompress and parse
  const serialized = decompress(compressed)
  return JSON.parse(serialized) as MeshMessage
}

// Process incoming message (from any transport)
export async function processIncoming(envelope: MessageEnvelope): Promise<{
  accepted: boolean
  message?: MeshMessage
  shouldRelay: boolean
}> {
  // Check if already seen
  const isSeen = await storage.isHashSeen(envelope.hash)
  if (isSeen) {
    return { accepted: false, shouldRelay: false }
  }

  // Check expiry
  if (envelope.expiresAt < Date.now()) {
    return { accepted: false, shouldRelay: false }
  }

  try {
    // Unpackage
    const message = await unpackageMessage(envelope)

    // Save to store
    const accepted = await useMessageStore.getState().receiveMessage(message)
    if (!accepted) {
      return { accepted: false, shouldRelay: false }
    }

    useConnectionStore.getState().incrementReceived()

    // Check if should relay
    const appState = useAppStore.getState()
    const shouldRelay = appState.relayEnabled && message.hopCount < message.maxHops

    return { accepted: true, message, shouldRelay }
  } catch (error) {
    console.error('Failed to process message:', error)
    return { accepted: false, shouldRelay: false }
  }
}

// Prepare message for relay (increment hop count)
export async function prepareForRelay(message: MeshMessage): Promise<MessageEnvelope | null> {
  if (message.hopCount >= message.maxHops) {
    return null
  }

  const relayedMessage: MeshMessage = {
    ...message,
    hopCount: message.hopCount + 1
  }

  useConnectionStore.getState().incrementRelayed()

  return packageMessage(relayedMessage)
}

// Fragment message for QR transport (max ~2KB per QR)
const MAX_FRAGMENT_SIZE = 1800 // Leave room for header

export function fragmentMessage(data: string, messageId: string): MessageFragment[] {
  const shortId = messageId.slice(0, 6)
  const fragments: MessageFragment[] = []

  // Split data into chunks
  const totalFragments = Math.ceil(data.length / MAX_FRAGMENT_SIZE)

  for (let i = 0; i < totalFragments; i++) {
    const start = i * MAX_FRAGMENT_SIZE
    const end = Math.min(start + MAX_FRAGMENT_SIZE, data.length)
    const chunk = data.slice(start, end)

    fragments.push({
      parentId: shortId,
      index: i,
      total: totalFragments,
      checksum: crypto.crc32(chunk),
      data: chunk
    })
  }

  return fragments
}

// Reassemble fragments into message
export async function reassembleFragments(parentId: string): Promise<string | null> {
  const fragments = await storage.getFragments(parentId)

  // Check if we have all fragments
  if (fragments.length === 0) return null

  const total = fragments[0].total
  if (fragments.length !== total) return null

  // Verify all fragments are present and valid
  const sortedFragments = [...fragments].sort((a, b) => a.index - b.index)

  for (let i = 0; i < total; i++) {
    const fragment = sortedFragments[i]
    if (!fragment || fragment.index !== i) return null

    // Verify checksum
    const expectedChecksum = crypto.crc32(fragment.data)
    if (fragment.checksum !== expectedChecksum) {
      console.error(`Fragment ${i} checksum mismatch`)
      return null
    }
  }

  // Reassemble
  const data = sortedFragments.map(f => f.data).join('')

  // Clean up fragments
  await storage.deleteFragments(parentId)

  return data
}

// Check if message needs fragmentation
export function needsFragmentation(data: string): boolean {
  return data.length > MAX_FRAGMENT_SIZE
}

// Get fragment count for data
export function getFragmentCount(data: string): number {
  return Math.ceil(data.length / MAX_FRAGMENT_SIZE)
}
