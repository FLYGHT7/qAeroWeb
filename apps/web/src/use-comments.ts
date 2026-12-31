import { useCallback, useEffect, useRef, useState } from 'react'
import type { Comment } from '../../../shared/viewer.ts'
import { listComments } from './api.ts'
import { messageOf } from './forms.tsx'

/** The comments of the open project, from oldest to newest. They are only requested when `allowed`. */
export function useComments(slug: string, allowed: boolean) {
  const [comments, setComments] = useState<Comment[]>([])
  const [error, setError] = useState('')
  const pending = useRef<AbortController | null>(null)

  /** Asks for them again. Only the last answer counts. */
  const load = useCallback(async () => {
    pending.current?.abort()
    if (!allowed) return
    const abort = pending.current = new AbortController()
    try {
      const list = await listComments(slug, abort.signal)
      if (abort.signal.aborted) return
      setComments(list)
      setError('')
    } catch (reason) {
      if (!abort.signal.aborted) setError(messageOf(reason))
    }
  }, [slug, allowed])

  useEffect(() => {
    void load()
    return () => pending.current?.abort()
  }, [load])

  return { comments, error, load }
}
