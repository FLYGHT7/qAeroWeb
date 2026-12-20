const parameter = 'project'

/** The project named in the address, or '' if there is none. */
export const linkedProject = () => new URLSearchParams(location.search).get(parameter) ?? ''

export function projectLink(slug: string) {
  const url = new URL(location.pathname, location.origin)
  if (slug) url.searchParams.set(parameter, slug)
  return url.href
}

/** Keeps the address pointing at the open project, so that it can be shared or reloaded. */
export function rememberProject(slug: string) {
  if (linkedProject() !== slug) history.replaceState(null, '', projectLink(slug))
}
