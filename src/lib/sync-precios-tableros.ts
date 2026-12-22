import 'server-only';
import { timingSafeEqual } from 'node:crypto';
import { createClient, createElevatedClient } from '@/lib/supabase/server';
import { getUserAndRole } from '@/lib/auth';
import {
  extraerPrecioSapExacto,
  urlConsultaSapPrecio,
  type MapeoPrecioTablero,
} from '@/lib/precios-tableros-sap';

type QueryClient = Awaited<ReturnType<typeof createClient>>;

export type SyncItemActualizado = {
  codigo_cotizador: string;
  sku_sap_base: string;
  lista_sap: number;
  precio_cache: number;
  precio_anterior: number | null;
};

export type SyncItemOmitido = {
  codigo_cotizador: string;
  sku_sap_base: string;
  reason: string;
};

export type SyncPreciosTablerosResumen = {
  ok: boolean;
  timestamp: string;
  updated: SyncItemActualizado[];
  skipped: SyncItemOmitido[];
  failed: SyncItemOmitido[];
};

export type AutorizacionSync =
  | { ok: true; modo: 'admin' | 'token' }
  | { ok: false; status: 401 | 403; error: string };

const COLUMNAS_MAPEO = 'id,codigo_cotizador,sku_sap_base,lista_sap,proveedor,descripcion_grupo,activo,precio_cache,precio_actualizado_en';

function numeroONulo(value: unknown): number | null {
  if (value == null || value === '') return null;
  const numero = Number(value);
  return Number.isFinite(numero) ? numero : null;
}

export function normalizarMapeo(row: Record<string, unknown>): MapeoPrecioTablero {
  return {
    id: typeof row.id === 'string' ? row.id : undefined,
    codigo_cotizador: String(row.codigo_cotizador ?? ''),
    sku_sap_base: String(row.sku_sap_base ?? ''),
    lista_sap: Number(row.lista_sap),
    proveedor: String(row.proveedor ?? ''),
    descripcion_grupo: row.descripcion_grupo == null ? null : String(row.descripcion_grupo),
    activo: row.activo === true,
    precio_cache: numeroONulo(row.precio_cache),
    precio_actualizado_en: row.precio_actualizado_en == null ? null : String(row.precio_actualizado_en),
  };
}

export async function cargarMapeosPreciosTableros(
  sb?: QueryClient,
  opciones?: { soloActivos?: boolean },
): Promise<MapeoPrecioTablero[]> {
  try {
    const client = sb ?? await createClient();
    let query = client.from('cot_mapeo_precios_tableros').select(COLUMNAS_MAPEO);
    if (opciones?.soloActivos) query = query.eq('activo', true);
    const { data, error } = await query;
    if (error) return [];
    return ((data ?? []) as Record<string, unknown>[]).map(normalizarMapeo);
  } catch {
    // Tabla aún no aplicada, RLS o red: el cotizador sigue con cot_tableros.
    return [];
  }
}

export function extraerTokenSync(headers: Headers): string | null {
  const headerToken = headers.get('x-sync-token')?.trim();
  if (headerToken) return headerToken;
  const authorization = headers.get('authorization')?.trim();
  if (!authorization) return null;
  const match = authorization.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() || null;
}

export function tokensIguales(recibido: string, esperado: string): boolean {
  const a = Buffer.from(recibido);
  const b = Buffer.from(esperado);
  if (a.length !== b.length) {
    timingSafeEqual(a, a);
    return false;
  }
  return timingSafeEqual(a, b);
}

export function tokenSyncConfigurado(): string | null {
  const token = process.env.TABLEROS_SYNC_TOKEN?.trim();
  return token ? token : null;
}

export async function autorizarSyncPreciosTableros(headers: Headers): Promise<AutorizacionSync> {
  const tokenRecibido = extraerTokenSync(headers);
  const tokenEsperado = tokenSyncConfigurado();

  if (tokenRecibido) {
    if (tokenEsperado && tokensIguales(tokenRecibido, tokenEsperado)) {
      return { ok: true, modo: 'token' };
    }
    return { ok: false, status: 401, error: 'Token de sincronización inválido' };
  }

  const { user, rol } = await getUserAndRole();
  if (!user) return { ok: false, status: 401, error: 'No autenticado' };
  if (rol !== 'admin') return { ok: false, status: 403, error: 'Solo administradores pueden sincronizar precios de tableros' };
  return { ok: true, modo: 'admin' };
}

export async function clienteParaSync(modo: 'admin' | 'token'): Promise<QueryClient> {
  // Dentro de un request, createClient() respeta RLS. El cron por token no tiene
  // sesión: hay que usar el cliente elevado (service_role), que ignora RLS.
  if (modo === 'token') return createElevatedClient();
  return createClient();
}

type FetchLike = (input: string) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

export async function sincronizarPreciosTableros(
  sb: QueryClient,
  fetchFn: FetchLike = fetch,
): Promise<SyncPreciosTablerosResumen> {
  const timestamp = new Date().toISOString();
  const updated: SyncItemActualizado[] = [];
  const skipped: SyncItemOmitido[] = [];
  const failed: SyncItemOmitido[] = [];

  const { data, error } = await sb
    .from('cot_mapeo_precios_tableros')
    .select(COLUMNAS_MAPEO)
    .eq('activo', true);

  if (error) {
    return {
      ok: false,
      timestamp,
      updated,
      skipped,
      failed: [{ codigo_cotizador: '*', sku_sap_base: '*', reason: error.message }],
    };
  }

  const mapeos = ((data ?? []) as Record<string, unknown>[]).map(normalizarMapeo);

  for (const mapeo of mapeos) {
    const identidad = { codigo_cotizador: mapeo.codigo_cotizador, sku_sap_base: mapeo.sku_sap_base };
    if (!mapeo.id) {
      failed.push({ ...identidad, reason: 'El mapeo no tiene id' });
      continue;
    }
    try {
      const respuesta = await fetchFn(urlConsultaSapPrecio(mapeo.lista_sap, mapeo.sku_sap_base));
      if (!respuesta.ok) {
        failed.push({ ...identidad, reason: `consulta-sap HTTP ${respuesta.status}` });
        continue;
      }
      const extraido = extraerPrecioSapExacto(await respuesta.json(), mapeo.sku_sap_base);
      if (!extraido.ok) {
        skipped.push({ ...identidad, reason: extraido.reason });
        continue;
      }
      // Solo caché: nunca se escribe cot_tableros.
      const { error: updateError } = await sb.from('cot_mapeo_precios_tableros').update({
        precio_cache: extraido.price,
        precio_actualizado_en: timestamp,
      }).eq('id', mapeo.id);
      if (updateError) {
        failed.push({ ...identidad, reason: updateError.message });
        continue;
      }
      updated.push({
        ...identidad,
        lista_sap: mapeo.lista_sap,
        precio_cache: extraido.price,
        precio_anterior: mapeo.precio_cache,
      });
    } catch (err) {
      failed.push({ ...identidad, reason: err instanceof Error ? err.message : 'Error al consultar SAP' });
    }
  }

  return {
    ok: failed.length === 0,
    timestamp,
    updated,
    skipped,
    failed,
  };
}
