/** Escapes text for HTML email bodies, so names typed into the app stay text. */
export function escapeHtml(v: string | number | null | undefined): string {
  return String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))
}
