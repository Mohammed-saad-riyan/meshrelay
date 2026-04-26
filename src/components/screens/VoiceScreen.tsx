import { useEffect, useState, useRef, useCallback } from 'react'
import { useMessageStore } from '@/stores/messageStore'
import { useAppStore } from '@/stores/appStore'
import { Button, Card, CardContent, CardHeader, CardTitle, Badge } from '@/components/ui'
import { voiceRecorder, type VoiceRecording, type RecordingState } from '@/services/voiceRecorder'
import { formatTimestamp, truncateId } from '@/lib/utils'
import * as qrTransport from '@/services/qrTransport'
import {
  Mic,
  MicOff,
  Play,
  Pause,
  Square,
  Trash2,
  Share2,
  QrCode,
  Volume2,
  Clock,
  AlertCircle
} from 'lucide-react'

export function VoiceScreen() {
  const { sessionId } = useAppStore()
  const { messages, createMessage } = useMessageStore()

  const [isSupported, setIsSupported] = useState(false)
  const [recordingState, setRecordingState] = useState<RecordingState>('idle')
  const [recordingDuration, setRecordingDuration] = useState(0)
  const [recordings, setRecordings] = useState<VoiceRecording[]>([])
  const [playingId, setPlayingId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [showQR, setShowQR] = useState<string | null>(null)
  const [qrData, setQrData] = useState<string | null>(null)

  const audioRef = useRef<HTMLAudioElement | null>(null)
  const audioUrlRef = useRef<string | null>(null)

  // Voice messages from the feed
  const voiceMessages = messages.filter(m => m.type === 'voice' && m.audioData)

  useEffect(() => {
    setIsSupported(voiceRecorder.isSupported())

    const unsubState = voiceRecorder.onStateChange((state) => {
      setRecordingState(state)
      if (state === 'error') {
        setError('Recording failed')
      }
    })

    const unsubProgress = voiceRecorder.onProgress((duration) => {
      setRecordingDuration(duration)
    })

    const unsubError = voiceRecorder.onError((err) => {
      setError(err.message)
    })

    return () => {
      unsubState()
      unsubProgress()
      unsubError()
      // Cleanup audio URL
      if (audioUrlRef.current) {
        voiceRecorder.revokeAudioUrl(audioUrlRef.current)
      }
    }
  }, [])

  const handleStartRecording = async () => {
    setError(null)
    await voiceRecorder.startRecording()
  }

  const handleStopRecording = async () => {
    const recording = await voiceRecorder.stopRecording()
    if (recording) {
      setRecordings(prev => [recording, ...prev])
      setRecordingDuration(0)
    }
  }

  const handleCancelRecording = () => {
    voiceRecorder.cancelRecording()
    setRecordingDuration(0)
  }

  const handlePlayRecording = useCallback((recording: VoiceRecording) => {
    // Stop current playback
    if (audioRef.current) {
      audioRef.current.pause()
      audioRef.current = null
    }
    if (audioUrlRef.current) {
      voiceRecorder.revokeAudioUrl(audioUrlRef.current)
      audioUrlRef.current = null
    }

    if (playingId === recording.id) {
      setPlayingId(null)
      return
    }

    // Create new audio
    const url = voiceRecorder.createAudioUrl(recording.audioData, recording.mimeType)
    audioUrlRef.current = url

    const audio = new Audio(url)
    audioRef.current = audio

    audio.onended = () => {
      setPlayingId(null)
    }

    audio.onerror = () => {
      setError('Failed to play audio')
      setPlayingId(null)
    }

    audio.play()
    setPlayingId(recording.id)
  }, [playingId])

  const handlePlayVoiceMessage = useCallback((audioData: string, messageId: string) => {
    // Stop current playback
    if (audioRef.current) {
      audioRef.current.pause()
      audioRef.current = null
    }
    if (audioUrlRef.current) {
      voiceRecorder.revokeAudioUrl(audioUrlRef.current)
      audioUrlRef.current = null
    }

    if (playingId === messageId) {
      setPlayingId(null)
      return
    }

    // Create audio from base64
    const url = voiceRecorder.createAudioUrl(audioData, 'audio/webm')
    audioUrlRef.current = url

    const audio = new Audio(url)
    audioRef.current = audio

    audio.onended = () => {
      setPlayingId(null)
    }

    audio.play()
    setPlayingId(messageId)
  }, [playingId])

  const handleDeleteRecording = (id: string) => {
    if (playingId === id) {
      if (audioRef.current) {
        audioRef.current.pause()
      }
      setPlayingId(null)
    }
    setRecordings(prev => prev.filter(r => r.id !== id))
  }

  const handleShareAsMessage = async (recording: VoiceRecording) => {
    await createMessage(
      'voice',
      `Voice note (${recording.duration.toFixed(1)}s)`,
      recording.audioData
    )
    // Remove from local recordings since it's now a message
    setRecordings(prev => prev.filter(r => r.id !== recording.id))
  }

  const handleShowQR = async (recording: VoiceRecording) => {
    // For voice notes, we include the audio data in the message
    const messageData = JSON.stringify({
      type: 'voice',
      content: `Voice note (${recording.duration.toFixed(1)}s)`,
      audioData: recording.audioData,
      duration: recording.duration,
      senderId: sessionId,
      timestamp: Date.now()
    })

    // Check if it's too large for QR
    if (messageData.length > 2000) {
      setError('Voice note too large for QR code. Use shorter recordings or share via mesh.')
      return
    }

    try {
      const qr = await qrTransport.generateQR(messageData, 'large')
      setQrData(qr)
      setShowQR(recording.id)
    } catch {
      setError('Failed to generate QR code')
    }
  }

  const formatDuration = (seconds: number): string => {
    const mins = Math.floor(seconds / 60)
    const secs = Math.floor(seconds % 60)
    return `${mins}:${secs.toString().padStart(2, '0')}`
  }

  const formatSize = (bytes: number): string => {
    if (bytes < 1024) return `${bytes} B`
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  }

  return (
    <div className="flex flex-col gap-4 p-4 pb-24 max-w-2xl mx-auto">
      {/* Recording Card */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base sm:text-lg">
            <Mic className="h-5 w-5" />
            Record Voice Note
          </CardTitle>
        </CardHeader>
        <CardContent>
          {isSupported ? (
            <div className="space-y-4">
              {/* Recording visualizer */}
              <div className="flex flex-col items-center justify-center py-6">
                {recordingState === 'recording' ? (
                  <>
                    <div className="relative">
                      <div className="w-24 h-24 rounded-full bg-red-500/20 flex items-center justify-center animate-pulse">
                        <div className="w-16 h-16 rounded-full bg-red-500/40 flex items-center justify-center">
                          <Mic className="h-8 w-8 text-red-500" />
                        </div>
                      </div>
                    </div>
                    <p className="text-2xl font-mono mt-4 text-red-500">
                      {formatDuration(recordingDuration)}
                    </p>
                    <p className="text-xs text-[hsl(var(--muted-foreground))]">
                      Max 60 seconds
                    </p>
                  </>
                ) : recordingState === 'processing' ? (
                  <>
                    <div className="w-24 h-24 rounded-full bg-[hsl(var(--secondary))] flex items-center justify-center">
                      <div className="animate-spin rounded-full h-8 w-8 border-2 border-[hsl(var(--primary))] border-t-transparent" />
                    </div>
                    <p className="text-sm mt-4 text-[hsl(var(--muted-foreground))]">
                      Processing...
                    </p>
                  </>
                ) : recordingState === 'requesting' ? (
                  <>
                    <div className="w-24 h-24 rounded-full bg-[hsl(var(--secondary))] flex items-center justify-center">
                      <Mic className="h-8 w-8 text-[hsl(var(--muted-foreground))]" />
                    </div>
                    <p className="text-sm mt-4 text-[hsl(var(--muted-foreground))]">
                      Requesting microphone access...
                    </p>
                  </>
                ) : (
                  <>
                    <div className="w-24 h-24 rounded-full bg-[hsl(var(--secondary))] flex items-center justify-center">
                      <Mic className="h-8 w-8 text-[hsl(var(--muted-foreground))]" />
                    </div>
                    <p className="text-sm mt-4 text-[hsl(var(--muted-foreground))]">
                      Tap to start recording
                    </p>
                  </>
                )}
              </div>

              {/* Controls */}
              <div className="flex justify-center gap-3">
                {recordingState === 'idle' || recordingState === 'error' ? (
                  <Button
                    onClick={handleStartRecording}
                    size="lg"
                    className="w-full max-w-xs"
                  >
                    <Mic className="h-5 w-5 mr-2" />
                    Start Recording
                  </Button>
                ) : recordingState === 'recording' ? (
                  <>
                    <Button
                      onClick={handleStopRecording}
                      variant="primary"
                      size="lg"
                    >
                      <Square className="h-5 w-5 mr-2" />
                      Stop
                    </Button>
                    <Button
                      onClick={handleCancelRecording}
                      variant="destructive"
                      size="lg"
                    >
                      <MicOff className="h-5 w-5 mr-2" />
                      Cancel
                    </Button>
                  </>
                ) : null}
              </div>

              {/* Error */}
              {error && (
                <div className="flex items-center gap-2 p-3 rounded-lg bg-red-500/20 text-red-400 text-sm">
                  <AlertCircle className="h-4 w-4 flex-shrink-0" />
                  {error}
                </div>
              )}
            </div>
          ) : (
            <div className="py-8 text-center">
              <MicOff className="h-16 w-16 mx-auto mb-4 text-[hsl(var(--muted-foreground))] opacity-50" />
              <p className="text-sm text-[hsl(var(--muted-foreground))]">
                Voice recording is not supported in this browser.
              </p>
              <p className="text-xs text-[hsl(var(--muted-foreground))] mt-2">
                Try Chrome or Edge on Android/Desktop.
              </p>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Local Recordings */}
      {recordings.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center justify-between text-base sm:text-lg">
              <span className="flex items-center gap-2">
                <Volume2 className="h-5 w-5" />
                Your Recordings
              </span>
              <Badge>{recordings.length}</Badge>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              {recordings.map((recording) => (
                <div
                  key={recording.id}
                  className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3 p-3 rounded-lg bg-[hsl(var(--secondary))]"
                >
                  <div className="flex items-center gap-3 flex-1 min-w-0">
                    <Button
                      size="sm"
                      variant={playingId === recording.id ? 'primary' : 'outline'}
                      onClick={() => handlePlayRecording(recording)}
                    >
                      {playingId === recording.id ? (
                        <Pause className="h-4 w-4" />
                      ) : (
                        <Play className="h-4 w-4" />
                      )}
                    </Button>
                    <div className="min-w-0">
                      <p className="text-sm font-medium">
                        {formatDuration(recording.duration)}
                      </p>
                      <p className="text-xs text-[hsl(var(--muted-foreground))]">
                        {formatSize(recording.size)} • {formatTimestamp(recording.timestamp)}
                      </p>
                    </div>
                  </div>
                  <div className="flex gap-2 justify-end">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleShowQR(recording)}
                      title="Share via QR"
                    >
                      <QrCode className="h-4 w-4" />
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleShareAsMessage(recording)}
                      title="Add to mesh"
                    >
                      <Share2 className="h-4 w-4" />
                    </Button>
                    <Button
                      size="sm"
                      variant="destructive"
                      onClick={() => handleDeleteRecording(recording.id)}
                      title="Delete"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* QR Code Modal */}
      {showQR && qrData && (
        <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-50 p-4">
          <Card className="max-w-sm w-full">
            <CardHeader>
              <CardTitle className="flex items-center justify-between">
                <span>Share Voice Note</span>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setShowQR(null)
                    setQrData(null)
                  }}
                >
                  ✕
                </Button>
              </CardTitle>
            </CardHeader>
            <CardContent className="text-center">
              <div className="bg-white p-3 rounded-lg inline-block">
                <img src={qrData} alt="Voice Note QR" className="w-48 h-48 sm:w-64 sm:h-64" />
              </div>
              <p className="text-sm text-[hsl(var(--muted-foreground))] mt-4">
                Scan this QR code to receive the voice note
              </p>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Received Voice Messages */}
      {voiceMessages.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center justify-between text-base sm:text-lg">
              <span className="flex items-center gap-2">
                <Clock className="h-5 w-5" />
                Received Voice Notes
              </span>
              <Badge>{voiceMessages.length}</Badge>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              {voiceMessages.map((msg) => (
                <div
                  key={msg.id}
                  className="flex items-center gap-3 p-3 rounded-lg bg-[hsl(var(--secondary))]"
                >
                  <Button
                    size="sm"
                    variant={playingId === msg.id ? 'primary' : 'outline'}
                    onClick={() => handlePlayVoiceMessage(msg.audioData!, msg.id)}
                  >
                    {playingId === msg.id ? (
                      <Pause className="h-4 w-4" />
                    ) : (
                      <Play className="h-4 w-4" />
                    )}
                  </Button>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium truncate">{msg.content}</p>
                    <p className="text-xs text-[hsl(var(--muted-foreground))]">
                      From {truncateId(msg.senderId)} • {formatTimestamp(msg.timestamp)}
                    </p>
                  </div>
                  <Badge variant={msg.hopCount > 0 ? 'secondary' : 'default'} className="text-xs">
                    {msg.hopCount} hops
                  </Badge>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Info Card */}
      <Card>
        <CardContent className="py-4">
          <p className="text-xs text-[hsl(var(--muted-foreground))] text-center">
            Voice notes are compressed using Opus codec (~1.5KB/second).
            Short notes (under 5 seconds) can be shared via QR code.
            Longer notes should be shared via Bluetooth or local network.
          </p>
        </CardContent>
      </Card>
    </div>
  )
}
