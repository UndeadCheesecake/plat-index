/**
 * Mouse-wheel scrolling for the page. WebKitGTK either jumps a whole step at once (smooth scrolling
 * off) or eases in so slowly that the first moment feels like lag (smooth scrolling on). This starts
 * moving on the same frame as the wheel click and glides to the target in about a tenth of a second.
 * Touchpads send many small pixel steps and are left to the webview, which already handles them well.
 */
export function smoothWheel(el: HTMLElement): () => void {
  let target = el.scrollTop
  let from = el.scrollTop
  let start = 0
  let frame = 0
  const DURATION = 110

  const step = (t: number) => {
    const p = Math.min(1, (t - start) / DURATION)
    const eased = 1 - Math.pow(1 - p, 3)
    el.scrollTop = from + (target - from) * eased
    frame = p < 1 ? requestAnimationFrame(step) : 0
  }

  const onWheel = (e: WheelEvent) => {
    if (e.ctrlKey || e.shiftKey || e.deltaX !== 0) return
    // Pixel deltas below a wheel notch come from touchpads: let them through.
    if (e.deltaMode === 0 && Math.abs(e.deltaY) < 50) return
    // Let inner scrollers (tables, lists) take the wheel while they can still move.
    for (let n = e.target as HTMLElement | null; n && n !== el; n = n.parentElement) {
      if (n.scrollHeight > n.clientHeight + 1) {
        const style = getComputedStyle(n).overflowY
        if ((style === 'auto' || style === 'scroll') && ((e.deltaY > 0 && n.scrollTop + n.clientHeight < n.scrollHeight - 1) || (e.deltaY < 0 && n.scrollTop > 0))) return
      }
    }
    e.preventDefault()
    const px = e.deltaMode === 1 ? e.deltaY * 40 : e.deltaMode === 2 ? e.deltaY * el.clientHeight : e.deltaY
    const max = el.scrollHeight - el.clientHeight
    const base = frame ? target : el.scrollTop
    target = Math.max(0, Math.min(max, base + px))
    from = el.scrollTop
    start = performance.now()
    if (!frame) {
      // Move a first slice right away so the wheel click answers at once.
      el.scrollTop = from + (target - from) * 0.35
      from = el.scrollTop
      frame = requestAnimationFrame(step)
    }
  }
  el.addEventListener('wheel', onWheel, { passive: false })
  return () => {
    el.removeEventListener('wheel', onWheel)
    cancelAnimationFrame(frame)
  }
}
