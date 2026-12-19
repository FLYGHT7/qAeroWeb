import { Droplets, Factory, Helicopter, Plane, TowerControl, Wind, Zap } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { LayerIcon } from '../../../shared/viewer.ts'

export const iconChoices: Record<LayerIcon, { label: string; Icon: LucideIcon }> = {
  plane: { label: 'Avión', Icon: Plane },
  helicopter: { label: 'Helicóptero', Icon: Helicopter },
  tower: { label: 'Torre de control', Icon: TowerControl },
  water: { label: 'Agua', Icon: Droplets },
  plant: { label: 'Central', Icon: Factory },
  wind: { label: 'Viento', Icon: Wind },
  energy: { label: 'Energía', Icon: Zap },
}
