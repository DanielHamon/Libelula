import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'

function leerEnlacePendiente() {
  const parametros = new URLSearchParams(window.location.search)
  const fragmento = new URLSearchParams(window.location.hash.slice(1))
  return {
    tokenHash: parametros.get('token_hash') || fragmento.get('token_hash'),
    tipo: parametros.get('type') || fragmento.get('type'),
    tokenEnFragmento: fragmento.has('token_hash'),
  }
}

export default function RestablecerContrasena() {
  const navigate = useNavigate()
  const [enlace] = useState(leerEnlacePendiente)
  const [estado, setEstado] = useState(() => enlace.tokenHash ? enlace.tipo === 'recovery' ? 'pendiente' : 'invalido' : 'comprobando')
  const [contrasena, setContrasena] = useState('')
  const [confirmacion, setConfirmacion] = useState('')
  const [error, setError] = useState('')
  const tokenPendiente = useRef(enlace.tokenHash)

  useEffect(() => {
    let activo = true
    if (enlace.tokenHash) {
      const url = new URL(window.location.href)
      url.searchParams.delete('token_hash')
      url.searchParams.delete('type')
      if (enlace.tokenEnFragmento) url.hash = ''
      window.history.replaceState(window.history.state, '', url)
      return () => { activo = false }
    }
    const { data: { subscription } } = supabase.auth.onAuthStateChange((evento, sesion) => {
      if (activo && sesion && (evento === 'PASSWORD_RECOVERY' || evento === 'SIGNED_IN' || evento === 'INITIAL_SESSION')) {
        setEstado('listo')
      }
    })
    supabase.auth.getSession().then(({ data, error: sessionError }) => {
      if (!activo) return
      setEstado(actual => !sessionError && data.session ? 'listo' : actual === 'listo' ? actual : 'invalido')
    }).catch(() => {
      if (activo) setEstado(actual => actual === 'listo' ? actual : 'invalido')
    })
    return () => { activo = false; subscription.unsubscribe() }
  }, [enlace.tokenHash, enlace.tokenEnFragmento])

  async function verificarEnlace() {
    const tokenHash = tokenPendiente.current
    if (!tokenHash) return
    tokenPendiente.current = null
    setEstado('comprobando')
    try {
      const { data, error: verifyError } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: 'recovery' })
      setEstado(!verifyError && data.session ? 'listo' : 'invalido')
    } catch {
      setEstado('invalido')
    }
  }

  async function guardar(e) {
    e.preventDefault()
    setError('')
    if (contrasena !== confirmacion) {
      setError('Las contraseñas no coinciden.')
      return
    }
    setEstado('guardando')
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password: contrasena })
      if (updateError) {
        setError('No se pudo actualizar la contraseña. Comprueba sus requisitos e intenta de nuevo.')
        setEstado('listo')
        return
      }
      setContrasena('')
      setConfirmacion('')
      await supabase.auth.signOut({ scope: 'local' })
      navigate('/login?contrasena_actualizada=1', { replace: true })
    } catch {
      setError('No se pudo completar la recuperación. Intenta de nuevo.')
      setEstado('listo')
    }
  }

  return <main style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: '#f3f6fc', padding: 24, fontFamily: 'Nunito, sans-serif' }}>
    <section style={{ width: '100%', maxWidth: 420, background: '#fff', borderRadius: 18, padding: 32, boxShadow: '0 12px 36px #1f29371a' }}>
      <h1 style={{ marginTop: 0, fontSize: 26, color: '#1f2937' }}>Restablecer contraseña</h1>
      {estado === 'comprobando' && <p role="status">Verificando el enlace…</p>}
      {estado === 'pendiente' && <>
        <p>Confirma que quieres restablecer la contraseña de tu cuenta.</p>
        <button type="button" onClick={verificarEnlace}>Continuar con el restablecimiento</button>
      </>}
      {estado === 'invalido' && <>
        <p role="alert">El enlace venció o no es válido. Solicita uno nuevo desde el inicio de sesión.</p>
        <Link to="/login">Volver al inicio de sesión</Link>
      </>}
      {(estado === 'listo' || estado === 'guardando') && <form onSubmit={guardar}>
        <p style={{ color: '#6b7280' }}>Escribe una contraseña nueva para tu cuenta.</p>
        <label htmlFor="nueva-contrasena" style={{ display: 'block', marginBottom: 6 }}>Nueva contraseña</label>
        <input id="nueva-contrasena" type="password" autoComplete="new-password" required minLength={6}
          value={contrasena} onChange={e => setContrasena(e.target.value)}
          style={{ width: '100%', boxSizing: 'border-box', padding: 12, marginBottom: 16 }} />
        <label htmlFor="confirmar-contrasena" style={{ display: 'block', marginBottom: 6 }}>Confirmar contraseña</label>
        <input id="confirmar-contrasena" type="password" autoComplete="new-password" required minLength={6}
          value={confirmacion} onChange={e => setConfirmacion(e.target.value)}
          style={{ width: '100%', boxSizing: 'border-box', padding: 12, marginBottom: 16 }} />
        {error && <p role="alert" style={{ color: '#dc2626' }}>{error}</p>}
        <button type="submit" disabled={estado === 'guardando'}
          style={{ width: '100%', padding: 13, border: 0, borderRadius: 10, background: '#2563eb', color: '#fff', fontWeight: 700, cursor: 'pointer' }}>
          {estado === 'guardando' ? 'Guardando…' : 'Guardar contraseña'}
        </button>
      </form>}
    </section>
  </main>
}
