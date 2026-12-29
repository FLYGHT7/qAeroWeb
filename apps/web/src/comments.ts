import type { Bounds, Comment, CommentGeometry } from '../../../shared/viewer.ts'
import { proposeColors } from './symbology.ts'

/** What is being added: first its place on the map and then its text. */
export type CommentDraft =
  | { step: 'place' }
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

export function boundsOfComment({ coordinates: [longitude, latitude] }: CommentGeometry): Bounds {
  return [longitude, latitude, longitude, latitude]
}
