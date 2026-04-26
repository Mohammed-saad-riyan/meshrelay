// Mesh Controller - Handles BLE mesh networking with store-and-forward
import { bleTransport, type BLEPeer } from './bleTransport'
import * as storage from './storage'
import * as crypto from './crypto'
import type { MeshMessage } from '@/types'

// Mesh state
interface MeshState {
  isScanning: boolean
  connectedPeers: number
  lastScanTime: number
  messagesRelayed: number
}

type StateChangeHandler = (state: MeshState) => void
type MessageReceivedHandler = (message: MeshMessage) => void

class MeshController {
  private state: MeshState = {
    isScanning: false,
    connectedPeers: 0,
    lastScanTime: 0,
    messagesRelayed: 0
  }

  private stateHandlers: StateChangeHandler[] = []
  private messageHandlers: MessageReceivedHandler[] = []
  private syncInProgress = new Set<string>()

  constructor() {
    // Set up BLE event handlers
    bleTransport.onConnection(this.handlePeerConnected.bind(this))
    bleTransport.onDisconnection(this.handlePeerDisconnected.bind(this))
    bleTransport.onMessage(this.handleMessageReceived.bind(this))
    bleTransport.onError(this.handleError.bind(this))
  }

  // Check if Bluetooth is supported
  isSupported(): boolean {
    return bleTransport.isSupported()
  }

  // Get current state
  getState(): MeshState {
    return { ...this.state }
  }

  // Scan for mesh peers (requires user gesture)
  async scanForPeers(): Promise<boolean> {
    if (!this.isSupported()) {
      console.warn('Web Bluetooth not supported')
      return false
    }

    this.updateState({ isScanning: true })

    try {
      const device = await bleTransport.scan()

      if (device) {
        // Connect to the found device
        await bleTransport.connect(device)
        return true
      }

      return false
    } catch (error) {
      console.error('Scan failed:', error)
      return false
    } finally {
      this.updateState({
        isScanning: false,
        lastScanTime: Date.now()
      })
    }
  }

  // Handle new peer connection
  private async handlePeerConnected(peer: BLEPeer): Promise<void> {
    console.log('Peer connected:', peer.peerId)

    this.updateState({
      connectedPeers: bleTransport.getConnectedPeers().length
    })

    // Sync all unexpired messages to the new peer
    await this.syncMessagesToNewPeer(peer.peerId)
  }

  // Sync all unexpired news/alert messages to a newly connected peer
  private async syncMessagesToNewPeer(peerId: string): Promise<void> {
    // Prevent duplicate syncs
    if (this.syncInProgress.has(peerId)) {
      return
    }
    this.syncInProgress.add(peerId)

    try {
      // Get all unexpired messages from storage
      const allMessages = await storage.getMessages(500) // Get more messages
      const now = Date.now()

      // Filter to only news and alerts that haven't expired
      const toSync = allMessages.filter(msg =>
        (msg.type === 'news' || msg.type === 'alert') &&
        msg.expiresAt > now &&
        msg.hopCount < msg.maxHops
      )

      console.log(`Syncing ${toSync.length} messages to peer ${peerId}`)

      // Send each message to the peer
      for (const message of toSync) {
        // Increment hop count for relay
        const relayMessage = {
          ...message,
          hopCount: message.hopCount + 1
        }

        const success = await bleTransport.sendMessage(peerId, relayMessage)
        if (success) {
          this.state.messagesRelayed++
        }

        // Small delay between messages to avoid overwhelming
        await new Promise(resolve => setTimeout(resolve, 50))
      }

      this.updateState({ messagesRelayed: this.state.messagesRelayed })
    } catch (error) {
      console.error('Sync failed:', error)
    } finally {
      this.syncInProgress.delete(peerId)
    }
  }

  // Handle peer disconnection
  private handlePeerDisconnected(peer: BLEPeer): void {
    console.log('Peer disconnected:', peer.peerId)
    this.updateState({
      connectedPeers: bleTransport.getConnectedPeers().length
    })
  }

  // Handle incoming message
  private async handleMessageReceived(message: MeshMessage, peerId: string): Promise<void> {
    console.log('Message received from', peerId, ':', message.type)

    // Save the message
    await storage.saveMessage(message)

    // Notify handlers
    this.messageHandlers.forEach(handler => handler(message))

    // If it's a news or alert, show notification
    if (message.type === 'alert') {
      crypto.showAlertNotification('MeshRelay Alert', message.content.slice(0, 100))
    }

    // Relay to other connected peers (except the one we got it from)
    if (message.hopCount < message.maxHops) {
      await this.relayMessageToOthers(message, peerId)
    }
  }

  // Relay a message to all peers except the source
  private async relayMessageToOthers(message: MeshMessage, excludePeerId: string): Promise<void> {
    const peers = bleTransport.getConnectedPeers()

    for (const peer of peers) {
      if (peer.peerId !== excludePeerId && peer.state === 'connected') {
        const relayMessage = {
          ...message,
          hopCount: message.hopCount + 1
        }

        const success = await bleTransport.sendMessage(peer.peerId, relayMessage)
        if (success) {
          this.state.messagesRelayed++
        }
      }
    }

    this.updateState({ messagesRelayed: this.state.messagesRelayed })
  }

  // Broadcast a new message to all connected peers
  async broadcastMessage(message: MeshMessage): Promise<number> {
    // Save locally first
    await storage.saveMessage(message)

    // Send to all connected peers
    const sentCount = await bleTransport.broadcast(message)

    return sentCount
  }

  // Handle errors
  private handleError(error: Error, peerId?: string): void {
    console.error('Mesh error:', error, peerId ? `(peer: ${peerId})` : '')
  }

  // Update state and notify handlers
  private updateState(partial: Partial<MeshState>): void {
    this.state = { ...this.state, ...partial }
    this.stateHandlers.forEach(handler => handler(this.state))
  }

  // Event subscriptions
  onStateChange(handler: StateChangeHandler): () => void {
    this.stateHandlers.push(handler)
    return () => {
      const idx = this.stateHandlers.indexOf(handler)
      if (idx > -1) this.stateHandlers.splice(idx, 1)
    }
  }

  onMessage(handler: MessageReceivedHandler): () => void {
    this.messageHandlers.push(handler)
    return () => {
      const idx = this.messageHandlers.indexOf(handler)
      if (idx > -1) this.messageHandlers.splice(idx, 1)
    }
  }

  // Get connected peer count
  getConnectedPeerCount(): number {
    return bleTransport.getConnectedPeers().length
  }

  // Disconnect all
  async disconnectAll(): Promise<void> {
    await bleTransport.disconnectAll()
    this.updateState({ connectedPeers: 0 })
  }
}

// Singleton
export const meshController = new MeshController()
