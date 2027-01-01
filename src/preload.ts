import { useEffect, useRef } from 'react'
import { NORMAL_ROTATION, STEEL_ROTATION } from './circuitData'
import { preloadImages } from './images'
import { QUESTS } from './questData'
import type { WorldState } from './types'
import { vendorPictureItems } from './vendors'

/**
 * Fetches the pictures of the Circuit, Quests and Timed Vendors tabs in the background a moment after
 * start, so those tabs show their pictures at once instead of loading them on the first visit.
 */
export function usePreloadImages(ws: WorldState | undefined) {
  const done = useRef(false)
  useEffect(() => {
    if (done.current || !ws) return
    done.current = true
    const run = () => {
      preloadImages(NORMAL_ROTATION.flat().map((name) => ({ name })))
      preloadImages(STEEL_ROTATION.flat().map((n) => ({ name: `${n} Incarnon Genesis` })))
      preloadImages(QUESTS.map((q) => ({ name: q.name, wikiFile: q.wikiImage, preferWiki: true })))
      preloadImages(vendorPictureItems(ws))
    }
    const idle = (window as Window & { requestIdleCallback?: (cb: () => void) => number }).requestIdleCallback
    if (idle) idle(run)
    else window.setTimeout(run, 800)
  }, [ws])
}
