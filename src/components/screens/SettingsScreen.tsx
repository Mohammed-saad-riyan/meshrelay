import { useState } from 'react'
import { useAppStore } from '@/stores/appStore'
import { useMessageStore } from '@/stores/messageStore'
import { useConnectionStore } from '@/stores/connectionStore'
import * as storage from '@/services/storage'
import { Button, Card, CardContent, CardHeader, CardTitle } from '@/components/ui'
import {
  Shield,
  Trash2,
  AlertTriangle,
  RotateCcw,
  Radio,
  Clock,
  Zap
} from 'lucide-react'

export function SettingsScreen() {
  const {
    sessionId,
    relayEnabled,
    setRelayEnabled,
    maxHops,
    setMaxHops,
    messageExpiryHours,
    setMessageExpiryHours
  } = useAppStore()

  const { wipeAll: wipeMessages } = useMessageStore()
  const { totalMessagesSent, totalMessagesReceived, totalMessagesRelayed } = useConnectionStore()

  const [showWipeConfirm, setShowWipeConfirm] = useState(false)
  const [isWiping, setIsWiping] = useState(false)

  const handleWipe = async () => {
    setIsWiping(true)
    try {
      await storage.wipeAllData()
      await wipeMessages()
      setShowWipeConfirm(false)
      // Reload to reset all state
      window.location.reload()
    } finally {
      setIsWiping(false)
    }
  }

  return (
    <div className="flex flex-col gap-4 p-4 pb-24 max-w-2xl mx-auto">
      {/* Identity */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base sm:text-lg">
            <Shield className="h-5 w-5" />
            Identity
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div>
            <label className="text-xs sm:text-sm text-[hsl(var(--muted-foreground))] block mb-1">
              Session ID (Ephemeral)
            </label>
            <div className="p-2 sm:p-3 rounded-lg bg-[hsl(var(--secondary))] font-mono text-xs sm:text-sm break-all">
              {sessionId || 'Not initialized'}
            </div>
            <p className="text-[10px] sm:text-xs text-[hsl(var(--muted-foreground))] mt-1">
              This ID changes each session. No persistent identity is stored.
            </p>
          </div>
        </CardContent>
      </Card>

      {/* Relay Settings */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base sm:text-lg">
            <Radio className="h-5 w-5" />
            Mesh Relay
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-sm font-medium">Auto-Relay Messages</p>
              <p className="text-[10px] sm:text-xs text-[hsl(var(--muted-foreground))]">
                Automatically forward received messages to other peers
              </p>
            </div>
            <button
              onClick={() => setRelayEnabled(!relayEnabled)}
              className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors flex-shrink-0 ${
                relayEnabled ? 'bg-[hsl(var(--primary))]' : 'bg-[hsl(var(--secondary))]'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                  relayEnabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          <div>
            <label className="text-xs sm:text-sm text-[hsl(var(--muted-foreground))] block mb-2">
              Max Hops: {maxHops}
            </label>
            <input
              type="range"
              min="1"
              max="10"
              value={maxHops}
              onChange={(e) => setMaxHops(parseInt(e.target.value))}
              className="w-full accent-[hsl(var(--primary))]"
            />
            <p className="text-[10px] sm:text-xs text-[hsl(var(--muted-foreground))] mt-1">
              Maximum number of relay hops before message stops propagating
            </p>
          </div>
        </CardContent>
      </Card>

      {/* Message Settings */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base sm:text-lg">
            <Clock className="h-5 w-5" />
            Messages
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div>
            <label className="text-xs sm:text-sm text-[hsl(var(--muted-foreground))] block mb-2">
              Message Expiry: {messageExpiryHours} hour{messageExpiryHours !== 1 ? 's' : ''}
            </label>
            <input
              type="range"
              min="1"
              max="168"
              value={messageExpiryHours}
              onChange={(e) => setMessageExpiryHours(parseInt(e.target.value))}
              className="w-full accent-[hsl(var(--primary))]"
            />
            <p className="text-[10px] sm:text-xs text-[hsl(var(--muted-foreground))] mt-1">
              Messages automatically delete after this time
            </p>
          </div>
        </CardContent>
      </Card>

      {/* Stats */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base sm:text-lg">
            <Zap className="h-5 w-5" />
            Session Statistics
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-3 gap-2 sm:gap-4 text-center">
            <div className="p-2 sm:p-3 rounded-lg bg-[hsl(var(--secondary))]">
              <p className="text-lg sm:text-xl font-bold">{totalMessagesSent}</p>
              <p className="text-[10px] sm:text-xs text-[hsl(var(--muted-foreground))]">Sent</p>
            </div>
            <div className="p-2 sm:p-3 rounded-lg bg-[hsl(var(--secondary))]">
              <p className="text-lg sm:text-xl font-bold">{totalMessagesReceived}</p>
              <p className="text-[10px] sm:text-xs text-[hsl(var(--muted-foreground))]">Received</p>
            </div>
            <div className="p-2 sm:p-3 rounded-lg bg-[hsl(var(--secondary))]">
              <p className="text-lg sm:text-xl font-bold">{totalMessagesRelayed}</p>
              <p className="text-[10px] sm:text-xs text-[hsl(var(--muted-foreground))]">Relayed</p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Emergency Wipe */}
      <Card className="border-[hsl(var(--destructive))]">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base sm:text-lg text-[hsl(var(--destructive))]">
            <AlertTriangle className="h-5 w-5" />
            Emergency Wipe
          </CardTitle>
        </CardHeader>
        <CardContent>
          {showWipeConfirm ? (
            <div className="space-y-4">
              <p className="text-xs sm:text-sm text-[hsl(var(--destructive))]">
                This will permanently delete all messages, connections, and session data.
                This cannot be undone.
              </p>
              <div className="flex flex-col sm:flex-row gap-2">
                <Button
                  variant="destructive"
                  onClick={handleWipe}
                  disabled={isWiping}
                  className="flex-1"
                >
                  {isWiping ? (
                    <>
                      <RotateCcw className="h-4 w-4 mr-2 animate-spin" />
                      Wiping...
                    </>
                  ) : (
                    <>
                      <Trash2 className="h-4 w-4 mr-2" />
                      Confirm Wipe
                    </>
                  )}
                </Button>
                <Button
                  variant="outline"
                  onClick={() => setShowWipeConfirm(false)}
                  disabled={isWiping}
                  className="sm:w-auto"
                >
                  Cancel
                </Button>
              </div>
            </div>
          ) : (
            <Button
              variant="destructive"
              onClick={() => setShowWipeConfirm(true)}
              className="w-full"
            >
              <Trash2 className="h-4 w-4 mr-2" />
              Emergency Wipe All Data
            </Button>
          )}
        </CardContent>
      </Card>

      {/* Version */}
      <p className="text-center text-[10px] sm:text-xs text-[hsl(var(--muted-foreground))]">
        MeshRelay v1.0.0 • Offline-First Mesh Communication
      </p>
    </div>
  )
}
