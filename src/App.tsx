import { useEffect } from 'react'
import { useAppStore } from '@/stores/appStore'
import { useMessageStore } from '@/stores/messageStore'
import { initDB } from '@/services/storage'
import { requestNotificationPermission } from '@/services/crypto'
import { meshController } from '@/services/meshController'
import { bleMesh } from '@/services/bleMesh'
import { Header, Navigation } from '@/components/layout'
import {
  FeedScreen,
  AlertsScreen,
  QRScreen,
  DMScreen,
  SettingsScreen,
  BluetoothOnboarding
} from '@/components/screens'

function App() {
  const { currentScreen, initSession, bluetoothPermissionAsked, sessionId } = useAppStore()
  const { loadMessages, loadPeers, initializeKeys, broadcastPresence, receiveMessage } = useMessageStore()

  // Initialize app on mount
  useEffect(() => {
    const init = async () => {
      // Initialize database
      await initDB()

      // Initialize session
      initSession()

      // Initialize encryption keys for DMs
      await initializeKeys()

      // Load messages and peers
      await loadMessages()
      await loadPeers()

      // Request notification permission for alerts
      await requestNotificationPermission()

      // Broadcast presence to mesh (announce our public key)
      await broadcastPresence()

      // Set up mesh message handler for web (QR transport)
      meshController.onMessage(async (message) => {
        await receiveMessage(message)
      })

      // Set up mesh handlers if running in native app
      // Note: Mesh initialization happens in BluetoothOnboarding
      if (bleMesh.isNative()) {
        console.log('Setting up mesh message handlers...')

        // Set up BLE mesh handlers
        bleMesh.onMessage(async (message) => {
          console.log('Received mesh message:', message.type)
          await receiveMessage(message)
        })

        bleMesh.onPeerConnected((peerId, peerName) => {
          console.log(`Mesh peer connected: ${peerName} (${peerId})`)
        })

        bleMesh.onPeerDisconnected((peerId, peerName) => {
          console.log(`Mesh peer disconnected: ${peerName} (${peerId})`)
        })

        bleMesh.onError((error) => {
          console.error('Mesh error:', error)
        })

        // If mesh is already active (initialized in onboarding), log it
        if (bleMesh.isActive()) {
          console.log('Mesh is active with', bleMesh.getConnectedPeerCount(), 'peers')
        }
      }
    }

    init()
  }, [initSession, loadMessages, loadPeers, initializeKeys, broadcastPresence, receiveMessage, sessionId])

  // Show Bluetooth onboarding if not yet asked
  if (!bluetoothPermissionAsked) {
    return <BluetoothOnboarding />
  }

  // Render current screen
  const renderScreen = () => {
    switch (currentScreen) {
      case 'feed':
        return <FeedScreen />
      case 'alerts':
        return <AlertsScreen />
      case 'qr':
        return <QRScreen />
      case 'dm':
        return <DMScreen />
      case 'settings':
        return <SettingsScreen />
      default:
        return <FeedScreen />
    }
  }

  return (
    <div className="flex flex-col min-h-dvh bg-[hsl(var(--background))]">
      <Header />
      <main className="flex-1 overflow-auto">
        {renderScreen()}
      </main>
      <Navigation />
    </div>
  )
}

export default App
