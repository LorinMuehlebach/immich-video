// Clip ids. crypto.randomUUID only exists on HTTPS; the editor also runs on plain-HTTP LAN
// addresses, where getRandomValues still works.
export function newId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}
