import { Router } from 'express'
import type pg from 'pg'
import { maximumCommentText, maximumComments, maximumSketchPoints } from '../../../shared/viewer.ts'
import type { Comment, CommentGeometry, Position } from '../../../shared/viewer.ts'
import { requireAccess } from './access.ts'
import { currentUser } from './auth.ts'
import { inTransaction } from './db.ts'
import { asRecord, asUuid, HttpError } from './http.ts'
import { lockProject } from './layers.ts'

const columns = `c.id, json_build_object('id', u.id, 'name', u.name) AS author, c.text, c.geometry,
  c.created_at AS "createdAt", c.edited_at AS "editedAt"`

/** A sketch can go without text. */
function asText(value: unknown, type: CommentGeometry['type']): string {
  const text = typeof value === 'string' ? value.replace(/\r\n?/g, '\n').trim() : undefined
  if (text === undefined || text.length > maximumCommentText || text.includes('\0') || !text.isWellFormed()) {
    throw new HttpError(422, { key: 'A comment can have up to {maximum} characters.', params: { maximum: maximumCommentText } })
  }
  if (!text && type === 'Point') throw new HttpError(422, 'Write the comment.')
  return text
}

function asPosition(value: unknown): Position {
  if (Array.isArray(value) && value.length === 2 && value.every(Number.isFinite)) {
    const [longitude, latitude] = value as Position
    if (Math.abs(longitude) <= 180 && Math.abs(latitude) <= 90) return [longitude, latitude]
  }
  throw new HttpError(422, 'The place of the comment is not valid.')
}

function asGeometry(value: unknown): CommentGeometry {
  const { type, coordinates } = asRecord(value)
  if (type === 'Point') return { type, coordinates: asPosition(coordinates) }
  if (type === 'MultiLineString' && Array.isArray(coordinates) && coordinates.length) {
    const strokes = coordinates as unknown[]
    const points = strokes.reduce((total: number, stroke) => total + (Array.isArray(stroke) && stroke.length > 1 ? stroke.length : Infinity), 0)
    if (points <= maximumSketchPoints) return { type, coordinates: strokes.map((stroke) => (stroke as unknown[]).map(asPosition)) }
  }
  throw new HttpError(422, 'The place of the comment is not valid.')
}

/** Reading and writing them needs the same access: they are for the people working on the project. */
export function createCommentsRouter(pool: pg.Pool) {
  const router = Router()

  router.get('/:slug/comments', async (req, res) => {
    const slug = await requireAccess(pool, currentUser(res), req.params.slug, 'comment')
    const { rows } = await pool.query<Comment>(
      `SELECT ${columns} FROM comments c JOIN users u ON u.id = c.user_id WHERE c.project_slug = $1 ORDER BY c.created_at, c.id`, [slug],
    )
    res.json(rows)
  })

  router.post('/:slug/comments', async (req, res) => {
    const user = currentUser(res)
    const slug = await requireAccess(pool, user, req.params.slug, 'comment')
    const body = asRecord(req.body)
    const geometry = asGeometry(body.geometry)
    const text = asText(body.text, geometry.type)
    const comment = await inTransaction(pool, async (db) => {
      await lockProject(db, slug)
      const { rows: [{ count }] } = await db.query<{ count: number }>('SELECT count(*)::int AS count FROM comments WHERE project_slug = $1', [slug])
      if (count >= maximumComments) {
        throw new HttpError(422, { key: 'A project can have up to {maximum} comments.', params: { maximum: maximumComments } })
      }
      const { rows: [saved] } = await db.query<Comment>(
        `WITH c AS (INSERT INTO comments (project_slug, user_id, text, geometry) VALUES ($1, $2, $3, $4) RETURNING *)
         SELECT ${columns} FROM c JOIN users u ON u.id = c.user_id`, [slug, user.id, text, geometry],
      )
      return saved
    })
    res.status(201).json(comment)
  })

  /** The comment, who wrote it and its kind, if it is still in the project. */
  async function find(slug: string, id: unknown) {
    const { rows: [comment] } = await pool.query<{ id: string; author: string; type: CommentGeometry['type'] }>(
      "SELECT id, user_id AS author, geometry->>'type' AS type FROM comments WHERE project_slug = $1 AND id = $2", [slug, asUuid(id)],
    )
    if (!comment) throw new HttpError(404, 'This comment no longer exists.')
    return comment
  }

  router.patch('/:slug/comments/:id', async (req, res) => {
    const user = currentUser(res)
    const { id, author, type } = await find(await requireAccess(pool, user, req.params.slug, 'comment'), req.params.id)
    if (author !== user.id) throw new HttpError(403, 'Only its author can change a comment.')
    const { rows: [comment] } = await pool.query<Comment>(
      `WITH c AS (UPDATE comments SET text = $2, edited_at = now() WHERE id = $1 RETURNING *)
       SELECT ${columns} FROM c JOIN users u ON u.id = c.user_id`, [id, asText(asRecord(req.body).text, type)],
    )
    if (!comment) throw new HttpError(404, 'This comment no longer exists.')
    res.json(comment)
  })

  // Whoever can edit the project also removes the comments of others.
  router.delete('/:slug/comments/:id', async (req, res) => {
    const user = currentUser(res)
    const slug = await requireAccess(pool, user, req.params.slug, 'comment')
    const { id, author } = await find(slug, req.params.id)
    if (author !== user.id) await requireAccess(pool, user, slug, 'edit')
    await pool.query('DELETE FROM comments WHERE id = $1', [id])
    res.sendStatus(204)
  })

  return router
}
