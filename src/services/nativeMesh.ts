// Native Mesh Service - Robust Offline Mesh Networking
// Uses Nearby Connections for offline peer-to-peer messaging
// Enhanced with auto-reconnect, priority messaging, and LRU deduplication
import { Capacitor } from '@capacitor/core'
import type { MeshMessage } from '@/types'
import * as storage from './storage'
import * as crypto from './crypto'
import { deduplicationService } from './deduplication'

type MessageHandler = (message: MeshMessage) => void
type PeerHandler = (peerId: string, peerName: string) => void
type StatusHandler = (status: MeshStatus) => void

interface Peer {
  id: string
  name: string
  connectedAt: number
  messagesSent: number
  messagesReceived: number
}

export interface MeshStatus {
  isRunning: boolean
  peerCount: number
  messagesRelayed: number
  lastActivity: number
}

class NativeMeshService {
  private plugin: any = null
  private running = false
  private myId = ''
  private peers: Map<string, Peer> = new Map()
  private messageHandlers: MessageHandler[] = []
  private peerConnectHandlers: PeerHandler[] = []
  private peerDisconnectHandlers: PeerHandler[] = []
  private statusHandlers: StatusHandler[] = []

  // Stats
  private messagesRelayed = 0
  private lastActivity = 0

  // Auto-reconnect
  private reconnectTimer: ReturnType<typeof setInterval> | null = null
  private healthCheckTimer: ReturnType<typeof setInterval> | null = null

  isNative(): boolean {
    return Capacitor.isNativePlatform()
  }

  async initialize(peerId: string): Promise<boolean> {
    if (!this.isNative()) return false
    if (this.plugin) return true // Already initialized

    this.myId = peerId
    console.log('[MESH] Initializing with ID:', peerId)

    try {
      const { NearbyMultipeer } = await import('@squareetlabs/capacitor-nearby-multipeer')
      this.plugin = NearbyMultipeer

      // Initialize
      await this.plugin.initialize({ serviceId: 'com.meshrelay.app' })
      console.log('[MESH] Plugin initialized')

      // Use P2P_CLUSTER for mesh networking (allows multiple connections)
      await this.plugin.setStrategy({ strategy: 'P2P_CLUSTER' })
      console.log('[MESH] Strategy set to P2P_CLUSTER')

      // Set up event handlers
      this.setupEvents()
      console.log('[MESH] Events configured')

      return true
    } catch (error) {
      console.error('[MESH] Init failed:', error)
      return false
    }
  }

  private setupEvents() {
    // When we discover another device
    this.plugin.addListener('endpointFound', async (e: any) => {
      console.log('[MESH] Found device:', e.endpointId, e.endpointName)

      // Immediately try to connect
      try {
        await this.plugin.connect({
          endpointId: e.endpointId,
          displayName: `MR_${this.myId.slice(0, 6)}`
        })
        console.log('[MESH] Connection request sent to:', e.endpointId)
      } catch (err) {
        console.log('[MESH] Connect request failed:', err)
      }
    })

    // When a device disconnects or goes out of range
    this.plugin.addListener('endpointLost', (e: any) => {
      console.log('[MESH] Device lost:', e.endpointId)
      const peer = this.peers.get(e.endpointId)
      if (peer) {
        this.peers.delete(e.endpointId)
        this.peerDisconnectHandlers.forEach(h => h(peer.id, peer.name))
      }
    })

    // When someone wants to connect to us - ALWAYS ACCEPT
    this.plugin.addListener('connectionRequested', async (e: any) => {
      console.log('[MESH] Connection request from:', e.endpointId, e.endpointName)
      try {
        await this.plugin.acceptConnection({ endpointId: e.endpointId })
        console.log('[MESH] Accepted connection from:', e.endpointId)
      } catch (err) {
        console.log('[MESH] Accept failed:', err)
      }
    })

    // Connection result
    this.plugin.addListener('connectionResult', (e: any) => {
      console.log('[MESH] Connection result:', e.endpointId, 'status:', e.status)
      this.lastActivity = Date.now()

      if (e.status === 0) {
        // SUCCESS - connected!
        const peer: Peer = {
          id: e.endpointId,
          name: e.endpointName || 'Peer',
          connectedAt: Date.now(),
          messagesSent: 0,
          messagesReceived: 0
        }
        this.peers.set(e.endpointId, peer)
        console.log('[MESH] ✓ Connected to:', e.endpointId)
        console.log('[MESH] Total peers:', this.peers.size)

        this.peerConnectHandlers.forEach(h => h(peer.id, peer.name))
        this.notifyStatusChange()

        // Sync recent messages to new peer (prioritize alerts)
        this.syncToPeer(e.endpointId)
      } else {
        console.log('[MESH] ✗ Connection failed:', e.endpointId)
      }
    })

    // Received a message
    this.plugin.addListener('message', async (e: any) => {
      console.log('[MESH] Message from:', e.endpointId)
      this.lastActivity = Date.now()

      try {
        const msg: MeshMessage = JSON.parse(e.data)

        // Skip if already seen (using LRU cache)
        if (deduplicationService.checkAndRecordHash(msg.hash)) {
          console.log('[MESH] Duplicate, skipping')
          return
        }

        // Update peer stats
        const peer = this.peers.get(e.endpointId)
        if (peer) {
          peer.messagesReceived++
        }

        // Save and notify
        await storage.saveMessage(msg)
        this.messageHandlers.forEach(h => h(msg))

        // Alert notification - high priority
        if (msg.type === 'alert') {
          crypto.showAlertNotification('MeshRelay Alert', msg.content.slice(0, 100))
        }

        // Relay to other peers (mesh propagation)
        if (msg.hopCount < msg.maxHops) {
          await this.relay(msg, e.endpointId)
        }

        this.notifyStatusChange()
      } catch (err) {
        console.error('[MESH] Message parse error:', err)
      }
    })
  }

  async start(): Promise<void> {
    if (!this.plugin || this.running) return

    try {
      const name = `MR_${this.myId.slice(0, 6)}`

      // Start advertising (so others can find us)
      await this.plugin.startAdvertising({ displayName: name })
      console.log('[MESH] Advertising as:', name)

      // Start discovery (so we can find others)
      await this.plugin.startDiscovery()
      console.log('[MESH] Discovery started')

      this.running = true
      this.lastActivity = Date.now()
      console.log('[MESH] ✓ Mesh is RUNNING')

      // Start health check timer (every 30 seconds)
      this.startHealthCheck()

      // Start reconnect timer (every 60 seconds try to find new peers)
      this.startReconnectTimer()

      this.notifyStatusChange()
    } catch (error) {
      console.error('[MESH] Start failed:', error)
    }
  }

  private startHealthCheck(): void {
    if (this.healthCheckTimer) return

    this.healthCheckTimer = setInterval(() => {
      if (!this.running) return

      // Prune old dedup entries
      const pruned = deduplicationService.prune()
      if (pruned.hashPruned > 0 || pruned.contentPruned > 0) {
        console.log('[MESH] Pruned dedup cache:', pruned)
      }

      // Log status
      console.log('[MESH] Health: peers=', this.peers.size, 'relayed=', this.messagesRelayed)
    }, 30000) // 30 seconds
  }

  private startReconnectTimer(): void {
    if (this.reconnectTimer) return

    this.reconnectTimer = setInterval(async () => {
      if (!this.running || !this.plugin) return

      // Restart discovery to find new peers
      try {
        await this.plugin.stopDiscovery()
        await this.plugin.startDiscovery()
        console.log('[MESH] Restarted discovery for new peers')
      } catch (err) {
        console.log('[MESH] Discovery restart error:', err)
      }
    }, 60000) // 60 seconds
  }

  async stop(): Promise<void> {
    if (!this.plugin || !this.running) return

    // Clear timers
    if (this.healthCheckTimer) {
      clearInterval(this.healthCheckTimer)
      this.healthCheckTimer = null
    }
    if (this.reconnectTimer) {
      clearInterval(this.reconnectTimer)
      this.reconnectTimer = null
    }

    try {
      await this.plugin.stopAdvertising()
      await this.plugin.stopDiscovery()
      await this.plugin.disconnect()
      this.running = false
      this.peers.clear()
      console.log('[MESH] Stopped')
      this.notifyStatusChange()
    } catch (error) {
      console.error('[MESH] Stop error:', error)
    }
  }

  // Get current mesh status
  getStatus(): MeshStatus {
    return {
      isRunning: this.running,
      peerCount: this.peers.size,
      messagesRelayed: this.messagesRelayed,
      lastActivity: this.lastActivity
    }
  }

  private notifyStatusChange(): void {
    const status = this.getStatus()
    this.statusHandlers.forEach(h => h(status))
  }

  // Send to all connected peers (prioritize alerts)
  async broadcast(message: MeshMessage): Promise<number> {
    let sent = 0
    deduplicationService.recordHash(message.hash) // Mark as seen so we don't re-process
    this.lastActivity = Date.now()

    // Sort peers - prioritize those with better connection
    const peerList = Array.from(this.peers.entries())

    for (const [endpointId, peer] of peerList) {
      try {
        await this.plugin.sendMessage({
          endpointId,
          data: JSON.stringify(message)
        })
        sent++
        peer.messagesSent++
        console.log('[MESH] Sent to:', endpointId)
      } catch (err) {
        console.log('[MESH] Send failed to:', endpointId, err)
      }
    }

    this.messagesRelayed += sent
    console.log('[MESH] Broadcast to', sent, 'peers')
    this.notifyStatusChange()
    return sent
  }

  // Relay message to all peers except sender (alerts get priority)
  private async relay(message: MeshMessage, excludeId: string): Promise<void> {
    const relayMsg = { ...message, hopCount: message.hopCount + 1 }
    let relayCount = 0

    for (const [endpointId, peer] of this.peers) {
      if (endpointId !== excludeId) {
        try {
          await this.plugin.sendMessage({
            endpointId,
            data: JSON.stringify(relayMsg)
          })
          relayCount++
          peer.messagesSent++
          console.log('[MESH] Relayed to:', endpointId)
        } catch (err) {
          console.log('[MESH] Relay failed:', err)
        }
      }
    }

    this.messagesRelayed += relayCount
    if (relayCount > 0) {
      this.notifyStatusChange()
    }
  }

  // Sync recent messages to new peer (alerts first for priority delivery)
  private async syncToPeer(endpointId: string): Promise<void> {
    try {
      const messages = await storage.getMessages(100)
      const now = Date.now()

      // Only sync unexpired news/alerts
      const toSync = messages.filter(m =>
        (m.type === 'news' || m.type === 'alert') &&
        m.expiresAt > now &&
        m.hopCount < m.maxHops
      )

      // Sort: alerts first (priority), then by timestamp (newest first)
      toSync.sort((a, b) => {
        // Alerts come first
        if (a.type === 'alert' && b.type !== 'alert') return -1
        if (b.type === 'alert' && a.type !== 'alert') return 1
        // Then by timestamp (newest first)
        return b.timestamp - a.timestamp
      })

      console.log('[MESH] Syncing', toSync.length, 'messages to new peer (alerts:', toSync.filter(m => m.type === 'alert').length, ')')

      const peer = this.peers.get(endpointId)
      let sentCount = 0

      for (const msg of toSync) {
        const syncMsg = { ...msg, hopCount: msg.hopCount + 1 }
        try {
          await this.plugin.sendMessage({
            endpointId,
            data: JSON.stringify(syncMsg)
          })
          sentCount++
          if (peer) peer.messagesSent++
        } catch (err) {
          console.log('[MESH] Sync send error:', err)
        }
        await new Promise(r => setTimeout(r, 30)) // Small delay
      }

      this.messagesRelayed += sentCount
      console.log('[MESH] Synced', sentCount, 'messages')
      this.notifyStatusChange()
    } catch (err) {
      console.log('[MESH] Sync error:', err)
    }
  }

  getConnectedPeerCount(): number {
    return this.peers.size
  }

  getConnectedPeers(): Peer[] {
    return Array.from(this.peers.values())
  }

  isActive(): boolean {
    return this.running
  }

  onMessage(handler: MessageHandler): () => void {
    this.messageHandlers.push(handler)
    return () => {
      const i = this.messageHandlers.indexOf(handler)
      if (i > -1) this.messageHandlers.splice(i, 1)
    }
  }

  onPeerConnected(handler: PeerHandler): () => void {
    this.peerConnectHandlers.push(handler)
    return () => {
      const i = this.peerConnectHandlers.indexOf(handler)
      if (i > -1) this.peerConnectHandlers.splice(i, 1)
    }
  }

  onPeerDisconnected(handler: PeerHandler): () => void {
    this.peerDisconnectHandlers.push(handler)
    return () => {
      const i = this.peerDisconnectHandlers.indexOf(handler)
      if (i > -1) this.peerDisconnectHandlers.splice(i, 1)
    }
  }

  onError(_handler: (error: Error) => void): () => void {
    // Simplified - errors logged to console
    return () => {}
  }

  onStatusChange(handler: StatusHandler): () => void {
    this.statusHandlers.push(handler)
    return () => {
      const i = this.statusHandlers.indexOf(handler)
      if (i > -1) this.statusHandlers.splice(i, 1)
    }
  }
}

export const nativeMesh = new NativeMeshService()
