export function formatSize (n?: number): string {
  if (!n && n !== 0) return '-'
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}

export function formatTime (s?: string): string {
  if (!s) return '-'
  const d = new Date(s)
  if (Number.isNaN(d.getTime())) return s
  const p = (x: number) => String(x).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

export function extLabel (ext?: string): string {
  return (ext || '.file').replace('.', '').toUpperCase().slice(0, 4)
}

export function truncate (s: string, n = 60): string {
  return s.length > n ? `${s.slice(0, n)}…` : s
}
