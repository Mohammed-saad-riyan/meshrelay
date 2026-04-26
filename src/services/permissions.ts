// Runtime permission handling for Android using Capacitor's native APIs
import { Capacitor } from '@capacitor/core'

interface PermissionResult {
  granted: boolean
  message: string
}

class PermissionService {
  private nearbyPlugin: any = null

  async requestMeshPermissions(): Promise<PermissionResult> {
    if (!Capacitor.isNativePlatform()) {
      return { granted: true, message: 'Web platform - no permissions needed' }
    }

    const platform = Capacitor.getPlatform()
    if (platform !== 'android') {
      return { granted: true, message: 'iOS - permissions handled by system' }
    }

    try {
      // Import the Nearby plugin
      const { NearbyMultipeer } = await import('@squareetlabs/capacitor-nearby-multipeer')
      this.nearbyPlugin = NearbyMultipeer

      // The Nearby Connections plugin should handle permission requests internally
      // when initialize() is called. But let's try to request them explicitly first.

      // Check if there's a checkPermissions method
      if (typeof this.nearbyPlugin.checkPermissions === 'function') {
        const status = await this.nearbyPlugin.checkPermissions()
        console.log('Nearby permissions status:', status)

        if (status.location !== 'granted' || status.bluetooth !== 'granted') {
          // Request permissions
          if (typeof this.nearbyPlugin.requestPermissions === 'function') {
            const result = await this.nearbyPlugin.requestPermissions()
            console.log('Permission request result:', result)

            if (result.location !== 'granted') {
              return { granted: false, message: 'Location permission denied - required for mesh' }
            }
            if (result.bluetooth !== 'granted') {
              return { granted: false, message: 'Bluetooth permission denied - required for mesh' }
            }
          }
        }
      }

      return { granted: true, message: 'Permissions granted' }
    } catch (error) {
      console.error('Permission check failed:', error)
      // Try to proceed anyway - the plugin might handle permissions internally
      return { granted: true, message: 'Proceeding with mesh initialization' }
    }
  }

  // Alternative: Use Geolocation plugin to trigger location permission
  async requestLocationPermission(): Promise<boolean> {
    if (!Capacitor.isNativePlatform()) {
      return true
    }

    try {
      const { Geolocation } = await import('@capacitor/geolocation')

      // Check permission status
      const status = await Geolocation.checkPermissions()
      console.log('Location permission status:', status)

      if (status.location === 'granted' || status.coarseLocation === 'granted') {
        return true
      }

      // Request permission
      const result = await Geolocation.requestPermissions()
      console.log('Location permission result:', result)

      return result.location === 'granted' || result.coarseLocation === 'granted'
    } catch (error) {
      console.error('Location permission request failed:', error)
      return false
    }
  }
}

export const permissionService = new PermissionService()
