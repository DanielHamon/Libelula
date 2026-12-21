import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useWindowWidth } from '../hooks/useWindowWidth'

const C = { primary: '#2563EB', text: '#1F2937', textLight: '#6B7280', border: '#E5E7EB' }

const buttonStyle = { width: '100%', minHeight: 50, padding: '15px 28px', border: 0, borderRadius: 12,
  background: C.primary, color: '#fff', fontSize: 16, fontWeight: 700, fontFamily: 'Nunito',
  cursor: 'pointer', textAlign: 'center', boxSizing: 'border-box', display: 'block', textDecoration: 'none' }

function PasswordField({ id, label, value, onChange }) {
  const [visible, setVisible] = useState(false)
  const [focused, setFocused] = useState(false)
  return <div style={{ marginBottom: 16 }}>
    <label htmlFor={id} style={{ display: 'block', marginBottom: 6, fontSize: 14, fontWeight: 600, color: C.text }}>{label}</label>
    <div style={{ position: 'relative' }}>
      <input id={id} type={visible ? 'text' : 'password'} autoComplete="new-password" required minLength={9}
        value={value} onChange={onChange} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
        style={{ width: '100%', boxSizing: 'border-box', padding: '14px 88px 14px 16px', borderRadius: 12,
          border: `1.5px solid ${focused ? C.primary : C.border}`, background: '#fff', color: C.text,
          fontSize: 16, fontFamily: 'Nunito', outline: 'none' }} />
      <button type="button" onClick={() => setVisible(actual => !actual)}
        aria-label={visible ? `Ocultar ${label.toLowerCase()}` : `Mostrar ${label.toLowerCase()}`}
        aria-pressed={visible}
        style={{ position: 'absolute', right: 12, top: '50%', transform: 'translateY(-50%)', padding: '8px 4px',
          border: 0, background: 'transparent', color: C.primary, fontSize: 13, fontWeight: 700,
          fontFamily: 'Nunito', cursor: 'pointer' }}>
        {visible ? 'Ocultar' : 'Mostrar'}
      </button>
    </div>
  </div>
}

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
  const isMobile = useWindowWidth() < 768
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
    if (contrasena.length < 9) {
      setError('La nueva contraseña debe tener más de 8 caracteres.')
      return
    }
    if (contrasena !== confirmacion) {
      setError('Las contraseñas no coinciden.')
      return
    }
    setEstado('guardando')
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password: contrasena })
      if (updateError) {
        setError(updateError.code === 'same_password'
          ? 'No puedes volver a utilizar tu contraseña actual. Elige una diferente.'
          : updateError.code === 'weak_password'
            ? 'La contraseña no cumple los requisitos de seguridad. Elige una más segura.'
            : 'No se pudo actualizar la contraseña. Intenta de nuevo.')
        setEstado('listo')
        return
      }
      setContrasena('')
      setConfirmacion('')
      try {
        const { error: signOutError } = await supabase.auth.signOut({ scope: 'local' })
        if (signOutError) throw signOutError
      } catch {
        setError('La contraseña cambió, pero no se pudo cerrar esta sesión. Cierra sesión antes de continuar.')
      }
      setEstado('exito')
    } catch {
      setError('No se pudo completar la recuperación. Intenta de nuevo.')
      setEstado('listo')
    }
  }

  return <main style={{ display: 'flex', minHeight: '100vh', fontFamily: 'Nunito, sans-serif' }}>
    {!isMobile && <aside style={{ flex: 1, background: `linear-gradient(135deg, ${C.primary}, #F97316)`,
      display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
      color: '#fff', padding: 48, textAlign: 'center' }}>
      <div style={{ fontSize: 80, marginBottom: 16 }}>🔑</div>
      <h2 style={{ fontSize: 32, fontWeight: 900, marginBottom: 8 }}>Recupera tu acceso</h2>
      <p style={{ fontSize: 15, opacity: 0.85, maxWidth: 320, lineHeight: 1.6 }}>
        Elige una contraseña nueva para seguir disfrutando tus libros.
      </p>
    </aside>}
    <section style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center',
      padding: isMobile ? '32px 20px' : 48, background: isMobile ? `linear-gradient(160deg, ${C.primary}08, #fff)` : '#fff' }}>
      <div style={{ width: '100%', maxWidth: 420 }}>
        {isMobile && <div style={{ textAlign: 'center', marginBottom: 28 }}>
          <div style={{ fontSize: 52 }}>📖</div>
          <div style={{ fontSize: 22, fontWeight: 900, color: C.primary }}>Libelula</div>
        </div>}
        <h1 style={{ fontSize: 28, fontWeight: 800, color: C.text, marginBottom: 8 }}>Restablecer contraseña</h1>
        {estado === 'comprobando' && <p role="status" style={{ color: C.textLight }}>Verificando el enlace…</p>}
        {estado === 'pendiente' && <>
          <p style={{ color: C.textLight, marginBottom: 24 }}>Confirma que quieres restablecer la contraseña de tu cuenta.</p>
          <button type="button" onClick={verificarEnlace} style={buttonStyle}>Continuar con el restablecimiento</button>
        </>}
        {estado === 'invalido' && <>
          <p role="alert" style={{ color: '#DC2626', marginBottom: 20 }}>El enlace venció o no es válido. Solicita uno nuevo desde el inicio de sesión.</p>
          <Link to="/login" style={{ color: C.primary, fontWeight: 700 }}>Volver al inicio de sesión</Link>
        </>}
        {(estado === 'listo' || estado === 'guardando') && <form onSubmit={guardar}>
          <p style={{ color: C.textLight, fontSize: 14, marginBottom: 20 }}>Escribe una contraseña nueva para tu cuenta.</p>
          <p id="requisitos-contrasena" style={{ color: C.textLight, fontSize: 13, lineHeight: 1.5, marginBottom: 20 }}>
            Debe tener más de 8 caracteres, ser diferente de tu contraseña actual y coincidir en ambos campos.
            Para mayor seguridad, combina letras, números y símbolos.
          </p>
          <PasswordField id="nueva-contrasena" label="Nueva contraseña" value={contrasena} onChange={e => setContrasena(e.target.value)} />
          <PasswordField id="confirmar-contrasena" label="Confirmar contraseña" value={confirmacion} onChange={e => setConfirmacion(e.target.value)} />
          {error && <p role="alert" style={{ color: '#DC2626', fontSize: 14, fontWeight: 600, marginBottom: 16 }}>{error}</p>}
          <button type="submit" disabled={estado === 'guardando'} style={{ ...buttonStyle, opacity: estado === 'guardando' ? 0.6 : 1 }}>
            {estado === 'guardando' ? 'Guardando…' : 'Guardar contraseña'}
          </button>
        </form>}
        {estado === 'exito' && <>
          <p role="status" style={{ color: '#15803D', fontSize: 16, fontWeight: 700, marginBottom: 20 }}>
            ✓ Tu contraseña se cambió correctamente.
          </p>
          {error && <p role="alert" style={{ color: '#DC2626', fontSize: 14, marginBottom: 20 }}>{error}</p>}
          <Link to="/login" style={buttonStyle}>Iniciar sesión</Link>
        </>}
      </div>
    </section>
  </main>
}
