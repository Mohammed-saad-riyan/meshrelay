import { create } from 'zustand'
import { v4 as uuidv4 } from 'uuid'
import type { MeshMessage, MessageType, MeshPeer } from '@/types'
import * as storage from '@/services/storage'
import * as crypto from '@/services/crypto'
import { useAppStore } from './appStore'
import { bleMesh } from '@/services/bleMesh'

interface MessageState {
  messages: MeshMessage[]
  peers: MeshPeer[]
  myPublicKey: string | null
  isLoading: boolean
  error: string | null

  // Actions
  loadMessages: () => Promise<void>
  loadPeers: () => Promise<void>
  initializeKeys: () => Promise<void>
  createMessage: (type: MessageType, content: string, recipientId?: string, audioData?: string) => Promise<MeshMessage>
  receiveMessage: (message: MeshMessage) => Promise<boolean>
  deleteMessage: (id: string) => Promise<void>
  clearExpired: () => Promise<number>
  wipeAll: () => Promise<void>
  broadcastPresence: () => Promise<MeshMessage>
}

export const useMessageStore = create<MessageState>((set, get) => ({
  messages: [],
  peers: [],
  myPublicKey: null,
  isLoading: false,
  error: null,

  loadMessages: async () => {
    set({ isLoading: true, error: null })
    try {
      const messages = await storage.getMessages(200)
      set({ messages, isLoading: false })
    } catch (error) {
      set({ error: (error as Error).message, isLoading: false })
    }
  },

  loadPeers: async () => {
    try {
      const peers = await storage.getAllPeers()
      set({ peers })
    } catch (error) {
      console.error('Failed to load peers:', error)
    }
  },

  initializeKeys: async () => {
    try {
      // Check if crypto.subtle is available
      if (!window.crypto?.subtle) {
        console.warn('Web Crypto API not available, DM encryption disabled')
        return
      }
      const { publicKey } = await crypto.getOrCreateEncryptionKeyPair()
      set({ myPublicKey: publicKey })
    } catch (error) {
      console.warn('Failed to initialize encryption keys (DMs will be unencrypted):', error)
    }
  },

  createMessage: async (type, content, recipientId, audioData) => {
    try {
      const appState = useAppStore.getState()
      const { myPublicKey } = get()
      const now = Date.now()
      const msgId = uuidv4()

      let finalContent = content
      let encrypted = false
      let senderPublicKey = myPublicKey || undefined

      // If it's a DM, encrypt the content (but don't fail if encryption fails)
      if (type === 'dm' && recipientId) {
        try {
          const peer = await storage.getPeer(recipientId)
          if (peer) {
            const { ciphertext, iv } = await crypto.encryptDM(content, peer.publicKey)
            finalContent = JSON.stringify({ ciphertext, iv })
            encrypted = true
          }
        } catch (err) {
          console.warn('DM encryption failed, sending unencrypted:', err)
        }
      }

      // Generate hash (fallback to simple hash if crypto fails)
      let messageHash: string
      try {
        messageHash = await crypto.hash(content + now.toString())
      } catch {
        // Fallback: simple hash
        messageHash = btoa(content.slice(0, 20) + now.toString()).replace(/[^a-zA-Z0-9]/g, '').slice(0, 16)
      }

      const message: MeshMessage = {
        id: msgId,
        type,
        content: finalContent,
        timestamp: now,
        expiresAt: now + appState.messageExpiryHours * 60 * 60 * 1000,
        hopCount: 0,
        maxHops: appState.maxHops,
        senderId: appState.sessionId,
        recipientId,
        audioData,
        hash: messageHash,
        encrypted,
        senderPublicKey
      }

      // Save to storage
      await storage.saveMessage(message)

      // Update state
      set((state) => ({ messages: [message, ...state.messages] }))

      // Broadcast through BLE mesh if available (pure Bluetooth, no WiFi!)
      if (bleMesh.isNative() && bleMesh.isActive()) {
        try {
          const sent = await bleMesh.broadcast(message)
          console.log(`Message broadcast to ${sent} BLE mesh peers`)
        } catch (err) {
          console.warn('Failed to broadcast to BLE mesh:', err)
        }
      }

      // If it's an alert, show notification (don't await, fire and forget)
      if (type === 'alert') {
        crypto.showAlertNotification('MeshRelay Alert', content.slice(0, 100)).catch(() => {})
      }

      return message
    } catch (error) {
      console.error('Failed to create message:', error)
      throw error
    }
  },

  receiveMessage: async (message) => {
    const appState = useAppStore.getState()

    // Check if already seen
    const isSeen = await storage.isHashSeen(message.hash)
    if (isSeen) {
      return false // Duplicate
    }

    // Check expiry
    if (message.expiresAt < Date.now()) {
      return false // Expired
    }

    // Register sender as peer if they have a public key
    if (message.senderPublicKey && message.senderId) {
      await storage.registerPeer(message.senderId, message.senderPublicKey)
      await get().loadPeers()
    }

    // Handle different message types
    if (message.type === 'announce' && message.senderPublicKey) {
      // This is a presence announcement - just register the peer
      await storage.registerPeer(message.senderId, message.senderPublicKey)
      await get().loadPeers()
      return true
    }

    // If it's a DM for us, try to decrypt
    if (message.type === 'dm' && message.encrypted && message.recipientId === appState.sessionId) {
      try {
        const { ciphertext, iv } = JSON.parse(message.content)
        const decrypted = await crypto.decryptDM(ciphertext, iv, message.senderPublicKey!)
        message = { ...message, content: decrypted, encrypted: false }
      } catch (error) {
        console.error('Failed to decrypt DM:', error)
        return false
      }
    }

    // If it's a DM NOT for us, we're just a carrier - still save for relay
    if (message.type === 'dm' && message.recipientId !== appState.sessionId) {
      // Save for relay but don't add to visible messages
      await storage.saveMessage(message)
      return true
    }

    // Save and add to visible messages
    await storage.saveMessage(message)
    set((state) => ({
      messages: [message, ...state.messages].sort((a, b) => b.timestamp - a.timestamp)
    }))

    // Show notification for alerts
    if (message.type === 'alert') {
      crypto.showAlertNotification('MeshRelay Alert', message.content.slice(0, 100))
    }

    return true
  },

  deleteMessage: async (id) => {
    await storage.deleteMessage(id)
    set((state) => ({
      messages: state.messages.filter((m) => m.id !== id)
    }))
  },

  clearExpired: async () => {
    const deleted = await storage.deleteExpiredMessages()
    if (deleted > 0) {
      await get().loadMessages()
    }
    return deleted
  },

  wipeAll: async () => {
    await storage.wipeAllData()
    set({ messages: [], peers: [] })
  },

  // Broadcast presence to mesh
  broadcastPresence: async () => {
    const appState = useAppStore.getState()
    const { myPublicKey } = get()
    const now = Date.now()

    const message: MeshMessage = {
      id: uuidv4(),
      type: 'announce',
      content: 'presence',
      timestamp: now,
      expiresAt: now + 60 * 60 * 1000, // 1 hour
      hopCount: 0,
      maxHops: appState.maxHops,
      senderId: appState.sessionId,
      hash: await crypto.hash('presence' + now.toString()),
      senderPublicKey: myPublicKey || undefined
    }

    await storage.saveMessage(message)

    // Broadcast presence through BLE mesh (pure Bluetooth!)
    if (bleMesh.isNative() && bleMesh.isActive()) {
      try {
        await bleMesh.broadcast(message)
      } catch (err) {
        console.warn('Failed to broadcast presence to BLE mesh:', err)
      }
    }

    return message
  }
}))
