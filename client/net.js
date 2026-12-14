// Where the live rooms are. On this machine's own server: right here. On the public site (Netlify), /api/door
// answers with this machine's current tunnel address, or { resting: true } when the machine is off.
// Returns the address to connect to, or null when the city is resting.
export async function serverBase() {
  try {
    const r = await fetch('/api/door', { cache: 'no-store' });
    const j = await r.json();
    if (j.url) return j.url.replace(/\/+$/, '');
    if (j.resting) return null;
  } catch { /* fall through */ }
  return location.origin;
}
