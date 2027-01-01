import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { InventoryOverlay } from './inventoryOverlay'
import { RewardOverlay } from './relicOverlay'
import { installPageDiagnostics } from './system'
import { RecoveryNotice } from './systemSettings'
import './styles.css'

installPageDiagnostics()

// The in-game relic price strip and inventory labels are windows of their own on the same page.
const overlay = new URLSearchParams(window.location.search).get('overlay')

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {overlay === 'inventory' ? (
      <InventoryOverlay />
    ) : overlay !== null ? (
      <RewardOverlay />
    ) : (
      <>
        <App />
        <RecoveryNotice />
      </>
    )}
  </StrictMode>,
)
