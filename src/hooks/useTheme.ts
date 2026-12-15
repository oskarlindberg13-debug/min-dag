import { useCallback, useEffect, useState } from 'react'
import { KEYS, readStored, writeStored } from '../lib/storage'

export type Theme = 'light' | 'dark'

function systemTheme(): Theme {
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

export function useTheme() {
  const [stored, setStored] = useState<Theme | null>(() => readStored<Theme | null>(KEYS.theme, null))
  const [system, setSystem] = useState<Theme>(systemTheme)

  const theme: Theme = stored ?? system

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = () => setSystem(media.matches ? 'dark' : 'light')
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [])

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    document.documentElement.style.colorScheme = theme
  }, [theme])

  const setTheme = useCallback((next: Theme) => {
    setStored(next)
    writeStored(KEYS.theme, next)
  }, [])

  const useSystem = useCallback(() => {
    setStored(null)
    try {
      localStorage.removeItem(KEYS.theme)
    } catch {
      /* ignore */
    }
    setSystem(systemTheme())
  }, [])

  return { theme, setTheme, useSystem, followsSystem: stored === null }
}
