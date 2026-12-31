'use client';
/**
 * Pantalla de consentimiento del servidor OAuth de Supabase (docs/mcp.md). Supabase manda acá con
 * ?authorization_id=…; mostramos qué cliente pide acceso, a qué dirección vuelve y con qué cuenta.
 * Sin sesión, va al login y vuelve con el mismo authorization_id.
 */
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { KovaMark } from '@/components/KovaMark';
import { kova } from '@/lib/client';
import { useSession } from '@/lib/session';

interface Details {
  authorizationId: string;
  clientName: string;
  clientId: string;
  clientUri: string | null;
  redirectUri: string;
  scope: string;
  email: string;
}

type State =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ask'; d: Details }
  | { kind: 'leaving'; approved: boolean };

const SCOPES: Record<string, string> = {
  openid: 'Saber quién sos',
  email: 'Ver tu correo',
  profile: 'Ver tu nombre de perfil',
  phone: 'Ver tu teléfono',
};

function host(u: string): string {
  try {
    return new URL(u).host;
  } catch {
    return u;
  }
}

export default function OAuthConsentPage() {
  const router = useRouter();
  const { status } = useSession();
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [busy, setBusy] = useState(false);

  const authorizationId = typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('authorization_id');

  useEffect(() => {
    if (status === 'loading') return;
    if (!authorizationId) {
      setState({ kind: 'error', message: 'Falta el pedido de autorización. Volvé a conectar desde la app que te trajo acá.' });
      return;
    }
    if (status === 'signedOut') {
      router.replace(`/login?next=${encodeURIComponent(`/oauth/consent?authorization_id=${authorizationId}`)}`);
      return;
    }
    let alive = true;
    (async () => {
      const { data, error } = await kova().supabase.auth.oauth.getAuthorizationDetails(authorizationId);
      if (!alive) return;
      if (error || !data) {
        setState({ kind: 'error', message: 'Este pedido de autorización no existe o venció. Volvé a conectar desde la app.' });
        return;
      }
      if (!('authorization_id' in data)) {
        // Ya lo habías aprobado antes: Supabase devuelve directo la dirección de vuelta.
        setState({ kind: 'leaving', approved: true });
        window.location.assign(data.redirect_url);
        return;
      }
      setState({
        kind: 'ask',
        d: {
          authorizationId: data.authorization_id,
          clientName: data.client.name || 'Una aplicación sin nombre',
          clientId: data.client.id,
          clientUri: data.client.uri || null,
          redirectUri: data.redirect_uri,
          scope: data.scope,
          email: data.user.email,
        },
      });
    })();
    return () => {
      alive = false;
    };
  }, [status, authorizationId, router]);

  const decide = async (approve: boolean) => {
    if (state.kind !== 'ask') return;
    setBusy(true);
    const oauth = kova().supabase.auth.oauth;
    const { data, error } = approve
      ? await oauth.approveAuthorization(state.d.authorizationId)
      : await oauth.denyAuthorization(state.d.authorizationId);
    if (error || !data) {
      setBusy(false);
      setState({ kind: 'error', message: 'No se pudo guardar tu respuesta. Volvé a conectar desde la app.' });
      return;
    }
    setState({ kind: 'leaving', approved: approve });
    window.location.assign(data.redirect_url);
  };

  return (
    <div className="kova-auth">
      <div className="kova-auth-card">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <KovaMark size={30} />
          <span style={{ fontSize: 20, fontWeight: 500, letterSpacing: '.08em' }}>Kova Health</span>
        </div>

        {state.kind === 'loading' && (
          <p style={{ margin: 0, color: 'var(--kova-text-2)' }}>
            <i className="ph ph-circle-notch kova-spin" /> Cargando el pedido…
          </p>
        )}

        {state.kind === 'error' && (
          <div className="kova-error" role="alert">
            <i className="ph ph-x-circle" style={{ color: 'var(--kova-crit)', fontSize: 16, marginTop: 1 }} />
            <span>{state.message}</span>
          </div>
        )}

        {state.kind === 'leaving' && (
          <p style={{ margin: 0, color: 'var(--kova-text-2)' }}>
            {state.approved ? 'Listo. Volviendo a la aplicación…' : 'Rechazado. Volviendo a la aplicación…'}
          </p>
        )}

        {state.kind === 'ask' && (
          <>
            <h1 style={{ fontSize: 22, margin: 0 }}>{state.d.clientName} quiere acceder a tu cuenta</h1>
            <p style={{ margin: 0, color: 'var(--kova-text-2)', fontSize: 14 }}>
              Si aprobás, va a poder usar tus datos de Kova Health en tu nombre: entrenamientos, comidas, peso, hábitos, comentarios y datos del reloj. Solo puede
              leer, salvo que prendas la edición en la app: Ajustes → Claude como entrenador.
            </p>

            <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '8px 14px', fontSize: 14 }}>
              <dt style={{ color: 'var(--kova-text-2)' }}>Cuenta</dt>
              <dd style={{ margin: 0 }}>{state.d.email}</dd>
              <dt style={{ color: 'var(--kova-text-2)' }}>Aplicación</dt>
              <dd style={{ margin: 0 }}>
                {state.d.clientName}
                {state.d.clientUri && <span style={{ color: 'var(--kova-text-2)' }}> · {host(state.d.clientUri)}</span>}
                <div style={{ fontSize: 12, color: 'var(--kova-text-2)', wordBreak: 'break-all' }}>ID {state.d.clientId}</div>
              </dd>
              <dt style={{ color: 'var(--kova-text-2)' }}>Vuelve a</dt>
              <dd style={{ margin: 0, wordBreak: 'break-all' }}>
                <strong>{host(state.d.redirectUri)}</strong>
                <div style={{ fontSize: 12, color: 'var(--kova-text-2)' }}>{state.d.redirectUri}</div>
              </dd>
              {state.d.scope && (
                <>
                  <dt style={{ color: 'var(--kova-text-2)' }}>Además</dt>
                  <dd style={{ margin: 0 }}>{state.d.scope.split(' ').filter(Boolean).map((s) => SCOPES[s] ?? s).join(' · ')}</dd>
                </>
              )}
            </dl>

            <p style={{ margin: 0, fontSize: 13, color: 'var(--kova-text-2)' }}>
              Aprobá solo si vos iniciaste esta conexión y reconocés la dirección de vuelta.
            </p>

            <div style={{ display: 'flex', gap: 10 }}>
              <button type="button" className="btn btn-ghost btn-block" disabled={busy} onClick={() => decide(false)}>
                Rechazar
              </button>
              <button type="button" className="btn btn-primary btn-block" disabled={busy} onClick={() => decide(true)}>
                <i className={busy ? 'ph ph-circle-notch kova-spin' : 'ph ph-check'} />
                Aprobar
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
