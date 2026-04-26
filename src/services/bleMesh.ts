// Re-export nativeMesh as bleMesh for backward compatibility
// The nativeMesh implementation uses Nearby Connections which works

import { nativeMesh } from './nativeMesh'
export type { MeshStatus } from './nativeMesh'

export const bleMesh = nativeMesh
