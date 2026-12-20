import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import { startLanguage } from './language.ts'
import './styles.css'
import 'cesium/Build/Cesium/Widgets/CesiumWidget/CesiumWidget.css'

startLanguage()
createRoot(document.getElementById('root')!).render(<App />)
