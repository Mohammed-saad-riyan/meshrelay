// BLE Mesh Service - Production-grade implementation
// Inspired by BitChat's BLEService

import { Capacitor } from '@capacitor/core'
import type { MeshMessage } from '@/types'
import * as storage from '../storage'
import * as crypto from '../crypto'
import {
  MESH_SERVICE_UUID,
  MESSAGE_CHAR_UUID,
  PROTOCOL_VERSION,
  DEFAULT_TTL,
  DEFAULT_CHUNK_SIZE,
  MAX_CONCURRENT_PEERS,
  CONNECTION_TIMEOUT_MS,
  RECONNECT_COOLDOWN_MS,
  SCAN_INTERVAL_MS,
  SCAN_DURATION_MS,
  RSSI_THRESHOLD,
  ANNOUNCE_INTERVAL_MS,
  MESSAGE_SYNC_INTERVAL_MS,
  MAINTENANCE_INTERVAL_MS,
  SPOOL_WINDOW_MS,
  MessageType,
  PacketFlags,
  PeerConnectionState,
  type PeerState,
  generatePacketHash,
  calculateJitter,
  isTimestampValid,
  encodeHeader,
  decodeHeader,
  encodeId,
  decodeId,
} from './protocol'
import { messageDeduplicator } from './deduplicator'
import {
  fragmentAssembler,
  fragmentMessage,
  encodeFragmentHeader,
  decodeFragmentHeader,
} from './fragmentAssembler'

// Handler types
type MessageHandler = (message: MeshMessage) => void
type PeerHandler = (peerId: string, peerName: string) => void
type ErrorHandler = (error: Error) => void

// Store-and-forward entry
interface SpooledMessage {
  message: MeshMessage
  enqueuedAt: number
  targetPeerId?: string
}

/**
 * Production-grade BLE Mesh Service
 * - Dual role: Central (scanner) + Peripheral (advertiser)
 * - GATT-based communication
 * - Gossip protocol with deduplication
 * - Store-and-forward for offline peers
 * - Adaptive relay with TTL and jitter
 * - Battery-efficient duty cycling
 */
class BLEMeshService {
  // State
  private isRunning = false
  private myPeerId = ''
  private blePlugin: any = null

  // Peer management
  private peers: Map<string, PeerState> = new Map()
  private discoveredDevices: Map<string, { deviceId: string; name: string; rssi: number; lastSeen: number }> = new Map()

  // Message handling
  private messageHandlers: MessageHandler[] = []
  private peerConnectHandlers: PeerHandler[] = []
  private peerDisconnectHandlers: PeerHandler[] = []
  private errorHandlers: ErrorHandler[] = []

  // Store-and-forward spool
  private messageSpooler: Map<string, SpooledMessage[]> = new Map()

  // Intervals
  private scanInterval: any = null
  private announceInterval: any = null
  private syncInterval: any = null
  private maintenanceInterval: any = null
  private isScanning = false

  // Statistics
  private stats = {
    messagesSent: 0,
    messagesReceived: 0,
    messagesRelayed: 0,
    duplicatesDropped: 0,
    connectionAttempts: 0,
    connectionSuccesses: 0,
  }

  // ============================================
  // INITIALIZATION
  // ============================================

  isNative(): boolean {
    return Capacitor.isNativePlatform()
  }

  async initialize(peerId: string): Promise<boolean> {
    if (!this.isNative()) {
      console.log('[BLEMesh] Not running in native app, mesh disabled')
      return false
    }

    this.myPeerId = peerId
    console.log('[BLEMesh] Initializing with peer ID:', peerId.slice(0, 8))

    try {
      const { BleClient } = await import('@capacitor-community/bluetooth-le')
      this.blePlugin = BleClient

      await this.blePlugin.initialize({
        androidNeverForLocation: false,
      })

      const isEnabled = await this.blePlugin.isEnabled()
      if (!isEnabled) {
        console.log('[BLEMesh] Bluetooth not enabled, attempting to enable...')
        try {
          await this.blePlugin.enable()
        } catch (e) {
          console.warn('[BLEMesh] Could not enable Bluetooth:', e)
        }
      }

      // Load existing message hashes for deduplication
      await this.loadMessageHashes()

      console.log('[BLEMesh] Initialized successfully')
      return true
    } catch (error) {
      console.error('[BLEMesh] Initialization failed:', error)
      return false
    }
  }

  private async loadMessageHashes(): Promise<void> {
    try {
      const messages = await storage.getMessages(500)
      messages.forEach((msg) => {
        const hash = generatePacketHash(msg.senderId, msg.timestamp, this.getMessageTypeFromMeshMessage(msg))
        messageDeduplicator.markSeen(hash)
      })
      console.log(`[BLEMesh] Loaded ${messages.length} message hashes`)
    } catch (error) {
      console.error('[BLEMesh] Failed to load message hashes:', error)
    }
  }

  // ============================================
  // START/STOP
  // ============================================

  async start(): Promise<void> {
    if (!this.blePlugin || this.isRunning) return

    try {
      this.isRunning = true
      console.log('[BLEMesh] Starting mesh network...')

      // Start scanning
      await this.startScanning()

      // Set up periodic scan restart
      this.scanInterval = setInterval(async () => {
        if (this.isRunning && !this.isScanning) {
          await this.startScanning()
        }
      }, SCAN_INTERVAL_MS + SCAN_DURATION_MS)

      // Set up periodic announcements
      this.announceInterval = setInterval(async () => {
        await this.broadcastAnnounce()
      }, ANNOUNCE_INTERVAL_MS)

      // Set up periodic sync
      this.syncInterval = setInterval(async () => {
        await this.syncWithAllPeers()
      }, MESSAGE_SYNC_INTERVAL_MS)

      // Set up maintenance (cleanup, spool retry, etc.)
      this.maintenanceInterval = setInterval(() => {
        this.performMaintenance()
      }, MAINTENANCE_INTERVAL_MS)

      // Initial announcement
      await this.broadcastAnnounce()

      console.log('[BLEMesh] Mesh started - scanning and ready')
    } catch (error) {
      console.error('[BLEMesh] Failed to start:', error)
      this.isRunning = false
      this.errorHandlers.forEach((h) => h(error as Error))
    }
  }

  async stop(): Promise<void> {
    if (!this.blePlugin || !this.isRunning) return

    try {
      // Clear intervals
      if (this.scanInterval) clearInterval(this.scanInterval)
      if (this.announceInterval) clearInterval(this.announceInterval)
      if (this.syncInterval) clearInterval(this.syncInterval)
      if (this.maintenanceInterval) clearInterval(this.maintenanceInterval)

      this.scanInterval = null
      this.announceInterval = null
      this.syncInterval = null
      this.maintenanceInterval = null

      // Stop scanning
      await this.stopScanning()

      // Disconnect all peers
      for (const [deviceId] of this.peers) {
        try {
          await this.blePlugin.disconnect(deviceId)
        } catch {}
      }

      this.peers.clear()
      this.discoveredDevices.clear()
      this.messageSpooler.clear()
      this.isRunning = false

      console.log('[BLEMesh] Mesh stopped')
    } catch (error) {
      console.error('[BLEMesh] Error stopping:', error)
    }
  }

  // ============================================
  // SCANNING
  // ============================================

  private async startScanning(): Promise<void> {
    if (!this.blePlugin || this.isScanning) return

    try {
      this.isScanning = true
      console.log('[BLEMesh] Starting BLE scan...')

      await this.blePlugin.requestLEScan(
        {
          services: [MESH_SERVICE_UUID],
          allowDuplicates: true,
          scanMode: 2, // LOW_LATENCY
        },
        (result: any) => this.handleScanResult(result)
      )

      // Also scan for devices by name (fallback)
      setTimeout(async () => {
        try {
          await this.blePlugin.requestLEScan(
            {
              allowDuplicates: true,
              scanMode: 2,
            },
            (result: any) => {
              if (result.device?.name?.startsWith('MR_')) {
                this.handleScanResult(result)
              }
            }
          )
        } catch {}
      }, 500)

      // Stop scan after duration
      setTimeout(async () => {
        await this.stopScanning()
      }, SCAN_DURATION_MS)
    } catch (error) {
      console.error('[BLEMesh] Scan failed:', error)
      this.isScanning = false
    }
  }

  private async stopScanning(): Promise<void> {
    if (!this.blePlugin) return

    try {
      await this.blePlugin.stopLEScan()
      this.isScanning = false
    } catch {
      this.isScanning = false
    }
  }

  private handleScanResult(result: any): void {
    const device = result.device
    if (!device?.deviceId) return

    const deviceName = device.name || device.localName || ''
    if (!deviceName.startsWith('MR_')) return

    const peerId = deviceName.replace('MR_', '')

    // Don't connect to ourselves
    if (peerId === this.myPeerId.slice(0, 8)) return

    // Check RSSI threshold
    if (result.rssi && result.rssi < RSSI_THRESHOLD) return

    // Track discovered device
    const existing = this.discoveredDevices.get(device.deviceId)
    if (!existing) {
      console.log(`[BLEMesh] Discovered peer: ${deviceName} (RSSI: ${result.rssi})`)
    }

    this.discoveredDevices.set(device.deviceId, {
      deviceId: device.deviceId,
      name: deviceName,
      rssi: result.rssi || -100,
      lastSeen: Date.now(),
    })

    // Try to connect if not already connected and within limits
    const peer = this.peers.get(device.deviceId)
    if (!peer || peer.state === PeerConnectionState.DISCONNECTED) {
      if (this.getConnectedPeerCount() < MAX_CONCURRENT_PEERS) {
        this.connectToPeer(device.deviceId, deviceName)
      }
    }
  }

  // ============================================
  // CONNECTION MANAGEMENT
  // ============================================

  private async connectToPeer(deviceId: string, deviceName: string): Promise<void> {
    if (!this.blePlugin) return

    // Check cooldown
    const existingPeer = this.peers.get(deviceId)
    if (existingPeer) {
      if (existingPeer.state === PeerConnectionState.CONNECTING) return
      if (existingPeer.state === PeerConnectionState.CONNECTED) return
      if (existingPeer.state === PeerConnectionState.COOLDOWN) {
        const cooldownElapsed = Date.now() - (existingPeer.lastConnectionAttempt || 0)
        if (cooldownElapsed < RECONNECT_COOLDOWN_MS) return
      }
    }

    const peerId = deviceName.replace('MR_', '')

    // Create/update peer state
    const peer: PeerState = {
      id: peerId,
      deviceId,
      name: deviceName,
      state: PeerConnectionState.CONNECTING,
      rssi: this.discoveredDevices.get(deviceId)?.rssi || -100,
      lastSeen: Date.now(),
      lastConnectionAttempt: Date.now(),
      messageCount: existingPeer?.messageCount || 0,
      knownHashes: existingPeer?.knownHashes || new Set(),
    }

    this.peers.set(deviceId, peer)
    this.stats.connectionAttempts++

    console.log(`[BLEMesh] Connecting to ${deviceName}...`)

    try {
      // Set connection timeout
      const timeoutPromise = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Connection timeout')), CONNECTION_TIMEOUT_MS)
      )

      const connectPromise = this.blePlugin.connect(
        deviceId,
        (disconnectedId: string) => this.handleDisconnect(disconnectedId),
        { timeout: CONNECTION_TIMEOUT_MS }
      )

      await Promise.race([connectPromise, timeoutPromise])

      // Connection successful
      peer.state = PeerConnectionState.CONNECTED
      peer.lastSeen = Date.now()
      this.stats.connectionSuccesses++

      console.log(`[BLEMesh] Connected to ${deviceName}`)

      // Notify handlers
      this.peerConnectHandlers.forEach((h) => h(peerId, deviceName))

      // Sync messages with new peer
      await this.syncWithPeer(deviceId)

      // Process any spooled messages for this peer
      await this.processSpooledMessages(peerId)
    } catch (error) {
      console.warn(`[BLEMesh] Connection to ${deviceName} failed:`, error)
      peer.state = PeerConnectionState.COOLDOWN
      peer.lastConnectionAttempt = Date.now()
    }
  }

  private handleDisconnect(deviceId: string): void {
    const peer = this.peers.get(deviceId)
    if (peer) {
      console.log(`[BLEMesh] Peer disconnected: ${peer.name}`)
      peer.state = PeerConnectionState.DISCONNECTED
      this.peerDisconnectHandlers.forEach((h) => h(peer.id, peer.name))
    }
  }

  // ============================================
  // MESSAGE SENDING
  // ============================================

  async broadcast(message: MeshMessage): Promise<number> {
    // Generate dedup hash
    const hash = generatePacketHash(
      message.senderId,
      message.timestamp,
      this.getMessageTypeFromMeshMessage(message)
    )

    // Mark as our own to prevent echo
    messageDeduplicator.markOwnMessage(hash)

    // Save locally
    await storage.saveMessage(message)

    // Encode the message
    const payload = this.encodeMeshMessage(message)

    // Fragment if needed
    let packets: { data: Uint8Array; isFragment: boolean }[]
    if (payload.length > DEFAULT_CHUNK_SIZE) {
      const { fragmentId, fragments } = fragmentMessage(payload)
      packets = fragments.map((fragment, index) => {
        const header = encodeFragmentHeader(fragmentId, index, fragments.length, payload.length)
        const combined = new Uint8Array(header.length + fragment.length)
        combined.set(header)
        combined.set(fragment, header.length)
        return { data: combined, isFragment: true }
      })
    } else {
      packets = [{ data: payload, isFragment: false }]
    }

    // Send to all connected peers
    let sent = 0
    for (const [deviceId, peer] of this.peers) {
      if (peer.state !== PeerConnectionState.CONNECTED) continue

      try {
        for (const packet of packets) {
          await this.sendToPeer(deviceId, packet.data)
          // Fragment pacing (30ms between fragments)
          if (packet.isFragment) {
            await new Promise((r) => setTimeout(r, 30))
          }
        }
        sent++
        peer.messageCount++
        this.stats.messagesSent++
        console.log(`[BLEMesh] Sent to ${peer.name}`)
      } catch (error) {
        console.warn(`[BLEMesh] Failed to send to ${peer.name}:`, error)
      }
    }

    // If we have no connected peers, spool the message
    if (sent === 0 && message.type !== 'announce') {
      this.spoolMessage(message)
    }

    return sent
  }

  private async sendToPeer(deviceId: string, data: Uint8Array): Promise<void> {
    if (!this.blePlugin) return

    await this.blePlugin.write(
      deviceId,
      MESH_SERVICE_UUID,
      MESSAGE_CHAR_UUID,
      data
    )
  }

  // ============================================
  // MESSAGE RECEIVING
  // ============================================

  async receivePacket(data: Uint8Array, fromDeviceId: string): Promise<void> {
    try {
      // Check if fragment
      const fragHeader = decodeFragmentHeader(data)
      if (fragHeader && fragHeader.total > 1) {
        // This is a fragment
        const fragmentData = data.slice(16) // Skip fragment header
        const assembled = fragmentAssembler.addFragment(
          fragHeader.fragmentId,
          fragHeader.index,
          fragHeader.total,
          fragHeader.originalSize,
          fragmentData
        )

        if (assembled) {
          // All fragments received, process complete message
          await this.processReceivedPayload(assembled, fromDeviceId)
        }
        return
      }

      // Not a fragment, process directly
      await this.processReceivedPayload(data, fromDeviceId)
    } catch (error) {
      console.error('[BLEMesh] Failed to process packet:', error)
    }
  }

  private async processReceivedPayload(data: Uint8Array, fromDeviceId: string): Promise<void> {
    // Decode message
    const message = this.decodeMeshMessage(data)
    if (!message) {
      console.warn('[BLEMesh] Failed to decode message')
      return
    }

    // Generate dedup hash
    const hash = generatePacketHash(
      message.senderId,
      message.timestamp,
      this.getMessageTypeFromMeshMessage(message)
    )

    // Check for duplicate
    if (messageDeduplicator.isDuplicate(hash)) {
      this.stats.duplicatesDropped++
      return
    }

    // Mark as seen with ingress device
    messageDeduplicator.markSeen(hash, fromDeviceId)

    // Validate timestamp
    if (!isTimestampValid(message.timestamp)) {
      console.warn('[BLEMesh] Message timestamp out of range')
      return
    }

    this.stats.messagesReceived++
    console.log(`[BLEMesh] Received ${message.type} from ${message.senderId.slice(0, 8)}`)

    // Save message
    await storage.saveMessage(message)

    // Notify handlers
    this.messageHandlers.forEach((h) => h(message))

    // Show notification for alerts
    if (message.type === 'alert') {
      try {
        crypto.showAlertNotification('MeshRelay Alert', message.content.slice(0, 100))
      } catch {}
    }

    // Relay decision
    if (message.hopCount < message.maxHops) {
      await this.relayMessage(message, hash, fromDeviceId)
    }

    // Update peer info
    const peer = this.peers.get(fromDeviceId)
    if (peer) {
      peer.lastSeen = Date.now()
      peer.messageCount++
      peer.knownHashes.add(hash)
    }
  }

  // ============================================
  // RELAY LOGIC
  // ============================================

  private async relayMessage(
    message: MeshMessage,
    hash: string,
    fromDeviceId: string
  ): Promise<void> {
    // Increment hop count
    const relayMessage = { ...message, hopCount: message.hopCount + 1 }

    // Calculate adaptive jitter based on peer count
    const jitter = calculateJitter(this.getConnectedPeerCount())
    await new Promise((r) => setTimeout(r, jitter))

    // Encode for relay
    const payload = this.encodeMeshMessage(relayMessage)

    // Send to all peers except the source
    for (const [deviceId, peer] of this.peers) {
      if (peer.state !== PeerConnectionState.CONNECTED) continue
      if (deviceId === fromDeviceId) continue // Don't relay back

      // Check if this peer should receive (ingress suppression)
      if (!messageDeduplicator.shouldRelayTo(hash, deviceId)) continue

      try {
        await this.sendToPeer(deviceId, payload)
        this.stats.messagesRelayed++
      } catch (error) {
        console.warn(`[BLEMesh] Failed to relay to ${peer.name}:`, error)
      }
    }
  }

  // ============================================
  // GOSSIP SYNC
  // ============================================

  private async broadcastAnnounce(): Promise<void> {
    if (!this.isRunning) return

    const announce: MeshMessage = {
      id: crypto.generateId(),
      type: 'announce',
      content: 'presence',
      timestamp: Date.now(),
      expiresAt: Date.now() + 60 * 60 * 1000,
      hopCount: 0,
      maxHops: DEFAULT_TTL,
      senderId: this.myPeerId,
      hash: '',
    }

    announce.hash = generatePacketHash(announce.senderId, announce.timestamp, MessageType.ANNOUNCE)

    // Don't store announces
    messageDeduplicator.markOwnMessage(announce.hash)

    const payload = this.encodeMeshMessage(announce)

    for (const [deviceId, peer] of this.peers) {
      if (peer.state !== PeerConnectionState.CONNECTED) continue

      try {
        await this.sendToPeer(deviceId, payload)
      } catch {}
    }
  }

  private async syncWithPeer(deviceId: string): Promise<void> {
    const peer = this.peers.get(deviceId)
    if (!peer || peer.state !== PeerConnectionState.CONNECTED) return

    try {
      // Get messages to sync
      const messages = await storage.getMessages(100)
      const now = Date.now()
      const toSync = messages.filter(
        (msg) =>
          (msg.type === 'news' || msg.type === 'alert') &&
          msg.expiresAt > now &&
          msg.hopCount < msg.maxHops
      )

      console.log(`[BLEMesh] Syncing ${toSync.length} messages to ${peer.name}`)

      for (const message of toSync) {
        const hash = generatePacketHash(
          message.senderId,
          message.timestamp,
          this.getMessageTypeFromMeshMessage(message)
        )

        // Skip if peer already has this message
        if (peer.knownHashes.has(hash)) continue

        const relayMessage = { ...message, hopCount: message.hopCount + 1 }
        const payload = this.encodeMeshMessage(relayMessage)

        try {
          await this.sendToPeer(deviceId, payload)
          peer.knownHashes.add(hash)
          // Pacing
          await new Promise((r) => setTimeout(r, 50))
        } catch (error) {
          console.warn(`[BLEMesh] Sync failed:`, error)
          break
        }
      }
    } catch (error) {
      console.error(`[BLEMesh] Sync error:`, error)
    }
  }

  private async syncWithAllPeers(): Promise<void> {
    for (const [deviceId] of this.peers) {
      await this.syncWithPeer(deviceId)
    }
  }

  // ============================================
  // STORE-AND-FORWARD
  // ============================================

  private spoolMessage(message: MeshMessage): void {
    const key = message.recipientId || 'broadcast'
    const spooled = this.messageSpooler.get(key) || []
    spooled.push({ message, enqueuedAt: Date.now(), targetPeerId: message.recipientId })
    this.messageSpooler.set(key, spooled)
    console.log(`[BLEMesh] Spooled message for ${key}`)
  }

  private async processSpooledMessages(peerId?: string): Promise<void> {
    const now = Date.now()

    // Process messages for specific peer or broadcast
    const keys = peerId ? [peerId, 'broadcast'] : ['broadcast']

    for (const key of keys) {
      const spooled = this.messageSpooler.get(key)
      if (!spooled) continue

      const stillValid: SpooledMessage[] = []

      for (const entry of spooled) {
        // Check spool window
        if (now - entry.enqueuedAt > SPOOL_WINDOW_MS) {
          console.log(`[BLEMesh] Spool expired for message`)
          continue
        }

        // Try to send
        try {
          await this.broadcast(entry.message)
          console.log(`[BLEMesh] Sent spooled message`)
        } catch {
          stillValid.push(entry)
        }
      }

      if (stillValid.length > 0) {
        this.messageSpooler.set(key, stillValid)
      } else {
        this.messageSpooler.delete(key)
      }
    }
  }

  // ============================================
  // MAINTENANCE
  // ============================================

  private performMaintenance(): void {
    const now = Date.now()

    // Clean up stale discovered devices
    for (const [deviceId, device] of this.discoveredDevices) {
      if (now - device.lastSeen > 60_000) {
        this.discoveredDevices.delete(deviceId)
      }
    }

    // Clean up disconnected peers
    for (const [deviceId, peer] of this.peers) {
      if (peer.state === PeerConnectionState.DISCONNECTED) {
        if (now - peer.lastSeen > 30_000) {
          this.peers.delete(deviceId)
        }
      }
    }

    // Clean up expired spooled messages
    for (const [key, spooled] of this.messageSpooler) {
      const valid = spooled.filter((s) => now - s.enqueuedAt < SPOOL_WINDOW_MS)
      if (valid.length > 0) {
        this.messageSpooler.set(key, valid)
      } else {
        this.messageSpooler.delete(key)
      }
    }

    // Try to connect to discovered but unconnected devices
    if (this.getConnectedPeerCount() < MAX_CONCURRENT_PEERS) {
      for (const [deviceId, device] of this.discoveredDevices) {
        const peer = this.peers.get(deviceId)
        if (!peer || peer.state === PeerConnectionState.DISCONNECTED) {
          this.connectToPeer(deviceId, device.name)
          break // One at a time
        }
      }
    }
  }

  // ============================================
  // ENCODING/DECODING
  // ============================================

  private encodeMeshMessage(message: MeshMessage): Uint8Array {
    const encoder = new TextEncoder()
    const contentBytes = encoder.encode(message.content)
    const senderIdBytes = encodeId(message.senderId)

    // Calculate flags
    let flags = PacketFlags.NONE
    if (message.recipientId) flags |= PacketFlags.HAS_RECIPIENT
    if (message.encrypted) flags |= PacketFlags.IS_ENCRYPTED

    // Build header
    const header = encodeHeader({
      version: PROTOCOL_VERSION,
      type: this.getMessageTypeFromMeshMessage(message),
      ttl: message.maxHops - message.hopCount,
      flags,
      timestamp: message.timestamp,
      payloadLength: contentBytes.length,
    })

    // Calculate total size
    let totalSize = header.length + senderIdBytes.length + contentBytes.length
    if (message.recipientId) totalSize += 8

    const result = new Uint8Array(totalSize)
    let offset = 0

    result.set(header, offset)
    offset += header.length

    result.set(senderIdBytes, offset)
    offset += senderIdBytes.length

    if (message.recipientId) {
      result.set(encodeId(message.recipientId), offset)
      offset += 8
    }

    result.set(contentBytes, offset)

    return result
  }

  private decodeMeshMessage(data: Uint8Array): MeshMessage | null {
    if (data.length < 22) return null // Minimum: 14 header + 8 sender

    const header = decodeHeader(data)
    if (!header) return null

    if (header.version !== PROTOCOL_VERSION) {
      console.warn('[BLEMesh] Unknown protocol version:', header.version)
      return null
    }

    let offset = 14
    const senderId = decodeId(data.slice(offset, offset + 8))
    offset += 8

    let recipientId: string | undefined
    if (header.flags & PacketFlags.HAS_RECIPIENT) {
      recipientId = decodeId(data.slice(offset, offset + 8))
      offset += 8
    }

    const contentBytes = data.slice(offset, offset + header.payloadLength)
    const decoder = new TextDecoder()
    const content = decoder.decode(contentBytes)

    return {
      id: crypto.generateId(),
      type: this.getMeshMessageTypeFromProtocol(header.type),
      content,
      timestamp: header.timestamp,
      expiresAt: header.timestamp + 24 * 60 * 60 * 1000, // 24 hours default
      hopCount: DEFAULT_TTL - header.ttl,
      maxHops: DEFAULT_TTL,
      senderId,
      recipientId,
      encrypted: (header.flags & PacketFlags.IS_ENCRYPTED) !== 0,
      hash: generatePacketHash(senderId, header.timestamp, header.type),
    }
  }

  private getMessageTypeFromMeshMessage(message: MeshMessage): MessageType {
    switch (message.type) {
      case 'announce':
        return MessageType.ANNOUNCE
      case 'alert':
        return MessageType.ALERT
      case 'dm':
        return MessageType.DIRECT
      default:
        return MessageType.MESSAGE
    }
  }

  private getMeshMessageTypeFromProtocol(type: MessageType): MeshMessage['type'] {
    switch (type) {
      case MessageType.ANNOUNCE:
        return 'announce'
      case MessageType.ALERT:
        return 'alert'
      case MessageType.DIRECT:
        return 'dm'
      default:
        return 'news'
    }
  }

  // ============================================
  // PUBLIC API
  // ============================================

  getConnectedPeerCount(): number {
    let count = 0
    for (const peer of this.peers.values()) {
      if (peer.state === PeerConnectionState.CONNECTED) count++
    }
    return count
  }

  getConnectedPeers(): PeerState[] {
    return Array.from(this.peers.values()).filter(
      (p) => p.state === PeerConnectionState.CONNECTED
    )
  }

  isActive(): boolean {
    return this.isRunning
  }

  getStats() {
    return { ...this.stats }
  }

  // Event handlers
  onMessage(handler: MessageHandler): () => void {
    this.messageHandlers.push(handler)
    return () => {
      const idx = this.messageHandlers.indexOf(handler)
      if (idx > -1) this.messageHandlers.splice(idx, 1)
    }
  }

  onPeerConnected(handler: PeerHandler): () => void {
    this.peerConnectHandlers.push(handler)
    return () => {
      const idx = this.peerConnectHandlers.indexOf(handler)
      if (idx > -1) this.peerConnectHandlers.splice(idx, 1)
    }
  }

  onPeerDisconnected(handler: PeerHandler): () => void {
    this.peerDisconnectHandlers.push(handler)
    return () => {
      const idx = this.peerDisconnectHandlers.indexOf(handler)
      if (idx > -1) this.peerDisconnectHandlers.splice(idx, 1)
    }
  }

  onError(handler: ErrorHandler): () => void {
    this.errorHandlers.push(handler)
    return () => {
      const idx = this.errorHandlers.indexOf(handler)
      if (idx > -1) this.errorHandlers.splice(idx, 1)
    }
  }
}

// Singleton instance
export const bleMeshService = new BLEMeshService()
