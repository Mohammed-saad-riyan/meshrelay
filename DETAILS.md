# MeshRelay - Technical Details & Specifications

> Comprehensive technical documentation for the MeshRelay mesh networking application

---

## Table of Contents

1. [Executive Summary](#1-executive-summary)
2. [System Architecture](#2-system-architecture)
3. [Complete Feature Inventory](#3-complete-feature-inventory)
4. [Technology Stack](#4-technology-stack)
5. [Data Models & Schemas](#5-data-models--schemas)
6. [Service Layer Architecture](#6-service-layer-architecture)
7. [State Management](#7-state-management)
8. [Cryptographic Implementation](#8-cryptographic-implementation)
9. [Transport Protocols](#9-transport-protocols)
10. [Storage Architecture](#10-storage-architecture)
11. [Component Reference](#11-component-reference)
12. [API & Protocol Reference](#12-api--protocol-reference)
13. [Performance Characteristics](#13-performance-characteristics)
14. [Security Analysis](#14-security-analysis)
15. [Known Limitations](#15-known-limitations)
16. [File Reference](#16-file-reference)
17. [Dependency Inventory](#17-dependency-inventory)
18. [Build & Deployment](#18-build--deployment)
19. [Glossary](#19-glossary)

---

## 1. Executive Summary

### Project Overview

| Attribute | Value |
|-----------|-------|
| **Project Name** | MeshRelay |
| **Version** | 0.0.0 (Development) |
| **Type** | Cross-platform Mesh Networking Application |
| **Primary Framework** | React 19.2.5 + TypeScript 6.0 |
| **Build Tool** | Vite 8.0.10 |
| **Native Runtime** | Capacitor 8.3.1 |
| **Package ID** | com.meshrelay.app |

### Key Statistics

| Metric | Value |
|--------|-------|
| **Total Source Files** | 43 TypeScript/TSX files |
| **Lines of Code** | ~9,726 LOC |
| **Production Dependencies** | 17 packages |
| **Dev Dependencies** | 14 packages |
| **Screen Components** | 8 screens |
| **Service Modules** | 12 services |
| **State Stores** | 3 Zustand stores |

### Design Goals

1. **Decentralized** - No central servers or infrastructure dependency
2. **Privacy-First** - Ephemeral identities, E2E encryption, no tracking
3. **Resilient** - Functions in disconnected/hostile network environments
4. **Cross-Platform** - Web + Android (iOS planned)
5. **Low-Bandwidth** - Optimized for BLE constraints (~512 bytes MTU)

---

## 2. System Architecture

### High-Level Architecture

```
┌─────────────────────────────────────────────────────────────────────────┐
│                           PRESENTATION LAYER                             │
│  ┌─────────┐ ┌─────────┐ ┌─────────┐ ┌─────────┐ ┌─────────┐ ┌─────────┐│
│  │  Feed   │ │   DM    │ │   QR    │ │  Voice  │ │Settings │ │ Connect ││
│  │ Screen  │ │ Screen  │ │ Screen  │ │ Screen  │ │ Screen  │ │ Screen  ││
│  └────┬────┘ └────┬────┘ └────┬────┘ └────┬────┘ └────┬────┘ └────┬────┘│
└───────┼──────────┼──────────┼──────────┼──────────┼──────────┼──────────┘
        │          │          │          │          │          │
        └──────────┴──────────┴────┬─────┴──────────┴──────────┘
                                   │
┌──────────────────────────────────┼──────────────────────────────────────┐
│                         STATE MANAGEMENT LAYER                           │
│  ┌────────────────┐  ┌────────────────┐  ┌────────────────────────────┐ │
│  │    appStore    │  │  messageStore  │  │    connectionStore         │ │
│  │ (session, nav) │  │ (messages,     │  │ (peers, BLE, WebRTC)       │ │
│  │                │  │  peers, keys)  │  │                            │ │
│  └────────────────┘  └────────────────┘  └────────────────────────────┘ │
└──────────────────────────────────┬──────────────────────────────────────┘
                                   │
┌──────────────────────────────────┼──────────────────────────────────────┐
│                           SERVICE LAYER                                  │
│  ┌──────────┐ ┌──────────┐ ┌──────────┐ ┌──────────┐ ┌──────────┐       │
│  │  Crypto  │ │ Storage  │ │ Message  │ │  Voice   │ │  Content │       │
│  │ Service  │ │ Service  │ │Processor │ │ Recorder │ │  Filter  │       │
│  └────┬─────┘ └────┬─────┘ └────┬─────┘ └────┬─────┘ └────┬─────┘       │
│       │            │            │            │            │              │
│  ┌────┴────────────┴────────────┴────────────┴────────────┴────┐        │
│  │                      Mesh Controller                         │        │
│  │         (orchestrates all transport and routing)             │        │
│  └──────────────────────────────────────────────────────────────┘        │
└──────────────────────────────────┬──────────────────────────────────────┘
                                   │
┌──────────────────────────────────┼──────────────────────────────────────┐
│                         TRANSPORT LAYER                                  │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐ │
│  │     BLE      │  │   Nearby     │  │   WebRTC     │  │     QR       │ │
│  │  Transport   │  │ Connections  │  │  Transport   │  │  Transport   │ │
│  │ (Web BT API) │  │  (Android)   │  │ (Local P2P)  │  │ (Scan/Gen)   │ │
│  └──────┬───────┘  └──────┬───────┘  └──────┬───────┘  └──────┬───────┘ │
└─────────┼─────────────────┼─────────────────┼─────────────────┼─────────┘
          │                 │                 │                 │
          └─────────────────┴────────┬────────┴─────────────────┘
                                     │
                              ┌──────┴──────┐
                              │   PEER      │
                              │  DEVICES    │
                              └─────────────┘
```

### Layer Responsibilities

| Layer | Responsibility |
|-------|----------------|
| **Presentation** | UI components, user interaction, screen routing |
| **State Management** | Centralized state, persistence, derived data |
| **Service** | Business logic, encryption, compression, routing |
| **Transport** | Physical connectivity (BLE, Nearby, WebRTC, QR) |

---

## 3. Complete Feature Inventory

### 3.1 Core Communication Features

#### Feed (News & Alerts)

| Feature | Implementation | File |
|---------|----------------|------|
| Publish news updates | `messageStore.createMessage('news')` | `messageStore.ts:89` |
| Publish emergency alerts | `messageStore.createMessage('alert')` | `messageStore.ts:89` |
| Auto-relay messages | `messageProcessor.processIncoming()` | `messageProcessor.ts:45` |
| Message expiry | TTL + `expiresAt` timestamp | `types/index.ts:15` |
| Deduplication | SHA-256 hash checking | `deduplicator.ts:1` |
| Content filtering | Blocked word list | `contentFilter.ts:1` |

#### Direct Messaging (DM)

| Feature | Implementation | File |
|---------|----------------|------|
| E2E encrypted DMs | ECDH + AES-256-GCM | `crypto.ts:78` |
| Peer discovery | `announce` message type | `messageStore.ts:156` |
| Conversation history | IndexedDB `by-recipient` index | `storage.ts:42` |
| Contact list | `MeshPeer[]` in store | `messageStore.ts:28` |
| Public key exchange | Broadcast via announce | `messageStore.ts:171` |

#### QR Transport

| Feature | Implementation | File |
|---------|----------------|------|
| Create message boards | `QRBoard` type | `QRScreen.tsx:45` |
| Generate QR codes | `qrcode` library | `simpleQR.ts:12` |
| Scan QR codes | `@zxing/library` | `simpleQR.ts:56` |
| Board types | `changeable` / `fixed` | `types/index.ts:89` |
| Message fragmentation | Split >480 bytes | `QRScreen.tsx:234` |

#### Voice Notes

| Feature | Implementation | File |
|---------|----------------|------|
| Audio recording | MediaRecorder API | `voiceRecorder.ts:23` |
| Opus compression | `audio/webm;codecs=opus` | `voiceRecorder.ts:34` |
| 60-second limit | `MAX_DURATION = 60000` | `voiceRecorder.ts:8` |
| Playback | HTML5 Audio element | `VoiceScreen.tsx:156` |
| Base64 encoding | `audioData` field | `types/index.ts:23` |

### 3.2 Mesh Networking Features

#### Peer Discovery

| Feature | Implementation | File |
|---------|----------------|------|
| BLE scanning | `navigator.bluetooth.requestDevice()` | `bleTransport.ts:45` |
| Nearby Connections | `NearbyMultipeer.startAdvertising()` | `nativeMesh.ts:89` |
| Announce interval | 4 seconds | `bleMeshService.ts:34` |
| Peer timeout | 5 minutes (remove stale) | `bleMeshService.ts:267` |

#### Message Routing

| Feature | Implementation | File |
|---------|----------------|------|
| Multi-hop relay | `hopCount` increment | `messageProcessor.ts:67` |
| TTL enforcement | `maxHops` check | `messageProcessor.ts:72` |
| Flood prevention | Hash-based dedup | `deduplicator.ts:34` |
| Selective relay | DMs relayed even if not recipient | `messageProcessor.ts:89` |
| Adaptive jitter | Density-based delay | `bleMeshService.ts:178` |

#### Gossip Protocol

| Feature | Implementation | File |
|---------|----------------|------|
| Message sync | `REQUEST_SYNC` packet | `protocol.ts:12` |
| Hash exchange | Known hash list | `bleMeshService.ts:298` |
| Sync interval | 15 seconds | `bleMeshService.ts:45` |
| Fragment sync | 30 seconds | `fragmentAssembler.ts:23` |

### 3.3 Settings & Configuration

| Setting | Type | Default | Range |
|---------|------|---------|-------|
| Message relaying | `boolean` | `true` | on/off |
| Max hops | `number` | `7` | 1-10 |
| Message expiry | `number` | `24` | 1-168 hours |
| Session ID | `string` | Generated | 16-char hex |

### 3.4 Platform-Specific Features

#### Android (Native)

| Feature | Implementation |
|---------|----------------|
| Background mesh | Capacitor plugin persists |
| Push notifications | `@capacitor/notifications` |
| Nearby Connections | `@squareetlabs/capacitor-nearby-multipeer` |
| Permission handling | `permissions.ts` |

#### Web (Browser)

| Feature | Implementation |
|---------|----------------|
| Web Bluetooth | Chrome/Edge only |
| IndexedDB storage | `idb` library |
| Browser notifications | Notification API |
| Service Worker | Not yet implemented |

---

## 4. Technology Stack

### 4.1 Frontend Technologies

| Technology | Version | Purpose |
|------------|---------|---------|
| React | 19.2.5 | UI framework |
| TypeScript | 6.0.2 | Type safety |
| Vite | 8.0.10 | Build tool |
| Tailwind CSS | 4.2.4 | Styling |
| Zustand | 5.0.12 | State management |
| Lucide React | 1.11.0 | Icons |

### 4.2 Native Bridge

| Technology | Version | Purpose |
|------------|---------|---------|
| Capacitor Core | 8.3.1 | Native bridge |
| Capacitor Android | 8.3.1 | Android platform |
| Capacitor App | 8.1.0 | App lifecycle |
| Capacitor Geolocation | 8.2.0 | Location permissions |
| Capacitor Preferences | 8.0.1 | Native storage |
| Capacitor Splash Screen | 8.0.1 | Splash screen |
| Capacitor Status Bar | 8.0.2 | Status bar control |

### 4.3 Transport Libraries

| Technology | Version | Purpose |
|------------|---------|---------|
| Nearby Multipeer | 1.1.30 | Android mesh networking |
| Bluetooth LE | 8.1.3 | Capacitor BLE plugin |
| Web Bluetooth API | Native | Browser BLE |
| WebRTC API | Native | Local P2P |

### 4.4 Utility Libraries

| Technology | Version | Purpose |
|------------|---------|---------|
| idb | 8.0.3 | IndexedDB wrapper |
| qrcode | 1.5.4 | QR generation |
| @zxing/library | 0.21.3 | QR scanning |
| lz-string | 1.5.0 | Compression |
| uuid | 14.0.0 | ID generation |
| clsx | 2.1.1 | Class names |
| tailwind-merge | 3.5.0 | Tailwind utilities |

### 4.5 Development Dependencies

| Technology | Version | Purpose |
|------------|---------|---------|
| ESLint | 10.2.1 | Linting |
| TypeScript ESLint | 8.58.2 | TS linting |
| Vite React Plugin | 6.0.1 | React HMR |
| @tailwindcss/vite | 4.2.4 | Tailwind integration |

---

## 5. Data Models & Schemas

### 5.1 Core Message Types

```typescript
// Message Types
type MessageType = 'news' | 'alert' | 'dm' | 'voice' | 'announce';

// Main Message Structure
interface MeshMessage {
  id: string;                    // UUID v4
  type: MessageType;             // Message category
  content: string;               // Text or encrypted payload
  timestamp: number;             // Unix ms
  expiresAt: number;             // Unix ms
  hopCount: number;              // Current hop count
  maxHops: number;               // Maximum allowed hops
  senderId: string;              // 16-char hex session ID
  recipientId?: string;          // For DMs only
  audioData?: string;            // Base64 audio (voice notes)
  hash: string;                  // SHA-256 for dedup
  signature?: string;            // ECDSA signature
  encrypted?: boolean;           // DM encryption flag
  senderPublicKey?: string;      // ECDH public key
}
```

### 5.2 Transport Envelope

```typescript
// Wire format for transport
interface MessageEnvelope {
  version: number;               // Protocol version (currently 1)
  payload: string;               // LZ-compressed + AES encrypted
  iv: string;                    // AES initialization vector
  hash: string;                  // SHA-256 integrity hash
  hopCount: number;              // Current hop count
  maxHops: number;               // Maximum hops
  timestamp: number;             // Creation time
  expiresAt: number;             // Expiry time
}
```

### 5.3 Peer Structure

```typescript
interface MeshPeer {
  id: string;                    // Session ID
  publicKey: string;             // ECDH public key (JWK)
  displayName?: string;          // Optional nickname
  lastSeen: number;              // Last activity timestamp
  firstSeen: number;             // Discovery timestamp
  messageCount: number;          // Messages relayed/received
}
```

### 5.4 QR Board Structures

```typescript
type QRBoardType = 'changeable' | 'fixed';

interface QRBoard {
  id: string;                    // 6-char short ID
  type: QRBoardType;             // Board permissions
  title: string;                 // Board title
  messages: QRBoardMessage[];    // Board messages
  createdAt: number;             // Creation timestamp
  createdBy: string;             // Creator session ID
  expiresAt?: number;            // Optional expiry
}

interface QRBoardMessage {
  id: string;                    // Message ID
  content: string;               // Message text
  timestamp: number;             // Post time
  author: string;                // Author session ID
}

interface QRData {
  v: number;                     // Version (1)
  t: 'b' | 'm';                  // Type: board or message
  d: QRBoard | MeshMessage;      // Payload
}
```

### 5.5 Fragment Structure

```typescript
interface MessageFragment {
  parentId: string;              // Original message ID (6 chars)
  index: number;                 // Fragment index
  total: number;                 // Total fragments
  checksum: string;              // CRC32 checksum
  data: string;                  // Fragment payload
}
```

---

## 6. Service Layer Architecture

### 6.1 Service Inventory

| Service | File | Purpose | Pattern |
|---------|------|---------|---------|
| `CryptoService` | `crypto.ts` | Encryption, signing, hashing | Singleton |
| `StorageService` | `storage.ts` | IndexedDB operations | Singleton |
| `MessageProcessor` | `messageProcessor.ts` | Compress, encrypt, relay | Singleton |
| `MeshController` | `meshController.ts` | Transport orchestration | Singleton |
| `BLETransport` | `bleTransport.ts` | Web Bluetooth | Manager |
| `NativeMesh` | `nativeMesh.ts` | Nearby Connections | Wrapper |
| `WebRTCTransport` | `webrtcTransport.ts` | WebRTC P2P | Manager |
| `QRTransport` | `qrTransport.ts` | QR code exchange | Static |
| `SimpleQR` | `simpleQR.ts` | QR generation/scanning | Static |
| `VoiceRecorder` | `voiceRecorder.ts` | Audio recording | Singleton |
| `ContentFilter` | `contentFilter.ts` | Content moderation | Static |
| `Permissions` | `permissions.ts` | Android permissions | Static |

### 6.2 Service Dependencies

```
                    ┌──────────────┐
                    │ MeshController│
                    └──────┬───────┘
                           │
         ┌─────────────────┼─────────────────┐
         │                 │                 │
         ▼                 ▼                 ▼
  ┌──────────────┐ ┌──────────────┐ ┌──────────────┐
  │ BLETransport │ │  NativeMesh  │ │WebRTCTransport│
  └──────────────┘ └──────────────┘ └──────────────┘
         │                 │                 │
         └─────────────────┼─────────────────┘
                           │
                           ▼
                  ┌────────────────┐
                  │MessageProcessor│
                  └───────┬────────┘
                          │
              ┌───────────┼───────────┐
              ▼           ▼           ▼
       ┌──────────┐ ┌──────────┐ ┌──────────┐
       │  Crypto  │ │ Storage  │ │  LZ-     │
       │ Service  │ │ Service  │ │ String   │
       └──────────┘ └──────────┘ └──────────┘
```

### 6.3 Crypto Service Details

**File:** `src/services/crypto.ts`

| Function | Purpose | Algorithm |
|----------|---------|-----------|
| `generateSessionKey()` | Create AES key | AES-256-GCM |
| `encrypt(data, key)` | Encrypt data | AES-256-GCM |
| `decrypt(data, key, iv)` | Decrypt data | AES-256-GCM |
| `generateKeyPair()` | ECDH key pair | P-256 |
| `deriveSharedSecret()` | Key agreement | ECDH |
| `sign(data, privateKey)` | Digital signature | ECDSA P-256 |
| `verify(data, signature, publicKey)` | Verify signature | ECDSA P-256 |
| `hash(data)` | Hash data | SHA-256 |

### 6.4 Storage Service Details

**File:** `src/services/storage.ts`

| Function | Purpose |
|----------|---------|
| `initDB()` | Initialize IndexedDB |
| `saveMessage(message)` | Store message |
| `getMessages(filter)` | Query messages |
| `deleteMessage(id)` | Remove message |
| `markAsSeen(hash)` | Track for dedup |
| `isHashSeen(hash)` | Check dedup |
| `saveFragment(fragment)` | Store fragment |
| `getFragments(parentId)` | Retrieve fragments |
| `savePeer(peer)` | Store peer |
| `getPeers()` | Get all peers |
| `wipeAll()` | Emergency wipe |

---

## 7. State Management

### 7.1 Store Architecture

MeshRelay uses **Zustand** for state management with three dedicated stores:

```
┌──────────────────────────────────────────────────────────────┐
│                       ZUSTAND STORES                          │
├──────────────────┬───────────────────┬───────────────────────┤
│     appStore     │   messageStore    │   connectionStore     │
├──────────────────┼───────────────────┼───────────────────────┤
│ • currentScreen  │ • messages[]      │ • bleDevices[]        │
│ • sessionId      │ • peers[]         │ • localPeers[]        │
│ • isOnboarded    │ • myPublicKey     │ • webrtcState         │
│ • bluetoothOn    │ • myPrivateKey    │ • totalSent           │
│ • relayEnabled   │ • isLoading       │ • totalReceived       │
│ • maxHops        │ • error           │ • totalRelayed        │
│ • expiryHours    │                   │                       │
└──────────────────┴───────────────────┴───────────────────────┘
```

### 7.2 App Store (`appStore.ts`)

```typescript
interface AppState {
  // Navigation
  currentScreen: ScreenType;
  setCurrentScreen: (screen: ScreenType) => void;

  // Session
  sessionId: string;
  generateNewSessionId: () => void;

  // Onboarding
  isOnboarded: boolean;
  bluetoothPermissionAsked: boolean;
  setOnboarded: (value: boolean) => void;

  // Settings
  bluetoothEnabled: boolean;
  relayEnabled: boolean;
  maxHops: number;
  messageExpiryHours: number;

  // Actions
  toggleBluetooth: () => void;
  setRelayEnabled: (enabled: boolean) => void;
  setMaxHops: (hops: number) => void;
  setMessageExpiry: (hours: number) => void;
}
```

**Persistence:** `sessionStorage` (clears on tab close)

**Persisted Fields:**
- `isOnboarded`
- `bluetoothPermissionAsked`
- `relayEnabled`
- `maxHops`
- `messageExpiryHours`

**NOT Persisted:**
- `sessionId` (always regenerated)
- `currentScreen`
- `bluetoothEnabled`

### 7.3 Message Store (`messageStore.ts`)

```typescript
interface MessageState {
  // Data
  messages: MeshMessage[];
  peers: MeshPeer[];
  myPublicKey: string | null;
  myPrivateKey: JsonWebKey | null;

  // Status
  isLoading: boolean;
  error: string | null;

  // Actions
  createMessage: (type: MessageType, content: string, options?) => Promise<MeshMessage>;
  receiveMessage: (envelope: MessageEnvelope) => Promise<void>;
  relayMessage: (message: MeshMessage) => Promise<void>;
  addPeer: (peer: MeshPeer) => void;
  updatePeer: (id: string, updates: Partial<MeshPeer>) => void;
  removePeer: (id: string) => void;
  generateKeyPair: () => Promise<void>;
  clearMessages: () => Promise<void>;
}
```

### 7.4 Connection Store (`connectionStore.ts`)

```typescript
interface ConnectionState {
  // BLE
  bleDevices: BLEDevice[];
  bleScanning: boolean;

  // Local Network
  localPeers: LocalPeer[];
  webrtcState: 'idle' | 'connecting' | 'connected' | 'failed';

  // Statistics
  totalMessagesSent: number;
  totalMessagesReceived: number;
  totalMessagesRelayed: number;

  // Actions
  addBLEDevice: (device: BLEDevice) => void;
  removeBLEDevice: (id: string) => void;
  setBLEScanning: (scanning: boolean) => void;
  incrementSent: () => void;
  incrementReceived: () => void;
  incrementRelayed: () => void;
}
```

---

## 8. Cryptographic Implementation

### 8.1 Algorithm Suite

| Purpose | Algorithm | Parameters |
|---------|-----------|------------|
| Symmetric Encryption | AES-256-GCM | 256-bit key, 96-bit IV |
| Key Exchange | ECDH | P-256 (secp256r1) |
| Digital Signatures | ECDSA | P-256 (secp256r1) |
| Hashing | SHA-256 | 256-bit output |

### 8.2 Key Management

**Session Keys:**
- Generated on app start
- Stored in `sessionStorage`
- Used for transport encryption
- Cleared on tab close

**Identity Keys (ECDH):**
- Generated on first run
- Public key broadcast via `announce`
- Private key stored in Zustand state
- Used for DM encryption

### 8.3 DM Encryption Flow

```
SENDER                                    RECIPIENT
──────                                    ─────────
1. Get recipient's public key
   from announce message

2. Generate shared secret
   secret = ECDH(myPrivate, theirPublic)

3. Generate random IV (12 bytes)

4. Encrypt message
   ciphertext = AES-GCM(message, secret, iv)

5. Package envelope
   { payload: ciphertext, iv, ... }

6. Send via mesh network
                    ───────────────────────►
                                          7. Receive envelope

                                          8. Get sender's public key
                                             from announce message

                                          9. Derive same shared secret
                                             secret = ECDH(myPrivate, senderPublic)

                                          10. Decrypt message
                                              message = AES-GCM-Dec(ciphertext, secret, iv)
```

### 8.4 Message Integrity

**Hash Calculation:**
```typescript
hash = SHA-256(JSON.stringify({
  type: message.type,
  content: message.content,
  senderId: message.senderId,
  timestamp: message.timestamp,
  recipientId: message.recipientId
}))
```

**Deduplication:**
- Hash stored in `seenHashes` IndexedDB store
- LRU cache with 1000 entries in memory
- 5-minute TTL per hash

---

## 9. Transport Protocols

### 9.1 BLE Protocol (Web)

**Service UUIDs:**

| UUID | Name |
|------|------|
| `12345678-1234-5678-1234-56789abcdef0` | Main Service |
| `12345678-1234-5678-1234-56789abcdef1` | Write Characteristic |
| `12345678-1234-5678-1234-56789abcdef2` | Notify Characteristic |
| `12345678-1234-5678-1234-56789abcdef3` | Handshake Characteristic |

**Constraints:**
- MTU: 512 bytes (500 with margin)
- Write limit: 480 bytes per packet
- Fragmentation required for larger messages

### 9.2 BLE Mesh Protocol (Native)

**Service UUIDs:**

| UUID | Name |
|------|------|
| `f47b5e2d-4a9e-4c5a-9b3f-8e1d2c3a4b5e` | Mesh Service |
| `a1b2c3d4-e5f6-4a5b-8c9d-0e1f2a3b4c5e` | Message Characteristic |

**Packet Types:**

| Type | Code | Description |
|------|------|-------------|
| ANNOUNCE | 0x01 | Peer presence |
| LEAVE | 0x02 | Disconnect |
| MESSAGE | 0x03 | Public broadcast |
| FRAGMENT | 0x04 | Fragment segment |
| REQUEST_SYNC | 0x06 | Gossip request |
| DIRECT | 0x07 | Private message |
| ALERT | 0x08 | Emergency alert |

### 9.3 Nearby Connections (Android)

**Configuration:**

| Parameter | Value |
|-----------|-------|
| Service ID | `com.meshrelay.mesh` |
| Strategy | `P2P_CLUSTER` |
| Max Connections | 6 |
| Connection Timeout | 8 seconds |
| Reconnect Cooldown | 30 seconds |

### 9.4 WebRTC (Local Network)

**Configuration:**
- No STUN/TURN servers (local only)
- Signaling via QR code exchange
- Data channel for messaging
- SDP compressed with LZ-string

**Signaling Flow:**
```
DEVICE A                          DEVICE B
────────                          ────────
1. Create offer
2. Set local description
3. Generate QR with offer
                   ─────►
                                  4. Scan QR
                                  5. Set remote description
                                  6. Create answer
                                  7. Set local description
                                  8. Generate QR with answer
                   ◄─────
9. Scan QR
10. Set remote description
11. Connection established!
```

---

## 10. Storage Architecture

### 10.1 IndexedDB Schema

**Database Name:** `meshrelay`
**Version:** 2

```
┌─────────────────────────────────────────────────────────────┐
│                        IndexedDB                             │
├─────────────────────────────────────────────────────────────┤
│  messages                                                    │
│  ├── keyPath: 'id'                                          │
│  ├── index: 'by-timestamp' (timestamp)                      │
│  ├── index: 'by-type' (type)                                │
│  ├── index: 'by-hash' (hash)                                │
│  └── index: 'by-recipient' (recipientId)                    │
├─────────────────────────────────────────────────────────────┤
│  seenHashes                                                  │
│  ├── keyPath: 'hash'                                        │
│  └── purpose: Deduplication tracking                        │
├─────────────────────────────────────────────────────────────┤
│  fragments                                                   │
│  ├── keyPath: ['parentId', 'index']                         │
│  ├── index: 'by-parent' (parentId)                          │
│  └── purpose: Fragment reassembly                           │
├─────────────────────────────────────────────────────────────┤
│  relayQueue                                                  │
│  ├── keyPath: 'id'                                          │
│  └── purpose: Pending relay messages                        │
├─────────────────────────────────────────────────────────────┤
│  peers                                                       │
│  ├── keyPath: 'id'                                          │
│  ├── index: 'by-lastSeen' (lastSeen)                        │
│  └── purpose: Peer discovery & contacts                     │
└─────────────────────────────────────────────────────────────┘
```

### 10.2 Session Storage

| Key | Content | Purpose |
|-----|---------|---------|
| `meshrelay-key` | AES session key | Transport encryption |

### 10.3 Zustand Persistence

**Storage:** `sessionStorage`
**Key:** `meshrelay-app-state`

**Persisted:**
- `isOnboarded`
- `bluetoothPermissionAsked`
- `relayEnabled`
- `maxHops`
- `messageExpiryHours`

---

## 11. Component Reference

### 11.1 Screen Components

| Component | File | Purpose | LOC |
|-----------|------|---------|-----|
| `FeedScreen` | `screens/FeedScreen.tsx` | News & alerts broadcast | ~280 |
| `AlertsScreen` | `screens/AlertsScreen.tsx` | Critical alerts view | ~120 |
| `DMScreen` | `screens/DMScreen.tsx` | Direct messaging | ~450 |
| `QRScreen` | `screens/QRScreen.tsx` | QR board management | ~771 |
| `VoiceScreen` | `screens/VoiceScreen.tsx` | Voice recording | ~491 |
| `SettingsScreen` | `screens/SettingsScreen.tsx` | Configuration | ~320 |
| `ConnectionsScreen` | `screens/ConnectionsScreen.tsx` | Peer management | ~630 |
| `BluetoothOnboarding` | `screens/BluetoothOnboarding.tsx` | Initial setup | ~257 |

### 11.2 Layout Components

| Component | File | Purpose |
|-----------|------|---------|
| `Header` | `layout/Header.tsx` | Top bar, mesh status |
| `Navigation` | `layout/Navigation.tsx` | Bottom tab bar |

### 11.3 UI Components

| Component | File | Purpose |
|-----------|------|---------|
| `Button` | `ui/Button.tsx` | Reusable button |
| `Card` | `ui/Card.tsx` | Container with sections |
| `Badge` | `ui/Badge.tsx` | Tag/label display |
| `Input` | `ui/Input.tsx` | Form input field |

---

## 12. API & Protocol Reference

### 12.1 Message Types

| Type | Description | Encrypted | Relayed |
|------|-------------|-----------|---------|
| `news` | Public news update | Transport only | Yes |
| `alert` | Emergency alert | Transport only | Yes |
| `dm` | Direct message | E2E | Yes (if not recipient) |
| `voice` | Voice note | Transport only | Yes |
| `announce` | Peer presence | No | Yes |

### 12.2 Relay Logic

```javascript
function shouldRelay(message, myId) {
  // Don't relay if max hops reached
  if (message.hopCount >= message.maxHops) return false;

  // Don't relay duplicates
  if (isDuplicate(message.hash)) return false;

  // Don't relay expired messages
  if (message.expiresAt < Date.now()) return false;

  // Relay DMs (even if not recipient)
  if (message.type === 'dm') return true;

  // Relay all public messages
  return true;
}
```

### 12.3 Adaptive Jitter

| Peer Density | Jitter Range | Condition |
|--------------|--------------|-----------|
| Sparse | 10-40ms | 0-2 peers |
| Normal | 60-150ms | 3-5 peers |
| Dense | 80-180ms | 6-9 peers |
| Very Dense | 100-220ms | 10+ peers |

### 12.4 Protocol Constants

| Constant | Value | Purpose |
|----------|-------|---------|
| `PROTOCOL_VERSION` | 1 | Wire format version |
| `DEFAULT_HOPS` | 7 | Default max hops |
| `MAX_HOPS` | 10 | Maximum allowed hops |
| `ANNOUNCE_INTERVAL` | 4000ms | Presence broadcast |
| `SYNC_INTERVAL` | 15000ms | Gossip sync |
| `FRAGMENT_TIMEOUT` | 30000ms | Fragment cleanup |
| `DEDUP_CACHE_SIZE` | 1000 | LRU cache entries |
| `DEDUP_TTL` | 300000ms | Hash expiry (5 min) |
| `MTU_SIZE` | 500 | BLE MTU |
| `MAX_CONNECTIONS` | 6 | Nearby max peers |
| `CLOCK_SKEW_TOLERANCE` | 120000ms | 2 minute tolerance |

---

## 13. Performance Characteristics

### 13.1 Memory Usage

| Component | Estimated Size |
|-----------|----------------|
| Zustand stores | ~500KB |
| Message cache | ~2MB (1000 msgs) |
| Dedup LRU cache | ~100KB |
| Fragment buffer | ~500KB max |
| Total baseline | ~3-5MB |

### 13.2 Storage Usage

| Data | Size Estimate |
|------|---------------|
| Per message | ~1KB average |
| Per fragment | ~600 bytes |
| Per peer | ~500 bytes |
| 1000 messages | ~1MB |

### 13.3 Network Bandwidth

| Operation | Size |
|-----------|------|
| Announce packet | ~200 bytes |
| News message | ~500 bytes |
| DM (encrypted) | ~800 bytes |
| Voice note (60s) | ~50-100KB |
| QR board | ~2-5KB |

### 13.4 Timing Characteristics

| Operation | Time |
|-----------|------|
| AES encryption | ~1-2ms |
| SHA-256 hash | <1ms |
| ECDH key derivation | ~5-10ms |
| BLE packet send | ~50-100ms |
| QR generation | ~100-200ms |
| QR scanning | ~500ms-2s |

---

## 14. Security Analysis

### 14.1 Threat Model

| Threat | Mitigation |
|--------|------------|
| Eavesdropping | AES-256-GCM encryption |
| Message tampering | SHA-256 hash verification |
| Replay attacks | Hash-based deduplication |
| Identity spoofing | ECDH key exchange |
| Traffic analysis | Message padding (not implemented) |
| Man-in-the-middle | Out-of-band fingerprint verification |

### 14.2 Security Strengths

1. **No central authority** - Can't be shut down or censored
2. **E2E encryption for DMs** - Only sender and recipient can read
3. **Ephemeral identities** - No persistent tracking
4. **Local-only storage** - No cloud data exposure
5. **Emergency wipe** - Instant data destruction
6. **Content filtering** - Blocks harmful content

### 14.3 Security Limitations

1. **Public messages visible to all peers** - By design
2. **No user authentication** - Trust by proximity
3. **Relay nodes see envelopes** - Metadata exposure
4. **Session keys in sessionStorage** - Browser-extractable
5. **No forward secrecy for DMs** - Same key pair per session
6. **Content filter bypassable** - Leetspeak variants
7. **Client-side enforcement** - Expiry can be bypassed

### 14.4 Privacy Features

| Feature | Implementation |
|---------|----------------|
| No accounts | Ephemeral session IDs |
| No tracking | No analytics or telemetry |
| No cloud | All data local |
| Auto-expiry | Configurable TTL |
| Emergency wipe | One-button destruction |

---

## 15. Known Limitations

### 15.1 Platform Limitations

| Platform | Limitation |
|----------|------------|
| Web | Cannot advertise BLE (only scan) |
| Web | BLE doesn't work in background |
| Android | Nearby Connections is Android-only |
| iOS | Not yet supported |

### 15.2 Protocol Limitations

| Limitation | Impact |
|------------|--------|
| No NAT traversal | WebRTC local network only |
| No push notifications (web) | Must have app open |
| No delivery receipts | No confirmation of delivery |
| No message threading | Flat conversation structure |

### 15.3 UX Limitations

| Limitation | Impact |
|------------|--------|
| Manual QR scanning | Requires physical interaction |
| No file sharing | Text and audio only |
| No group channels | Only broadcast and DMs |
| 60-second voice limit | Short recordings only |

---

## 16. File Reference

### 16.1 Source Files

```
src/
├── App.tsx                          # Root component
├── main.tsx                         # Entry point
├── index.css                        # Global styles
│
├── types/
│   ├── index.ts                     # Type definitions
│   └── web-bluetooth.d.ts           # Web Bluetooth types
│
├── stores/
│   ├── appStore.ts                  # App state & settings
│   ├── messageStore.ts              # Message management
│   └── connectionStore.ts           # Connection state
│
├── services/
│   ├── crypto.ts                    # Cryptographic operations
│   ├── storage.ts                   # IndexedDB operations
│   ├── nativeMesh.ts                # Nearby Connections wrapper
│   ├── bleTransport.ts              # Web Bluetooth transport
│   ├── webrtcTransport.ts           # WebRTC transport
│   ├── meshController.ts            # Mesh orchestration
│   ├── messageProcessor.ts          # Message processing
│   ├── qrTransport.ts               # QR code transport
│   ├── simpleQR.ts                  # QR generation/scanning
│   ├── voiceRecorder.ts             # Audio recording
│   ├── permissions.ts               # Permission handling
│   ├── bleMesh.ts                   # BLE mesh re-export
│   └── mesh/
│       ├── index.ts                 # Mesh exports
│       ├── bleMeshService.ts        # BLE mesh service
│       ├── protocol.ts              # Protocol definitions
│       ├── deduplicator.ts          # Message deduplication
│       └── fragmentAssembler.ts     # Fragment reassembly
│
├── components/
│   ├── screens/
│   │   ├── FeedScreen.tsx           # News & alerts
│   │   ├── AlertsScreen.tsx         # Critical alerts
│   │   ├── DMScreen.tsx             # Direct messaging
│   │   ├── QRScreen.tsx             # QR boards
│   │   ├── VoiceScreen.tsx          # Voice notes
│   │   ├── SettingsScreen.tsx       # Settings
│   │   ├── ConnectionsScreen.tsx    # Peer management
│   │   └── BluetoothOnboarding.tsx  # Initial setup
│   ├── layout/
│   │   ├── Header.tsx               # Top bar
│   │   └── Navigation.tsx           # Bottom nav
│   └── ui/
│       ├── Button.tsx               # Button component
│       ├── Card.tsx                 # Card component
│       ├── Badge.tsx                # Badge component
│       └── Input.tsx                # Input component
│
└── lib/
    ├── utils.ts                     # Utility functions
    └── contentFilter.ts             # Content moderation
```

### 16.2 Configuration Files

```
app/
├── package.json                     # Dependencies
├── tsconfig.json                    # TypeScript config
├── tsconfig.app.json                # App TypeScript config
├── tsconfig.node.json               # Node TypeScript config
├── vite.config.ts                   # Vite configuration
├── capacitor.config.ts              # Capacitor configuration
├── eslint.config.js                 # ESLint configuration
├── index.html                       # HTML template
└── .gitignore                       # Git ignore rules
```

---

## 17. Dependency Inventory

### 17.1 Production Dependencies (17)

| Package | Version | Purpose |
|---------|---------|---------|
| `@capacitor-community/bluetooth-le` | 8.1.3 | Capacitor BLE |
| `@capacitor/android` | 8.3.1 | Android platform |
| `@capacitor/app` | 8.1.0 | App lifecycle |
| `@capacitor/cli` | 8.3.1 | Capacitor CLI |
| `@capacitor/core` | 8.3.1 | Capacitor core |
| `@capacitor/geolocation` | 8.2.0 | Location permission |
| `@capacitor/preferences` | 8.0.1 | Native storage |
| `@capacitor/splash-screen` | 8.0.1 | Splash screen |
| `@capacitor/status-bar` | 8.0.2 | Status bar |
| `@squareetlabs/capacitor-nearby-multipeer` | 1.1.30 | Nearby Connections |
| `@zxing/library` | 0.21.3 | QR scanning |
| `clsx` | 2.1.1 | Class utilities |
| `idb` | 8.0.3 | IndexedDB wrapper |
| `lucide-react` | 1.11.0 | Icons |
| `lz-string` | 1.5.0 | Compression |
| `qrcode` | 1.5.4 | QR generation |
| `react` | 19.2.5 | UI framework |
| `react-dom` | 19.2.5 | React DOM |
| `tailwind-merge` | 3.5.0 | Tailwind utilities |
| `uuid` | 14.0.0 | ID generation |
| `zustand` | 5.0.12 | State management |

### 17.2 Development Dependencies (14)

| Package | Version | Purpose |
|---------|---------|---------|
| `@eslint/js` | 10.0.1 | ESLint JS |
| `@tailwindcss/vite` | 4.2.4 | Tailwind Vite plugin |
| `@types/node` | 24.12.2 | Node types |
| `@types/qrcode` | 1.5.6 | QRCode types |
| `@types/react` | 19.2.14 | React types |
| `@types/react-dom` | 19.2.3 | React DOM types |
| `@types/uuid` | 10.0.0 | UUID types |
| `@vitejs/plugin-react` | 6.0.1 | React Vite plugin |
| `eslint` | 10.2.1 | Linter |
| `eslint-plugin-react-hooks` | 7.1.1 | React hooks linting |
| `eslint-plugin-react-refresh` | 0.5.2 | React refresh linting |
| `globals` | 17.5.0 | Global variables |
| `tailwindcss` | 4.2.4 | CSS framework |
| `typescript` | 6.0.2 | TypeScript |
| `typescript-eslint` | 8.58.2 | TypeScript ESLint |
| `vite` | 8.0.10 | Build tool |

---

## 18. Build & Deployment

### 18.1 Development Commands

```bash
# Install dependencies
npm install

# Start development server (HMR)
npm run dev

# Run linter
npm run lint

# Build for production
npm run build

# Preview production build
npm run preview
```

### 18.2 Android Build

```bash
# Build web assets
npm run build

# Sync with Android project
npx cap sync android

# Open in Android Studio
npx cap open android

# Build APK (in Android Studio)
# Build > Build Bundle(s) / APK(s) > Build APK(s)
```

### 18.3 Build Output

```
dist/
├── index.html              # Entry HTML
├── assets/
│   ├── index-[hash].js     # Bundled JS (~500KB)
│   └── index-[hash].css    # Bundled CSS (~50KB)
└── icons/                  # App icons
```

### 18.4 Capacitor Configuration

```typescript
// capacitor.config.ts
import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.meshrelay.app',
  appName: 'MeshRelay',
  webDir: 'dist',
  plugins: {
    SplashScreen: {
      launchAutoHide: true,
      backgroundColor: '#1a1a1a',
      androidScaleType: 'CENTER_CROP',
      showSpinner: false,
    },
    StatusBar: {
      backgroundColor: '#1a1a1a',
      style: 'DARK',
    },
  },
};

export default config;
```

---

## 19. Glossary

| Term | Definition |
|------|------------|
| **AES-256-GCM** | Advanced Encryption Standard with 256-bit key in Galois/Counter Mode |
| **BLE** | Bluetooth Low Energy - low-power wireless protocol |
| **Capacitor** | Cross-platform native runtime for web apps |
| **DM** | Direct Message - private peer-to-peer message |
| **ECDH** | Elliptic Curve Diffie-Hellman - key exchange algorithm |
| **ECDSA** | Elliptic Curve Digital Signature Algorithm |
| **Gossip Protocol** | P2P communication where nodes exchange known information |
| **Hop** | Single relay step between peers |
| **IndexedDB** | Browser-based NoSQL database |
| **LRU** | Least Recently Used - cache eviction policy |
| **Mesh Network** | Network where nodes relay messages for others |
| **MTU** | Maximum Transmission Unit - packet size limit |
| **Nearby Connections** | Google's Android P2P API |
| **P2P** | Peer-to-Peer - direct device communication |
| **QR Code** | Quick Response code - 2D barcode |
| **Session ID** | Ephemeral identifier for current app session |
| **SHA-256** | Secure Hash Algorithm producing 256-bit hash |
| **Store-and-Forward** | Queue messages for later delivery |
| **TTL** | Time-To-Live - maximum hop count for messages |
| **WebRTC** | Web Real-Time Communication - browser P2P API |
| **Zustand** | Lightweight React state management library |

---

## Document Information

| Field | Value |
|-------|-------|
| **Document Version** | 1.0.0 |
| **Generated** | 2026-04-26 |
| **Project Version** | 0.0.0 |
| **Total Pages** | ~50 |

---

*This document provides comprehensive technical details for the MeshRelay project. For user-facing documentation, see README.md. For protocol specifications, see WHITEPAPER.md.*
