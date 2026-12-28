export type ThemeChoice = 'phone' | 'light' | 'dark'
const KEY = 'pocket-theme'
const phone = window.matchMedia('(prefers-color-scheme: dark)')

export function themeChoice(): ThemeChoice {
  const v = localStorage.getItem(KEY)
  return v === 'light' || v === 'dark' ? v : 'phone'
}
export function applyTheme() {
  const choice = themeChoice()
  const theme = choice === 'phone' ? (phone.matches ? 'dark' : 'light') : choice
  document.documentElement.dataset.theme = theme
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', theme === 'dark' ? '#171412' : '#f5efec')
}
export function setTheme(choice: ThemeChoice) {
  localStorage.setItem(KEY, choice)
  applyTheme()
}
phone.addEventListener('change', applyTheme)
