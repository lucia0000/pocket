import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/figtree/wght.css'
import './styles/tokens.css'
import './styles/app.css'
import { applyTextSize, applyTheme } from './theme'
import { App } from './App'

applyTheme()
applyTextSize()
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
