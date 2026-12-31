import { Droplets, Factory, Helicopter, Plane, TowerControl, Wind, Zap } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { ChartIcon, LayerIcon } from '../../../shared/viewer.ts'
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

export const chartIconLabels: Record<ChartIcon, TextKey> = {
  'civil-aerodrome': 'Civil aerodrome',
  'military-aerodrome': 'Military aerodrome',
  'emergency-aerodrome': 'Emergency aerodrome',
  heliport: 'Heliport',
  'rvr-site': 'RVR observation site',
  windsock: 'Windsock',
  ndb: 'NDB',
  vor: 'VOR',
  dme: 'DME',
  'vor-dme': 'VOR/DME',
  tacan: 'TACAN',
  vortac: 'VORTAC',
  'marker-beacon': 'Marker beacon',
  'compulsory-intersection': 'Compulsory intersection',
  'request-intersection': 'On-request intersection',
  'compulsory-fly-by': 'Compulsory fly-by waypoint',
  'request-fly-by': 'On-request fly-by waypoint',
  'request-fly-over': 'On-request fly-over waypoint',
  'compulsory-met-report': 'Compulsory ATS/MET report',
  'request-met-report': 'Non-compulsory ATS/MET report',
  faf: 'Final approach fix (FAF)',
  vdp: 'Visual descent point (VDP)',
  mapt: 'Missed approach point (MAPt)',
  obstacle: 'Obstacle',
  'lighted-obstacle': 'Lighted obstacle',
  'obstacle-group': 'Group of obstacles',
  'lighted-obstacle-group': 'Group of lighted obstacles',
  'wind-turbine': 'Wind turbine',
  tree: 'Tree',
}
