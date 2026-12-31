import { maximumSketchPoints } from '../../../shared/viewer.ts'
import type { Bounds, Comment, CommentGeometry, Position } from '../../../shared/viewer.ts'
import { proposeColors } from './symbology.ts'

/** What is being added: first its place on the map and then its text. */
export type CommentDraft =
  | { step: 'place' }
  /** `full`: the last stroke did not fit. */
  | { step: 'sketch'; strokes: Position[][]; full: boolean }
  | { step: 'write'; geometry: CommentGeometry; text: string }

export interface CommentAuthor {
  id: string
  name: string
  color: string
  comments: number
}

/** Who has commented, from the first one to arrive. Each one has a color. */
export function authorsOf(comments: readonly Comment[]): CommentAuthor[] {
  const authors = new Map<string, CommentAuthor>()
  for (const { author: { id, name } } of comments) {
    const author = authors.get(id)
    if (author) author.comments++
    else authors.set(id, { id, name, color: '', comments: 1 })
  }
  const colors = proposeColors([...authors.keys()])
  return [...authors.values()].map((author) => ({ ...author, color: colors[author.id] }))
}

const maximumLine = 26
const maximumLines = 3

/** The start of a comment, in short lines, to write it on the map. The panel has the whole text. */
export function excerpt(text: string): string {
  const lines: string[] = []
  let line = ''
  for (const word of text.split(/\s+/).flatMap((part) => part.match(new RegExp(`.{1,${maximumLine}}`, 'gu')) ?? [])) {
    if (line && line.length + 1 + word.length > maximumLine) {
      lines.push(line)
      line = word
    } else line = line ? `${line} ${word}` : word
  }
  if (line) lines.push(line)
  return lines.length > maximumLines ? `${lines.slice(0, maximumLines).join('\n')}…` : lines.join('\n')
}

export function boundsOfComment({ type, coordinates }: CommentGeometry): Bounds {
  const points = type === 'Point' ? [coordinates] : coordinates.flat()
  const [longitudes, latitudes] = [0, 1].map((axis) => points.map((point) => point[axis]))
  return [Math.min(...longitudes), Math.min(...latitudes), Math.max(...longitudes), Math.max(...latitudes)]
}

/** About ten centimeters. */
const round = (degrees: number) => Math.round(degrees * 1e6) / 1e6

/** Adds a stroke, unless the sketch would have too many points. */
export function addStroke(draft: CommentDraft | null, stroke: readonly Position[]): CommentDraft | null {
  if (draft?.step !== 'sketch') return draft
  const strokes = [...draft.strokes, stroke.map(([longitude, latitude]): Position => [round(longitude), round(latitude)])]
  return strokes.flat().length > maximumSketchPoints ? { ...draft, full: true } : { step: 'sketch', strokes, full: false }
}
