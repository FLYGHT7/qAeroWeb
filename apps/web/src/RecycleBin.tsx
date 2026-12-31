import { useEffect, useState } from 'react'
import { recycleBinDays } from '../../../shared/viewer.ts'
import type { DeletedProject, ViewerProject } from '../../../shared/viewer.ts'
import { listDeletedProjects, restoreProject } from './api.ts'
import { messageOf } from './forms.tsx'
import { t } from './language.ts'

/** The projects this account deleted, or all of them for an Admin. */
export function RecycleBin({ onRestored }: { onRestored: (project: ViewerProject) => void }) {
  const [projects, setProjects] = useState<DeletedProject[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const abort = new AbortController()
    void listDeletedProjects(abort.signal).then(setProjects).catch((reason) => {
      if (!abort.signal.aborted) setError(messageOf(reason))
    })
    return () => abort.abort()
  }, [])

  async function restore(slug: string) {
    setBusy(true)
    setError('')
    try {
      onRestored(await restoreProject(slug))
    } catch (reason) {
      setError(messageOf(reason))
      setBusy(false)
    }
  }

  return (
    <section>
      <h3>{t('Recycle bin')}</h3>
      <p>{projects?.length === 0 ? t('It is empty.') : t('Deleted projects stay here for {days} days. Restoring one brings back its layers, its link and who had access.', { days: recycleBinDays })}</p>
      <ul className="entries">
        {projects?.map(({ slug, name, daysLeft }) => (
          <li key={slug} className="member">
            <span>{name}<small>{daysLeft === 1 ? t('Last day') : t('{count} days left', { count: daysLeft })}</small></span>
            <button type="button" disabled={busy} aria-label={t('Restore {name}', { name })} onClick={() => void restore(slug)}>{t('Restore')}</button>
          </li>
        ))}
      </ul>
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  )
}
