import type { PointerEvent } from 'react'
import { PANEL_BY_ID, type Col, type DashCtx, type DropSpot, type Placement } from './panels'
import type { Settings } from './store'
import { SectionChromeContext } from './ui'

export function WorldDashboard(props: {
  ctx: DashCtx
  placement: Placement
  dragging: string | null
  spot: DropSpot | null
  startDrag: (id: string, e: PointerEvent) => void
  updateSettings: (fn: (s: Settings) => Settings) => void
}) {
  const { ctx, placement, dragging, spot, updateSettings } = props
  const collapsed = new Set(ctx.settings.collapsed ?? [])

  const column = (col: Col) => (
    <div className={`dash-col dash-${col}${dragging ? ' dragging' : ''}`}>
      {placement[col].map((id) => {
        const panel = PANEL_BY_ID.get(id)
        // Cards with nothing to show (Baro while he is away) stay off the page.
        if (!panel || panel.hidden?.(ctx)) return null
        return (
          <div key={id} data-id={id} className={`dash-card${dragging === id ? ' is-dragging' : ''}${spot?.where === col && spot.before === id ? ' drop-before' : ''}`}>
            <SectionChromeContext.Provider
              value={{
                collapsed: collapsed.has(id),
                toggleCollapsed: () =>
                  updateSettings((s) => {
                    const c = new Set(s.collapsed ?? [])
                    if (c.has(id)) c.delete(id)
                    else c.add(id)
                    return { ...s, collapsed: [...c] }
                  }),
                onHandlePointerDown: (e) => props.startDrag(id, e),
              }}
            >
              {panel.render(ctx)}
            </SectionChromeContext.Provider>
          </div>
        )
      })}
      <div className={`dash-end${spot?.where === col && spot.before === null ? ' drop-before' : ''}`}>
        {placement[col].length === 0 ? <p className="muted small">Drag cards or tabs here.</p> : null}
      </div>
    </div>
  )

  return (
    <div className="dashboard">
      {column('left')}
      {column('main')}
    </div>
  )
}
