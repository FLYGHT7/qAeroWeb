import { Droplets, Factory, Helicopter, Plane, TowerControl, Wind, Zap } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { LayerIcon } from '../../../shared/viewer.ts'
import type { TextKey } from './language.ts'

export const iconChoices: Record<LayerIcon, { label: TextKey; Icon: LucideIcon }> = {
  plane: { label: 'Plane', Icon: Plane },
  helicopter: { label: 'Helicopter', Icon: Helicopter },
  tower: { label: 'Control tower', Icon: TowerControl },
  water: { label: 'Water', Icon: Droplets },
  plant: { label: 'Power plant', Icon: Factory },
  wind: { label: 'Wind', Icon: Wind },
  energy: { label: 'Energy', Icon: Zap },
}
