// Crypto service using Web Crypto API
// AES-256-GCM for encryption, SHA-256 for hashing
// ECDH P-256 for DM key exchange, ECDSA P-256 for signing

const ALGORITHM = 'AES-GCM'
const KEY_LENGTH = 256
const IV_LENGTH = 12 // 96 bits for GCM

// ============================================
// SESSION KEY (for local storage encryption)
// ============================================

export async function generateSessionKey(): Promise<CryptoKey> {
  return await crypto.subtle.generateKey(
    { name: ALGORITHM, length: KEY_LENGTH },
    true,
    ['encrypt', 'decrypt']
  )
}

export async function exportKey(key: CryptoKey): Promise<string> {
  const exported = await crypto.subtle.exportKey('raw', key)
  return btoa(String.fromCharCode(...new Uint8Array(exported)))
}

export async function importKey(keyString: string): Promise<CryptoKey> {
  const keyData = Uint8Array.from(atob(keyString), c => c.charCodeAt(0))
  return await crypto.subtle.importKey(
    'raw',
    keyData,
    { name: ALGORITHM, length: KEY_LENGTH },
    true,
    ['encrypt', 'decrypt']
  )
}

// ============================================
// SYMMETRIC ENCRYPTION (AES-GCM)
// ============================================

export async function encrypt(data: string, key: CryptoKey): Promise<{ ciphertext: string; iv: string }> {
  const encoder = new TextEncoder()
  const iv = crypto.getRandomValues(new Uint8Array(IV_LENGTH))

  const encrypted = await crypto.subtle.encrypt(
    { name: ALGORITHM, iv },
    key,
    encoder.encode(data)
  )

  return {
    ciphertext: btoa(String.fromCharCode(...new Uint8Array(encrypted))),
    iv: btoa(String.fromCharCode(...iv))
  }
}

export async function decrypt(ciphertext: string, iv: string, key: CryptoKey): Promise<string> {
  const decoder = new TextDecoder()
  const encryptedData = Uint8Array.from(atob(ciphertext), c => c.charCodeAt(0))
  const ivData = Uint8Array.from(atob(iv), c => c.charCodeAt(0))

  const decrypted = await crypto.subtle.decrypt(
    { name: ALGORITHM, iv: ivData },
    key,
    encryptedData
  )

  return decoder.decode(decrypted)
}

// ============================================
// HASHING & IDs
// ============================================

export async function hash(data: string): Promise<string> {
  const encoder = new TextEncoder()
  const hashBuffer = await crypto.subtle.digest('SHA-256', encoder.encode(data))
  const hashArray = Array.from(new Uint8Array(hashBuffer))
  return hashArray.map(b => b.toString(16).padStart(2, '0')).join('')
}

export function generateEphemeralId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8))
  return Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('')
}

// Alias for generateEphemeralId
export function generateId(): string {
  return generateEphemeralId()
}

export function crc32(str: string): string {
  let crc = 0xFFFFFFFF
  for (let i = 0; i < str.length; i++) {
    crc ^= str.charCodeAt(i)
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xEDB88320 : 0)
    }
  }
  return ((crc ^ 0xFFFFFFFF) >>> 0).toString(16).padStart(8, '0')
}

// ============================================
// ECDSA P-256 SIGNING (for verified alerts)
// ============================================

export interface SigningKeyPair {
  publicKey: string  // Base64 encoded SPKI
  privateKey: string // Base64 encoded PKCS8
}

export async function generateSigningKeyPair(): Promise<SigningKeyPair> {
  const keyPair = await crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    true,
    ['sign', 'verify']
  )

  const publicKey = await crypto.subtle.exportKey('spki', keyPair.publicKey)
  const privateKey = await crypto.subtle.exportKey('pkcs8', keyPair.privateKey)

  return {
    publicKey: btoa(String.fromCharCode(...new Uint8Array(publicKey))),
    privateKey: btoa(String.fromCharCode(...new Uint8Array(privateKey)))
  }
}

export async function signData(data: string, privateKeyStr: string): Promise<string> {
  const privateKeyData = Uint8Array.from(atob(privateKeyStr), c => c.charCodeAt(0))

  const privateKey = await crypto.subtle.importKey(
    'pkcs8',
    privateKeyData,
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign']
  )

  const encoded = new TextEncoder().encode(data)
  const signature = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    privateKey,
    encoded
  )

  return btoa(String.fromCharCode(...new Uint8Array(signature)))
}

export async function verifySignature(
  data: string,
  signature: string,
  publicKeyStr: string
): Promise<boolean> {
  try {
    const publicKeyData = Uint8Array.from(atob(publicKeyStr), c => c.charCodeAt(0))
    const signatureData = Uint8Array.from(atob(signature), c => c.charCodeAt(0))

    const publicKey = await crypto.subtle.importKey(
      'spki',
      publicKeyData,
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify']
    )

    const encoded = new TextEncoder().encode(data)
    return await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      publicKey,
      signatureData,
      encoded
    )
  } catch {
    return false
  }
}

export async function getKeyFingerprint(publicKey: string): Promise<string> {
  const fullHash = await hash(publicKey)
  return fullHash.slice(0, 12).toUpperCase()
}

// ============================================
// ECDH P-256 KEY EXCHANGE (for DM encryption)
// ============================================

export interface EncryptionKeyPair {
  publicKey: string  // Base64 encoded raw public key
  privateKey: CryptoKey // Non-exportable for security
}

// Storage key for encryption keys
const ENCRYPTION_KEYS_KEY = 'meshrelay-encryption-keys'

// Generate or load encryption key pair for DMs
export async function getOrCreateEncryptionKeyPair(): Promise<EncryptionKeyPair> {
  // Check if we have stored keys
  const stored = localStorage.getItem(ENCRYPTION_KEYS_KEY)
  if (stored) {
    try {
      const { publicKey, privateKeyJwk } = JSON.parse(stored)
      const privateKey = await crypto.subtle.importKey(
        'jwk',
        privateKeyJwk,
        { name: 'ECDH', namedCurve: 'P-256' },
        false,
        ['deriveBits']
      )
      return { publicKey, privateKey }
    } catch {
      // Corrupted keys, regenerate
    }
  }

  // Generate new key pair
  const keyPair = await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true, // exportable for storage
    ['deriveBits']
  )

  // Export public key as raw bytes (compact)
  const publicKeyBuffer = await crypto.subtle.exportKey('raw', keyPair.publicKey)
  const publicKey = btoa(String.fromCharCode(...new Uint8Array(publicKeyBuffer)))

  // Export private key as JWK for storage
  const privateKeyJwk = await crypto.subtle.exportKey('jwk', keyPair.privateKey)

  // Store for persistence
  localStorage.setItem(ENCRYPTION_KEYS_KEY, JSON.stringify({
    publicKey,
    privateKeyJwk
  }))

  // Re-import private key as non-exportable
  const privateKey = await crypto.subtle.importKey(
    'jwk',
    privateKeyJwk,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    ['deriveBits']
  )

  return { publicKey, privateKey }
}

// Derive shared secret from our private key and their public key
async function deriveSharedKey(
  privateKey: CryptoKey,
  theirPublicKeyStr: string
): Promise<CryptoKey> {
  // Import their public key
  const theirPublicKeyData = Uint8Array.from(atob(theirPublicKeyStr), c => c.charCodeAt(0))
  const theirPublicKey = await crypto.subtle.importKey(
    'raw',
    theirPublicKeyData,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    []
  )

  // Derive shared bits
  const sharedBits = await crypto.subtle.deriveBits(
    { name: 'ECDH', public: theirPublicKey },
    privateKey,
    256
  )

  // Import as AES key
  return await crypto.subtle.importKey(
    'raw',
    sharedBits,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  )
}

// Encrypt a DM for a specific recipient
export async function encryptDM(
  message: string,
  recipientPublicKey: string
): Promise<{ ciphertext: string; iv: string }> {
  const { privateKey } = await getOrCreateEncryptionKeyPair()
  const sharedKey = await deriveSharedKey(privateKey, recipientPublicKey)
  return await encrypt(message, sharedKey)
}

// Decrypt a DM from a specific sender
export async function decryptDM(
  ciphertext: string,
  iv: string,
  senderPublicKey: string
): Promise<string> {
  const { privateKey } = await getOrCreateEncryptionKeyPair()
  const sharedKey = await deriveSharedKey(privateKey, senderPublicKey)
  return await decrypt(ciphertext, iv, sharedKey)
}

// ============================================
// ALERT SOUND & NOTIFICATION
// ============================================

// Request notification permission
export async function requestNotificationPermission(): Promise<boolean> {
  if (!('Notification' in window)) {
    return false
  }

  if (Notification.permission === 'granted') {
    return true
  }

  if (Notification.permission !== 'denied') {
    const permission = await Notification.requestPermission()
    return permission === 'granted'
  }

  return false
}

// Show alert notification with sound
export async function showAlertNotification(title: string, body: string): Promise<void> {
  // Play alert sound
  playAlertSound()

  // Vibrate if supported
  if ('vibrate' in navigator) {
    navigator.vibrate([200, 100, 200, 100, 200])
  }

  // Show notification if permitted
  if (Notification.permission === 'granted') {
    const notification = new Notification(title, {
      body,
      icon: '/favicon.svg',
      badge: '/favicon.svg',
      tag: 'mesh-alert',
      requireInteraction: true
    } as NotificationOptions)

    notification.onclick = () => {
      window.focus()
      notification.close()
    }
  }
}

// Play emergency alert sound
export function playAlertSound(): void {
  // Create audio context for alert sound
  try {
    const audioContext = new (window.AudioContext || (window as any).webkitAudioContext)()

    // Create oscillator for alert tone
    const oscillator = audioContext.createOscillator()
    const gainNode = audioContext.createGain()

    oscillator.connect(gainNode)
    gainNode.connect(audioContext.destination)

    oscillator.frequency.value = 880 // A5 note
    oscillator.type = 'square'

    gainNode.gain.value = 0.3

    // Play beep pattern
    const now = audioContext.currentTime
    oscillator.start(now)

    // Beep pattern: on-off-on-off-on
    gainNode.gain.setValueAtTime(0.3, now)
    gainNode.gain.setValueAtTime(0, now + 0.15)
    gainNode.gain.setValueAtTime(0.3, now + 0.25)
    gainNode.gain.setValueAtTime(0, now + 0.4)
    gainNode.gain.setValueAtTime(0.3, now + 0.5)
    gainNode.gain.setValueAtTime(0, now + 0.65)

    oscillator.stop(now + 0.7)
  } catch (e) {
    console.error('Failed to play alert sound:', e)
  }
}
