import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { useEffect, useState } from 'react'
import type { InventoryOverlayPayload, Label } from './inventoryData'

// The in-game inventory prices: a transparent, click-through window over the game (placed by
// src-tauri/src/inventory.rs) with a small label in the top-right corner of every tile read.

function Tag({ l }: { l: Label }) {
  if (l.scanned) {
    return (
      <div className="ovi-label" style={{ left: `${(l.x + l.w) * 100}%`, top: `${l.y * 100}%`, fontSize: `${l.h * 100 * 0.11}vh` }}>
        <div className="ovi-tag ovi-scanned" title="Read by this scan">
          ✓{l.count > 1 ? <small> ×{l.count}</small> : null}
        </div>
      </div>
    )
  }
  return (
    <div className="ovi-label" style={{ left: `${(l.x + l.w) * 100}%`, top: `${l.y * 100}%`, fontSize: `${l.h * 100 * 0.11}vh` }}>
      <div className={`ovi-tag${l.tradable ? '' : ' ovi-na'}`}>
        {l.tradable ? (
          <>
            <span className="ovi-plat">
              {l.plat ?? '…'}
              {l.plat !== null ? <small>p</small> : null}
              {l.plat !== null && l.opening ? <small className="ovi-avg">avg open</small> : l.plat !== null && !l.live ? <small className="ovi-avg">avg</small> : null}
            </span>
            {l.ducats ? <span className="ovi-ducats">{l.ducats} d</span> : null}
            {l.count > 1 && l.plat !== null && !l.opening ? <span className="ovi-total">×{l.count} = {l.plat * l.count}p</span> : null}
          </>
        ) : (
          <span className="ovi-plat ovi-na-text">not tradable</span>
        )}
      </div>
    </div>
  )
}

export function InventoryOverlay() {
  const [data, setData] = useState<InventoryOverlayPayload | null>(null)
  useEffect(() => {
    document.documentElement.classList.add('overlay-window')
    invoke<InventoryOverlayPayload | null>('inventory_overlay_data').then((d) => d && setData(d)).catch(() => {})
    const off = listen<InventoryOverlayPayload>('inventory-overlay', (e) => setData(e.payload))
    return () => {
      void off.then((f) => f())
    }
  }, [])
  if (!data) return null
  return (
    <div className="ovi-layer">
      {data.labels.map((l, i) => (
        <Tag key={i} l={l} />
      ))}
    </div>
  )
}
