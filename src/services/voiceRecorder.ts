// Voice Recording Service using MediaRecorder API
// Optimized for offline mesh communication with Opus compression

export interface VoiceRecording {
  id: string
  audioData: string // Base64 encoded
  duration: number // seconds
  mimeType: string
  timestamp: number
  size: number // bytes
}

export type RecordingState = 'idle' | 'requesting' | 'recording' | 'processing' | 'error'

type StateChangeHandler = (state: RecordingState) => void
type ProgressHandler = (duration: number) => void
type ErrorHandler = (error: Error) => void

// Maximum recording duration (60 seconds)
const MAX_DURATION_MS = 60000

// Preferred audio formats in order of preference (Opus is most efficient)
const PREFERRED_MIME_TYPES = [
  'audio/webm;codecs=opus',
  'audio/ogg;codecs=opus',
  'audio/webm',
  'audio/ogg',
  'audio/mp4',
]

class VoiceRecorderService {
  private mediaRecorder: MediaRecorder | null = null
  private audioChunks: Blob[] = []
  private stream: MediaStream | null = null
  private recordingStartTime: number = 0
  private durationInterval: number | null = null
  private maxDurationTimeout: number | null = null
  private currentState: RecordingState = 'idle'
  private supportedMimeType: string = ''

  private stateChangeHandlers: StateChangeHandler[] = []
  private progressHandlers: ProgressHandler[] = []
  private errorHandlers: ErrorHandler[] = []

  constructor() {
    this.detectSupportedMimeType()
  }

  private detectSupportedMimeType(): void {
    if (typeof MediaRecorder === 'undefined') {
      this.supportedMimeType = ''
      return
    }

    for (const mimeType of PREFERRED_MIME_TYPES) {
      if (MediaRecorder.isTypeSupported(mimeType)) {
        this.supportedMimeType = mimeType
        console.log('Voice recorder using:', mimeType)
        return
      }
    }

    // Fallback - let browser choose
    this.supportedMimeType = ''
    console.log('Voice recorder using browser default')
  }

  isSupported(): boolean {
    return typeof navigator !== 'undefined' &&
           typeof navigator.mediaDevices !== 'undefined' &&
           typeof navigator.mediaDevices.getUserMedia !== 'undefined' &&
           typeof MediaRecorder !== 'undefined'
  }

  getState(): RecordingState {
    return this.currentState
  }

  private setState(state: RecordingState): void {
    this.currentState = state
    this.stateChangeHandlers.forEach(h => h(state))
  }

  private emitError(error: Error): void {
    this.errorHandlers.forEach(h => h(error))
  }

  async startRecording(): Promise<boolean> {
    if (!this.isSupported()) {
      this.emitError(new Error('Voice recording not supported'))
      return false
    }

    if (this.currentState === 'recording') {
      return false
    }

    this.setState('requesting')
    this.audioChunks = []

    try {
      // Request microphone access
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          sampleRate: 16000, // Lower sample rate for smaller files
          channelCount: 1, // Mono
        }
      })

      // Create MediaRecorder with best available codec
      const options: MediaRecorderOptions = {}
      if (this.supportedMimeType) {
        options.mimeType = this.supportedMimeType
      }
      // Lower bitrate for smaller files
      options.audioBitsPerSecond = 16000

      this.mediaRecorder = new MediaRecorder(this.stream, options)

      this.mediaRecorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          this.audioChunks.push(event.data)
        }
      }

      this.mediaRecorder.onstop = () => {
        // Handled in stopRecording
      }

      this.mediaRecorder.onerror = (event) => {
        console.error('MediaRecorder error:', event)
        this.emitError(new Error('Recording failed'))
        this.cleanup()
        this.setState('error')
      }

      // Start recording
      this.mediaRecorder.start(100) // Collect data every 100ms
      this.recordingStartTime = Date.now()
      this.setState('recording')

      // Progress updates
      this.durationInterval = window.setInterval(() => {
        const duration = (Date.now() - this.recordingStartTime) / 1000
        this.progressHandlers.forEach(h => h(duration))
      }, 100)

      // Auto-stop at max duration
      this.maxDurationTimeout = window.setTimeout(() => {
        this.stopRecording()
      }, MAX_DURATION_MS)

      return true
    } catch (error) {
      console.error('Failed to start recording:', error)
      this.emitError(error instanceof Error ? error : new Error('Failed to access microphone'))
      this.cleanup()
      this.setState('error')
      return false
    }
  }

  async stopRecording(): Promise<VoiceRecording | null> {
    if (!this.mediaRecorder || this.currentState !== 'recording') {
      return null
    }

    this.setState('processing')

    // Clear timers
    if (this.durationInterval) {
      clearInterval(this.durationInterval)
      this.durationInterval = null
    }
    if (this.maxDurationTimeout) {
      clearTimeout(this.maxDurationTimeout)
      this.maxDurationTimeout = null
    }

    return new Promise((resolve) => {
      if (!this.mediaRecorder) {
        resolve(null)
        return
      }

      this.mediaRecorder.onstop = async () => {
        try {
          const duration = (Date.now() - this.recordingStartTime) / 1000
          const mimeType = this.mediaRecorder?.mimeType || this.supportedMimeType || 'audio/webm'

          // Create blob from chunks
          const audioBlob = new Blob(this.audioChunks, { type: mimeType })

          // Convert to base64
          const audioData = await this.blobToBase64(audioBlob)

          const recording: VoiceRecording = {
            id: this.generateId(),
            audioData,
            duration,
            mimeType,
            timestamp: Date.now(),
            size: audioBlob.size
          }

          this.cleanup()
          this.setState('idle')
          resolve(recording)
        } catch (error) {
          console.error('Failed to process recording:', error)
          this.cleanup()
          this.setState('error')
          resolve(null)
        }
      }

      this.mediaRecorder.stop()
    })
  }

  cancelRecording(): void {
    if (this.durationInterval) {
      clearInterval(this.durationInterval)
      this.durationInterval = null
    }
    if (this.maxDurationTimeout) {
      clearTimeout(this.maxDurationTimeout)
      this.maxDurationTimeout = null
    }

    if (this.mediaRecorder && this.currentState === 'recording') {
      this.mediaRecorder.stop()
    }

    this.cleanup()
    this.setState('idle')
  }

  private cleanup(): void {
    if (this.stream) {
      this.stream.getTracks().forEach(track => track.stop())
      this.stream = null
    }
    this.mediaRecorder = null
    this.audioChunks = []
  }

  private blobToBase64(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onloadend = () => {
        const base64 = reader.result as string
        // Remove data URL prefix (e.g., "data:audio/webm;base64,")
        const base64Data = base64.split(',')[1]
        resolve(base64Data)
      }
      reader.onerror = reject
      reader.readAsDataURL(blob)
    })
  }

  private generateId(): string {
    return Math.random().toString(36).substring(2, 10)
  }

  // Create playable audio URL from base64 data
  createAudioUrl(audioData: string, mimeType: string): string {
    const byteCharacters = atob(audioData)
    const byteNumbers = new Array(byteCharacters.length)
    for (let i = 0; i < byteCharacters.length; i++) {
      byteNumbers[i] = byteCharacters.charCodeAt(i)
    }
    const byteArray = new Uint8Array(byteNumbers)
    const blob = new Blob([byteArray], { type: mimeType })
    return URL.createObjectURL(blob)
  }

  // Revoke audio URL to free memory
  revokeAudioUrl(url: string): void {
    URL.revokeObjectURL(url)
  }

  // Event handlers
  onStateChange(handler: StateChangeHandler): () => void {
    this.stateChangeHandlers.push(handler)
    return () => {
      const idx = this.stateChangeHandlers.indexOf(handler)
      if (idx > -1) this.stateChangeHandlers.splice(idx, 1)
    }
  }

  onProgress(handler: ProgressHandler): () => void {
    this.progressHandlers.push(handler)
    return () => {
      const idx = this.progressHandlers.indexOf(handler)
      if (idx > -1) this.progressHandlers.splice(idx, 1)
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
export const voiceRecorder = new VoiceRecorderService()
