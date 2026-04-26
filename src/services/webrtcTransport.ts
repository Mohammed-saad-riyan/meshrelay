// WebRTC Transport Layer
// Real implementation of peer-to-peer connection via QR-based signaling
import type { MeshMessage, MessageEnvelope } from '@/types'
import * as processor from './messageProcessor'
import * as storage from './storage'
import LZString from 'lz-string'

// WebRTC configuration - no STUN/TURN needed for local network
const RTC_CONFIG: RTCConfiguration = {
  iceServers: [], // Empty for local network only
  iceCandidatePoolSize: 0
}

// Connection states
export type WebRTCConnectionState =
  | 'idle'
  | 'creating-offer'
  | 'waiting-for-answer'
  | 'processing-answer'
  | 'connecting'
  | 'connected'
  | 'disconnected'
  | 'failed'

// Signaling data types
export interface SignalingOffer {
  type: 'offer'
  sdp: string
  iceCandidates: RTCIceCandidateInit[]
  peerId: string
  timestamp: number
}

export interface SignalingAnswer {
  type: 'answer'
  sdp: string
  iceCandidates: RTCIceCandidateInit[]
  peerId: string
  timestamp: number
}

export type SignalingData = SignalingOffer | SignalingAnswer

// Peer connection info
export interface WebRTCPeer {
  id: string
  connection: RTCPeerConnection
  dataChannel: RTCDataChannel | null
  state: WebRTCConnectionState
  lastSeen: number
  messageCount: number
}

// Event handlers
type MessageHandler = (message: MeshMessage, peerId: string) => void
type ConnectionHandler = (peer: WebRTCPeer) => void
type StateChangeHandler = (state: WebRTCConnectionState) => void
type ErrorHandler = (error: Error) => void

// Compress signaling data for QR codes
function compressSignaling(data: SignalingData): string {
  const json = JSON.stringify(data)
  return LZString.compressToEncodedURIComponent(json)
}

// Decompress signaling data from QR codes
function decompressSignaling(compressed: string): SignalingData | null {
  try {
    const json = LZString.decompressFromEncodedURIComponent(compressed)
    if (!json) return null
    return JSON.parse(json) as SignalingData
  } catch {
    return null
  }
}

// WebRTC Transport Manager
class WebRTCTransportManager {
  private peers: Map<string, WebRTCPeer> = new Map()
  private localPeerId: string = ''
  private currentState: WebRTCConnectionState = 'idle'
  private pendingConnection: RTCPeerConnection | null = null

  private messageHandlers: MessageHandler[] = []
  private connectionHandlers: ConnectionHandler[] = []
  private disconnectionHandlers: ConnectionHandler[] = []
  private stateChangeHandlers: StateChangeHandler[] = []
  private errorHandlers: ErrorHandler[] = []

  constructor() {
    this.localPeerId = this.generatePeerId()
  }

  private generatePeerId(): string {
    return Math.random().toString(36).substring(2, 10)
  }

  private setState(state: WebRTCConnectionState): void {
    this.currentState = state
    this.stateChangeHandlers.forEach(h => h(state))
  }

  getState(): WebRTCConnectionState {
    return this.currentState
  }

  getLocalPeerId(): string {
    return this.localPeerId
  }

  // Check if WebRTC is supported
  isSupported(): boolean {
    return typeof RTCPeerConnection !== 'undefined' &&
           typeof RTCDataChannel !== 'undefined'
  }

  // Step 1: Create an offer (initiator)
  async createOffer(): Promise<string> {
    if (!this.isSupported()) {
      throw new Error('WebRTC not supported')
    }

    this.setState('creating-offer')

    try {
      // Create peer connection
      const pc = new RTCPeerConnection(RTC_CONFIG)
      this.pendingConnection = pc

      // Create data channel BEFORE creating offer
      const dc = pc.createDataChannel('meshrelay', {
        ordered: true,
        maxRetransmits: 3
      })

      this.setupDataChannel(dc, 'pending')

      // Collect ICE candidates
      const iceCandidatesPromise = new Promise<RTCIceCandidateInit[]>((resolve) => {
        const candidates: RTCIceCandidateInit[] = []

        pc.onicecandidate = (event) => {
          if (event.candidate) {
            candidates.push(event.candidate.toJSON())
          }
        }

        pc.onicegatheringstatechange = () => {
          if (pc.iceGatheringState === 'complete') {
            resolve(candidates)
          }
        }

        // Timeout fallback
        setTimeout(() => resolve(candidates), 3000)
      })

      // Create offer
      const offer = await pc.createOffer()
      await pc.setLocalDescription(offer)

      // Wait for ICE gathering
      const iceCandidates = await iceCandidatesPromise

      // Create signaling data
      const signalingData: SignalingOffer = {
        type: 'offer',
        sdp: offer.sdp || '',
        iceCandidates,
        peerId: this.localPeerId,
        timestamp: Date.now()
      }

      this.setState('waiting-for-answer')

      // Compress for QR code
      return compressSignaling(signalingData)
    } catch (error) {
      this.setState('failed')
      this.cleanup()
      throw error
    }
  }

  // Step 2: Process an offer and create answer (responder)
  async processOffer(compressedOffer: string): Promise<string> {
    if (!this.isSupported()) {
      throw new Error('WebRTC not supported')
    }

    const offerData = decompressSignaling(compressedOffer)
    if (!offerData || offerData.type !== 'offer') {
      throw new Error('Invalid offer data')
    }

    this.setState('processing-answer')

    try {
      // Create peer connection
      const pc = new RTCPeerConnection(RTC_CONFIG)
      this.pendingConnection = pc

      // Handle incoming data channel
      pc.ondatachannel = (event) => {
        this.setupDataChannel(event.channel, offerData.peerId)
      }

      // Collect ICE candidates
      const iceCandidatesPromise = new Promise<RTCIceCandidateInit[]>((resolve) => {
        const candidates: RTCIceCandidateInit[] = []

        pc.onicecandidate = (event) => {
          if (event.candidate) {
            candidates.push(event.candidate.toJSON())
          }
        }

        pc.onicegatheringstatechange = () => {
          if (pc.iceGatheringState === 'complete') {
            resolve(candidates)
          }
        }

        setTimeout(() => resolve(candidates), 3000)
      })

      // Set remote description (the offer)
      await pc.setRemoteDescription({
        type: 'offer',
        sdp: offerData.sdp
      })

      // Add remote ICE candidates
      for (const candidate of offerData.iceCandidates) {
        await pc.addIceCandidate(candidate)
      }

      // Create answer
      const answer = await pc.createAnswer()
      await pc.setLocalDescription(answer)

      // Wait for ICE gathering
      const iceCandidates = await iceCandidatesPromise

      // Create peer entry
      const peer: WebRTCPeer = {
        id: offerData.peerId,
        connection: pc,
        dataChannel: null,
        state: 'connecting',
        lastSeen: Date.now(),
        messageCount: 0
      }
      this.peers.set(offerData.peerId, peer)

      // Setup connection monitoring
      this.setupConnectionMonitoring(pc, offerData.peerId)

      // Create signaling data
      const signalingData: SignalingAnswer = {
        type: 'answer',
        sdp: answer.sdp || '',
        iceCandidates,
        peerId: this.localPeerId,
        timestamp: Date.now()
      }

      this.setState('connecting')

      return compressSignaling(signalingData)
    } catch (error) {
      this.setState('failed')
      this.cleanup()
      throw error
    }
  }

  // Step 3: Process answer (initiator completes connection)
  async processAnswer(compressedAnswer: string): Promise<void> {
    if (!this.pendingConnection) {
      throw new Error('No pending connection')
    }

    const answerData = decompressSignaling(compressedAnswer)
    if (!answerData || answerData.type !== 'answer') {
      throw new Error('Invalid answer data')
    }

    this.setState('connecting')

    try {
      const pc = this.pendingConnection

      // Set remote description (the answer)
      await pc.setRemoteDescription({
        type: 'answer',
        sdp: answerData.sdp
      })

      // Add remote ICE candidates
      for (const candidate of answerData.iceCandidates) {
        await pc.addIceCandidate(candidate)
      }

      // Create peer entry
      const peer: WebRTCPeer = {
        id: answerData.peerId,
        connection: pc,
        dataChannel: null, // Will be set when channel opens
        state: 'connecting',
        lastSeen: Date.now(),
        messageCount: 0
      }
      this.peers.set(answerData.peerId, peer)

      // Setup connection monitoring
      this.setupConnectionMonitoring(pc, answerData.peerId)

      this.pendingConnection = null
    } catch (error) {
      this.setState('failed')
      this.cleanup()
      throw error
    }
  }

  // Setup data channel handlers
  private setupDataChannel(dc: RTCDataChannel, peerId: string): void {
    dc.onopen = () => {
      console.log('DataChannel opened with peer:', peerId)

      const peer = this.peers.get(peerId)
      if (peer) {
        peer.dataChannel = dc
        peer.state = 'connected'
        this.connectionHandlers.forEach(h => h(peer))
      }

      this.setState('connected')
    }

    dc.onclose = () => {
      console.log('DataChannel closed with peer:', peerId)
      this.handleDisconnection(peerId)
    }

    dc.onerror = (event) => {
      console.error('DataChannel error:', event)
      this.errorHandlers.forEach(h => h(new Error('DataChannel error')))
    }

    dc.onmessage = (event) => {
      this.handleMessage(event.data, peerId)
    }

    // Store channel reference for pending peer
    if (peerId === 'pending') {
      // Will be updated when we know the peer ID
    } else {
      const peer = this.peers.get(peerId)
      if (peer) {
        peer.dataChannel = dc
      }
    }
  }

  // Setup connection state monitoring
  private setupConnectionMonitoring(pc: RTCPeerConnection, peerId: string): void {
    pc.onconnectionstatechange = () => {
      console.log('Connection state:', pc.connectionState)

      const peer = this.peers.get(peerId)
      if (!peer) return

      switch (pc.connectionState) {
        case 'connected':
          peer.state = 'connected'
          this.setState('connected')
          break
        case 'disconnected':
        case 'failed':
        case 'closed':
          this.handleDisconnection(peerId)
          break
      }
    }

    pc.oniceconnectionstatechange = () => {
      console.log('ICE connection state:', pc.iceConnectionState)

      if (pc.iceConnectionState === 'failed') {
        this.handleDisconnection(peerId)
      }
    }
  }

  // Handle incoming message
  private async handleMessage(data: string, peerId: string): Promise<void> {
    try {
      const envelope = JSON.parse(data) as MessageEnvelope
      const result = await processor.processIncoming(envelope)

      if (result.accepted && result.message) {
        await storage.saveMessage(result.message)

        const peer = this.peers.get(peerId)
        if (peer) {
          peer.messageCount++
          peer.lastSeen = Date.now()
        }

        this.messageHandlers.forEach(h => h(result.message!, peerId))

        // Auto-relay if needed
        if (result.shouldRelay && result.message.hopCount < result.message.maxHops) {
          await this.relayMessage(result.message, peerId)
        }
      }
    } catch (error) {
      console.error('Failed to process WebRTC message:', error)
    }
  }

  // Handle disconnection
  private handleDisconnection(peerId: string): void {
    const peer = this.peers.get(peerId)
    if (!peer) return

    peer.state = 'disconnected'

    try {
      peer.dataChannel?.close()
      peer.connection.close()
    } catch {
      // Ignore cleanup errors
    }

    this.disconnectionHandlers.forEach(h => h(peer))
    this.peers.delete(peerId)

    if (this.peers.size === 0) {
      this.setState('disconnected')
    }
  }

  // Send message to a specific peer
  async sendMessage(peerId: string, message: MeshMessage): Promise<boolean> {
    const peer = this.peers.get(peerId)
    if (!peer || !peer.dataChannel || peer.dataChannel.readyState !== 'open') {
      return false
    }

    try {
      const envelope = await processor.packageMessage(message)
      const data = JSON.stringify(envelope)
      peer.dataChannel.send(data)
      peer.messageCount++
      peer.lastSeen = Date.now()
      return true
    } catch (error) {
      console.error('Failed to send WebRTC message:', error)
      return false
    }
  }

  // Broadcast to all connected peers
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

  // Relay message to all peers except sender
  async relayMessage(message: MeshMessage, excludePeerId?: string): Promise<void> {
    const relayMessage = {
      ...message,
      hopCount: message.hopCount + 1
    }

    for (const [peerId, peer] of this.peers.entries()) {
      if (peerId !== excludePeerId && peer.state === 'connected') {
        await this.sendMessage(peerId, relayMessage)
      }
    }
  }

  // Get connected peers
  getConnectedPeers(): WebRTCPeer[] {
    return Array.from(this.peers.values()).filter(p => p.state === 'connected')
  }

  // Disconnect from a peer
  disconnect(peerId: string): void {
    this.handleDisconnection(peerId)
  }

  // Disconnect all peers
  disconnectAll(): void {
    for (const peerId of this.peers.keys()) {
      this.handleDisconnection(peerId)
    }
  }

  // Cleanup pending connection
  private cleanup(): void {
    if (this.pendingConnection) {
      try {
        this.pendingConnection.close()
      } catch {
        // Ignore
      }
      this.pendingConnection = null
    }
  }

  // Cancel pending connection
  cancelPending(): void {
    this.cleanup()
    this.setState('idle')
  }

  // Event handlers
  onMessage(handler: MessageHandler): () => void {
    this.messageHandlers.push(handler)
    return () => {
      const idx = this.messageHandlers.indexOf(handler)
      if (idx > -1) this.messageHandlers.splice(idx, 1)
    }
  }

  onConnection(handler: ConnectionHandler): () => void {
    this.connectionHandlers.push(handler)
    return () => {
      const idx = this.connectionHandlers.indexOf(handler)
      if (idx > -1) this.connectionHandlers.splice(idx, 1)
    }
  }

  onDisconnection(handler: ConnectionHandler): () => void {
    this.disconnectionHandlers.push(handler)
    return () => {
      const idx = this.disconnectionHandlers.indexOf(handler)
      if (idx > -1) this.disconnectionHandlers.splice(idx, 1)
    }
  }

  onStateChange(handler: StateChangeHandler): () => void {
    this.stateChangeHandlers.push(handler)
    return () => {
      const idx = this.stateChangeHandlers.indexOf(handler)
      if (idx > -1) this.stateChangeHandlers.splice(idx, 1)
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
export const webrtcTransport = new WebRTCTransportManager()

// Helper to check if data is a signaling QR
export function isSignalingData(data: string): boolean {
  const decompressed = decompressSignaling(data)
  return decompressed !== null &&
         (decompressed.type === 'offer' || decompressed.type === 'answer')
}

// Helper to get signaling type
export function getSignalingType(data: string): 'offer' | 'answer' | null {
  const decompressed = decompressSignaling(data)
  if (!decompressed) return null
  return decompressed.type
}
