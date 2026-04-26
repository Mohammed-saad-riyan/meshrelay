import { create } from 'zustand'
import type { Peer, ConnectionStatus } from '@/types'
import { bleTransport, type BLEPeer } from '@/services/bleTransport'
import { webrtcTransport, type WebRTCPeer, type WebRTCConnectionState } from '@/services/webrtcTransport'

interface ConnectionState {
  // Bluetooth
  bleSupported: boolean
  bleDevices: Peer[]
  bleScanning: boolean
  bleInitialized: boolean

  // WebRTC / Local Network
  webrtcSupported: boolean
  webrtcState: WebRTCConnectionState
  webrtcInitialized: boolean
  localPeers: Peer[]
  pendingOffer: string | null  // QR data for offer
  pendingAnswer: string | null // QR data for answer

  // QR
  qrMode: 'generate' | 'scan' | null

  // Stats
  totalMessagesSent: number
  totalMessagesReceived: number
  totalMessagesRelayed: number

  // BLE Actions
  initBLE: () => void
  checkBleSupport: () => void
  startBleScan: () => Promise<void>
  stopBleScan: () => void
  connectBlePeer: (deviceId: string) => Promise<void>
  disconnectBlePeer: (peerId: string) => Promise<void>
  refreshBleDevices: () => void

  // WebRTC Actions
  initWebRTC: () => void
  checkWebRTCSupport: () => void
  createWebRTCOffer: () => Promise<string>
  processWebRTCOffer: (offer: string) => Promise<string>
  processWebRTCAnswer: (answer: string) => Promise<void>
  cancelWebRTCPending: () => void
  disconnectWebRTCPeer: (peerId: string) => void
  disconnectAllWebRTC: () => void
  clearPendingOffer: () => void
  clearPendingAnswer: () => void

  // QR
  setQrMode: (mode: 'generate' | 'scan' | null) => void

  // Peer management
  updatePeerStatus: (peerId: string, status: ConnectionStatus) => void
  removePeer: (peerId: string) => void

  // Stats
  incrementSent: () => void
  incrementReceived: () => void
  incrementRelayed: () => void
}

// Convert BLEPeer to our Peer type
function blePeerToPeer(blePeer: BLEPeer): Peer {
  return {
    id: blePeer.peerId,
    displayName: blePeer.device.name || `Device ${blePeer.peerId.slice(0, 6)}`,
    transport: 'bluetooth',
    status: blePeer.state === 'connected' ? 'connected' :
            blePeer.state === 'connecting' ? 'connecting' : 'disconnected',
    lastSeen: blePeer.lastSeen,
    messageCount: blePeer.messageCount
  }
}

// Convert WebRTCPeer to our Peer type
function webrtcPeerToPeer(peer: WebRTCPeer): Peer {
  return {
    id: peer.id,
    displayName: `Peer ${peer.id.slice(0, 6)}`,
    transport: 'local',
    status: peer.state === 'connected' ? 'connected' :
            peer.state === 'connecting' ? 'connecting' : 'disconnected',
    lastSeen: peer.lastSeen,
    messageCount: peer.messageCount
  }
}

export const useConnectionStore = create<ConnectionState>((set, get) => ({
  // Bluetooth
  bleSupported: false,
  bleDevices: [],
  bleScanning: false,
  bleInitialized: false,

  // WebRTC / Local Network
  webrtcSupported: false,
  webrtcState: 'idle',
  webrtcInitialized: false,
  localPeers: [],
  pendingOffer: null,
  pendingAnswer: null,

  // QR
  qrMode: null,

  // Stats
  totalMessagesSent: 0,
  totalMessagesReceived: 0,
  totalMessagesRelayed: 0,

  // Initialize BLE transport
  initBLE: () => {
    if (get().bleInitialized) return

    bleTransport.onConnection((peer) => {
      set((state) => ({
        bleDevices: [
          ...state.bleDevices.filter(d => d.id !== peer.peerId),
          blePeerToPeer(peer)
        ]
      }))
    })

    bleTransport.onDisconnection((peer) => {
      set((state) => ({
        bleDevices: state.bleDevices.map(d =>
          d.id === peer.peerId
            ? { ...d, status: 'disconnected' as ConnectionStatus }
            : d
        )
      }))
    })

    bleTransport.onMessage(() => {
      get().incrementReceived()
    })

    bleTransport.onError((error, peerId) => {
      console.error('BLE error:', error, peerId)
      if (peerId) {
        set((state) => ({
          bleDevices: state.bleDevices.map(d =>
            d.id === peerId
              ? { ...d, status: 'disconnected' as ConnectionStatus }
              : d
          )
        }))
      }
    })

    set({ bleInitialized: true })
  },

  // Initialize WebRTC transport
  initWebRTC: () => {
    if (get().webrtcInitialized) return

    webrtcTransport.onConnection((peer) => {
      set((state) => ({
        localPeers: [
          ...state.localPeers.filter(p => p.id !== peer.id),
          webrtcPeerToPeer(peer)
        ],
        pendingOffer: null,
        pendingAnswer: null
      }))
    })

    webrtcTransport.onDisconnection((peer) => {
      set((state) => ({
        localPeers: state.localPeers.filter(p => p.id !== peer.id)
      }))
    })

    webrtcTransport.onStateChange((state) => {
      set({ webrtcState: state })
    })

    webrtcTransport.onMessage(() => {
      get().incrementReceived()
    })

    webrtcTransport.onError((error) => {
      console.error('WebRTC error:', error)
    })

    set({ webrtcInitialized: true })
  },

  // Check BLE support
  checkBleSupport: () => {
    const supported = bleTransport.isSupported()
    set({ bleSupported: supported })
    if (supported) {
      get().initBLE()
    }
  },

  // Check WebRTC support
  checkWebRTCSupport: () => {
    const supported = webrtcTransport.isSupported()
    set({ webrtcSupported: supported })
    if (supported) {
      get().initWebRTC()
    }
  },

  // BLE scan
  startBleScan: async () => {
    if (!get().bleSupported) return

    set({ bleScanning: true })

    try {
      const device = await bleTransport.scan()

      if (device) {
        const peer: Peer = {
          id: device.id,
          displayName: device.name || `Device ${device.id.slice(0, 6)}`,
          transport: 'bluetooth',
          status: 'disconnected',
          lastSeen: Date.now(),
          messageCount: 0
        }

        set((state) => ({
          bleDevices: [...state.bleDevices.filter(d => d.id !== device.id), peer],
          bleScanning: false
        }))

        await get().connectBlePeer(device.id)
      } else {
        set({ bleScanning: false })
      }
    } catch (error) {
      console.error('BLE scan error:', error)
      set({ bleScanning: false })
    }
  },

  stopBleScan: () => {
    set({ bleScanning: false })
  },

  connectBlePeer: async (deviceId: string) => {
    set((state) => ({
      bleDevices: state.bleDevices.map(d =>
        d.id === deviceId ? { ...d, status: 'connecting' as ConnectionStatus } : d
      )
    }))

    try {
      const existingPeer = bleTransport.getPeer(deviceId)
      if (existingPeer) {
        await bleTransport.connect(existingPeer.device)
      } else {
        const device = await bleTransport.scan()
        if (device && device.id === deviceId) {
          await bleTransport.connect(device)
        }
      }
    } catch (error) {
      console.error('BLE connect error:', error)
      set((state) => ({
        bleDevices: state.bleDevices.map(d =>
          d.id === deviceId ? { ...d, status: 'disconnected' as ConnectionStatus } : d
        )
      }))
    }
  },

  disconnectBlePeer: async (peerId: string) => {
    await bleTransport.disconnect(peerId)
    set((state) => ({
      bleDevices: state.bleDevices.map(d =>
        d.id === peerId ? { ...d, status: 'disconnected' as ConnectionStatus } : d
      )
    }))
  },

  refreshBleDevices: () => {
    const connectedPeers = bleTransport.getConnectedPeers()
    const peerMap = new Map(connectedPeers.map(p => [p.peerId, blePeerToPeer(p)]))

    set((state) => ({
      bleDevices: state.bleDevices.map(d =>
        peerMap.has(d.id) ? peerMap.get(d.id)! : d
      )
    }))
  },

  // WebRTC: Create offer (initiator)
  createWebRTCOffer: async () => {
    const offer = await webrtcTransport.createOffer()
    set({ pendingOffer: offer })
    return offer
  },

  // WebRTC: Process offer and create answer (responder)
  processWebRTCOffer: async (offer: string) => {
    const answer = await webrtcTransport.processOffer(offer)
    set({ pendingAnswer: answer })
    return answer
  },

  // WebRTC: Process answer (initiator completes)
  processWebRTCAnswer: async (answer: string) => {
    await webrtcTransport.processAnswer(answer)
    set({ pendingOffer: null })
  },

  // WebRTC: Cancel pending
  cancelWebRTCPending: () => {
    webrtcTransport.cancelPending()
    set({ pendingOffer: null, pendingAnswer: null })
  },

  // WebRTC: Disconnect peer
  disconnectWebRTCPeer: (peerId: string) => {
    webrtcTransport.disconnect(peerId)
  },

  // WebRTC: Disconnect all
  disconnectAllWebRTC: () => {
    webrtcTransport.disconnectAll()
    set({ localPeers: [] })
  },

  clearPendingOffer: () => {
    set({ pendingOffer: null })
  },

  clearPendingAnswer: () => {
    set({ pendingAnswer: null })
  },

  // QR actions
  setQrMode: (mode) => {
    set({ qrMode: mode })
  },

  // Peer management
  updatePeerStatus: (peerId, status) => {
    set((state) => ({
      bleDevices: state.bleDevices.map(d =>
        d.id === peerId ? { ...d, status, lastSeen: Date.now() } : d
      ),
      localPeers: state.localPeers.map(p =>
        p.id === peerId ? { ...p, status, lastSeen: Date.now() } : p
      )
    }))
  },

  removePeer: (peerId) => {
    set((state) => ({
      bleDevices: state.bleDevices.filter(d => d.id !== peerId),
      localPeers: state.localPeers.filter(p => p.id !== peerId)
    }))
  },

  // Stats
  incrementSent: () => set((state) => ({ totalMessagesSent: state.totalMessagesSent + 1 })),
  incrementReceived: () => set((state) => ({ totalMessagesReceived: state.totalMessagesReceived + 1 })),
  incrementRelayed: () => set((state) => ({ totalMessagesRelayed: state.totalMessagesRelayed + 1 }))
}))

// Export transports for direct use
export { bleTransport, webrtcTransport }
