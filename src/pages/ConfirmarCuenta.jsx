import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useWindowWidth } from '../hooks/useWindowWidth'

const C = { primary: '#2563EB', text: '#1F2937', textLight: '#6B7280' }

function leerEnlace() {
  const query = new URLSearchParams(window.location.search)
  const hash = new URLSearchParams(window.location.hash.slice(1))
  return {
    error: query.has('error') || query.has('error_code') || hash.has('error') || hash.has('error_code'),
    esperado: query.get('registro') === '1' || query.has('token_hash') || hash.has('access_token'),
    tokenHash: query.get('token_hash'),
    tipo: query.get('type'),
  }
}

export default function ConfirmarCuenta() {
  const navigate = useNavigate()
  const isMobile = useWindowWidth() < 768
  const [enlace] = useState(leerEnlace)
  const [estado, setEstado] = useState('comprobando')
  const [saliendo, setSaliendo] = useState(false)

  useEffect(() => {
    let activo = true
    async function comprobar() {
      if (enlace.error || !enlace.esperado || (enlace.tokenHash && enlace.tipo !== 'email')) {
        setEstado('invalido')
        return
      }
      try {
        if (enlace.tokenHash) {
          const url = new URL(window.location.href)
          url.searchParams.delete('token_hash')
          url.searchParams.delete('type')
          window.history.replaceState(window.history.state, '', url)
          const { error } = await supabase.auth.verifyOtp({ token_hash: enlace.tokenHash, type: 'email' })
          if (error) throw error
        }
        const { data, error } = await supabase.auth.getUser()
        if (activo) setEstado(!error && data.user?.email_confirmed_at ? 'confirmado' : 'invalido')
      } catch {
        if (activo) setEstado('invalido')
      }
    }
    comprobar()
    return () => { activo = false }
  }, [enlace])

  async function irAlLogin() {
    setSaliendo(true)
    try {
      await supabase.auth.signOut({ scope: 'local' })
    } finally {
      navigate('/login', { replace: true })
    }
  }

  return <main style={{ display: 'flex', minHeight: '100vh', fontFamily: 'Nunito' }}>
    {!isMobile && <aside style={{ flex: 1, background: `linear-gradient(135deg, ${C.primary}, #F97316)`,
      display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center',
      color: '#fff', padding: 48, textAlign: 'center' }}>
      <div style={{ fontSize: 80, marginBottom: 16 }}>📖</div>
      <h2 style={{ fontSize: 32, fontWeight: 900, margin: '0 0 8px' }}>Libelula</h2>
      <p style={{ fontSize: 16, lineHeight: 1.6, maxWidth: 320, opacity: 0.85 }}>
        Complementa tus libros físicos con contenido digital interactivo.
      </p>
    </aside>}
    <section style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center',
      padding: isMobile ? '32px 20px' : 48,
      background: isMobile ? `linear-gradient(160deg, ${C.primary}08, #fff)` : '#fff' }}>
      <div style={{ maxWidth: 420, width: '100%', textAlign: 'center' }}>
        {isMobile && <div style={{ marginBottom: 28 }}>
          <div style={{ fontSize: 52 }}>📖</div>
          <div style={{ fontSize: 22, fontWeight: 900, color: C.primary }}>Libelula</div>
        </div>}
        <div aria-hidden="true" style={{ fontSize: 64, marginBottom: 16 }}>
          {estado === 'confirmado' ? '✅' : estado === 'comprobando' ? '✉️' : '⚠️'}
        </div>
        <h1 style={{ color: C.text, fontSize: 28, fontWeight: 800, margin: '0 0 12px' }}>
          {estado === 'confirmado' ? '¡Cuenta confirmada!' : estado === 'comprobando' ? 'Confirmando tu cuenta…' : 'No se pudo confirmar la cuenta'}
        </h1>
        <p role="status" style={{ color: estado === 'confirmado' ? '#15803D' : C.textLight,
          fontSize: 15, lineHeight: 1.6, margin: '0 0 28px' }}>
          {estado === 'confirmado'
            ? 'Tu correo electrónico fue verificado. Inicia sesión y vuelve a introducir tu código para activar el libro; el código aún no se ha utilizado.'
            : estado === 'comprobando'
              ? 'Estamos verificando el enlace de tu correo electrónico.'
              : 'El enlace venció o no es válido. Solicita uno nuevo desde el registro o comunícate con soporte.'}
        </p>
        {estado !== 'comprobando' && <button type="button" onClick={irAlLogin} disabled={saliendo}
          style={{ width: '100%', minHeight: 50, padding: '14px 24px', border: 0, borderRadius: 12,
            background: C.primary, color: '#fff', fontSize: 16, fontWeight: 700, fontFamily: 'Nunito',
            cursor: saliendo ? 'wait' : 'pointer', opacity: saliendo ? 0.65 : 1 }}>
          {saliendo ? 'Abriendo inicio de sesión…' : 'Iniciar sesión'}
        </button>}
      </div>
    </section>
  </main>
}
