import { useEffect, useState, useRef, useCallback } from 'react'
import { useConnectionStore, bleTransport, webrtcTransport } from '@/stores/connectionStore'
import { useMessageStore } from '@/stores/messageStore'
import { Button, Card, CardContent, CardHeader, CardTitle, Badge } from '@/components/ui'
import { truncateId, formatTimestamp } from '@/lib/utils'
import * as qrTransport from '@/services/qrTransport'
import { isSignalingData, getSignalingType } from '@/services/webrtcTransport'
import {
  Bluetooth,
  Wifi,
  Search,
  RefreshCw,
  Signal,
  SignalZero,
  Radio,
  Users,
  Send,
  QrCode,
  Camera,
  X,
  Check,
  Unlink
} from 'lucide-react'

type WebRTCMode = 'idle' | 'create-offer' | 'show-offer' | 'scan-answer' | 'scan-offer' | 'show-answer' | 'connecting' | 'connected'

export function ConnectionsScreen() {
  const {
    bleSupported,
    bleDevices,
    bleScanning,
    webrtcSupported,
    webrtcState,
    localPeers,
    totalMessagesSent,
    totalMessagesReceived,
    totalMessagesRelayed,
    checkBleSupport,
    checkWebRTCSupport,
    startBleScan,
    stopBleScan,
    connectBlePeer,
    disconnectBlePeer,
    createWebRTCOffer,
    processWebRTCOffer,
    processWebRTCAnswer,
    cancelWebRTCPending,
    disconnectAllWebRTC,
    incrementSent
  } = useConnectionStore()

  const { messages } = useMessageStore()

  const [webrtcMode, setWebrtcMode] = useState<WebRTCMode>('idle')
  const [offerQR, setOfferQR] = useState<string | null>(null)
  const [answerQR, setAnswerQR] = useState<string | null>(null)
  const [isGeneratingQR, setIsGeneratingQR] = useState(false)
  const [scanError, setScanError] = useState<string | null>(null)

  const videoRef = useRef<HTMLVideoElement>(null)
  const stopScanRef = useRef<(() => void) | null>(null)

  useEffect(() => {
    checkBleSupport()
    checkWebRTCSupport()
  }, [checkBleSupport, checkWebRTCSupport])

  // Update mode based on webrtcState
  useEffect(() => {
    if (webrtcState === 'connected') {
      setWebrtcMode('connected')
      setOfferQR(null)
      setAnswerQR(null)
    } else if (webrtcState === 'connecting') {
      setWebrtcMode('connecting')
    }
  }, [webrtcState])

  const allPeers = [...bleDevices, ...localPeers]
  const connectedPeers = allPeers.filter((p) => p.status === 'connected')
  const connectedBlePeers = bleDevices.filter((p) => p.status === 'connected')

  // Broadcast to BLE
  const broadcastLatestMessage = async () => {
    if (messages.length === 0 || connectedBlePeers.length === 0) return
    const latestMessage = messages[0]
    const sent = await bleTransport.broadcast(latestMessage)
    if (sent > 0) incrementSent()
  }

  // Broadcast to WebRTC
  const broadcastToWebRTC = async () => {
    if (messages.length === 0 || localPeers.length === 0) return
    const latestMessage = messages[0]
    const sent = await webrtcTransport.broadcast(latestMessage)
    if (sent > 0) incrementSent()
  }

  // Step 1: Initiator creates offer
  const handleCreateOffer = async () => {
    setWebrtcMode('create-offer')
    setIsGeneratingQR(true)
    setScanError(null)

    try {
      const offer = await createWebRTCOffer()
      const qr = await qrTransport.generateQR(offer, 'large')
      setOfferQR(qr)
      setWebrtcMode('show-offer')
    } catch (error) {
      console.error('Failed to create offer:', error)
      setScanError('Failed to create connection offer')
      setWebrtcMode('idle')
    } finally {
      setIsGeneratingQR(false)
    }
  }

  // Step 2: Responder scans offer and generates answer
  const handleScanOffer = useCallback(async () => {
    setWebrtcMode('scan-offer')
    setScanError(null)

    if (!videoRef.current) return

    try {
      stopScanRef.current = await qrTransport.startScanning(
        videoRef.current,
        async (data) => {
          // Check if this is a signaling offer
          if (!isSignalingData(data)) {
            return // Not our data, keep scanning
          }

          const type = getSignalingType(data)
          if (type !== 'offer') {
            setScanError('Scanned QR is not a connection offer')
            return
          }

          // Stop scanning
          if (stopScanRef.current) {
            stopScanRef.current()
            stopScanRef.current = null
          }

          setWebrtcMode('show-answer')
          setIsGeneratingQR(true)

          try {
            const answer = await processWebRTCOffer(data)
            const qr = await qrTransport.generateQR(answer, 'large')
            setAnswerQR(qr)
          } catch (error) {
            console.error('Failed to process offer:', error)
            setScanError('Failed to process connection offer')
            setWebrtcMode('idle')
          } finally {
            setIsGeneratingQR(false)
          }
        },
        (error) => {
          console.error('Scan error:', error)
        }
      )
    } catch (error) {
      console.error('Failed to start scanner:', error)
      setScanError('Failed to access camera')
      setWebrtcMode('idle')
    }
  }, [processWebRTCOffer])

  // Step 3: Initiator scans answer
  const handleScanAnswer = useCallback(async () => {
    setWebrtcMode('scan-answer')
    setScanError(null)

    if (!videoRef.current) return

    try {
      stopScanRef.current = await qrTransport.startScanning(
        videoRef.current,
        async (data) => {
          if (!isSignalingData(data)) {
            return
          }

          const type = getSignalingType(data)
          if (type !== 'answer') {
            setScanError('Scanned QR is not a connection answer')
            return
          }

          if (stopScanRef.current) {
            stopScanRef.current()
            stopScanRef.current = null
          }

          try {
            await processWebRTCAnswer(data)
            setWebrtcMode('connecting')
          } catch (error) {
            console.error('Failed to process answer:', error)
            setScanError('Failed to complete connection')
            setWebrtcMode('idle')
          }
        },
        (error) => {
          console.error('Scan error:', error)
        }
      )
    } catch (error) {
      console.error('Failed to start scanner:', error)
      setScanError('Failed to access camera')
      setWebrtcMode('show-offer')
    }
  }, [processWebRTCAnswer])

  // Cancel WebRTC setup
  const handleCancelWebRTC = () => {
    if (stopScanRef.current) {
      stopScanRef.current()
      stopScanRef.current = null
    }
    qrTransport.stopScanning()
    cancelWebRTCPending()
    setWebrtcMode('idle')
    setOfferQR(null)
    setAnswerQR(null)
    setScanError(null)
  }

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (stopScanRef.current) {
        stopScanRef.current()
      }
    }
  }, [])

  return (
    <div className="flex flex-col gap-4 p-4 pb-24 max-w-2xl mx-auto">
      {/* Stats */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base sm:text-lg">
            <Radio className="h-5 w-5" />
            Mesh Statistics
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-3 gap-2 sm:gap-4 text-center">
            <div className="p-2 sm:p-3 rounded-lg bg-[hsl(var(--secondary))]">
              <p className="text-xl sm:text-2xl font-bold text-[hsl(var(--primary))]">
                {totalMessagesSent}
              </p>
              <p className="text-xs text-[hsl(var(--muted-foreground))]">Sent</p>
            </div>
            <div className="p-2 sm:p-3 rounded-lg bg-[hsl(var(--secondary))]">
              <p className="text-xl sm:text-2xl font-bold text-[hsl(var(--primary))]">
                {totalMessagesReceived}
              </p>
              <p className="text-xs text-[hsl(var(--muted-foreground))]">Received</p>
            </div>
            <div className="p-2 sm:p-3 rounded-lg bg-[hsl(var(--secondary))]">
              <p className="text-xl sm:text-2xl font-bold text-[hsl(var(--primary))]">
                {totalMessagesRelayed}
              </p>
              <p className="text-xs text-[hsl(var(--muted-foreground))]">Relayed</p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Local Network / WebRTC */}
      <Card>
        <CardHeader className="flex-row items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-base sm:text-lg">
            <Wifi className="h-5 w-5" />
            Local Network
          </CardTitle>
          {webrtcSupported ? (
            <Badge variant="success" className="text-xs">Supported</Badge>
          ) : (
            <Badge variant="destructive" className="text-xs">Not Supported</Badge>
          )}
        </CardHeader>
        <CardContent>
          {webrtcSupported ? (
            <>
              {/* Connected Peers */}
              {localPeers.length > 0 && (
                <div className="mb-4 space-y-2">
                  <p className="text-sm font-medium text-[hsl(var(--muted-foreground))]">
                    Connected Peers
                  </p>
                  {localPeers.map((peer) => (
                    <div
                      key={peer.id}
                      className="flex items-center justify-between p-3 rounded-lg bg-[hsl(var(--secondary))]"
                    >
                      <div className="flex items-center gap-3">
                        <Signal className="h-5 w-5 text-green-400" />
                        <div>
                          <p className="text-sm font-medium">{peer.displayName}</p>
                          <p className="text-xs text-[hsl(var(--muted-foreground))]">
                            {peer.messageCount} msgs
                          </p>
                        </div>
                      </div>
                      <Button
                        size="sm"
                        variant="destructive"
                        onClick={() => disconnectAllWebRTC()}
                      >
                        <Unlink className="h-4 w-4" />
                      </Button>
                    </div>
                  ))}
                  {messages.length > 0 && (
                    <Button
                      onClick={broadcastToWebRTC}
                      variant="outline"
                      size="sm"
                      className="w-full mt-2"
                    >
                      <Send className="h-4 w-4 mr-2" />
                      Broadcast Message
                    </Button>
                  )}
                </div>
              )}

              {/* WebRTC Setup Flow */}
              {webrtcMode === 'idle' && localPeers.length === 0 && (
                <div className="space-y-3">
                  <p className="text-sm text-[hsl(var(--muted-foreground))]">
                    Connect with nearby devices using QR codes. No internet required.
                  </p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <Button onClick={handleCreateOffer} className="flex-col h-auto py-3">
                      <QrCode className="h-5 w-5 mb-1" />
                      <span className="text-sm">Start Connection</span>
                      <span className="text-[10px] opacity-70">Show QR for others</span>
                    </Button>
                    <Button onClick={handleScanOffer} variant="outline" className="flex-col h-auto py-3">
                      <Camera className="h-5 w-5 mb-1" />
                      <span className="text-sm">Join Connection</span>
                      <span className="text-[10px] opacity-70">Scan other's QR</span>
                    </Button>
                  </div>
                </div>
              )}

              {/* Show Offer QR (Step 1 for initiator) */}
              {webrtcMode === 'show-offer' && (
                <div className="space-y-4">
                  <div className="text-center">
                    <p className="text-sm font-medium mb-2">Step 1: Show this QR to the other device</p>
                    <p className="text-xs text-[hsl(var(--muted-foreground))]">
                      They should tap "Join Connection" and scan this code
                    </p>
                  </div>
                  {offerQR && (
                    <div className="flex justify-center">
                      <div className="bg-white p-3 rounded-lg inline-block">
                        <img src={offerQR} alt="Connection Offer" className="w-48 h-48 sm:w-64 sm:h-64" />
                      </div>
                    </div>
                  )}
                  <div className="flex gap-2">
                    <Button onClick={handleScanAnswer} className="flex-1">
                      <Camera className="h-4 w-4 mr-2" />
                      Scan Their Response
                    </Button>
                    <Button onClick={handleCancelWebRTC} variant="outline">
                      <X className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              )}

              {/* Scan Offer (Step 1 for responder) */}
              {webrtcMode === 'scan-offer' && (
                <div className="space-y-4">
                  <div className="text-center">
                    <p className="text-sm font-medium">Scan Connection QR</p>
                    <p className="text-xs text-[hsl(var(--muted-foreground))]">
                      Point camera at the other device's QR code
                    </p>
                  </div>
                  <div className="relative aspect-square max-w-xs mx-auto rounded-lg overflow-hidden bg-black">
                    <video
                      ref={videoRef}
                      className="w-full h-full object-cover"
                      playsInline
                      muted
                    />
                    <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                      <div className="w-2/3 h-2/3 border-2 border-[hsl(var(--primary))] rounded-lg opacity-50" />
                    </div>
                  </div>
                  <Button onClick={handleCancelWebRTC} variant="outline" className="w-full">
                    <X className="h-4 w-4 mr-2" />
                    Cancel
                  </Button>
                </div>
              )}

              {/* Show Answer QR (Step 2 for responder) */}
              {webrtcMode === 'show-answer' && (
                <div className="space-y-4">
                  <div className="text-center">
                    <p className="text-sm font-medium mb-2">Step 2: Show this QR to complete connection</p>
                    <p className="text-xs text-[hsl(var(--muted-foreground))]">
                      The other device should scan this code
                    </p>
                  </div>
                  {isGeneratingQR ? (
                    <div className="flex justify-center py-8">
                      <RefreshCw className="h-8 w-8 animate-spin text-[hsl(var(--primary))]" />
                    </div>
                  ) : answerQR && (
                    <div className="flex justify-center">
                      <div className="bg-white p-3 rounded-lg inline-block">
                        <img src={answerQR} alt="Connection Answer" className="w-48 h-48 sm:w-64 sm:h-64" />
                      </div>
                    </div>
                  )}
                  <Button onClick={handleCancelWebRTC} variant="outline" className="w-full">
                    <X className="h-4 w-4 mr-2" />
                    Cancel
                  </Button>
                </div>
              )}

              {/* Scan Answer (Step 2 for initiator) */}
              {webrtcMode === 'scan-answer' && (
                <div className="space-y-4">
                  <div className="text-center">
                    <p className="text-sm font-medium">Step 2: Scan their response QR</p>
                    <p className="text-xs text-[hsl(var(--muted-foreground))]">
                      Point camera at the response QR code
                    </p>
                  </div>
                  <div className="relative aspect-square max-w-xs mx-auto rounded-lg overflow-hidden bg-black">
                    <video
                      ref={videoRef}
                      className="w-full h-full object-cover"
                      playsInline
                      muted
                    />
                    <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                      <div className="w-2/3 h-2/3 border-2 border-[hsl(var(--primary))] rounded-lg opacity-50" />
                    </div>
                  </div>
                  <Button onClick={handleCancelWebRTC} variant="outline" className="w-full">
                    <X className="h-4 w-4 mr-2" />
                    Cancel
                  </Button>
                </div>
              )}

              {/* Connecting */}
              {webrtcMode === 'connecting' && (
                <div className="text-center py-8">
                  <RefreshCw className="h-8 w-8 animate-spin text-[hsl(var(--primary))] mx-auto mb-4" />
                  <p className="text-sm font-medium">Establishing connection...</p>
                </div>
              )}

              {/* Connected State */}
              {webrtcMode === 'connected' && localPeers.length === 0 && (
                <div className="text-center py-4">
                  <Check className="h-8 w-8 text-green-400 mx-auto mb-2" />
                  <p className="text-sm text-[hsl(var(--muted-foreground))]">
                    Connection ready
                  </p>
                </div>
              )}

              {/* Error */}
              {scanError && (
                <div className="mt-3 p-3 rounded-lg bg-red-500/20 text-red-400 text-sm">
                  {scanError}
                </div>
              )}
            </>
          ) : (
            <p className="text-sm text-center text-[hsl(var(--muted-foreground))] py-4">
              WebRTC is not supported in this browser.
            </p>
          )}
        </CardContent>
      </Card>

      {/* Bluetooth */}
      <Card>
        <CardHeader className="flex-row items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-base sm:text-lg">
            <Bluetooth className="h-5 w-5" />
            Bluetooth Mesh
          </CardTitle>
          {bleSupported ? (
            <Badge variant="success" className="text-xs">Supported</Badge>
          ) : (
            <Badge variant="destructive" className="text-xs">Not Supported</Badge>
          )}
        </CardHeader>
        <CardContent>
          {bleSupported ? (
            <>
              <div className="flex flex-col sm:flex-row gap-2 mb-4">
                <Button
                  onClick={bleScanning ? stopBleScan : startBleScan}
                  variant={bleScanning ? 'secondary' : 'primary'}
                  className="flex-1"
                >
                  {bleScanning ? (
                    <>
                      <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
                      Scanning...
                    </>
                  ) : (
                    <>
                      <Search className="h-4 w-4 mr-2" />
                      Scan for Devices
                    </>
                  )}
                </Button>
                {connectedBlePeers.length > 0 && messages.length > 0 && (
                  <Button onClick={broadcastLatestMessage} variant="outline">
                    <Send className="h-4 w-4 mr-2" />
                    Broadcast
                  </Button>
                )}
              </div>

              {bleDevices.length === 0 ? (
                <p className="text-sm text-center text-[hsl(var(--muted-foreground))] py-4">
                  No devices found. Click "Scan" to discover nearby mesh devices.
                </p>
              ) : (
                <div className="space-y-2">
                  {bleDevices.map((device) => (
                    <div
                      key={device.id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between p-3 rounded-lg bg-[hsl(var(--secondary))] gap-2"
                    >
                      <div className="flex items-center gap-3">
                        {device.status === 'connected' ? (
                          <Signal className="h-5 w-5 text-[hsl(var(--primary))] flex-shrink-0" />
                        ) : device.status === 'connecting' ? (
                          <RefreshCw className="h-5 w-5 text-yellow-400 flex-shrink-0 animate-spin" />
                        ) : (
                          <SignalZero className="h-5 w-5 text-[hsl(var(--muted-foreground))] flex-shrink-0" />
                        )}
                        <div className="min-w-0">
                          <p className="text-sm font-medium truncate">
                            {device.displayName || truncateId(device.id)}
                          </p>
                          <p className="text-xs text-[hsl(var(--muted-foreground))]">
                            {formatTimestamp(device.lastSeen)} • {device.messageCount} msgs
                          </p>
                        </div>
                      </div>
                      <Button
                        size="sm"
                        variant={device.status === 'connected' ? 'destructive' : 'outline'}
                        onClick={() =>
                          device.status === 'connected'
                            ? disconnectBlePeer(device.id)
                            : connectBlePeer(device.id)
                        }
                        disabled={device.status === 'connecting'}
                        className="w-full sm:w-auto"
                      >
                        {device.status === 'connecting' ? 'Connecting...' :
                         device.status === 'connected' ? 'Disconnect' : 'Connect'}
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </>
          ) : (
            <p className="text-sm text-center text-[hsl(var(--muted-foreground))] py-4">
              Web Bluetooth is not supported in this browser. Try Chrome or Edge on Android/Desktop.
            </p>
          )}
        </CardContent>
      </Card>

      {/* Connected Peers Summary */}
      {connectedPeers.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base sm:text-lg">
              <Users className="h-5 w-5" />
              All Connected Peers ({connectedPeers.length})
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid gap-2 sm:grid-cols-2">
              {connectedPeers.map((peer) => (
                <div
                  key={peer.id}
                  className="flex items-center gap-3 p-2 sm:p-3 rounded-lg bg-[hsl(var(--secondary))]"
                >
                  {peer.transport === 'bluetooth' ? (
                    <Bluetooth className="h-4 w-4 text-blue-400 flex-shrink-0" />
                  ) : (
                    <Wifi className="h-4 w-4 text-green-400 flex-shrink-0" />
                  )}
                  <span className="text-sm truncate flex-1">
                    {peer.displayName || truncateId(peer.id)}
                  </span>
                  <Badge variant="success" className="text-xs flex-shrink-0">
                    Connected
                  </Badge>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
