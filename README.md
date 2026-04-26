# MeshRelay

<div align="center">

![MeshRelay Logo](./public/icons/icon-512.png)

**Decentralized Mesh Networking for Resilient Communication**

[![React](https://img.shields.io/badge/React-19.2.5-61DAFB?logo=react)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-6.0-3178C6?logo=typescript)](https://typescriptlang.org)
[![Capacitor](https://img.shields.io/badge/Capacitor-8.3-119EFF?logo=capacitor)](https://capacitorjs.com)
[![Vite](https://img.shields.io/badge/Vite-8.0-646CFF?logo=vite)](https://vitejs.dev)
[![License](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

[Features](#features) | [Installation](#installation) | [Architecture](#architecture) | [Usage](#usage) | [Contributing](#contributing)

</div>

---

## Overview

**MeshRelay** is a cross-platform, peer-to-peer mesh networking application designed for **secure, private, and censorship-resistant communication** without requiring internet connectivity or central servers.

Built for scenarios where traditional communication infrastructure is unavailable or untrustworthy:
- **Protests & Civil Unrest** - Communicate when networks are shut down
- **Natural Disasters** - Emergency coordination when infrastructure fails
- **Remote Areas** - Stay connected off-grid
- **Privacy-Focused** - No accounts, no tracking, no central servers

### How It Works

MeshRelay creates a dynamic mesh network using **Bluetooth Low Energy (BLE)** and **Google's Nearby Connections API**. Messages hop from device to device, reaching their destination through multiple relay nodes even if the sender and recipient aren't directly connected.

```
[Device A] ←→ [Device B] ←→ [Device C] ←→ [Device D]
     ↑             ↓
[Device E] ←→ [Device F]
```

---

## Features

### Core Communication

| Feature | Description |
|---------|-------------|
| **News Feed** | Broadcast news and updates to all peers in the mesh |
| **Emergency Alerts** | High-priority alerts with visual distinction |
| **Direct Messages** | End-to-end encrypted private messaging |
| **Voice Notes** | Record and share audio messages (up to 60 seconds) |
| **QR Boards** | Create shareable message boards via QR codes |

### Mesh Networking

| Feature | Description |
|---------|-------------|
| **Multi-Hop Relay** | Messages traverse through multiple peers (configurable TTL) |
| **Auto-Discovery** | Automatic peer discovery via BLE scanning |
| **Store-and-Forward** | Queue messages for offline peers |
| **Gossip Protocol** | Efficient message synchronization across the mesh |
| **Deduplication** | Prevent message loops with hash-based detection |

### Security & Privacy

| Feature | Description |
|---------|-------------|
| **End-to-End Encryption** | AES-256-GCM for all direct messages |
| **ECDH Key Exchange** | Secure key derivation using P-256 curve |
| **Ephemeral Identity** | No persistent accounts - new session ID each time |
| **Content Filtering** | Automatic blocking of explicit/harmful content |
| **Emergency Wipe** | Instantly delete all messages and keys |

### Platform Support

| Platform | Status | Transport |
|----------|--------|-----------|
| **Android** | Production | Nearby Connections + BLE |
| **Web** | Beta | Web Bluetooth (Chrome/Edge) |
| **iOS** | Planned | Multipeer Connectivity |

---

## Tech Stack

### Frontend
- **React 19.2.5** - UI framework with hooks
- **TypeScript 6.0** - Type-safe development
- **Vite 8.0** - Lightning-fast build tool
- **Tailwind CSS 4.2** - Utility-first styling
- **Zustand 5.0** - Lightweight state management
- **Lucide React** - Beautiful icons

### Native Bridge
- **Capacitor 8.3** - Cross-platform native runtime
- **@capacitor/android** - Android integration
- **@squareetlabs/capacitor-nearby-multipeer** - Google Nearby Connections

### Transport & Connectivity
- **Web Bluetooth API** - Browser-based BLE
- **WebRTC** - Local network P2P connections
- **Nearby Connections** - Android mesh networking

### Cryptography
- **Web Crypto API** - Native crypto operations
  - AES-256-GCM (encryption)
  - ECDH P-256 (key exchange)
  - ECDSA P-256 (signatures)
  - SHA-256 (hashing)

### Data & Storage
- **IndexedDB** (via `idb`) - Persistent message storage
- **SessionStorage** - Ephemeral session keys
- **LZ-String** - Message compression

### Utilities
- **QRCode** + **ZXing** - QR generation and scanning
- **UUID** - Unique identifiers
- **clsx** + **tailwind-merge** - Class utilities

---

## Installation

### Prerequisites

- Node.js 20+ and npm/pnpm
- Android Studio (for Android builds)
- Chrome/Edge browser (for Web Bluetooth)

### Quick Start

```bash
# Clone the repository
git clone https://github.com/yourusername/meshrelay.git
cd meshrelay/app

# Install dependencies
npm install

# Start development server
npm run dev
```

### Android Build

```bash
# Build the web app
npm run build

# Sync with Capacitor
npx cap sync android

# Open in Android Studio
npx cap open android

# Build APK via Android Studio
```

### Web Development

```bash
# Start with hot reload
npm run dev

# Build for production
npm run build

# Preview production build
npm run preview
```

---

## Architecture

### Project Structure

```
app/
├── src/
│   ├── App.tsx                 # Root component
│   ├── main.tsx                # Entry point
│   ├── components/
│   │   ├── screens/            # Screen components
│   │   │   ├── FeedScreen.tsx      # News & alerts
│   │   │   ├── DMScreen.tsx        # Direct messages
│   │   │   ├── QRScreen.tsx        # QR boards
│   │   │   ├── VoiceScreen.tsx     # Voice notes
│   │   │   ├── SettingsScreen.tsx  # Configuration
│   │   │   └── ConnectionsScreen.tsx # Peer management
│   │   ├── layout/             # Layout components
│   │   └── ui/                 # Reusable UI components
│   ├── services/
│   │   ├── crypto.ts           # Encryption & signing
│   │   ├── storage.ts          # IndexedDB operations
│   │   ├── nativeMesh.ts       # Nearby Connections wrapper
│   │   ├── bleTransport.ts     # Web Bluetooth transport
│   │   ├── webrtcTransport.ts  # WebRTC P2P transport
│   │   ├── meshController.ts   # Mesh orchestration
│   │   ├── messageProcessor.ts # Compression & encryption
│   │   └── mesh/               # BLE mesh protocol
│   ├── stores/
│   │   ├── appStore.ts         # App state & settings
│   │   ├── messageStore.ts     # Message management
│   │   └── connectionStore.ts  # Connection state
│   ├── types/
│   │   └── index.ts            # Type definitions
│   └── lib/
│       ├── utils.ts            # Helper functions
│       └── contentFilter.ts    # Content moderation
├── android/                    # Android native project
├── public/                     # Static assets
├── capacitor.config.ts         # Capacitor configuration
├── vite.config.ts              # Vite configuration
└── package.json
```

### Data Flow

```
┌─────────────────────────────────────────────────────────────┐
│                      User Interface                          │
│  (FeedScreen, DMScreen, QRScreen, VoiceScreen, Settings)    │
└──────────────────────────┬──────────────────────────────────┘
                           │
                           ▼
┌─────────────────────────────────────────────────────────────┐
│                    Zustand Stores                            │
│         (appStore, messageStore, connectionStore)            │
└──────────────────────────┬──────────────────────────────────┘
                           │
         ┌─────────────────┼─────────────────┐
         ▼                 ▼                 ▼
┌─────────────┐    ┌─────────────┐    ┌─────────────┐
│   Crypto    │    │   Storage   │    │  Processor  │
│  (encrypt,  │    │ (IndexedDB) │    │ (compress,  │
│   sign)     │    │             │    │  package)   │
└─────────────┘    └─────────────┘    └──────┬──────┘
                                             │
                           ┌─────────────────┼─────────────────┐
                           ▼                 ▼                 ▼
                   ┌─────────────┐    ┌─────────────┐    ┌─────────────┐
                   │    BLE      │    │   Nearby    │    │   WebRTC    │
                   │  Transport  │    │ Connections │    │  Transport  │
                   └──────┬──────┘    └──────┬──────┘    └──────┬──────┘
                          │                  │                  │
                          └─────────────────┼──────────────────┘
                                            ▼
                                    ┌─────────────┐
                                    │ Peer Device │
                                    └─────────────┘
```

### Message Protocol

Messages are packaged into envelopes for transport:

```typescript
interface MessageEnvelope {
  version: number;        // Protocol version
  payload: string;        // Compressed + encrypted content
  iv: string;             // AES initialization vector
  hash: string;           // SHA-256 for deduplication
  hopCount: number;       // Current hops (incremented on relay)
  maxHops: number;        // Maximum allowed hops
  timestamp: number;      // Creation time
  expiresAt: number;      // Expiry time
}
```

### BLE Protocol

| UUID | Purpose |
|------|---------|
| `f47b5e2d-4a9e-4c5a-9b3f-8e1d2c3a4b5e` | Service UUID |
| `a1b2c3d4-e5f6-4a5b-8c9d-0e1f2a3b4c5e` | Message Characteristic |

| Packet Type | Code | Description |
|-------------|------|-------------|
| ANNOUNCE | 0x01 | Peer presence broadcast |
| LEAVE | 0x02 | Disconnect notification |
| MESSAGE | 0x03 | Public broadcast message |
| FRAGMENT | 0x04 | Multi-part segment |
| REQUEST_SYNC | 0x06 | Gossip synchronization |
| DIRECT | 0x07 | Private/DM message |
| ALERT | 0x08 | Emergency alert |

---

## Usage

### Getting Started

1. **Launch the app** - Grant Bluetooth and Location permissions
2. **Enable Bluetooth** - The mesh network activates automatically
3. **Wait for peers** - Nearby devices will appear in Connections

### Sending Messages

**Public News:**
1. Go to **Feed** tab
2. Type your message
3. Tap **Publish News**

**Emergency Alert:**
1. Go to **Feed** tab
2. Type your alert
3. Tap **Publish Alert** (red button)

**Direct Message:**
1. Go to **DM** tab
2. Select a peer from the list
3. Type your message and send

### QR Boards

Create a shareable message board:
1. Go to **QR** tab
2. Enter board title
3. Add messages
4. Share the generated QR code

Join an existing board:
1. Go to **QR** tab
2. Tap **Scan QR**
3. Point camera at QR code

### Voice Notes

1. Go to **Voice** tab
2. Tap and hold the microphone button
3. Record your message (max 60 seconds)
4. Release to preview
5. Tap **Send** to broadcast

### Settings

Configure relay behavior:
- **Message Relaying** - Enable/disable forwarding
- **Max Hops** - Maximum relay depth (1-10)
- **Message Expiry** - Auto-delete after 1-168 hours
- **Emergency Wipe** - Delete all data immediately

---

## Security Model

### Encryption

| Layer | Algorithm | Purpose |
|-------|-----------|---------|
| Transport | AES-256-GCM | Session encryption |
| DM | AES-256-GCM | End-to-end encryption |
| Key Exchange | ECDH P-256 | Derive shared secrets |
| Signatures | ECDSA P-256 | Verify alert authenticity |
| Hashing | SHA-256 | Message integrity & dedup |

### Privacy Features

- **No accounts** - Ephemeral session IDs only
- **No tracking** - No analytics or telemetry
- **No cloud** - All data stored locally
- **Auto-expiry** - Messages delete automatically
- **Emergency wipe** - Instant data destruction

### Limitations

- Public messages visible to all peers in range
- No user authentication (trust by proximity)
- Relay nodes see encrypted envelopes
- Session keys in sessionStorage (browser-extractable)

---

## Configuration

### Environment Variables

| Variable | Description | Default |
|----------|-------------|---------|
| `VITE_APP_NAME` | Application name | MeshRelay |
| `VITE_MAX_HOPS` | Default max hops | 7 |
| `VITE_EXPIRY_HOURS` | Default message expiry | 24 |

### Capacitor Config

```typescript
// capacitor.config.ts
const config: CapacitorConfig = {
  appId: 'com.meshrelay.app',
  appName: 'MeshRelay',
  webDir: 'dist',
  plugins: {
    SplashScreen: {
      launchAutoHide: true,
      androidScaleType: 'CENTER_CROP',
    },
  },
};
```

---

## Contributing

We welcome contributions! Please see our [Contributing Guide](CONTRIBUTING.md) for details.

### Development

```bash
# Install dependencies
npm install

# Run development server
npm run dev

# Run linter
npm run lint

# Build for production
npm run build
```

### Code Style

- TypeScript strict mode enabled
- ESLint with React hooks plugin
- Prettier for formatting
- Conventional commits recommended

---

## Roadmap

- [ ] iOS support via Multipeer Connectivity
- [ ] File sharing support
- [ ] Group channels
- [ ] Message threading
- [ ] Offline maps integration
- [ ] Battery optimization for background mode
- [ ] Desktop (Electron) support

---

## License

MIT License - see [LICENSE](LICENSE) for details.

---

## Acknowledgments

- [Capacitor](https://capacitorjs.com) - Native runtime
- [Google Nearby Connections](https://developers.google.com/nearby) - Android mesh
- [Web Bluetooth API](https://webbluetoothcg.github.io/web-bluetooth/) - Browser BLE
- [Zustand](https://github.com/pmndrs/zustand) - State management
- [Tailwind CSS](https://tailwindcss.com) - Styling

---

<div align="center">

**Built with resilience in mind**

[Report Bug](https://github.com/yourusername/meshrelay/issues) | [Request Feature](https://github.com/yourusername/meshrelay/issues)

</div>
