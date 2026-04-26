import { useState, useEffect } from 'react'
import { useAppStore } from '@/stores/appStore'
import { meshController } from '@/services/meshController'
import { bleMesh, type MeshStatus } from '@/services/bleMesh'
import { truncateId } from '@/lib/utils'
import { Bluetooth, BluetoothSearching, Radio, Users, Zap } from 'lucide-react'

export function Header() {
  const { sessionId, bluetoothEnabled } = useAppStore()
  const [peerCount, setPeerCount] = useState(0)
  const [isScanning, setIsScanning] = useState(false)
  const [meshStatus, setMeshStatus] = useState<MeshStatus>({
    isRunning: false,
    peerCount: 0,
    messagesRelayed: 0,
    lastActivity: 0
  })

  // Subscribe to mesh state changes (web/QR transport)
  useEffect(() => {
    const unsubscribe = meshController.onStateChange((state) => {
      setPeerCount(state.connectedPeers)
      setIsScanning(state.isScanning)
    })
    return unsubscribe
  }, [])

  // Subscribe to BLE mesh status changes
  useEffect(() => {
    if (!bleMesh.isNative()) return

    // Get initial status
    setMeshStatus(bleMesh.getStatus())

    // Subscribe to status changes
    const unsubscribe = bleMesh.onStatusChange((status) => {
      setMeshStatus(status)
    })

    // Also poll periodically for UI updates
    const interval = setInterval(() => {
      setMeshStatus(bleMesh.getStatus())
    }, 2000)

    return () => {
      unsubscribe()
      clearInterval(interval)
    }
  }, [])

  const handleScan = async () => {
    if (isScanning) return
    await meshController.scanForPeers()
  }

  return (
    <header className="sticky top-0 z-40 border-b border-[hsl(var(--border))] bg-[hsl(var(--background))]/95 backdrop-blur safe-top">
      <div className="mx-auto flex max-w-lg items-center justify-between px-4 py-3">
        <div className="flex items-center gap-2">
          <Radio className="h-6 w-6 text-[hsl(var(--primary))]" />
          <span className="text-lg font-bold">MeshRelay</span>
        </div>

        <div className="flex items-center gap-2">
          {/* Mesh status (when running as native app) */}
          {bleMesh.isNative() && (
            <div
              className={`flex items-center gap-1 px-2 py-1 rounded text-xs ${
                meshStatus.isRunning
                  ? meshStatus.peerCount > 0
                    ? 'bg-green-500/20 text-green-400'
                    : 'bg-blue-500/20 text-blue-400'
                  : 'bg-red-500/20 text-red-400'
              }`}
            >
              <Users className="h-3.5 w-3.5" />
              <span className="font-medium">{meshStatus.peerCount}</span>
              {meshStatus.messagesRelayed > 0 && (
                <>
                  <span className="text-[hsl(var(--muted-foreground))]">•</span>
                  <Zap className="h-3 w-3" />
                  <span>{meshStatus.messagesRelayed}</span>
                </>
              )}
            </div>
          )}

          {/* Bluetooth scan button (web fallback) */}
          {!bleMesh.isNative() && bluetoothEnabled && meshController.isSupported() && (
            <button
              onClick={handleScan}
              disabled={isScanning}
              className={`flex items-center gap-1.5 px-2 py-1 rounded text-xs transition-colors ${
                isScanning
                  ? 'bg-blue-500/20 text-blue-400'
                  : peerCount > 0
                    ? 'bg-[hsl(var(--primary))]/20 text-[hsl(var(--primary))]'
                    : 'bg-[hsl(var(--secondary))] text-[hsl(var(--muted-foreground))] hover:text-[hsl(var(--foreground))]'
              }`}
            >
              {isScanning ? (
                <BluetoothSearching className="h-4 w-4 animate-pulse" />
              ) : (
                <Bluetooth className="h-4 w-4" />
              )}
              <span>{peerCount}</span>
            </button>
          )}

          {/* Session ID */}
          <div className="rounded bg-[hsl(var(--secondary))] px-2 py-1 text-xs font-mono text-[hsl(var(--muted-foreground))]">
            {truncateId(sessionId || '--------')}
          </div>
        </div>
      </div>
    </header>
  )
}
