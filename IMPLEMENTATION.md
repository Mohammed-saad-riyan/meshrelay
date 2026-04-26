# MeshRelay Implementation Documentation

**Version:** 1.0.0
**Last Updated:** April 2026
**Status:** Hackathon MVP

---

## Overview

MeshRelay is an offline-first Progressive Web App (PWA) for peer-to-peer mesh communication during network blackouts. It enables civilians to share critical information without relying on cellular networks or internet connectivity.

### Core Technologies

| Category | Technology |
|----------|------------|
| Framework | React 19 + TypeScript 6 |
| Build Tool | Vite 8 |
| Styling | Tailwind CSS 4 |
| State Management | Zustand |
| Storage | IndexedDB (via `idb`) |
| Encryption | Web Crypto API (AES-256-GCM) |
| Compression | LZ-String |
| QR Codes | `qrcode` + `@zxing/library` |
| Bluetooth | Web Bluetooth API (GATT) |
| WebRTC | RTCPeerConnection + DataChannel |
| Voice Recording | MediaRecorder API (Opus) |
| PWA | Service Worker + Web Manifest |

---

## Implementation Status

### ✅ Completed Features

#### 1. Core Infrastructure

- **Project Setup** (`vite.config.ts`, `tsconfig.json`)
  - Vite + React + TypeScript configuration
  - Path aliases (`@/` → `src/`)
  - Tailwind CSS with dark mode theme

- **Type System** (`src/types/index.ts`)
  - `MeshMessage`: Core message structure with TTL, hops, encryption
  - `MessageEnvelope`: Wire format for transmission
  - `MessageFragment`: For large message chunking
  - `Peer`, `ConnectionStatus`: Peer management types
  - Web Bluetooth type declarations (`src/types/web-bluetooth.d.ts`)

#### 2. Cryptography & Security (`src/services/crypto.ts`)

- **AES-256-GCM Encryption**
  - `generateSessionKey()`: Creates ephemeral session keys
  - `encrypt(data, key)`: Encrypts with random IV
  - `decrypt(encrypted, iv, key)`: Decrypts data

- **Hashing & Deduplication**
  - `hashMessage(content)`: SHA-256 for message deduplication
  - `generateEphemeralId()`: Random session identity (no persistence)
  - `crc32(data)`: Fragment integrity checking

#### 3. Storage Layer (`src/services/storage.ts`)

- **IndexedDB Stores**
  - `messages`: Encrypted message storage
  - `seenHashes`: Bloom filter alternative for deduplication
  - `fragments`: Partial message reassembly
  - `relayQueue`: Messages pending relay

- **Key Functions**
  - `saveMessage()`, `getMessages()`, `deleteMessage()`
  - `isHashSeen()`, `markHashSeen()`
  - `saveFragment()`, `getFragments()`, `clearFragments()`
  - `wipeAllData()`: Emergency data destruction

#### 4. Message Processing (`src/services/messageProcessor.ts`)

- **Compression**
  - LZ-String compression for all payloads
  - ~40-60% size reduction typical

- **Fragmentation**
  - Messages > 1800 bytes are chunked
  - CRC32 integrity per fragment
  - Automatic reassembly on receive

- **Processing Pipeline**
  - `packageMessage()`: Compress → Encrypt → Create envelope
  - `unpackageMessage()`: Decrypt → Decompress → Validate
  - `processIncoming()`: Dedup check → TTL check → Save → Relay decision

#### 5. QR Code Transport (`src/services/qrTransport.ts`)

- **Generation**
  - Three sizes: Small (180px), Medium (240px), Large (320px)
  - Error correction levels: M (default), L (large payloads)
  - Automatic fragmentation for large messages

- **Scanning**
  - Camera-based scanning via `@zxing/library`
  - Real-time QR detection
  - Fragment reassembly for multi-QR messages

- **Drop Station Mode**
  - Auto-cycles through multiple messages
  - 3-second intervals
  - Designed for public posting spots

#### 6. Bluetooth GATT Transport (`src/services/bleTransport.ts`)

- **Protocol Design** (Inspired by BitChat)
  - Custom BLE Service UUID: `12345678-1234-5678-1234-56789abcdef0`
  - MESSAGE_WRITE characteristic for sending
  - MESSAGE_NOTIFY characteristic for receiving
  - HANDSHAKE characteristic for connection setup

- **Packet Types**
  ```
  HANDSHAKE     (0x01) - Initial connection
  HANDSHAKE_ACK (0x02) - Connection confirmed
  MESSAGE       (0x03) - Complete message
  MESSAGE_ACK   (0x04) - Message received
  FRAGMENT      (0x05) - Partial message
  FRAGMENT_ACK  (0x06) - Fragment received
  PING          (0x07) - Connection check
  PONG          (0x08) - Connection alive
  ```

- **Binary Packet Structure**
  ```
  [0]     : Packet type (1 byte)
  [1-2]   : Sequence ID (2 bytes, big-endian)
  [3]     : Fragment index (if fragmented)
  [4]     : Fragment total (if fragmented)
  [5+]    : Payload
  ```

- **Features**
  - MTU-aware fragmentation (500 byte chunks)
  - Auto-relay to all connected peers
  - Connection state management
  - Ping/pong heartbeat
  - Event-driven architecture (onMessage, onConnection, onError)

#### 7. State Management

- **App Store** (`src/stores/appStore.ts`)
  - Session ID (ephemeral)
  - Active screen navigation
  - Relay settings (enabled, maxHops)
  - Message expiry configuration

- **Message Store** (`src/stores/messageStore.ts`)
  - Message CRUD operations
  - Auto-loading from IndexedDB
  - Expiry cleanup

- **Connection Store** (`src/stores/connectionStore.ts`)
  - BLE device management
  - Local network peers
  - Connection statistics
  - QR mode state
  - Integration with `bleTransport`

#### 8. UI Components

- **Base Components** (`src/components/ui/`)
  - `Button`: Primary, secondary, outline, destructive, ghost variants
  - `Card`: Container with header, content, title
  - `Badge`: Status indicators with color variants
  - `Input`, `Textarea`: Form elements

- **Layout** (`src/components/layout/`)
  - `Header`: App title with session indicator
  - `Navigation`: Bottom tab bar (Feed, Alerts, QR, Voice, Connections, Settings)

- **Screens** (`src/components/screens/`)
  - `FeedScreen`: Message composition and timeline
  - `AlertsScreen`: Critical alerts and route info filter
  - `QRScreen`: Generate/scan QR codes, drop station mode
  - `ConnectionsScreen`: BLE scanning, room creation, peer list
  - `SettingsScreen`: Relay config, identity, emergency wipe
  - `VoiceScreen`: Placeholder for voice memos

#### 9. Responsive Design

All screens implement:
- Mobile-first layouts (`flex-col` → `sm:flex-row`)
- Responsive typography (`text-xs sm:text-sm`)
- Dynamic spacing (`p-2 sm:p-4`, `gap-2 sm:gap-4`)
- Max-width containers (`max-w-2xl mx-auto`)
- Text overflow handling (`truncate`, `break-words`)

#### 10. WebRTC Local Network (`src/services/webrtcTransport.ts`)

- **QR-Based Signaling (No Internet Required)**
  - `createOffer()`: Generate SDP offer + ICE candidates → compress to QR
  - `processOffer()`: Scan offer QR → generate answer QR
  - `processAnswer()`: Scan answer QR → complete connection
  - LZ-String compression for QR-sized signaling data

- **DataChannel Communication**
  - Ordered, reliable message delivery
  - Auto-relay to all connected peers
  - Connection state monitoring
  - Automatic cleanup on disconnect

- **Connection Flow**
  1. Device A: "Start Connection" → shows offer QR
  2. Device B: "Join Connection" → scans offer → shows answer QR
  3. Device A: Scans answer → DataChannel connected

#### 11. Voice Notes (`src/services/voiceRecorder.ts`)

- **MediaRecorder API Integration**
  - Opus codec compression (~1.5KB/second)
  - 16kHz sample rate, mono channel
  - Up to 60 second recordings
  - Echo cancellation + noise suppression

- **Voice Note Features**
  - Record, stop, cancel controls
  - Real-time duration display
  - Playback with play/pause
  - Share to mesh network
  - Share via QR code (short notes)
  - Received voice notes playback

#### 12. PWA Features

- **Service Worker** (`public/sw.js`)
  - Offline-first caching strategy
  - Static asset caching
  - Network-first for navigation
  - Cache-first for assets with background update
  - Auto-update detection

- **Web App Manifest** (`public/manifest.json`)
  - Installable on Android/Desktop
  - Custom app icon (mesh network design)
  - Standalone display mode
  - App shortcuts (Scan QR, Connect)

---

### ❌ Not Yet Implemented

#### 1. Advanced PWA

- Background sync
- Push notifications (local)

#### 2. Advanced Bluetooth

- BLE advertising (peripheral mode)
- Background BLE scanning
- Multiple simultaneous connections
- Connection quality monitoring
- Automatic reconnection

#### 3. Wi-Fi Direct

- Web NFC for device pairing
- Wi-Fi Direct API (if available)
- Local HTTP server fallback

#### 4. Security Enhancements

- Noise Protocol XX (like BitChat)
- Forward secrecy
- Message signing
- Spam prevention (proof of work)

#### 5. UI Polish

- Message reactions
- Read receipts
- Typing indicators
- Dark/light theme toggle
- Accessibility (ARIA, keyboard nav)
- Animations/transitions

#### 6. Testing

- Unit tests (Vitest)
- E2E tests (Playwright)
- BLE mocking

---

## File Structure

```
app/
├── public/
│   ├── favicon.svg
│   ├── manifest.json          # PWA manifest
│   ├── sw.js                  # Service worker
│   └── icons/
│       └── icon.svg           # App icon
├── src/
│   ├── components/
│   │   ├── layout/
│   │   │   ├── Header.tsx
│   │   │   └── Navigation.tsx
│   │   ├── screens/
│   │   │   ├── FeedScreen.tsx
│   │   │   ├── AlertsScreen.tsx
│   │   │   ├── QRScreen.tsx
│   │   │   ├── VoiceScreen.tsx      # Full voice recording UI
│   │   │   ├── ConnectionsScreen.tsx # BLE + WebRTC UI
│   │   │   └── SettingsScreen.tsx
│   │   └── ui/
│   │       ├── index.ts
│   │       ├── Button.tsx
│   │       ├── Card.tsx
│   │       ├── Badge.tsx
│   │       └── Input.tsx
│   ├── lib/
│   │   └── utils.ts
│   ├── services/
│   │   ├── crypto.ts
│   │   ├── storage.ts
│   │   ├── messageProcessor.ts
│   │   ├── qrTransport.ts
│   │   ├── bleTransport.ts          # GATT protocol
│   │   ├── webrtcTransport.ts       # QR-based WebRTC
│   │   └── voiceRecorder.ts         # MediaRecorder service
│   ├── stores/
│   │   ├── appStore.ts
│   │   ├── messageStore.ts
│   │   └── connectionStore.ts
│   ├── types/
│   │   ├── index.ts
│   │   └── web-bluetooth.d.ts
│   ├── App.tsx
│   ├── main.tsx
│   └── index.css
├── index.html
├── package.json
├── vite.config.ts
├── tsconfig.json
├── tsconfig.app.json
├── tailwind.config.js
├── postcss.config.js
├── IMPLEMENTATION.md
└── HONEST_ASSESSMENT.md
```

---

## Demo Scenarios

### Scenario 1: QR Code Transfer (3+ Devices)

1. **Device A**: Create a message (news/alert/route)
2. **Device A**: Go to QR → Share Latest
3. **Device B**: Go to QR → Scan QR Code
4. **Device B**: Message appears in Feed
5. **Device B**: Go to QR → Share Latest (relay)
6. **Device C**: Scan from Device B
7. **Result**: Message propagated A → B → C

### Scenario 2: Drop Station

1. **Device A**: Create multiple messages
2. **Device A**: Go to QR → Drop Station Mode
3. **Device A**: Leave phone displaying QR codes
4. **Other Devices**: Scan codes as they cycle
5. **Result**: Public information kiosk

### Scenario 3: Bluetooth Mesh

1. **Device A**: Go to Connections → Scan for Devices
2. **Device A**: Select peer from browser picker
3. **Device B**: Accept pairing (if required)
4. **Connection established**: Green "Connected" badge
5. **Device A**: Create message in Feed
6. **Device A**: Press "Broadcast" button
7. **Device B**: Receives message automatically
8. **Device B**: Auto-relays to its peers (if enabled)

### Scenario 4: WebRTC Local Network (via QR)

1. **Device A**: Go to Connections → "Start Connection"
2. **Device A**: Shows QR code with connection offer
3. **Device B**: Go to Connections → "Join Connection"
4. **Device B**: Scans Device A's QR code
5. **Device B**: Shows QR code with connection answer
6. **Device A**: Taps "Scan Their Response" and scans
7. **Result**: DataChannel connected, can broadcast messages

### Scenario 5: Voice Notes

1. **Device A**: Go to Voice → "Start Recording"
2. **Device A**: Record up to 60 seconds
3. **Device A**: Tap "Stop" to finish
4. **Device A**: Either:
   - "Share via QR" for short notes (<5 seconds)
   - "Add to mesh" to broadcast via connections
5. **Device B**: Receives voice note in Voice tab
6. **Device B**: Tap play to listen

---

## Configuration Options

### App Settings (Settings Screen)

| Setting | Default | Range | Description |
|---------|---------|-------|-------------|
| Auto-Relay | Enabled | On/Off | Forward received messages |
| Max Hops | 7 | 1-10 | Relay limit before expiry |
| Message Expiry | 24h | 1-168h | Auto-delete time |

### Build Configuration

```typescript
// vite.config.ts
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { '@': path.resolve(__dirname, './src') }
  }
})
```

---

## Known Limitations

1. **Web Bluetooth**: Only works in Chrome/Edge on Android, macOS, Windows, ChromeOS. Not supported in iOS Safari or Firefox.

2. **QR Capacity**: Each QR code holds ~2KB max. Large messages require scanning multiple codes in sequence.

3. **No Background**: App must be in foreground for BLE/QR operations. Background sync requires PWA implementation.

4. **Single Tab**: IndexedDB is shared across tabs but Zustand state is per-tab.

5. **No Persistence Identity**: By design, session IDs reset on reload. This is a privacy feature, not a bug.

---

## Next Steps (Priority Order)

1. **PWA Manifest & Service Worker** - Enable offline installation
2. **WebRTC Signaling** - Local network peer discovery
3. **Voice Memos** - Record and transmit audio
4. **BLE Advertising** - Let devices be discoverable
5. **UI Polish** - Animations, themes, accessibility

---

## References

- [BitChat iOS](https://github.com/nicklemann/bitchat) - Protocol inspiration
- [Web Bluetooth API](https://developer.mozilla.org/en-US/docs/Web/API/Web_Bluetooth_API)
- [Web Crypto API](https://developer.mozilla.org/en-US/docs/Web/API/Web_Crypto_API)
- [IndexedDB](https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API)
- [QRCode.js](https://github.com/soldair/node-qrcode)
- [ZXing](https://github.com/zxing-js/library)
