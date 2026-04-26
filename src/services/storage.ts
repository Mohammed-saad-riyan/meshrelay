// IndexedDB storage using idb library
import { openDB, type IDBPDatabase } from 'idb'
import type { MeshMessage, MessageEnvelope, MessageFragment, MeshPeer } from '@/types'

const DB_NAME = 'meshrelay'
const DB_VERSION = 2 // Bumped for new peers store

interface MeshRelayDB {
  messages: {
    key: string
    value: MeshMessage
    indexes: { 'by-timestamp': number; 'by-type': string; 'by-hash': string; 'by-recipient': string }
  }
  seenHashes: {
    key: string
    value: { hash: string; timestamp: number }
  }
  fragments: {
    key: string
    value: MessageFragment & { receivedAt: number }
    indexes: { 'by-parent': string }
  }
  relayQueue: {
    key: string
    value: MessageEnvelope & { id: string; addedAt: number }
  }
  peers: {
    key: string
    value: MeshPeer
    indexes: { 'by-lastSeen': number }
  }
}

let db: IDBPDatabase<MeshRelayDB> | null = null

export async function initDB(): Promise<IDBPDatabase<MeshRelayDB>> {
  if (db) return db

  db = await openDB<MeshRelayDB>(DB_NAME, DB_VERSION, {
    upgrade(database, _oldVersion) {
      // Messages store
      if (!database.objectStoreNames.contains('messages')) {
        const messagesStore = database.createObjectStore('messages', { keyPath: 'id' })
        messagesStore.createIndex('by-timestamp', 'timestamp')
        messagesStore.createIndex('by-type', 'type')
        messagesStore.createIndex('by-hash', 'hash')
        messagesStore.createIndex('by-recipient', 'recipientId')
      }

      // Seen hashes for deduplication
      if (!database.objectStoreNames.contains('seenHashes')) {
        database.createObjectStore('seenHashes', { keyPath: 'hash' })
      }

      // Fragments for reassembly
      if (!database.objectStoreNames.contains('fragments')) {
        const fragmentsStore = database.createObjectStore('fragments', {
          keyPath: ['parentId', 'index']
        })
        fragmentsStore.createIndex('by-parent', 'parentId')
      }

      // Relay queue
      if (!database.objectStoreNames.contains('relayQueue')) {
        database.createObjectStore('relayQueue', { keyPath: 'id' })
      }

      // Peers directory (new in v2)
      if (!database.objectStoreNames.contains('peers')) {
        const peersStore = database.createObjectStore('peers', { keyPath: 'id' })
        peersStore.createIndex('by-lastSeen', 'lastSeen')
      }

      // Note: by-recipient index is added when messages store is created above
      // For existing databases upgrading from v1, the index won't exist but
      // queries will still work (just slower). A full reinstall would add it.
    }
  })

  return db
}

// ============================================
// MESSAGES
// ============================================

export async function saveMessage(message: MeshMessage): Promise<void> {
  const database = await initDB()
  await database.put('messages', message)
  await markHashAsSeen(message.hash)
}

export async function getMessages(limit = 100): Promise<MeshMessage[]> {
  const database = await initDB()
  const messages = await database.getAllFromIndex('messages', 'by-timestamp')
  return messages.reverse().slice(0, limit)
}

export async function getMessagesByType(type: string): Promise<MeshMessage[]> {
  const database = await initDB()
  return database.getAllFromIndex('messages', 'by-type', type)
}

export async function getDirectMessages(myId: string): Promise<MeshMessage[]> {
  const database = await initDB()
  const allMessages = await database.getAll('messages')
  // Get messages where I'm the sender or recipient
  return allMessages
    .filter(m => m.type === 'dm' && (m.senderId === myId || m.recipientId === myId))
    .sort((a, b) => b.timestamp - a.timestamp)
}

export async function getConversation(myId: string, peerId: string): Promise<MeshMessage[]> {
  const database = await initDB()
  const allMessages = await database.getAll('messages')
  return allMessages
    .filter(m =>
      m.type === 'dm' &&
      ((m.senderId === myId && m.recipientId === peerId) ||
       (m.senderId === peerId && m.recipientId === myId))
    )
    .sort((a, b) => a.timestamp - b.timestamp)
}

export async function deleteMessage(id: string): Promise<void> {
  const database = await initDB()
  await database.delete('messages', id)
}

export async function deleteExpiredMessages(): Promise<number> {
  const database = await initDB()
  const now = Date.now()
  const messages = await database.getAll('messages')
  let deleted = 0

  for (const message of messages) {
    if (message.expiresAt < now) {
      await database.delete('messages', message.id)
      deleted++
    }
  }

  return deleted
}

// ============================================
// PEER DIRECTORY
// ============================================

export async function savePeer(peer: MeshPeer): Promise<void> {
  const database = await initDB()
  await database.put('peers', peer)
}

export async function getPeer(id: string): Promise<MeshPeer | undefined> {
  const database = await initDB()
  return database.get('peers', id)
}

export async function getAllPeers(): Promise<MeshPeer[]> {
  const database = await initDB()
  const peers = await database.getAllFromIndex('peers', 'by-lastSeen')
  return peers.reverse() // Most recent first
}

export async function updatePeerLastSeen(id: string): Promise<void> {
  const database = await initDB()
  const peer = await database.get('peers', id)
  if (peer) {
    peer.lastSeen = Date.now()
    peer.messageCount++
    await database.put('peers', peer)
  }
}

export async function deletePeer(id: string): Promise<void> {
  const database = await initDB()
  await database.delete('peers', id)
}

// Register a new peer when we see their announcement
export async function registerPeer(
  id: string,
  publicKey: string,
  displayName?: string
): Promise<MeshPeer> {
  const database = await initDB()
  const existing = await database.get('peers', id)

  const peer: MeshPeer = {
    id,
    publicKey,
    displayName: displayName || existing?.displayName,
    lastSeen: Date.now(),
    firstSeen: existing?.firstSeen || Date.now(),
    messageCount: existing?.messageCount || 0
  }

  await database.put('peers', peer)
  return peer
}

// ============================================
// DEDUPLICATION
// ============================================

export async function isHashSeen(hash: string): Promise<boolean> {
  const database = await initDB()
  const entry = await database.get('seenHashes', hash)
  return !!entry
}

export async function markHashAsSeen(hash: string): Promise<void> {
  const database = await initDB()
  await database.put('seenHashes', { hash, timestamp: Date.now() })
}

export async function cleanOldHashes(maxAge = 24 * 60 * 60 * 1000): Promise<void> {
  const database = await initDB()
  const cutoff = Date.now() - maxAge
  const hashes = await database.getAll('seenHashes')

  for (const entry of hashes) {
    if (entry.timestamp < cutoff) {
      await database.delete('seenHashes', entry.hash)
    }
  }
}

// ============================================
// FRAGMENTS
// ============================================

export async function saveFragment(fragment: MessageFragment): Promise<void> {
  const database = await initDB()
  await database.put('fragments', { ...fragment, receivedAt: Date.now() })
}

export async function getFragments(parentId: string): Promise<MessageFragment[]> {
  const database = await initDB()
  const fragments = await database.getAllFromIndex('fragments', 'by-parent', parentId)
  return fragments.sort((a, b) => a.index - b.index)
}

export async function deleteFragments(parentId: string): Promise<void> {
  const database = await initDB()
  const fragments = await database.getAllFromIndex('fragments', 'by-parent', parentId)
  for (const fragment of fragments) {
    await database.delete('fragments', [fragment.parentId, fragment.index])
  }
}

// ============================================
// RELAY QUEUE
// ============================================

export async function addToRelayQueue(envelope: MessageEnvelope, id: string): Promise<void> {
  const database = await initDB()
  await database.put('relayQueue', { ...envelope, id, addedAt: Date.now() })
}

export async function getRelayQueue(): Promise<(MessageEnvelope & { id: string })[]> {
  const database = await initDB()
  return database.getAll('relayQueue')
}

export async function removeFromRelayQueue(id: string): Promise<void> {
  const database = await initDB()
  await database.delete('relayQueue', id)
}

// ============================================
// EMERGENCY WIPE
// ============================================

export async function wipeAllData(): Promise<void> {
  const database = await initDB()
  await database.clear('messages')
  await database.clear('seenHashes')
  await database.clear('fragments')
  await database.clear('relayQueue')
  await database.clear('peers')

  // Also clear local storage
  localStorage.clear()
  sessionStorage.clear()
}

// ============================================
// STATS
// ============================================

export async function getStats(): Promise<{
  messageCount: number
  seenHashCount: number
  relayQueueSize: number
  peerCount: number
}> {
  const database = await initDB()
  return {
    messageCount: await database.count('messages'),
    seenHashCount: await database.count('seenHashes'),
    relayQueueSize: await database.count('relayQueue'),
    peerCount: await database.count('peers')
  }
}
