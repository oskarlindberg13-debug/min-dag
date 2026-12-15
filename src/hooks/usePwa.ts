import { useSyncExternalStore } from 'react'
import {
  applyUpdate,
  dismissUpdate,
  getPwaServerSnapshot,
  getPwaSnapshot,
  subscribePwa,
} from '../lib/pwa'

/**
 * Reads the app-wide PWA state (online, update waiting) in a component.
 * The store lives in `src/lib/pwa.ts` so one subscription serves the whole
 * page instead of one per component.
 */
export function usePwa() {
  const snapshot = useSyncExternalStore(
    subscribePwa,
    getPwaSnapshot,
    getPwaServerSnapshot,
  )
  return {
    online: snapshot.online,
    updateReady: snapshot.updateReady,
    showUpdate: snapshot.updateReady && !snapshot.dismissed,
    applyUpdate,
    dismissUpdate,
  }
}
