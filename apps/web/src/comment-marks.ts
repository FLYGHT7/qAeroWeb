import { Cartesian2, Cartesian3, Color, HeightReference, LabelStyle, PolylineOutlineMaterialProperty, VerticalOrigin } from 'cesium'
import type { CustomDataSource } from 'cesium'
import type { Comment, CommentGeometry } from '../../../shared/viewer.ts'
import { excerpt } from './comments.ts'

/** What the map shows of the comments. */
export interface CommentMarks {
  /** The visible ones, with the color of their author. */
  comments: readonly (Comment & { color: string })[]
  chosen: string | null
  /** The one being written. */
  draft: CommentGeometry | null
}

const draftId = 'draft'
const draftColor = '#ffffff'
/** Cesium does not redraw an entity that is replaced by another one with the same id. */
let drawings = 0

/** A speech bubble that points to its place. The drawing has twice the resolution. */
function drawBubble(color: string, chosen: boolean): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 60
  const context = canvas.getContext('2d')!
  context.beginPath()
  context.roundRect(4, 4, 52, 38, 12)
  context.moveTo(21, 40)
  context.lineTo(30, 56)
  context.lineTo(39, 40)
  context.lineJoin = 'round'
  context.strokeStyle = chosen ? '#ffffff' : '#17171b'
  context.lineWidth = chosen ? 8 : 5
  context.stroke()
  context.fillStyle = color
  context.fill()
  context.fillStyle = '#17171b'
  for (const x of [18, 30, 42]) {
    context.beginPath()
    context.arc(x, 23, 3.5, 0, 7)
    context.fill()
  }
  return canvas
}

/** The comment that an entity of these marks belongs to. */
export const commentOf = (entity: { id: string }): string | null => entity.id.startsWith(draftId) ? null : entity.id.split(':')[0]

export function drawComments({ entities }: CustomDataSource, { comments, chosen, draft }: CommentMarks) {
  const drawing = ++drawings
  entities.suspendEvents()
  entities.removeAll()
  const add = (id: string, geometry: CommentGeometry, color: string, text: string) => {
    const isChosen = id === chosen || id === draftId
    const strokes = geometry.type === 'Point' ? [] : geometry.coordinates
    const place = geometry.type === 'Point' ? geometry.coordinates : strokes[0]?.[0]
    if (!place) return
    for (const [index, stroke] of strokes.entries()) {
      entities.add({
        id: `${id}:${drawing}:${index}`,
        polyline: {
          positions: stroke.map((point) => Cartesian3.fromDegrees(...point)), clampToGround: true, width: isChosen ? 9 : 6,
          material: new PolylineOutlineMaterialProperty({
            color: Color.fromCssColorString(color), outlineWidth: isChosen ? 4 : 2,
            outlineColor: Color.fromCssColorString(isChosen && id !== draftId ? '#ffffff' : '#17171b'),
          }),
        },
      })
    }
    if (strokes.length && !text) return
    entities.add({
      id: `${id}:${drawing}`,
      position: Cartesian3.fromDegrees(...place),
      billboard: strokes.length ? undefined : {
        image: drawBubble(color, isChosen), width: 30, height: 30, verticalOrigin: VerticalOrigin.BOTTOM, heightReference: HeightReference.CLAMP_TO_GROUND,
      },
      label: text ? {
        text: excerpt(text), font: '600 12px sans-serif', style: LabelStyle.FILL, fillColor: Color.WHITE,
        showBackground: true, backgroundColor: Color.fromCssColorString(isChosen ? '#0059b3' : '#1c1c20').withAlpha(0.88), backgroundPadding: new Cartesian2(7, 5),
        verticalOrigin: VerticalOrigin.TOP, pixelOffset: new Cartesian2(0, 5), heightReference: HeightReference.CLAMP_TO_GROUND,
      } : undefined,
    })
  }
  for (const { id, geometry, color, text } of comments) add(id, geometry, color, text)
  if (draft) add(draftId, draft, draftColor, '')
  entities.resumeEvents()
}
