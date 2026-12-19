import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import './styles.css'
import 'cesium/Build/Cesium/Widgets/CesiumWidget/CesiumWidget.css'

createRoot(document.getElementById('root')!).render(<App />)
