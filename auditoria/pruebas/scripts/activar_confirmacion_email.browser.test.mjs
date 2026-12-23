import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const repo = join(import.meta.dirname, '../../..')
const counts = { prevalidate: 0, signup: 0, verify: 0, activate: 0 }
let signupRedirect = ''
const api = createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Headers', req.headers['access-control-request-headers'] || 'authorization, apikey, content-type, x-client-info')
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
  res.setHeader('Content-Type', 'application/json')
  if (req.method === 'OPTIONS') return res.end()
  if (req.url === '/functions/v1/prevalidar-token') { counts.prevalidate++; return res.end('{"valido":true}') }
  if (req.url.startsWith('/auth/v1/signup')) {
    counts.signup++
    const body=[]
    for await (const part of req) body.push(part)
    if (JSON.parse(Buffer.concat(body).toString()).email === 'limited@example.test') {
      res.statusCode = 429
      return res.end('{"code":"over_email_send_rate_limit","message":"email rate limit exceeded"}')
    }
    signupRedirect = new URL(req.url, 'http://127.0.0.1').searchParams.get('redirect_to')
    return res.end(JSON.stringify({ id: '00000000-0000-4000-8000-000000000001', email: 'fixture@example.test', identities: [], confirmation_sent_at: new Date().toISOString(), app_metadata: { provider: 'email', providers: ['email'] }, user_metadata: { nombre: 'Estudiante de prueba' }, aud: 'authenticated', created_at: new Date().toISOString() }))
  }
  if (req.url === '/auth/v1/user') return res.end(JSON.stringify({ id: '00000000-0000-4000-8000-000000000002', email: 'existing@example.test', email_confirmed_at: new Date().toISOString(), aud: 'authenticated', app_metadata: { provider: 'email', providers: ['email'] }, user_metadata: { nombre: 'Estudiante existente' }, created_at: new Date().toISOString() }))
  if (req.url.startsWith('/rest/v1/profiles?')) return res.end('[{"rol":"estudiante"}]')
  if (req.url === '/rest/v1/rpc/verificar_token') {
    counts.verify++
    const parts=[]
    for await (const part of req) parts.push(part)
    const code=JSON.parse(Buffer.concat(parts).toString()).p_token
    return res.end(JSON.stringify(code === 'INVALIDO' ? { valido: false, motivo: 'token_invalido' } : { valido: true, tipo: 'libro', libro_titulo: 'Libro sintético' }))
  }
  if (req.url === '/rest/v1/rpc/activar_token') { counts.activate++; return res.end('{"ok":true}') }
  res.statusCode = 404
  res.end('{"message":"unexpected request"}')
})
await new Promise(resolve => api.listen(59999, '127.0.0.1', resolve))

const profile = mkdtempSync(join(tmpdir(), 'iabooks-chrome-'))
const vite = spawn('npm', ['run', 'dev', '--', '--host', '127.0.0.1', '--port', '5179'], { cwd: repo, env: { ...process.env, VITE_SUPABASE_URL: 'http://127.0.0.1:59999', VITE_SUPABASE_ANON_KEY: 'synthetic-anon', VITE_TURNSTILE_SITE_KEY: 'synthetic-site' }, stdio: 'ignore' })
const chrome = spawn('google-chrome', ['--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--remote-debugging-port=9228', `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' })
const delay = ms => new Promise(resolve => setTimeout(resolve, ms))
async function poll(fn, timeout=15000) {
  const started = Date.now()
  while (Date.now()-started < timeout) { try { const result = await fn(); if(result) return result } catch {} await delay(100) }
  throw new Error('Timed out')
}
try {
  await poll(async () => (await fetch('http://127.0.0.1:5179/activar')).ok)
  const tab = await poll(async () => (await (await fetch('http://127.0.0.1:9228/json/list')).json()).find(x => x.type === 'page'))
  const ws = new WebSocket(tab.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => { ws.onopen=resolve; ws.onerror=reject })
  let id=0
  const pending=new Map()
  const requestedUrls=[]
  ws.onmessage=event => { const message=JSON.parse(event.data); if(message.method==='Network.requestWillBeSent') requestedUrls.push(message.params.request.url); if(message.id && pending.has(message.id)) { pending.get(message.id)(message); pending.delete(message.id) } }
  const send=(method,params={})=>new Promise((resolve,reject)=>{ const next=++id; pending.set(next,m=>m.error?reject(new Error(JSON.stringify(m.error))):resolve(m.result)); ws.send(JSON.stringify({id:next,method,params})) })
  const evaluate=async expression=>{ const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true}); if(r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails)); return r.result.value }
  await send('Page.enable')
  await send('Runtime.enable')
  await send('Network.enable')
  await send('Network.setBlockedURLs',{urls:['*supabase.co/*']})
  await send('Page.addScriptToEvaluateOnNewDocument',{source:'window.turnstile={render:(el,options)=>{setTimeout(()=>options.callback("synthetic-captcha"),0);return 1},remove:()=>{}}'})
  await send('Page.navigate',{url:'http://127.0.0.1:5179/activar'})
  await poll(()=>evaluate('document.body.innerText.includes("Activa tu libro")'))
  await poll(()=>evaluate('document.body.innerText.includes("Verificación de seguridad completada")'))
  const fill=async (selector,value)=>evaluate(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});if(!el)return false;const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;setter.call(el,${JSON.stringify(value)});el.dispatchEvent(new Event('input',{bubbles:true}));return true})()`)
  assert(await fill('input[placeholder^="Ej: TL-"]','TEST-CODE'))
  assert(await evaluate('(()=>{let b=[...document.querySelectorAll("button")].find(b=>b.textContent.includes("Continuar"));b.click();return true})()'))
  await poll(()=>evaluate('document.body.innerText.includes("Crear cuenta")'))
  assert(await fill('input[placeholder="Ej: María García"]','Estudiante de prueba'))
  assert(await fill('input[type="email"]','limited@example.test'))
  assert(await fill('input[type="password"]','synthetic-password'))
  await evaluate('(()=>{let b=[...document.querySelectorAll("button")].find(b=>b.textContent.includes("Crear cuenta y continuar"));b.click();return true})()')
  await poll(()=>evaluate('document.body.innerText.includes("Se alcanzó un límite temporal de registro o envío de correos")'))
  assert.equal(counts.verify,0)
  assert.equal(counts.activate,0)
  assert(await fill('input[type="email"]','fixture@example.test'))
  await evaluate('(()=>{let b=[...document.querySelectorAll("button")].find(b=>b.textContent.includes("Crear cuenta y continuar"));b.click();return true})()')
  await poll(()=>evaluate('document.body.innerText.includes("Revisa tu correo electrónico")'))
  const body=await evaluate('document.body.innerText')
  assert.match(body,/Tu código todavía no ha sido utilizado/)
  assert.match(body,/Si es posible crear una cuenta con este correo/)
  assert.doesNotMatch(body,/Hemos enviado un enlace/)
  assert.doesNotMatch(body,/No se pudo verificar el código/)
  assert(await evaluate('[...document.querySelectorAll("button")].some(b=>b.textContent.includes("Iniciar sesión"))'))
  assert.deepEqual(counts,{prevalidate:1,signup:2,verify:0,activate:0})
  assert.equal(signupRedirect, 'http://127.0.0.1:5179/confirmar-cuenta?registro=1')
  assert(requestedUrls.filter(url => /\/(auth|rest|functions)\/v1\//.test(url)).every(url => new URL(url).hostname === '127.0.0.1'))
  assert(!requestedUrls.some(url => url.includes('.supabase.co')))
  console.log('PASS navegador: prevalidación, registro sin sesión y pantalla de correo; sin RPC protegidas')
  await evaluate('(()=>{let b=[...document.querySelectorAll("button")].find(b=>b.textContent.includes("Recuperar contraseña"));b.click()})()')
  await poll(()=>evaluate('location.pathname === "/login" && location.search === "?recuperar=1"'))
  await poll(()=>evaluate('document.body.innerText.includes("Enviar enlace")'))
  console.log('PASS navegador: recuperación de contraseña accesible desde el resultado del registro')

  const storageKey=await evaluate('import("/src/lib/supabase.js").then(m=>m.supabase.auth.storageKey)')
  await send('Page.navigate',{url:'http://127.0.0.1:5179/confirmar-cuenta?registro=1#access_token=synthetic-session&refresh_token=synthetic-refresh&expires_in=3600&token_type=bearer&type=signup'})
  await poll(()=>evaluate('document.body.innerText.includes("¡Cuenta confirmada!")'))
  assert.match(await evaluate('document.body.innerText'),/el código aún no se ha utilizado/)
  await evaluate('(()=>{let b=[...document.querySelectorAll("button")].find(b=>b.textContent.includes("Iniciar sesión"));b.click()})()')
  await poll(()=>evaluate('location.pathname === "/login"'))
  console.log('PASS navegador: enlace confirmado muestra éxito y botón de inicio de sesión')
  await evaluate(`localStorage.setItem(${JSON.stringify(storageKey)},JSON.stringify({access_token:'synthetic-session',refresh_token:'synthetic-refresh',token_type:'bearer',expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,user:{id:'00000000-0000-4000-8000-000000000002',email:'existing@example.test',aud:'authenticated',app_metadata:{provider:'email',providers:['email']},user_metadata:{nombre:'Estudiante existente'}}}))`)
  await send('Page.navigate',{url:'http://127.0.0.1:5179/confirmar-cuenta?registro=1&error=access_denied&error_code=otp_expired'})
  await poll(()=>evaluate('document.body.innerText.includes("No se pudo confirmar la cuenta")'))
  assert(!await evaluate('document.body.innerText.includes("¡Cuenta confirmada!")'))
  console.log('PASS navegador: enlace expirado no muestra confirmación falsa')
  await send('Page.navigate',{url:'http://127.0.0.1:5179/activar'})
  await poll(()=>evaluate('document.body.innerText.includes("Activar otro libro")'))
  assert(await fill('input[placeholder^="Ej: TL-"]','INVALIDO'))
  await evaluate('(()=>{let b=[...document.querySelectorAll("button")].find(b=>b.textContent.includes("Continuar"));b.click()})()')
  await poll(()=>evaluate('document.body.innerText.includes("Código no válido. Verifica")'))
  assert.equal(counts.activate,0)
  assert(await fill('input[placeholder^="Ej: TL-"]','VALIDO'))
  await evaluate('(()=>{let b=[...document.querySelectorAll("button")].find(b=>b.textContent.includes("Continuar"));b.click()})()')
  await poll(()=>evaluate('document.body.innerText.includes("Confirmar activación")'))
  await evaluate('(()=>{let b=[...document.querySelectorAll("button")].find(b=>b.textContent.includes("Activar libro"));b.click()})()')
  await poll(()=>evaluate('document.body.innerText.includes("¡Libro activado!")'))
  assert.deepEqual(counts,{prevalidate:1,signup:2,verify:2,activate:1})
  console.log('PASS navegador: estudiante existente rechaza código inválido y activa código válido')
  ws.close()
} finally {
  chrome.kill('SIGTERM')
  vite.kill('SIGTERM')
  api.close()
  try { rmSync(profile,{recursive:true,force:true,maxRetries:8,retryDelay:100}) } catch {}
}
