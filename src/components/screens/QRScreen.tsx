import { useState, useEffect, useRef, useCallback } from 'react'
import { useAppStore } from '@/stores/appStore'
import { useMessageStore } from '@/stores/messageStore'
import { Button, Card, CardContent, CardHeader, CardTitle, Badge } from '@/components/ui'
import * as simpleQR from '@/services/simpleQR'
import * as crypto from '@/services/crypto'
import { filterContent, isContentClean } from '@/lib/contentFilter'
import type { QRBoard, QRBoardMessage } from '@/types'
import {
  QrCode, Camera, Shield, Check, X, RefreshCw,
  AlertTriangle, Plus, Lock, Unlock,
  MessageSquare, Users, Send
} from 'lucide-react'

type Mode = 'select' | 'create-board' | 'create-static' | 'scan' | 'display-board' | 'display-static' | 'view-board'

// Compress board data for QR
function compressBoard(board: QRBoard): string {
  // Minimal format: id|type|title|createdAt|createdBy|msg1^msg2^msg3
  const msgs = board.messages.map(m =>
    `${m.id}~${m.content}~${m.timestamp}~${m.senderId}`
  ).join('^')
  return `B|${board.id}|${board.type}|${board.title}|${board.createdAt}|${board.createdBy}|${msgs}`
}

// Decompress board data from QR
function decompressBoard(data: string): QRBoard | null {
  try {
    if (!data.startsWith('B|')) return null
    const parts = data.split('|')
    if (parts.length < 7) return null

    const [, id, type, title, createdAt, createdBy, msgsStr] = parts
    const messages: QRBoardMessage[] = msgsStr ? msgsStr.split('^').filter(Boolean).map(m => {
      const [mid, content, timestamp, senderId] = m.split('~')
      return { id: mid, content, timestamp: parseInt(timestamp), senderId }
    }) : []

    return {
      id,
      type: type as 'changeable' | 'fixed',
      title,
      createdAt: parseInt(createdAt),
      createdBy,
      messages
    }
  } catch {
    return null
  }
}

// Generate short board ID
function generateBoardId(): string {
  return crypto.generateEphemeralId().slice(0, 6).toUpperCase()
}

export function QRScreen() {
  const { sessionId } = useAppStore()
  const { receiveMessage } = useMessageStore()

  const [mode, setMode] = useState<Mode>('select')
  const [boardTitle, setBoardTitle] = useState('')
  const [boardType, setBoardType] = useState<'changeable' | 'fixed'>('changeable')
  const [messageContent, setMessageContent] = useState('')
  const [currentBoard, setCurrentBoard] = useState<QRBoard | null>(null)
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [contentWarning, setContentWarning] = useState<string | null>(null)
  const [scanStatus, setScanStatus] = useState<{
    type: 'success' | 'error' | 'info'
    message: string
  } | null>(null)

  const videoRef = useRef<HTMLVideoElement>(null)
  const stopScannerRef = useRef<(() => void) | null>(null)

  // Cleanup scanner on unmount
  useEffect(() => {
    return () => {
      if (stopScannerRef.current) {
        stopScannerRef.current()
      }
    }
  }, [])

  // Check content as user types
  const handleContentChange = (value: string) => {
    setMessageContent(value)
    if (value.trim()) {
      const result = filterContent(value)
      if (!result.isClean) {
        setContentWarning(`Blocked words: ${result.blockedWords.join(', ')}`)
      } else {
        setContentWarning(null)
      }
    } else {
      setContentWarning(null)
    }
  }

  // Create a new board
  const createBoard = useCallback(async () => {
    if (!boardTitle.trim() || !messageContent.trim()) return
    if (!isContentClean(messageContent)) {
      setError('Please remove inappropriate content')
      return
    }

    setIsLoading(true)
    setError(null)

    try {
      const board: QRBoard = {
        id: generateBoardId(),
        type: boardType,
        title: boardTitle.trim(),
        messages: [{
          id: crypto.generateEphemeralId().slice(0, 8),
          content: messageContent.trim(),
          timestamp: Date.now(),
          senderId: sessionId
        }],
        createdAt: Date.now(),
        createdBy: sessionId
      }

      const compressed = compressBoard(board)
      const qr = await simpleQR.generateQR(compressed, 300)

      setCurrentBoard(board)
      setQrDataUrl(qr)
      setMode(boardType === 'fixed' ? 'display-static' : 'display-board')
    } catch (err) {
      console.error('Failed to create board:', err)
      setError('Failed to generate QR code')
    } finally {
      setIsLoading(false)
    }
  }, [boardTitle, messageContent, boardType, sessionId])

  // Add message to existing board
  const addToBoard = useCallback(async () => {
    if (!currentBoard || !messageContent.trim()) return
    if (currentBoard.type === 'fixed') {
      setError('This is a fixed board - no changes allowed')
      return
    }
    if (!isContentClean(messageContent)) {
      setError('Please remove inappropriate content')
      return
    }
    if (currentBoard.messages.length >= 10) {
      setError('Maximum 10 messages per board')
      return
    }

    setIsLoading(true)
    setError(null)

    try {
      const updatedBoard: QRBoard = {
        ...currentBoard,
        messages: [
          ...currentBoard.messages,
          {
            id: crypto.generateEphemeralId().slice(0, 8),
            content: messageContent.trim(),
            timestamp: Date.now(),
            senderId: sessionId
          }
        ]
      }

      const compressed = compressBoard(updatedBoard)
      const qr = await simpleQR.generateQR(compressed, 300)

      setCurrentBoard(updatedBoard)
      setQrDataUrl(qr)
      setMessageContent('')
    } catch (err) {
      console.error('Failed to add message:', err)
      setError('Failed to update QR code')
    } finally {
      setIsLoading(false)
    }
  }, [currentBoard, messageContent, sessionId])

  // Start scanner
  const startScan = useCallback(async () => {
    setMode('scan')
    setScanStatus(null)
    setError(null)

    await new Promise(resolve => setTimeout(resolve, 100))

    if (!videoRef.current) {
      setScanStatus({ type: 'error', message: 'Video element not ready' })
      return
    }

    try {
      stopScannerRef.current = await simpleQR.startScanner(
        videoRef.current,
        async (data) => {
          // Try to parse as board
          const board = decompressBoard(data)
          if (board) {
            // Stop scanner
            if (stopScannerRef.current) {
              stopScannerRef.current()
              stopScannerRef.current = null
            }
            simpleQR.stopScanner()

            setCurrentBoard(board)
            setMode('view-board')

            // Save all messages to local store
            for (const msg of board.messages) {
              const msgHash = await crypto.hash(msg.content + msg.timestamp.toString())
              await receiveMessage({
                id: msg.id + crypto.generateEphemeralId().slice(0, 4),
                content: msg.content,
                type: 'news',
                timestamp: msg.timestamp,
                hopCount: 1,
                maxHops: 7,
                expiresAt: Date.now() + 24 * 60 * 60 * 1000,
                hash: msgHash,
                senderId: msg.senderId
              })
            }

            setScanStatus({
              type: 'success',
              message: `Received ${board.messages.length} messages from "${board.title}"`
            })

            if ('vibrate' in navigator) {
              navigator.vibrate(100)
            }
            return
          }

          // Try legacy format
          const unpacked = simpleQR.unpackMessage(data)
          if (unpacked) {
            const msgHash = await crypto.hash(unpacked.content + unpacked.timestamp.toString())
            await receiveMessage({
              id: unpacked.messageId + crypto.generateEphemeralId().slice(0, 4),
              content: unpacked.content,
              type: unpacked.type === 'alert' ? 'alert' : 'news',
              timestamp: unpacked.timestamp,
              hopCount: unpacked.hopCount + 1,
              maxHops: 7,
              expiresAt: Date.now() + 24 * 60 * 60 * 1000,
              hash: msgHash,
              senderId: unpacked.publicKeyFingerprint || 'qr-scan'
            })

            setScanStatus({
              type: 'success',
              message: `Received ${unpacked.type === 'alert' ? 'ALERT' : 'message'}`
            })

            if ('vibrate' in navigator) {
              navigator.vibrate(100)
            }
          }
        },
        (error) => {
          console.error('Scan error:', error)
        }
      )
    } catch (err) {
      console.error('Failed to start scanner:', err)
      setScanStatus({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to access camera'
      })
    }
  }, [receiveMessage])

  // Stop scanner
  const stopScan = useCallback(() => {
    if (stopScannerRef.current) {
      stopScannerRef.current()
      stopScannerRef.current = null
    }
    simpleQR.stopScanner()
    setMode('select')
  }, [])

  // Selection screen
  if (mode === 'select') {
    return (
      <div className="flex flex-col gap-4 p-4 pb-24 max-w-lg mx-auto">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <QrCode className="h-5 w-5" />
              QR Bulletin Boards
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-[hsl(var(--muted-foreground))]">
              Create QR codes for communal places. Anyone can scan to receive messages.
            </p>

            {/* Scan QR - Primary Action */}
            <Button
              onClick={startScan}
              variant="primary"
              className="w-full h-auto py-4 flex-col gap-2"
            >
              <Camera className="h-6 w-6" />
              <span className="font-medium">Scan QR Code</span>
              <span className="text-xs opacity-80">Receive messages from a board</span>
            </Button>

            {/* Create Board Options */}
            <div className="grid gap-3 sm:grid-cols-2">
              <Button
                onClick={() => {
                  setBoardType('changeable')
                  setBoardTitle('')
                  setMessageContent('')
                  setError(null)
                  setContentWarning(null)
                  setMode('create-board')
                }}
                variant="outline"
                className="h-auto py-4 flex-col gap-2"
              >
                <Unlock className="h-6 w-6 text-green-500" />
                <span className="text-sm font-medium">Public Message</span>
                <span className="text-xs text-[hsl(var(--muted-foreground))]">
                  Anyone can add messages
                </span>
              </Button>

              <Button
                onClick={() => {
                  setBoardType('fixed')
                  setBoardTitle('')
                  setMessageContent('')
                  setError(null)
                  setContentWarning(null)
                  setMode('create-board')
                }}
                variant="outline"
                className="h-auto py-4 flex-col gap-2"
              >
                <Lock className="h-6 w-6 text-amber-500" />
                <span className="text-sm font-medium">Static Message</span>
                <span className="text-xs text-[hsl(var(--muted-foreground))]">
                  Cannot be changed
                </span>
              </Button>
            </div>

            <div className="pt-2 border-t border-[hsl(var(--border))]">
              <p className="text-xs text-[hsl(var(--muted-foreground))]">
                <Shield className="h-3 w-3 inline mr-1" />
                Content is filtered - explicit/inappropriate words are blocked
              </p>
            </div>
          </CardContent>
        </Card>
      </div>
    )
  }

  // Create board screen
  if (mode === 'create-board') {
    return (
      <div className="flex flex-col gap-4 p-4 pb-24 max-w-lg mx-auto">
        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <CardTitle className="flex items-center gap-2 text-base">
              {boardType === 'fixed' ? (
                <>
                  <Lock className="h-5 w-5 text-amber-500" />
                  Create Static Message
                </>
              ) : (
                <>
                  <Unlock className="h-5 w-5 text-green-500" />
                  Create Public Message
                </>
              )}
            </CardTitle>
            <Button variant="ghost" size="sm" onClick={() => setMode('select')}>
              <X className="h-4 w-4" />
            </Button>
          </CardHeader>
          <CardContent className="space-y-4">
            {boardType === 'changeable' ? (
              <div className="bg-green-500/10 border border-green-500/30 rounded-lg p-3">
                <p className="text-xs text-green-400 flex items-start gap-2">
                  <Users className="h-4 w-4 mt-0.5 flex-shrink-0" />
                  Anyone who scans can add new messages. New QR code is generated with all messages bundled.
                </p>
              </div>
            ) : (
              <div className="bg-amber-500/10 border border-amber-500/30 rounded-lg p-3">
                <p className="text-xs text-amber-400 flex items-start gap-2">
                  <Lock className="h-4 w-4 mt-0.5 flex-shrink-0" />
                  This board is read-only. No one can add or modify messages.
                </p>
              </div>
            )}

            <div>
              <label className="text-xs text-[hsl(var(--muted-foreground))] mb-1 block">
                Board Title
              </label>
              <input
                type="text"
                value={boardTitle}
                onChange={(e) => setBoardTitle(e.target.value)}
                placeholder="e.g., Community Updates, Event Info..."
                className="w-full p-3 rounded-lg bg-[hsl(var(--input))] border border-[hsl(var(--border))] text-sm focus:outline-none focus:ring-2 focus:ring-[hsl(var(--primary))]"
                maxLength={50}
              />
            </div>

            <div>
              <label className="text-xs text-[hsl(var(--muted-foreground))] mb-1 block">
                First Message
              </label>
              <textarea
                value={messageContent}
                onChange={(e) => handleContentChange(e.target.value)}
                placeholder="Write your first message..."
                className="w-full h-24 p-3 rounded-lg bg-[hsl(var(--input))] border border-[hsl(var(--border))] text-sm resize-none focus:outline-none focus:ring-2 focus:ring-[hsl(var(--primary))]"
                maxLength={500}
              />
              <div className="flex justify-between mt-1">
                <span className="text-xs text-[hsl(var(--muted-foreground))]">
                  {messageContent.length}/500
                </span>
              </div>
            </div>

            {contentWarning && (
              <div className="bg-red-500/20 border border-red-500/30 rounded-lg p-3">
                <p className="text-xs text-red-400 flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4" />
                  {contentWarning}
                </p>
              </div>
            )}

            {error && (
              <div className="bg-red-500/20 border border-red-500/30 rounded-lg p-3">
                <p className="text-xs text-red-400">{error}</p>
              </div>
            )}

            <div className="flex gap-2">
              <Button
                onClick={() => setMode('select')}
                variant="ghost"
                className="flex-1"
              >
                Cancel
              </Button>
              <Button
                onClick={createBoard}
                disabled={!boardTitle.trim() || !messageContent.trim() || !!contentWarning || isLoading}
                variant="primary"
                className="flex-1"
              >
                {isLoading ? (
                  <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
                ) : (
                  <QrCode className="h-4 w-4 mr-2" />
                )}
                Create Board
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    )
  }

  // Scan screen
  if (mode === 'scan') {
    return (
      <div className="flex flex-col gap-4 p-4 pb-24 max-w-lg mx-auto">
        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <CardTitle className="flex items-center gap-2 text-base">
              <Camera className="h-5 w-5" />
              Scanning...
            </CardTitle>
            <Button variant="ghost" size="sm" onClick={stopScan}>
              <X className="h-4 w-4 mr-1" />
              Done
            </Button>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="relative aspect-square max-w-xs mx-auto rounded-lg overflow-hidden bg-black">
              <video
                ref={videoRef}
                className="w-full h-full object-cover"
                autoPlay
                playsInline
                muted
              />
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                <div className="w-2/3 h-2/3 border-2 border-[hsl(var(--primary))] rounded-lg" />
              </div>
            </div>

            {scanStatus && (
              <div className={`p-3 rounded-lg flex items-center gap-2 ${
                scanStatus.type === 'success' ? 'bg-green-500/20 text-green-400' :
                scanStatus.type === 'error' ? 'bg-red-500/20 text-red-400' :
                'bg-blue-500/20 text-blue-400'
              }`}>
                {scanStatus.type === 'success' ? <Check className="h-4 w-4" /> :
                 scanStatus.type === 'error' ? <X className="h-4 w-4" /> :
                 <QrCode className="h-4 w-4" />}
                <span className="text-sm">{scanStatus.message}</span>
              </div>
            )}

            <p className="text-xs text-center text-[hsl(var(--muted-foreground))]">
              Point camera at a MeshRelay QR code
            </p>
          </CardContent>
        </Card>
      </div>
    )
  }

  // Display board QR (after creating)
  if (mode === 'display-board' || mode === 'display-static') {
    return (
      <div className="flex flex-col gap-4 p-4 pb-24 max-w-lg mx-auto">
        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <CardTitle className="flex items-center gap-2 text-base">
              {currentBoard?.type === 'fixed' ? (
                <>
                  <Lock className="h-5 w-5 text-amber-500" />
                  Static Message Created
                </>
              ) : (
                <>
                  <Unlock className="h-5 w-5 text-green-500" />
                  Public Message Created
                </>
              )}
            </CardTitle>
            <Button variant="ghost" size="sm" onClick={() => {
              setMode('select')
              setCurrentBoard(null)
              setQrDataUrl(null)
            }}>
              <X className="h-4 w-4 mr-1" />
              Close
            </Button>
          </CardHeader>
          <CardContent className="space-y-4">
            {qrDataUrl && (
              <div className="flex justify-center">
                <div className="bg-white p-4 rounded-lg">
                  <img src={qrDataUrl} alt="QR Code" className="w-64 h-64" />
                </div>
              </div>
            )}

            {currentBoard && (
              <>
                <div className="text-center">
                  <Badge variant="secondary" className="mb-2">
                    {currentBoard.id}
                  </Badge>
                  <h3 className="font-medium">{currentBoard.title}</h3>
                  <p className="text-xs text-[hsl(var(--muted-foreground))]">
                    {currentBoard.messages.length} message{currentBoard.messages.length > 1 ? 's' : ''}
                  </p>
                </div>

                <div className="space-y-2 max-h-40 overflow-y-auto">
                  {currentBoard.messages.map((msg) => (
                    <div key={msg.id} className="p-2 rounded bg-[hsl(var(--muted))] text-sm">
                      <p className="break-words">{msg.content}</p>
                      <p className="text-xs text-[hsl(var(--muted-foreground))] mt-1">
                        {new Date(msg.timestamp).toLocaleTimeString()}
                      </p>
                    </div>
                  ))}
                </div>

                {currentBoard.type === 'changeable' && (
                  <div className="pt-2 border-t border-[hsl(var(--border))]">
                    <p className="text-xs text-[hsl(var(--muted-foreground))] mb-2">
                      <Plus className="h-3 w-3 inline mr-1" />
                      Add another message:
                    </p>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={messageContent}
                        onChange={(e) => handleContentChange(e.target.value)}
                        placeholder="Add message..."
                        className="flex-1 p-2 rounded-lg bg-[hsl(var(--input))] border border-[hsl(var(--border))] text-sm focus:outline-none"
                        maxLength={200}
                      />
                      <Button
                        onClick={addToBoard}
                        disabled={!messageContent.trim() || !!contentWarning || isLoading}
                        variant="primary"
                        size="sm"
                      >
                        {isLoading ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                      </Button>
                    </div>
                    {contentWarning && (
                      <p className="text-xs text-red-400 mt-1">{contentWarning}</p>
                    )}
                  </div>
                )}
              </>
            )}

            <p className="text-xs text-center text-[hsl(var(--muted-foreground))]">
              Print or display this QR for others to scan
            </p>
          </CardContent>
        </Card>
      </div>
    )
  }

  // View scanned board
  if (mode === 'view-board' && currentBoard) {
    return (
      <div className="flex flex-col gap-4 p-4 pb-24 max-w-lg mx-auto">
        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <CardTitle className="flex items-center gap-2 text-base">
              {currentBoard.type === 'fixed' ? (
                <Lock className="h-5 w-5 text-amber-500" />
              ) : (
                <Unlock className="h-5 w-5 text-green-500" />
              )}
              {currentBoard.title}
            </CardTitle>
            <Button variant="ghost" size="sm" onClick={() => {
              setMode('select')
              setCurrentBoard(null)
              setQrDataUrl(null)
              setMessageContent('')
            }}>
              <X className="h-4 w-4 mr-1" />
              Close
            </Button>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center gap-2">
              <Badge variant="secondary">{currentBoard.id}</Badge>
              <Badge variant={currentBoard.type === 'fixed' ? 'destructive' : 'default'}>
                {currentBoard.type === 'fixed' ? 'Read Only' : 'Changeable'}
              </Badge>
              <span className="text-xs text-[hsl(var(--muted-foreground))]">
                {currentBoard.messages.length} messages
              </span>
            </div>

            {scanStatus && (
              <div className="p-3 rounded-lg bg-green-500/20 text-green-400 flex items-center gap-2">
                <Check className="h-4 w-4" />
                <span className="text-sm">{scanStatus.message}</span>
              </div>
            )}

            <div className="space-y-2 max-h-60 overflow-y-auto">
              {currentBoard.messages.map((msg) => (
                <div key={msg.id} className="p-3 rounded-lg bg-[hsl(var(--muted))]">
                  <p className="text-sm break-words">{msg.content}</p>
                  <p className="text-xs text-[hsl(var(--muted-foreground))] mt-1">
                    {new Date(msg.timestamp).toLocaleString()}
                  </p>
                </div>
              ))}
            </div>

            {currentBoard.type === 'changeable' && (
              <div className="pt-3 border-t border-[hsl(var(--border))] space-y-3">
                <p className="text-sm font-medium flex items-center gap-2">
                  <MessageSquare className="h-4 w-4" />
                  Add Your Message
                </p>
                <textarea
                  value={messageContent}
                  onChange={(e) => handleContentChange(e.target.value)}
                  placeholder="Write a message to add to this board..."
                  className="w-full h-20 p-3 rounded-lg bg-[hsl(var(--input))] border border-[hsl(var(--border))] text-sm resize-none focus:outline-none focus:ring-2 focus:ring-[hsl(var(--primary))]"
                  maxLength={300}
                />
                {contentWarning && (
                  <p className="text-xs text-red-400">{contentWarning}</p>
                )}
                {error && (
                  <p className="text-xs text-red-400">{error}</p>
                )}
                <Button
                  onClick={async () => {
                    if (!messageContent.trim() || contentWarning) return
                    if (currentBoard.messages.length >= 10) {
                      setError('Maximum 10 messages per board')
                      return
                    }

                    const updatedBoard: QRBoard = {
                      ...currentBoard,
                      messages: [
                        ...currentBoard.messages,
                        {
                          id: crypto.generateEphemeralId().slice(0, 8),
                          content: messageContent.trim(),
                          timestamp: Date.now(),
                          senderId: sessionId
                        }
                      ]
                    }
                    setCurrentBoard(updatedBoard)
                    setMessageContent('')

                    // Generate new QR
                    setIsLoading(true)
                    try {
                      const compressed = compressBoard(updatedBoard)
                      const qr = await simpleQR.generateQR(compressed, 300)
                      setQrDataUrl(qr)
                      setMode('display-board')
                    } finally {
                      setIsLoading(false)
                    }
                  }}
                  disabled={!messageContent.trim() || !!contentWarning || isLoading || currentBoard.messages.length >= 10}
                  variant="primary"
                  className="w-full"
                >
                  {isLoading ? (
                    <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
                  ) : (
                    <Plus className="h-4 w-4 mr-2" />
                  )}
                  Add Message & Generate New QR
                </Button>
                <p className="text-xs text-center text-[hsl(var(--muted-foreground))]">
                  After adding, show the new QR so others get all messages
                </p>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    )
  }

  return null
}
