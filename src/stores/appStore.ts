import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import type { AppScreen } from '@/types'
import { generateEphemeralId } from '@/services/crypto'

interface AppState {
  // Navigation
  currentScreen: AppScreen
  setScreen: (screen: AppScreen) => void

  // Session
  sessionId: string
  initSession: () => void

  // Bluetooth state
  bluetoothEnabled: boolean
  setBluetoothEnabled: (value: boolean) => void
  bluetoothPermissionAsked: boolean
  setBluetoothPermissionAsked: (value: boolean) => void

  // Settings
  isOnboarded: boolean
  setOnboarded: (value: boolean) => void

  relayEnabled: boolean
  setRelayEnabled: (value: boolean) => void

  maxHops: number
  setMaxHops: (value: number) => void

  messageExpiryHours: number
  setMessageExpiryHours: (value: number) => void

  // Emergency
  wipeTriggered: boolean
  triggerWipe: () => void
  resetWipe: () => void
}

// Generate session ID immediately on module load
const INITIAL_SESSION_ID = generateEphemeralId()

export const useAppStore = create<AppState>()(
  persist(
    (set, get) => ({
      // Navigation
      currentScreen: 'feed',
      setScreen: (screen) => set({ currentScreen: screen }),

      // Session - ephemeral, regenerated each time app loads
      sessionId: INITIAL_SESSION_ID,
      initSession: () => {
        // Always ensure we have a session ID
        if (!get().sessionId) {
          set({ sessionId: generateEphemeralId() })
        }
      },

      // Bluetooth state
      bluetoothEnabled: false,
      setBluetoothEnabled: (value) => set({ bluetoothEnabled: value }),
      bluetoothPermissionAsked: false,
      setBluetoothPermissionAsked: (value) => set({ bluetoothPermissionAsked: value }),

      // Settings
      isOnboarded: false,
      setOnboarded: (value) => set({ isOnboarded: value }),

      relayEnabled: true,
      setRelayEnabled: (value) => set({ relayEnabled: value }),

      maxHops: 7,
      setMaxHops: (value) => set({ maxHops: Math.min(10, Math.max(1, value)) }),

      messageExpiryHours: 24,
      setMessageExpiryHours: (value) => set({ messageExpiryHours: Math.min(168, Math.max(1, value)) }),

      // Emergency
      wipeTriggered: false,
      triggerWipe: () => set({ wipeTriggered: true }),
      resetWipe: () => set({ wipeTriggered: false })
    }),
    {
      name: 'meshrelay-app',
      storage: createJSONStorage(() => sessionStorage), // Ephemeral - cleared on tab close
      partialize: (state) => ({
        // Don't persist sessionId - always use fresh one
        isOnboarded: state.isOnboarded,
        bluetoothPermissionAsked: state.bluetoothPermissionAsked,
        relayEnabled: state.relayEnabled,
        maxHops: state.maxHops,
        messageExpiryHours: state.messageExpiryHours
      })
    }
  )
)
