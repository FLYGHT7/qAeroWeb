import { useEffect, useRef, useState } from 'react'

const isFileInput = (target: EventTarget | null) => target instanceof HTMLInputElement && target.type === 'file'

/** Takes the files dropped anywhere on the page. Says whether some are over it now. */
export function useFileDrop(active: boolean, onFiles: (files: File[]) => void): boolean {
  const [over, setOver] = useState(false)
  const latest = useRef(onFiles)
  useEffect(() => { latest.current = onFiles })

  useEffect(() => {
    if (!active) return
    const listening = new AbortController()
    let timer = 0
    function leave() {
      clearTimeout(timer)
      setOver(false)
    }
    window.addEventListener('dragover', (event) => {
      if (!event.dataTransfer?.types.includes('Files')) return
      // A file field takes its own files.
      if (isFileInput(event.target)) return leave()
      event.preventDefault()
      event.dataTransfer.dropEffect = 'copy'
      setOver(true)
      // It repeats while they are over the page, and not all browsers say when they leave.
      clearTimeout(timer)
      timer = window.setTimeout(leave, 600)
    }, listening)
    window.addEventListener('drop', (event) => {
      leave()
      if (!event.dataTransfer?.types.includes('Files') || isFileInput(event.target)) return
      event.preventDefault()
      latest.current([...event.dataTransfer.files])
    }, listening)
    return () => { listening.abort(); leave() }
  }, [active])
  return over
}
