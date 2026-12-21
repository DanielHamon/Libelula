import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const repo = join(import.meta.dirname, '../../..')
const requests = { recover: 0, update: 0 }
let redirect = ''
const api = createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Headers', req.headers['access-control-request-headers'] || 'authorization, apikey, content-type, x-client-info')
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, OPTIONS')
  res.setHeader('Content-Type', 'application/json')
  if (req.method === 'OPTIONS') return res.end()
  if (req.url.startsWith('/auth/v1/recover?') && req.method === 'POST') {
    requests.recover++
    redirect = new URL(req.url, 'http://127.0.0.1').searchParams.get('redirect_to')
    return res.end('{}')
  }
  if (req.url === '/auth/v1/user' && req.method === 'PUT') {
    requests.update++
    const parts = []
    for await (const part of req) parts.push(part)
    assert.equal(JSON.parse(Buffer.concat(parts).toString()).password, 'new-synthetic-password')
    return res.end(JSON.stringify({ id: '00000000-0000-4000-8000-000000000001', email: 'test@example.test', aud: 'authenticated' }))
  }
  res.statusCode = 404
  res.end('{"message":"unexpected request"}')
})
await new Promise(resolve => api.listen(59998, '127.0.0.1', resolve))

const profile = mkdtempSync(join(tmpdir(), 'iabooks-recovery-chrome-'))
const vite = spawn('npm', ['run', 'dev', '--', '--host', '127.0.0.1', '--port', '5178'], {
  cwd: repo,
  env: { ...process.env, VITE_SUPABASE_URL: 'http://127.0.0.1:59998', VITE_SUPABASE_ANON_KEY: 'synthetic-anon' },
  stdio: 'ignore',
})
const chrome = spawn('google-chrome', ['--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
  '--remote-debugging-port=9227', `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' })
const delay = ms => new Promise(resolve => setTimeout(resolve, ms))
async function poll(fn, timeout = 15000) {
  const started = Date.now()
  while (Date.now() - started < timeout) {
    try { const result = await fn(); if (result) return result } catch { /* se espera el servidor */ }
    await delay(100)
  }
  throw new Error('Timed out')
}
try {
  await poll(async () => (await fetch('http://127.0.0.1:5178/login')).ok)
  const tab = await poll(async () => (await (await fetch('http://127.0.0.1:9227/json/list')).json()).find(x => x.type === 'page'))
  const ws = new WebSocket(tab.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject })
  let id = 0
  const pending = new Map()
  ws.onmessage = event => {
    const message = JSON.parse(event.data)
    if (message.id && pending.has(message.id)) { pending.get(message.id)(message); pending.delete(message.id) }
  }
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const next = ++id
    pending.set(next, m => m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result))
    ws.send(JSON.stringify({ id: next, method, params }))
  })
  const evaluate = async expression => {
    const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails))
    return result.result.value
  }
  const fill = async (selector, value) => evaluate(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});if(!el)return false;const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;setter.call(el,${JSON.stringify(value)});el.dispatchEvent(new Event('input',{bubbles:true}));return true})()`)
  await send('Page.enable')
  await send('Runtime.enable')
  await send('Page.navigate', { url: 'http://127.0.0.1:5178/login' })
  await poll(() => evaluate('document.body.innerText.includes("¿Olvidaste tu contraseña?")'))
  await evaluate('(()=>{[...document.querySelectorAll("button")].find(b=>b.textContent.includes("¿Olvidaste"))?.click()})()')
  await poll(() => evaluate('document.body.innerText.includes("Recuperar contraseña")'))
  assert(await fill('input[type="email"]', 'test@example.test'))
  await evaluate('(()=>{[...document.querySelectorAll("button")].find(b=>b.textContent.includes("Enviar enlace"))?.click()})()')
  await poll(() => evaluate('document.body.innerText.includes("Correo enviado")'))
  assert.equal(requests.recover, 1)
  assert.equal(redirect, 'http://127.0.0.1:5178/restablecer-contrasena')

  await send('Page.navigate', { url: redirect })
  await poll(() => evaluate('document.body.innerText.includes("El enlace venció")'))
  assert.equal(requests.update, 0)

  const storageKey = await evaluate('import("/src/lib/supabase.js").then(m=>m.supabase.auth.storageKey)')
  const session = { access_token: 'synthetic-session', refresh_token: 'synthetic-refresh', token_type: 'bearer',
    expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600,
    user: { id: '00000000-0000-4000-8000-000000000001', email: 'test@example.test', aud: 'authenticated' } }
  await evaluate(`localStorage.setItem(${JSON.stringify(storageKey)}, ${JSON.stringify(JSON.stringify(session))})`)
  await send('Page.reload', { ignoreCache: true })
  await poll(() => evaluate('document.querySelector("#nueva-contrasena") !== null'))
  assert(await fill('#nueva-contrasena', 'new-synthetic-password'))
  assert(await fill('#confirmar-contrasena', 'new-synthetic-password'))
  await evaluate('document.querySelector("form button[type=submit]").click()')
  await poll(() => evaluate('document.body.innerText.includes("Contraseña actualizada")'))
  assert.equal(requests.update, 1)
  assert.equal(await evaluate(`localStorage.getItem(${JSON.stringify(storageKey)})`), null)
  console.log('PASS navegador: redirección, enlace inválido, contraseña nueva y cierre de sesión')
  ws.close()
} finally {
  chrome.kill('SIGTERM')
  vite.kill('SIGTERM')
  api.close()
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 }) } catch { /* directorio temporal */ }
}
