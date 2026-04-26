// Simple QR Code service
// Uses native BarcodeDetector API with ZXing fallback
import QRCode from 'qrcode'
import { BrowserQRCodeReader } from '@zxing/library'
import LZString from 'lz-string'

// ============================================
// QR GENERATION
// ============================================

export async function generateQR(data: string, size: number = 256): Promise<string> {
  return QRCode.toDataURL(data, {
    width: size,
    margin: 2,
    errorCorrectionLevel: 'M',
    color: { dark: '#000000', light: '#FFFFFF' }
  })
}

// Compress data for smaller QR codes
export function compress(data: string): string {
  return LZString.compressToEncodedURIComponent(data)
}

// Decompress data from QR
export function decompress(data: string): string | null {
  try {
    return LZString.decompressFromEncodedURIComponent(data)
  } catch {
    return null
  }
}

// ============================================
// QR SCANNING - Simple approach that works
// ============================================

let scannerStream: MediaStream | null = null
let scannerActive = false
let zxingReader: BrowserQRCodeReader | null = null

export async function startScanner(
  videoElement: HTMLVideoElement,
  onResult: (data: string) => void,
  onError?: (error: string) => void
): Promise<() => void> {
  // Stop any existing scanner
  stopScanner()
  scannerActive = true

  try {
    // Request camera with back camera preference
    scannerStream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: 'environment',
        width: { ideal: 1280 },
        height: { ideal: 720 }
      }
    })

    // Set up video element
    videoElement.srcObject = scannerStream
    videoElement.setAttribute('playsinline', 'true')
    videoElement.muted = true

    // Wait for video to be ready
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Camera timeout')), 10000)
      videoElement.onloadedmetadata = () => {
        clearTimeout(timeout)
        videoElement.play().then(resolve).catch(reject)
      }
    })

    // Try native BarcodeDetector first (Chrome 83+, Android)
    if ('BarcodeDetector' in window) {
      return startNativeScanner(videoElement, onResult, onError)
    }

    // Fallback to ZXing
    return startZXingScanner(videoElement, onResult, onError)

  } catch (error) {
    scannerActive = false
    const message = error instanceof Error ? error.message : 'Camera access failed'
    if (onError) onError(message)
    throw error
  }
}

// Native BarcodeDetector API (faster, more reliable on Android)
async function startNativeScanner(
  videoElement: HTMLVideoElement,
  onResult: (data: string) => void,
  onError?: (error: string) => void
): Promise<() => void> {
  // @ts-expect-error - BarcodeDetector is not in TypeScript types yet
  const detector = new BarcodeDetector({ formats: ['qr_code'] })

  const scan = async () => {
    if (!scannerActive) return

    try {
      const barcodes = await detector.detect(videoElement)
      if (barcodes.length > 0) {
        onResult(barcodes[0].rawValue)
      }
    } catch (err) {
      // Ignore detection errors, keep scanning
      if (onError && err instanceof Error && !err.message.includes('detect')) {
        onError(err.message)
      }
    }

    if (scannerActive) {
      requestAnimationFrame(scan)
    }
  }

  // Start scanning loop
  requestAnimationFrame(scan)

  return () => {
    scannerActive = false
    stopScanner()
  }
}

// ZXing fallback
async function startZXingScanner(
  videoElement: HTMLVideoElement,
  onResult: (data: string) => void,
  onError?: (error: string) => void
): Promise<() => void> {
  if (!zxingReader) {
    zxingReader = new BrowserQRCodeReader()
  }

  const scan = async () => {
    if (!scannerActive || !zxingReader) return

    try {
      const result = await zxingReader.decodeFromVideoElement(videoElement)
      if (result) {
        onResult(result.getText())
      }
    } catch (err) {
      // Ignore "not found" errors
      const message = err instanceof Error ? err.message : String(err)
      if (!message.includes('NotFoundException') &&
          !message.includes('No barcode') &&
          !message.includes('No MultiFormat')) {
        if (onError) onError(message)
      }
    }

    if (scannerActive) {
      setTimeout(scan, 150) // Scan every 150ms
    }
  }

  // Start scanning
  scan()

  return () => {
    scannerActive = false
    stopScanner()
  }
}

export function stopScanner(): void {
  scannerActive = false

  if (scannerStream) {
    scannerStream.getTracks().forEach(track => track.stop())
    scannerStream = null
  }

  if (zxingReader) {
    zxingReader.reset()
  }
}

// ============================================
// MESSAGE TYPES FOR QR
// ============================================

export interface QRMessage {
  v: number           // Version
  t: 'msg' | 'alert'  // Type: regular message or verified alert
  c: string           // Content (compressed)
  ts: number          // Timestamp
  h: number           // Hop count
  id: string          // Message ID (short)
  sig?: string        // Signature (for alerts)
  pk?: string         // Public key fingerprint (for alerts)
}

// Pack message for QR (minimize size)
export function packMessage(
  content: string,
  type: 'msg' | 'alert',
  hopCount: number,
  messageId: string,
  signature?: string,
  publicKeyFingerprint?: string
): string {
  const msg: QRMessage = {
    v: 1,
    t: type,
    c: compress(content),
    ts: Date.now(),
    h: hopCount,
    id: messageId.slice(0, 6)
  }

  if (signature) msg.sig = signature
  if (publicKeyFingerprint) msg.pk = publicKeyFingerprint

  return JSON.stringify(msg)
}

// Unpack message from QR
export function unpackMessage(data: string): {
  content: string
  type: 'msg' | 'alert'
  timestamp: number
  hopCount: number
  messageId: string
  signature?: string
  publicKeyFingerprint?: string
} | null {
  try {
    const msg = JSON.parse(data) as QRMessage

    if (msg.v !== 1 || !msg.c || !msg.t) {
      return null
    }

    const content = decompress(msg.c)
    if (!content) return null

    return {
      content,
      type: msg.t,
      timestamp: msg.ts,
      hopCount: msg.h,
      messageId: msg.id,
      signature: msg.sig,
      publicKeyFingerprint: msg.pk
    }
  } catch {
    return null
  }
}
