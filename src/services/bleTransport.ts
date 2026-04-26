// Bluetooth Low Energy Transport Layer
// Sophisticated GATT-based mesh messaging inspired by BitChat
import type { MeshMessage, MessageEnvelope } from '@/types'
import * as processor from './messageProcessor'
import * as storage from './storage'

// BLE Service and Characteristic UUIDs (matching ARCHITECTURE.md)
export const BLE_SERVICE_UUID = '12345678-1234-5678-1234-56789abcdef0'
export const MESSAGE_WRITE_UUID = '12345678-1234-5678-1234-56789abcdef1'
export const MESSAGE_NOTIFY_UUID = '12345678-1234-5678-1234-56789abcdef2'
export const HANDSHAKE_UUID = '12345678-1234-5678-1234-56789abcdef3'

// MTU for BLE - typically 512 bytes max, we use 500 for safety
const BLE_MTU = 500

// Connection states
export type BLEConnectionState = 'disconnected' | 'connecting' | 'connected' | 'error'

// Packet types for our mesh protocol
export const PacketType = {
  HANDSHAKE: 0x01,
  HANDSHAKE_ACK: 0x02,
  MESSAGE: 0x03,
  MESSAGE_ACK: 0x04,
  FRAGMENT: 0x05,
  FRAGMENT_ACK: 0x06,
  PING: 0x07,
  PONG: 0x08,
} as const

export type PacketTypeValue = typeof PacketType[keyof typeof PacketType]

// Binary packet structure
export interface BLEPacket {
  type: PacketTypeValue
  sequenceId: number
  fragmentIndex?: number
  fragmentTotal?: number
  payload: Uint8Array
}

// Connected peer info
export interface BLEPeer {
  device: BluetoothDevice
  server: BluetoothRemoteGATTServer | null
  service: BluetoothRemoteGATTService | null
  writeChar: BluetoothRemoteGATTCharacteristic | null
  notifyChar: BluetoothRemoteGATTCharacteristic | null
  state: BLEConnectionState
  lastSeen: number
  messageCount: number
  peerId: string
}

// Event handlers
type MessageHandler = (message: MeshMessage, peerId: string) => void
type ConnectionHandler = (peer: BLEPeer) => void
type ErrorHandler = (error: Error, peerId?: string) => void

// BLE Transport Manager
class BLETransportManager {
  private peers: Map<string, BLEPeer> = new Map()
  private messageHandlers: MessageHandler[] = []
  private connectionHandlers: ConnectionHandler[] = []
  private disconnectionHandlers: ConnectionHandler[] = []
  private errorHandlers: ErrorHandler[] = []
  private sequenceCounter = 0
  private pendingFragments: Map<string, Map<number, Uint8Array>> = new Map()
  private scanning = false

  // Check if Web Bluetooth is available
  isSupported(): boolean {
    return typeof navigator !== 'undefined' && 'bluetooth' in navigator
  }

  // Request device scan - requires user gesture
  async scan(): Promise<BluetoothDevice | null> {
    if (!this.isSupported() || !navigator.bluetooth) {
      throw new Error('Web Bluetooth not supported')
    }

    this.scanning = true

    try {
      const device = await navigator.bluetooth.requestDevice({
        filters: [{ services: [BLE_SERVICE_UUID] }],
        optionalServices: [BLE_SERVICE_UUID]
      })

      this.scanning = false
      return device
    } catch (error) {
      this.scanning = false
      if ((error as Error).name === 'NotFoundError') {
        // User cancelled - not an error
        return null
      }
      throw error
    }
  }

  isScanning(): boolean {
    return this.scanning
  }

  // Connect to a BLE device
  async connect(device: BluetoothDevice): Promise<BLEPeer> {
    const peerId = device.id

    // Check if already connected
    const existingPeer = this.peers.get(peerId)
    if (existingPeer?.state === 'connected') {
      return existingPeer
    }

    const peer: BLEPeer = {
      device,
      server: null,
      service: null,
      writeChar: null,
      notifyChar: null,
      state: 'connecting',
      lastSeen: Date.now(),
      messageCount: 0,
      peerId
    }

    this.peers.set(peerId, peer)

    try {
      // Connect to GATT server
      if (!device.gatt) {
        throw new Error('Device does not support GATT')
      }

      peer.server = await device.gatt.connect()

      // Get primary service
      peer.service = await peer.server.getPrimaryService(BLE_SERVICE_UUID)

      // Get characteristics
      peer.writeChar = await peer.service.getCharacteristic(MESSAGE_WRITE_UUID)
      peer.notifyChar = await peer.service.getCharacteristic(MESSAGE_NOTIFY_UUID)

      // Subscribe to notifications
      await peer.notifyChar.startNotifications()
      peer.notifyChar.addEventListener('characteristicvaluechanged',
        (event) => this.handleNotification(event, peerId))

      // Handle disconnection
      device.addEventListener('gattserverdisconnected', () => {
        this.handleDisconnection(peerId)
      })

      peer.state = 'connected'
      peer.lastSeen = Date.now()

      // Send handshake
      await this.sendHandshake(peer)

      // Notify handlers
      this.connectionHandlers.forEach(handler => handler(peer))

      return peer
    } catch (error) {
      peer.state = 'error'
      this.errorHandlers.forEach(handler =>
        handler(error as Error, peerId))
      throw error
    }
  }

  // Disconnect from a peer
  async disconnect(peerId: string): Promise<void> {
    const peer = this.peers.get(peerId)
    if (!peer) return

    try {
      if (peer.notifyChar) {
        await peer.notifyChar.stopNotifications()
      }
      if (peer.server?.connected) {
        peer.server.disconnect()
      }
    } catch {
      // Ignore disconnection errors
    }

    this.handleDisconnection(peerId)
  }

  // Handle disconnection
  private handleDisconnection(peerId: string): void {
    const peer = this.peers.get(peerId)
    if (!peer) return

    peer.state = 'disconnected'
    peer.server = null
    peer.service = null
    peer.writeChar = null
    peer.notifyChar = null

    this.disconnectionHandlers.forEach(handler => handler(peer))
  }

  // Send handshake packet
  private async sendHandshake(peer: BLEPeer): Promise<void> {
    const packet = this.createPacket(PacketType.HANDSHAKE, new Uint8Array([
      0x4D, 0x45, 0x53, 0x48, // "MESH" magic bytes
      0x01, // Protocol version
    ]))
    await this.sendPacket(peer, packet)
  }

  // Send a message to a specific peer
  async sendMessage(peerId: string, message: MeshMessage): Promise<boolean> {
    const peer = this.peers.get(peerId)
    if (!peer || peer.state !== 'connected' || !peer.writeChar) {
      return false
    }

    try {
      // Package the message
      const envelope = await processor.packageMessage(message)
      const data = JSON.stringify(envelope)
      const payload = new TextEncoder().encode(data)

      // Check if we need to fragment
      if (payload.length > BLE_MTU - 10) {
        await this.sendFragmented(peer, payload)
      } else {
        const packet = this.createPacket(PacketType.MESSAGE, payload)
        await this.sendPacket(peer, packet)
      }

      peer.messageCount++
      peer.lastSeen = Date.now()
      return true
    } catch (error) {
      this.errorHandlers.forEach(handler =>
        handler(error as Error, peerId))
      return false
    }
  }

  // Send fragmented message
  private async sendFragmented(peer: BLEPeer, payload: Uint8Array): Promise<void> {
    const fragmentSize = BLE_MTU - 10 // Leave room for header
    const totalFragments = Math.ceil(payload.length / fragmentSize)

    for (let i = 0; i < totalFragments; i++) {
      const start = i * fragmentSize
      const end = Math.min(start + fragmentSize, payload.length)
      const fragmentData = payload.slice(start, end)

      const packet = this.createPacket(
        PacketType.FRAGMENT,
        fragmentData,
        i,
        totalFragments
      )
      await this.sendPacket(peer, packet)

      // Small delay between fragments
      await new Promise(resolve => setTimeout(resolve, 20))
    }
  }

  // Create a binary packet
  private createPacket(
    type: PacketTypeValue,
    payload: Uint8Array,
    fragmentIndex?: number,
    fragmentTotal?: number
  ): Uint8Array {
    const sequence = this.sequenceCounter++
    const hasFragment = fragmentIndex !== undefined

    // Packet structure:
    // [0]: Packet type
    // [1-2]: Sequence ID (16-bit)
    // [3]: Fragment index (if fragmented)
    // [4]: Fragment total (if fragmented)
    // [5+]: Payload

    const headerSize = hasFragment ? 5 : 3
    const packet = new Uint8Array(headerSize + payload.length)

    packet[0] = type
    packet[1] = (sequence >> 8) & 0xFF
    packet[2] = sequence & 0xFF

    if (hasFragment) {
      packet[3] = fragmentIndex!
      packet[4] = fragmentTotal!
    }

    packet.set(payload, headerSize)
    return packet
  }

  // Send packet to peer
  private async sendPacket(peer: BLEPeer, packet: Uint8Array): Promise<void> {
    if (!peer.writeChar) {
      throw new Error('Write characteristic not available')
    }
    // Create a proper ArrayBuffer from the Uint8Array
    const buffer = packet.buffer.slice(packet.byteOffset, packet.byteOffset + packet.byteLength)
    await peer.writeChar.writeValue(buffer as ArrayBuffer)
  }

  // Handle incoming notification
  private handleNotification(event: Event, peerId: string): void {
    const target = event.target as unknown as BluetoothRemoteGATTCharacteristic
    if (!target?.value) return

    const data = new Uint8Array(target.value.buffer)
    const packet = this.parsePacket(data)

    if (!packet) return

    const peer = this.peers.get(peerId)
    if (peer) {
      peer.lastSeen = Date.now()
    }

    switch (packet.type) {
      case PacketType.HANDSHAKE:
        this.handleHandshake(peerId, packet)
        break
      case PacketType.HANDSHAKE_ACK:
        // Handshake acknowledged
        break
      case PacketType.MESSAGE:
        this.handleMessage(peerId, packet)
        break
      case PacketType.FRAGMENT:
        this.handleFragment(peerId, packet)
        break
      case PacketType.PING:
        this.sendPong(peerId)
        break
      case PacketType.PONG:
        // Connection alive
        break
    }
  }

  // Parse incoming packet
  private parsePacket(data: Uint8Array): BLEPacket | null {
    if (data.length < 3) return null

    const type = data[0] as PacketTypeValue
    const sequenceId = (data[1] << 8) | data[2]

    // Check if it's a fragment
    if (type === PacketType.FRAGMENT && data.length >= 5) {
      return {
        type,
        sequenceId,
        fragmentIndex: data[3],
        fragmentTotal: data[4],
        payload: data.slice(5)
      }
    }

    return {
      type,
      sequenceId,
      payload: data.slice(3)
    }
  }

  // Handle handshake
  private async handleHandshake(peerId: string, _packet: BLEPacket): Promise<void> {
    const peer = this.peers.get(peerId)
    if (!peer) return

    // Send handshake acknowledgement
    const ackPacket = this.createPacket(PacketType.HANDSHAKE_ACK, new Uint8Array([0x01]))
    await this.sendPacket(peer, ackPacket)
  }

  // Handle complete message
  private async handleMessage(peerId: string, packet: BLEPacket): Promise<void> {
    try {
      const text = new TextDecoder().decode(packet.payload)
      const envelope = JSON.parse(text) as MessageEnvelope

      const result = await processor.processIncoming(envelope)

      if (result.accepted && result.message) {
        await storage.saveMessage(result.message)
        this.messageHandlers.forEach(handler =>
          handler(result.message!, peerId))

        // Auto-relay if message has hops remaining
        if (result.shouldRelay && result.message.hopCount < result.message.maxHops) {
          await this.relayMessage(result.message, peerId)
        }
      }
    } catch (error) {
      console.error('Failed to process BLE message:', error)
    }
  }

  // Handle fragment
  private async handleFragment(peerId: string, packet: BLEPacket): Promise<void> {
    if (packet.fragmentIndex === undefined || packet.fragmentTotal === undefined) {
      return
    }

    const fragmentKey = `${peerId}-${packet.sequenceId}`

    if (!this.pendingFragments.has(fragmentKey)) {
      this.pendingFragments.set(fragmentKey, new Map())
    }

    const fragments = this.pendingFragments.get(fragmentKey)!
    fragments.set(packet.fragmentIndex, packet.payload)

    // Check if we have all fragments
    if (fragments.size === packet.fragmentTotal) {
      // Reassemble
      const totalSize = Array.from(fragments.values())
        .reduce((sum, f) => sum + f.length, 0)
      const assembled = new Uint8Array(totalSize)

      let offset = 0
      for (let i = 0; i < packet.fragmentTotal; i++) {
        const fragment = fragments.get(i)!
        assembled.set(fragment, offset)
        offset += fragment.length
      }

      // Clean up
      this.pendingFragments.delete(fragmentKey)

      // Process as complete message
      const fakePacket: BLEPacket = {
        type: PacketType.MESSAGE,
        sequenceId: packet.sequenceId,
        payload: assembled
      }
      await this.handleMessage(peerId, fakePacket)
    }
  }

  // Send pong response
  private async sendPong(peerId: string): Promise<void> {
    const peer = this.peers.get(peerId)
    if (!peer) return

    const packet = this.createPacket(PacketType.PONG, new Uint8Array([0x01]))
    await this.sendPacket(peer, packet)
  }

  // Relay message to all connected peers except origin
  async relayMessage(message: MeshMessage, excludePeerId?: string): Promise<void> {
    const relayMessage = {
      ...message,
      hopCount: message.hopCount + 1
    }

    const promises: Promise<boolean>[] = []

    for (const [peerId, peer] of this.peers.entries()) {
      if (peerId !== excludePeerId && peer.state === 'connected') {
        promises.push(this.sendMessage(peerId, relayMessage))
      }
    }

    await Promise.all(promises)
  }

  // Broadcast message to all peers
  async broadcast(message: MeshMessage): Promise<number> {
    let sent = 0

    for (const [peerId, peer] of this.peers.entries()) {
      if (peer.state === 'connected') {
        const success = await this.sendMessage(peerId, message)
        if (success) sent++
      }
    }

    return sent
  }

  // Get all connected peers
  getConnectedPeers(): BLEPeer[] {
    return Array.from(this.peers.values())
      .filter(p => p.state === 'connected')
  }

  // Get peer by ID
  getPeer(peerId: string): BLEPeer | undefined {
    return this.peers.get(peerId)
  }

  // Event handlers
  onMessage(handler: MessageHandler): () => void {
    this.messageHandlers.push(handler)
    return () => {
      const index = this.messageHandlers.indexOf(handler)
      if (index > -1) this.messageHandlers.splice(index, 1)
    }
  }

  onConnection(handler: ConnectionHandler): () => void {
    this.connectionHandlers.push(handler)
    return () => {
      const index = this.connectionHandlers.indexOf(handler)
      if (index > -1) this.connectionHandlers.splice(index, 1)
    }
  }

  onDisconnection(handler: ConnectionHandler): () => void {
    this.disconnectionHandlers.push(handler)
    return () => {
      const index = this.disconnectionHandlers.indexOf(handler)
      if (index > -1) this.disconnectionHandlers.splice(index, 1)
    }
  }

  onError(handler: ErrorHandler): () => void {
    this.errorHandlers.push(handler)
    return () => {
      const index = this.errorHandlers.indexOf(handler)
      if (index > -1) this.errorHandlers.splice(index, 1)
    }
  }

  // Ping all peers to check connection
  async pingAll(): Promise<void> {
    for (const peer of this.getConnectedPeers()) {
      const packet = this.createPacket(PacketType.PING, new Uint8Array([0x01]))
      try {
        await this.sendPacket(peer, packet)
      } catch {
        // Connection may be lost
        this.handleDisconnection(peer.peerId)
      }
    }
  }

  // Disconnect all peers
  async disconnectAll(): Promise<void> {
    for (const peerId of this.peers.keys()) {
      await this.disconnect(peerId)
    }
  }
}

// Singleton instance
export const bleTransport = new BLETransportManager()
