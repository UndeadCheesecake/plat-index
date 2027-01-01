import { invoke } from '@tauri-apps/api/core'

/**
 * Opens a page in the system browser. In the app this goes through the Rust side, which starts
 * the browser with a clean environment (see open_link); outside the app it opens a new tab.
 */
export function openExternal(url: string): void {
  if ('__TAURI_INTERNALS__' in window) {
    invoke('open_link', { url }).catch((e) => console.error('Could not open link', url, e))
  } else {
    window.open(url, '_blank', 'noopener')
  }
}
