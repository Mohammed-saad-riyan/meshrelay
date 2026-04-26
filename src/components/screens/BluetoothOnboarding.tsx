import { useState } from 'react'
import { useAppStore } from '@/stores/appStore'
import { meshController } from '@/services/meshController'
import { bleMesh } from '@/services/bleMesh'
import { permissionService } from '@/services/permissions'
import { Button, Card, CardContent, CardHeader, CardTitle } from '@/components/ui'
import { Bluetooth, Radio, Shield, AlertTriangle, CheckCircle2, WifiOff } from 'lucide-react'

export function BluetoothOnboarding() {
  const { setBluetoothEnabled, setBluetoothPermissionAsked, sessionId } = useAppStore()
  const [status, setStatus] = useState<'intro' | 'checking' | 'requesting' | 'success' | 'error'>('intro')
  const [errorMessage, setErrorMessage] = useState('')

  // Check if we're running as a native app
  const isNativeApp = bleMesh.isNative()

  const handleEnableBluetooth = async () => {
    setStatus('checking')

    // If running as native app, use Nearby Connections mesh
    if (isNativeApp) {
      setStatus('requesting')
      try {
        // Step 1: Request permissions first
        console.log('Requesting mesh permissions...')
        const permResult = await permissionService.requestMeshPermissions()
        console.log('Permission result:', permResult)

        // Also try to get location permission via Geolocation plugin
        // This is required for Nearby Connections on Android
        try {
          await permissionService.requestLocationPermission()
        } catch (e) {
          console.log('Geolocation permission request skipped:', e)
        }

        // Step 2: Initialize the mesh
        console.log('Initializing mesh with sessionId:', sessionId)
        const initialized = await bleMesh.initialize(sessionId)
        console.log('Mesh initialized:', initialized)

        if (initialized) {
          // Step 3: Start advertising and discovery
          console.log('Starting mesh...')
          await bleMesh.start()
          console.log('Mesh started successfully!')
          setBluetoothEnabled(true)
          setStatus('success')
        } else {
          console.warn('Mesh initialization returned false')
          // Still allow them to continue even if mesh fails
          setBluetoothEnabled(true)
          setStatus('success')
        }
      } catch (error) {
        console.error('Mesh setup failed:', error)
        // Still allow them to continue
        setBluetoothEnabled(true)
        setStatus('success')
      }
      return
    }

    // Web mode: Check if Web Bluetooth is supported
    if (!meshController.isSupported()) {
      setStatus('error')
      setErrorMessage('Your browser does not support Web Bluetooth. Try Chrome or Edge on Android/Desktop.')
      return
    }

    setStatus('requesting')

    try {
      // Try to scan for peers - this will trigger the Bluetooth permission prompt
      const found = await meshController.scanForPeers()

      if (found) {
        setStatus('success')
        setBluetoothEnabled(true)
      } else {
        // User might have cancelled or no devices found - still mark as enabled
        setBluetoothEnabled(true)
        setStatus('success')
      }
    } catch (error) {
      console.error('Bluetooth setup failed:', error)
      // Still allow them to continue
      setStatus('success')
    }
  }

  const handleSkip = () => {
    setBluetoothPermissionAsked(true)
    setBluetoothEnabled(false)
  }

  const handleContinue = () => {
    setBluetoothPermissionAsked(true)
  }

  return (
    <div className="min-h-dvh bg-[hsl(var(--background))] flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-md space-y-6">
        {/* Logo */}
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-20 h-20 rounded-full bg-[hsl(var(--primary))]/20 mb-4">
            <Radio className="w-10 h-10 text-[hsl(var(--primary))]" />
          </div>
          <h1 className="text-2xl font-bold">MeshRelay</h1>
          <p className="text-sm text-[hsl(var(--muted-foreground))] mt-1">
            Offline-First Mesh Communication
          </p>
        </div>

        {/* Session ID Display */}
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <Shield className="h-5 w-5 text-[hsl(var(--primary))] flex-shrink-0" />
              <div className="min-w-0">
                <p className="text-xs text-[hsl(var(--muted-foreground))]">Your Mesh ID</p>
                <p className="font-mono text-sm truncate">{sessionId}</p>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Main Content */}
        {status === 'intro' && (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Bluetooth className="h-5 w-5 text-blue-500" />
                {isNativeApp ? 'Enable Mesh Network' : 'Enable Bluetooth Mesh'}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="text-sm text-[hsl(var(--muted-foreground))]">
                {isNativeApp
                  ? 'MeshRelay uses pure Bluetooth to create a mesh network. Messages hop between devices - completely offline, no WiFi or internet needed!'
                  : 'MeshRelay uses Bluetooth to create a peer-to-peer mesh network. Messages are relayed through nearby devices until they reach everyone.'}
              </p>

              <div className="space-y-3">
                <div className="flex items-start gap-3 p-3 rounded-lg bg-[hsl(var(--secondary))]">
                  <WifiOff className="h-5 w-5 text-[hsl(var(--primary))] flex-shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm font-medium">No Internet Required</p>
                    <p className="text-xs text-[hsl(var(--muted-foreground))]">
                      Works offline using Bluetooth Low Energy
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-3 p-3 rounded-lg bg-[hsl(var(--secondary))]">
                  <Radio className="h-5 w-5 text-[hsl(var(--primary))] flex-shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm font-medium">Store & Forward</p>
                    <p className="text-xs text-[hsl(var(--muted-foreground))]">
                      Messages are held and relayed to new peers automatically
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-3 p-3 rounded-lg bg-[hsl(var(--secondary))]">
                  <AlertTriangle className="h-5 w-5 text-amber-500 flex-shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm font-medium">Emergency Alerts</p>
                    <p className="text-xs text-[hsl(var(--muted-foreground))]">
                      Receive alerts with sound even when app is in background
                    </p>
                  </div>
                </div>
              </div>

              <Button onClick={handleEnableBluetooth} className="w-full" variant="primary">
                <Bluetooth className="h-4 w-4 mr-2" />
                Enable Bluetooth
              </Button>

              <Button onClick={handleSkip} variant="ghost" className="w-full text-sm">
                Skip for now (QR only)
              </Button>
            </CardContent>
          </Card>
        )}

        {status === 'checking' && (
          <Card>
            <CardContent className="py-8 text-center">
              <div className="animate-spin w-10 h-10 border-4 border-[hsl(var(--primary))] border-t-transparent rounded-full mx-auto mb-4" />
              <p className="text-sm">Checking Bluetooth support...</p>
            </CardContent>
          </Card>
        )}

        {status === 'requesting' && (
          <Card>
            <CardContent className="py-8 text-center">
              <Bluetooth className="w-12 h-12 text-blue-500 mx-auto mb-4 animate-pulse" />
              <p className="text-sm font-medium mb-2">Bluetooth Permission</p>
              <p className="text-xs text-[hsl(var(--muted-foreground))]">
                Please allow Bluetooth access when prompted
              </p>
            </CardContent>
          </Card>
        )}

        {status === 'success' && (
          <Card>
            <CardContent className="py-8 text-center space-y-4">
              <CheckCircle2 className="w-12 h-12 text-green-500 mx-auto" />
              <div>
                <p className="text-sm font-medium">You're on the Mesh!</p>
                <p className="text-xs text-[hsl(var(--muted-foreground))] mt-1">
                  You'll receive news and alerts from nearby devices
                </p>
              </div>
              <Button onClick={handleContinue} className="w-full" variant="primary">
                Continue to App
              </Button>
            </CardContent>
          </Card>
        )}

        {status === 'error' && (
          <Card>
            <CardContent className="py-6 space-y-4">
              <div className="text-center">
                <AlertTriangle className="w-12 h-12 text-amber-500 mx-auto mb-4" />
                <p className="text-sm font-medium">Bluetooth Unavailable</p>
                <p className="text-xs text-[hsl(var(--muted-foreground))] mt-1">
                  {errorMessage}
                </p>
              </div>

              <div className="bg-[hsl(var(--secondary))] rounded-lg p-3">
                <p className="text-xs text-[hsl(var(--muted-foreground))]">
                  You can still use MeshRelay with QR codes to share messages.
                </p>
              </div>

              <Button onClick={handleContinue} className="w-full" variant="primary">
                Continue with QR Only
              </Button>
            </CardContent>
          </Card>
        )}

        {/* Footer */}
        <p className="text-center text-[10px] text-[hsl(var(--muted-foreground))]">
          MeshRelay v1.0.0 • Privacy-First Offline Communication
        </p>
      </div>
    </div>
  )
}
