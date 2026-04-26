// QR Code transport layer
// Handles generating and scanning QR codes for message transfer
import QRCode from 'qrcode'
import { BrowserQRCodeReader } from '@zxing/library'
import type { MeshMessage, MessageEnvelope, MessageFragment } from '@/types'
import * as processor from './messageProcessor'
import * as storage from './storage'

// QR code options for different sizes - smaller for better mobile display
const QR_OPTIONS = {
  small: { width: 180, errorCorrectionLevel: 'M' as const },
  medium: { width: 240, errorCorrectionLevel: 'M' as const },
  large: { width: 320, errorCorrectionLevel: 'L' as const }
}

// Generate QR code data URL from string
export async function generateQR(
  data: string,
  size: 'small' | 'medium' | 'large' = 'medium'
): Promise<string> {
  const options = QR_OPTIONS[size]
  return QRCode.toDataURL(data, {
    width: options.width,
    errorCorrectionLevel: options.errorCorrectionLevel,
    margin: 2,
    color: {
      dark: '#000000',
      light: '#FFFFFF'
    }
  })
}

// Generate QR for a single message envelope
export async function generateMessageQR(message: MeshMessage): Promise<string | string[]> {
  const envelope = await processor.packageMessage(message)
  const data = JSON.stringify(envelope)

  // Check if needs fragmentation
  if (processor.needsFragmentation(data)) {
    const fragments = processor.fragmentMessage(data, message.id)
    const qrCodes: string[] = []

    for (const fragment of fragments) {
      const fragmentData = JSON.stringify(fragment)
      const qr = await generateQR(fragmentData, 'large')
      qrCodes.push(qr)
    }

    return qrCodes
  }

  return generateQR(data, 'medium')
}

// Generate QR codes for multiple messages (drop station mode)
export async function generateDropStationQRs(messages: MeshMessage[]): Promise<{
  qrCodes: string[]
  messageCount: number
}> {
  const qrCodes: string[] = []

  for (const message of messages) {
    const result = await generateMessageQR(message)
    if (Array.isArray(result)) {
      qrCodes.push(...result)
    } else {
      qrCodes.push(result)
    }
  }

  return { qrCodes, messageCount: messages.length }
}

// Scanner state
let codeReader: BrowserQRCodeReader | null = null
let scannerActive = false

// Initialize scanner
export function initScanner(): BrowserQRCodeReader {
  if (!codeReader) {
    codeReader = new BrowserQRCodeReader()
  }
  return codeReader
}

// Start continuous scanning
export async function startScanning(
  videoElement: HTMLVideoElement,
  onScan: (data: string) => void,
  onError?: (error: Error) => void
): Promise<() => void> {
  const reader = initScanner()
  scannerActive = true

  try {
    // Set video element attributes for mobile compatibility
    videoElement.setAttribute('playsinline', 'true')
    videoElement.setAttribute('autoplay', 'true')
    videoElement.muted = true

    // Use constraints with back camera preference for mobile
    const constraints: MediaStreamConstraints = {
      video: {
        facingMode: 'environment', // Back camera
        width: { ideal: 1280 },
        height: { ideal: 720 }
      }
    }

    // Use decodeFromConstraints which handles everything
    await reader.decodeFromConstraints(
      constraints,
      videoElement,
      (result, error) => {
        if (result && scannerActive) {
          onScan(result.getText())
        }
        if (error && onError) {
          // Don't report "No barcode detected" errors
          const errorMessage = error.message || String(error)
          if (!errorMessage.includes('No barcode') &&
              !errorMessage.includes('NotFoundException') &&
              !errorMessage.includes('No MultiFormat')) {
            onError(error instanceof Error ? error : new Error(errorMessage))
          }
        }
      }
    )

    return () => {
      scannerActive = false
      if (codeReader) {
        codeReader.reset()
      }
    }
  } catch (error) {
    scannerActive = false
    throw error
  }
}

// Stop scanning
export function stopScanning(): void {
  scannerActive = false
  if (codeReader) {
    codeReader.reset()
  }
}

// Process scanned QR data
export async function processScanResult(data: string): Promise<{
  type: 'envelope' | 'fragment' | 'unknown'
  processed: boolean
  message?: MeshMessage
  needsMoreFragments?: boolean
  fragmentProgress?: { current: number; total: number }
}> {
  try {
    const parsed = JSON.parse(data)

    // Check if it's a fragment
    if ('parentId' in parsed && 'index' in parsed && 'total' in parsed) {
      const fragment = parsed as MessageFragment
      await storage.saveFragment(fragment)

      // Check if we have all fragments
      const fragments = await storage.getFragments(fragment.parentId)
      const current = fragments.length
      const total = fragment.total

      if (current === total) {
        // Reassemble
        const reassembled = await processor.reassembleFragments(fragment.parentId)
        if (reassembled) {
          // Process as envelope
          const envelope = JSON.parse(reassembled) as MessageEnvelope
          const result = await processor.processIncoming(envelope)

          return {
            type: 'fragment',
            processed: result.accepted,
            message: result.message,
            needsMoreFragments: false,
            fragmentProgress: { current, total }
          }
        }
      }

      return {
        type: 'fragment',
        processed: false,
        needsMoreFragments: true,
        fragmentProgress: { current, total }
      }
    }

    // Check if it's an envelope
    if ('version' in parsed && 'payload' in parsed) {
      const envelope = parsed as MessageEnvelope
      const result = await processor.processIncoming(envelope)

      return {
        type: 'envelope',
        processed: result.accepted,
        message: result.message
      }
    }

    return { type: 'unknown', processed: false }
  } catch {
    return { type: 'unknown', processed: false }
  }
}

// Get available cameras
export async function getCameras(): Promise<MediaDeviceInfo[]> {
  const devices = await navigator.mediaDevices.enumerateDevices()
  return devices.filter(d => d.kind === 'videoinput')
}
