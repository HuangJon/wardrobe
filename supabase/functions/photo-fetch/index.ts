// Fetches a product or model photo from a shop's link for the signed-in person, so the app can store
// it like their own photos. Shops' image servers don't let web pages download photos directly; a
// server can. Only https, only public hosts, only images, at most 15 MB, and only for someone
// signed in: it is not an open proxy.
import { withSupabase } from 'npm:@supabase/server@1.10.0'

const ALLOWED_ORIGINS = ['https://huangjon.github.io', 'http://localhost:8080', 'http://127.0.0.1:8080']
const MAX = 15 * 1024 * 1024

function cors(req: Request) {
  const origin = req.headers.get('origin') || ''
  return {
    'access-control-allow-origin': ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
    'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info',
    'access-control-allow-methods': 'POST, OPTIONS',
    vary: 'origin',
  }
}
/** Refuses links to this machine, private networks and odd ports (no peeking inside networks). */
export function safeUrl(raw: string): URL | null {
  let u: URL
  try { u = new URL(raw) } catch { return null }
  if (u.protocol !== 'https:' || u.username || u.password || (u.port && u.port !== '443')) return null
  const h = u.hostname.toLowerCase()
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal') || !h.includes('.')) return null
  if (/^\d+\.\d+\.\d+\.\d+$/.test(h) || h.includes(':') || h.startsWith('[')) return null
  return u
}

const authed = withSupabase({ auth: 'user' }, async (req: Request) => {
  const headers = cors(req)
  let url: URL | null = null
  try { url = safeUrl((await req.json()).url) } catch { /* bad body */ }
  if (!url) return Response.json({ error: 'That isn’t a public https link.' }, { status: 400, headers })
  let res: Response
  try {
    res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(15000), headers: { accept: 'image/avif,image/webp,image/png,image/jpeg,image/*' } })
  } catch { return Response.json({ error: 'The shop didn’t answer.' }, { status: 502, headers }) }
  const finalUrl = safeUrl(res.url)
  const type = (res.headers.get('content-type') || '').split(';')[0].trim()
  if (!res.ok || !finalUrl) return Response.json({ error: 'The shop didn’t send the photo.' }, { status: 502, headers })
  if (!type.startsWith('image/') || type === 'image/svg+xml') return Response.json({ error: 'That link isn’t a photo.' }, { status: 415, headers })
  const size = Number(res.headers.get('content-length') || 0)
  if (size > MAX) return Response.json({ error: 'That photo is too large.' }, { status: 413, headers })
  const body = new Uint8Array(await res.arrayBuffer())
  if (body.length > MAX) return Response.json({ error: 'That photo is too large.' }, { status: 413, headers })
  return new Response(body, { headers: { ...headers, 'content-type': type, 'cache-control': 'no-store' } })
})

Deno.serve((req: Request) => (req.method === 'OPTIONS' ? new Response(null, { status: 204, headers: cors(req) }) : authed(req)))
