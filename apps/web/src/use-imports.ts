import { useCallback, useEffect, useRef, useState } from 'react'
import type { ImportResult } from '../../../shared/viewer.ts'
import { ApiError, importFile } from './api.ts'
import { messageOf } from './forms.tsx'
import { t } from './language.ts'

const maximumBytes = 25 * 1024 * 1024

interface State {
  /** The file being imported, and how many come after it. */
  busy: { name: string; left: number } | null
  done: { name: string; result: ImportResult }[]
  failed: { file: File; message: string }[]
  /** The ones that do not say which coordinate system they use. */
  waiting: { file: File; message: string }[]
}
const idle: State = { busy: null, done: [], failed: [], waiting: [] }

async function send(slug: string, file: File, epsg = ''): Promise<ImportResult> {
  if (file.size > maximumBytes) throw new ApiError(413, t('The file is larger than 25 MB. Simplify or split the layer.'))
  // A folder can be dropped too, but it has nothing to read.
  await file.slice(0, 1).arrayBuffer().catch(() => { throw new ApiError(422, t('It cannot be read. If it is a folder, drop its files instead.')) })
  return importFile(slug, file, epsg)
}

/** Imports files one by one. It outlives the Layers panel, so closing it does not hide what failed. */
export function useImports(slug: string, onImported: (result: ImportResult) => void) {
  const [state, setState] = useState(idle)
  const queue = useRef<File[]>([])
  const running = useRef(false)
  const latest = useRef(onImported)
  useEffect(() => { latest.current = onImported })

  const add = useCallback(async (files: readonly File[]) => {
    queue.current.push(...files)
    if (running.current || !files.length) return
    running.current = true
    setState(({ waiting }) => ({ ...idle, waiting }))
    for (let file = queue.current.shift(); file; file = queue.current.shift()) {
      const { name } = file
      const entry = { file, message: '' }
      setState((current) => ({ ...current, busy: { name, left: queue.current.length } }))
      try {
        const result = await send(slug, file)
        setState((current) => ({ ...current, done: [...current.done, { name, result }] }))
        latest.current(result)
      } catch (error) {
        entry.message = messageOf(error)
        const list = error instanceof ApiError && error.needsEpsg ? 'waiting' : 'failed'
        setState((current) => ({ ...current, [list]: [...current[list], entry] }))
      }
    }
    running.current = false
    setState((current) => ({ ...current, busy: null }))
  }, [slug])

  /** Takes a file out of the ones that wait for their code. */
  const skip = useCallback((file: File) => setState((current) => ({ ...current, waiting: current.waiting.filter((entry) => entry.file !== file) })), [])

  const sendWithCode = useCallback(async (file: File, epsg: string) => {
    const result = await send(slug, file, epsg)
    skip(file)
    setState((current) => ({ ...current, done: [...current.done, { name: file.name, result }] }))
    latest.current(result)
  }, [slug, skip])

  const dismiss = useCallback(() => { if (!running.current) setState(idle) }, [])
  return { ...state, add, skip, sendWithCode, dismiss }
}
export type Imports = ReturnType<typeof useImports>
