// The renderer and host both check destinations. Model-provided command URIs,
// executable schemes and network file shares must never reach VS Code.
export function linkKind(value: string) {
  if (!value || value.trim() !== value || /[\u0000-\u001f\u007f]/.test(value))
    return
  if (/^https?:\/\//i.test(value)) {
    try {
      if (new URL(value).hostname) return 'external'
    } catch {}
    return
  }
  if (/^mailto:[^?\s]+@[^?\s]+/i.test(value)) return 'external'
  if (/^[\w.-]+\.[\w-]+:\d+(?::\d+)?$/.test(value)) return 'file'
  if (/^file:\/\/\//i.test(value)) return 'file'
  if (/^[a-z]:[\\/]/i.test(value)) return 'file'
  if (/^(?:[a-z][a-z0-9+.-]*:|[\\/]{2}|[?#])/i.test(value)) return
  return 'file'
}
