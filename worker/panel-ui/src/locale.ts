import { useSyncExternalStore } from 'react'

const language = () => document.documentElement.lang
function subscribe(render: () => void) {
  document.addEventListener('orchestra-locale', render)
  return () => document.removeEventListener('orchestra-locale', render)
}

export function usePanelLocale() {
  return useSyncExternalStore(subscribe, language)
}

export function label(zh: string, en: string) {
  return language() === 'en' ? en : zh
}
