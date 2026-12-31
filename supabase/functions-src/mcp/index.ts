// Conector MCP de Kova Health (plan-mcp-kova.md, etapa 1): solo lectura, con la sesión del que llama.
// - Nada de service_role: todas las consultas pasan por RLS con el token del usuario.
// - Solo entran los ids del secreto MCP_ALLOWED_USER_IDS (separados por coma). Vacío = nadie.
// - No se loguean datos de salud ni tokens.
// Este archivo es la fuente: `node scripts/build-functions.mjs` genera supabase/functions/mcp/index.ts.
import { createClient } from '@supabase/supabase-js';
import { createKovaClient } from '@kova/api-client';
import { McpServer, createMcpHandler } from 'npm:@modelcontextprotocol/server@2.6.0';
import { z } from 'npm:zod@4.3.6';
import { publicKey } from '../../functions/_shared/keys.ts';
import { addDays, createTools, ErrorDeEntrada, MAX_DIAS } from './tools.ts';

const Fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha AAAA-MM-DD');
const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });

export function allowedIds(raw: string | undefined): Set<string> {
  return new Set((raw ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean));
}

/**
 * URLs públicas. Adentro del runtime, SUPABASE_URL puede ser una dirección interna (en local es
 * http://kong:8000), así que MCP_PUBLIC_URL y MCP_AUTH_ISSUER permiten fijarlas.
 */
function publicUrls() {
  const base = (Deno.env.get('SUPABASE_URL') ?? '').replace(/\/$/, '');
  const resource = Deno.env.get('MCP_PUBLIC_URL') ?? `${base}/functions/v1/mcp`;
  const issuer = Deno.env.get('MCP_AUTH_ISSUER') ?? `${base}/auth/v1`;
  return { resource, issuer, metadata: `${resource}/.well-known/oauth-protected-resource` };
}

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;

Deno.serve(async (req) => {
  const urls = publicUrls();
  // Metadatos del recurso protegido (RFC 9728): Claude los pide sin token para saber dónde loguearse.
  if (req.method === 'GET' && new URL(req.url).pathname.endsWith('/.well-known/oauth-protected-resource')) {
    return json(200, {
      resource: urls.resource,
      authorization_servers: [urls.issuer],
      bearer_methods_supported: ['header'],
      resource_name: 'Kova Health',
    }, { 'Cache-Control': 'public, max-age=300' });
  }
  const challenge = (extra = '') => ({ 'WWW-Authenticate': `Bearer resource_metadata="${urls.metadata}"${extra}` });

  const auth = req.headers.get('Authorization') ?? '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!token) return json(401, { error: 'Falta el token.' }, challenge());

  const url = Deno.env.get('SUPABASE_URL')!;
  const anon = publicKey();
  const sb = createClient(url, anon, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await sb.auth.getUser(token);
  if (error || !data.user) return json(401, { error: 'Token inválido o vencido.' }, challenge(', error="invalid_token"'));
  if (!allowedIds(Deno.env.get('MCP_ALLOWED_USER_IDS')).has(data.user.id.toLowerCase())) {
    return json(403, { error: 'Esta cuenta no tiene acceso al conector.' });
  }

  const tools = createTools(sb, createKovaClient({ url, anonKey: anon, supabase: sb }));
  const answer = async (fn: () => Promise<unknown>) => {
    try {
      return { content: [{ type: 'text' as const, text: JSON.stringify(await fn()) }] };
    } catch (e) {
      const msg = e instanceof ErrorDeEntrada ? e.message : 'No se pudieron leer los datos. Probá de nuevo.';
      return { content: [{ type: 'text' as const, text: msg }], isError: true };
    }
  };

  const handler = createMcpHandler(() => {
    const s = new McpServer({ name: 'kova-health', version: '0.1.0' });
    s.registerTool('resumen', {
      title: 'Resumen por día',
      description: `Un registro por día con entrenos, comidas, hábitos, peso, pasos, sueño, frecuencia cardíaca y reloj. Máximo ${MAX_DIAS} días. Fechas locales AAAA-MM-DD; «hasta» por defecto es hoy. null = sin dato.`,
      inputSchema: z.object({ desde: Fecha, hasta: Fecha.optional() }),
      annotations: READ_ONLY,
    }, ({ desde, hasta }) => answer(async () => tools.resumen(desde, hasta ?? (await tools.hoy()))));
    s.registerTool('meta_del_dia', {
      title: 'Meta de comidas de hoy',
      description: 'La meta de calorías y macros de hoy, la misma que muestra la app. En modo dinámico se recalcula con la actividad del día (estimada). Solo hoy: para días pasados, «resumen» trae la meta del plan de cada día (meta_plan_kcal).',
      annotations: READ_ONLY,
    }, () => answer(() => tools.metaDelDia()));
    s.registerTool('entrenamientos', {
      title: 'Entrenamientos',
      description: `Sesiones de entrenamiento con ejercicios y series (sin calentamiento). Las abandonadas vienen marcadas (abandonada: true) y sin duración. Máximo ${MAX_DIAS} días. «hasta» por defecto es hoy.`,
      inputSchema: z.object({ desde: Fecha, hasta: Fecha.optional() }),
      annotations: READ_ONLY,
    }, ({ desde, hasta }) => answer(async () => tools.entrenamientos(desde, hasta ?? (await tools.hoy()))));
    s.registerTool('historial_ejercicio', {
      title: 'Historial de un ejercicio',
      description: 'Series de un ejercicio por día, con el mejor 1RM estimado. Busca por nombre; si hay varios parecidos devuelve los candidatos. «desde» por defecto, hace 90 días; como mucho, 366 días para atrás.',
      inputSchema: z.object({ ejercicio: z.string().min(1).max(80), desde: Fecha.optional() }),
      annotations: READ_ONLY,
    }, ({ ejercicio, desde }) => answer(async () => tools.historialEjercicio(ejercicio, desde ?? addDays(await tools.hoy(), -90))));
    s.registerTool('tendencia_corporal', {
      title: 'Peso y medidas',
      description: 'Peso, cintura, cuello y % de grasa desde una fecha (por defecto, hace 90 días; como mucho, 366 días para atrás). Sin mediciones borradas.',
      inputSchema: z.object({ desde: Fecha.optional() }),
      annotations: READ_ONLY,
    }, ({ desde }) => answer(async () => tools.tendenciaCorporal(desde ?? addDays(await tools.hoy(), -90))));
    s.registerTool('rutinas', {
      title: 'Rutinas',
      description: 'Las rutinas activas con sus ejercicios y objetivos de series, repeticiones y carga.',
      annotations: READ_ONLY,
    }, () => answer(() => tools.rutinas()));
    s.registerTool('preferencias', {
      title: 'Preferencias de comida',
      description: 'Dieta, alimentos que no le gustan, alergias, comidas por día, tiempo para cocinar y presupuesto. null si no las cargó.',
      annotations: READ_ONLY,
    }, () => answer(() => tools.preferencias()));
    return s;
  });

  return handler.fetch(req);
});
