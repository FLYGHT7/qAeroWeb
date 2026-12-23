import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import { loadIonToken } from './ion.ts'
import { startLanguage } from './language.ts'
import './styles.css'
import 'cesium/Build/Cesium/Widgets/CesiumWidget/CesiumWidget.css'

startLanguage()
void loadIonToken()
createRoot(document.getElementById('root')!).render(<App />)
