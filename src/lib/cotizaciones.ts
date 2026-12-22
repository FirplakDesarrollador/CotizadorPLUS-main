import 'server-only';
import { validarManoPuerta, manoValida, requiereManoPuerta } from './mano-puerta';
import { validarMedidasPiezas } from './medidas-piezas';
import { cumpleReglaCantosDelgados } from './cantos';
import { createClient } from '@/lib/supabase/server';
import { cotizar, cotizarGrupo, cargarCatalogoPrecompilado, type CatalogoPrecompilado, type CotizarInput, type CotizarResult } from '@/lib/cotizar';
import {
  codigoGrupo, codigoComercial, indiceALetras, letrasAIndice, normalizarEtiquetaGrupo,
  distribuirResiduoMoneda, redondearMoneda, precioUnitario,
  type SistemaMedida,
} from '@/lib/module-groups';
import { aplicarConfiguracionDbFe, usaAltoMicroondas } from '@/lib/muebles';
import { exclusionesHerrajesProyecto, type HerrajesProyecto } from '@/lib/herrajes-proyecto';
import { calcularMeson, catalogoInicialMesones, medidasMesonDesdeMuebles, mueblesParaMeson, parametrosParaMeson, type CatalogoMesones, type ConfiguracionMeson } from '@/lib/mesones';
import { calcularPrecioMaterial, descripcionMaterial, grupoSeSaltaElMotor, type TipoMaterial } from '@/lib/materiales-linea';
import { normalizarPreciosTableros } from '@/lib/precios-tableros';
import { siguienteOrdenGrupo as siguienteOrden } from '@/lib/grupos-orden';
import { requiereSepararModulo } from '@/lib/reglas-fabricacion';
import { descripcionMueble, normalizarNombresLineas, type TipoParaNombre, type TableroParaNombre } from '@/lib/nombres-modulos';
import { leerCatalogoPaginado } from '@/lib/catalogo-paginado';
import { resolverTipologiaFondo } from '@/lib/sin-fondo';
import type { CemaTemplate } from '@/lib/cema-template';
import type { FirplakTemplate } from '@/lib/firplak-template';
import type { ComentarioCotizacion } from '@/lib/comentarios-cotizacion';
import { normalizarUbicacion } from '@/lib/ubicacion-cotizacion';
import { aplicarMaterialesProyecto, personalizarMaterialesLinea, materialesDelDespieceCoinciden, resolverCodigoTablero, type ConfigMaterialesProyecto, type TableroProyecto, type PersonalizacionMateriales } from '@/lib/materiales-proyecto';

export type CotizacionHeader = {
  pais: string; ciudad: string | null;
  id: string; codigo: string | null; nombre: string | null;
  cliente_nombre: string | null; comprador_nombre: string | null; cotizador_por: 'FIRPLAK' | 'CEMA'; moneda: string; trm: number; estado: string; notas?: string | null;
  sistema_medida: SistemaMedida;
  total_cop: number; total_usd: number; created_at: string;
  creado_por: string | null; cotizado_por_usuario: string | null;
};

export type CotizacionVersion = {
  id: string;
  cotizacion_id: string;
  numero: number;
  nombre: string | null;
  creada_por: string;
  created_at: string;
};

export async function listarCotizaciones(): Promise<CotizacionHeader[]> {
  const sb = await createClient();
  const { data, error } = await sb.from('cot_cotizaciones')
    .select('id,codigo,nombre,cliente_nombre,comprador_nombre,pais,ciudad,cotizador_por,moneda,trm,estado,total_cop,total_usd,created_at,creado_por')
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as Omit<CotizacionHeader, 'cotizado_por_usuario'>[];
  const autores = [...new Set(rows.map((row) => row.creado_por).filter((id): id is string => Boolean(id)))];
  const { data: perfiles, error: perfilesError } = autores.length
    ? await sb.rpc('cot_nombres_usuarios', { p_user_ids: autores })
    : { data: [], error: null };
  if (perfilesError) throw new Error(perfilesError.message);
  const nombres = new Map(((perfiles ?? []) as Array<{ user_id: string; nombre: string | null }>).map((perfil) => [perfil.user_id, perfil.nombre]));
  return rows.map((row) => ({ ...row, cotizado_por_usuario: row.creado_por ? nombres.get(row.creado_por) ?? null : null }));
}

export async function listarVersionesCotizacion(cotizacionId: string): Promise<CotizacionVersion[]> {
  const sb = await createClient();
  const { data, error } = await sb.from('cot_cotizacion_versiones')
    .select('id,cotizacion_id,numero,nombre,creada_por,created_at')
    .eq('cotizacion_id', cotizacionId)
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as CotizacionVersion[];
}

export async function guardarVersionCotizacion(cotizacionId: string, nombre: string) {
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) throw new Error('No autenticado');
  const cleanNombre = nombre?.trim();
  if (!cleanNombre) throw new Error('El nombre de la versión es obligatorio.');

  const { data, error } = await sb.rpc('cot_guardar_version', {
    p_cotizacion_id: cotizacionId,
    p_nombre: cleanNombre,
  });
  if (error) throw new Error(error.message);
  return data as string;
}

export async function restaurarVersionCotizacion(cotizacionId: string, versionId: string) {
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) throw new Error('No autenticado');

  const { error } = await sb.rpc('cot_restaurar_version', {
    p_cotizacion_id: cotizacionId,
    p_version_id: versionId,
  });
  if (error) throw new Error(error.message);
  await sincronizarMaterialesCotizacion(cotizacionId);
}

// Proyecto con sus cocinas y, dentro de cada cocina, sus módulos (líneas).
export async function getCotizacion(id: string, idioma: 'es' | 'en' = 'es') {
  const sb = await createClient();
  const [{ data: cab }, { data: cocinas }, { data: grupos }, { data: lineas }, tipos, tableros] = await Promise.all([
    sb.from('cot_cotizaciones').select('*').eq('id', id).single(),
    sb.from('cot_cocinas').select('*').eq('cotizacion_id', id).order('orden'),
    sb.from('cot_grupos_modulos').select('*').eq('cotizacion_id', id).order('orden'),
    sb.from('cot_cotizacion_lineas').select('*').eq('cotizacion_id', id).order('orden'),
    leerCatalogoPaginado<TipoParaNombre>((a, b) => sb.from('cot_tipos_mueble').select('id,pref,pref_imperial,pref_metrico,nombre_es,nombre_en').order('id').range(a, b)),
    leerCatalogoPaginado<TableroParaNombre>((a, b) => sb.from('cot_tableros').select('codigo,espesor_mm').order('codigo').range(a, b)),
  ]);
  const lineasActuales = normalizarNombresLineas((lineas ?? []) as LineaPersistida[], tipos.data, tableros.data, cab?.sistema_medida === 'metrico' ? 'metrico' : 'imperial', idioma);
  const gruposActuales = (grupos ?? []).map((grupo: { id: string; codigo_grupo?: string | null }) => {
    const miembros = lineasActuales.filter(l => l.grupo_id === grupo.id);
    if (miembros.length && miembros.every(l => l.tipo_mueble_id)) {
      return { ...grupo, codigo_grupo: codigoGrupo(miembros.sort((a, b) => Number(a.posicion_grupo ?? 1) - Number(b.posicion_grupo ?? 1)).map(l => l.codigo_modulo ?? l.pref ?? '')) };
    }
    return grupo;
  });
  const gruposById = Object.fromEntries((gruposActuales as Array<{ id: string; orden: number; etiqueta: string; codigo_grupo: string | null; total_cop?: number; total_usd?: number; [key: string]: unknown }>).map((g) => [g.id, g]));
  type LineaEnriquecida = LineaPersistida & {
    precio_unit_cop: number;
    precio_unit_usd: number;
    precio_total_cop: number;
    precio_total_usd: number;
    costo_sin_herrajes_cop?: number;
    costo_herrajes_cop?: number;
    costo_total_cop?: number;
    breakdown?: Record<string, unknown> | null;
    grupo?: { id: string; orden: number; etiqueta: string; codigo_grupo: string | null; total_cop?: number; total_usd?: number; [key: string]: unknown } | null;
    [key: string]: unknown;
  };
  const lineasByCocina: Record<string, LineaEnriquecida[]> = {};
  for (const l of lineasActuales) {
    const k = (l as { cocina_id: string | null }).cocina_id ?? 'sin';
    const grupo = gruposById[(l as { grupo_id?: string }).grupo_id ?? ''];
    (lineasByCocina[k] ||= []).push({ ...l, grupo } as LineaEnriquecida);
  }
  for (const rows of Object.values(lineasByCocina)) rows.sort((a, b) => {
    const aa = a as { grupo?: { orden?: number }; posicion_grupo?: number; orden?: number };
    const bb = b as { grupo?: { orden?: number }; posicion_grupo?: number; orden?: number };
    return Number(aa.grupo?.orden ?? aa.orden ?? 0) - Number(bb.grupo?.orden ?? bb.orden ?? 0)
      || Number(aa.posicion_grupo ?? 1) - Number(bb.posicion_grupo ?? 1);
  });
  type CocinaRow = { id: string; nombre: string; cantidad?: number | null; orden?: number; total_cop?: number; total_usd?: number; [key: string]: unknown };
  const cocinasConLineas = ((cocinas ?? []) as CocinaRow[]).map((c) => ({ ...c, lineas: lineasByCocina[c.id] ?? [] }));
  return { cabecera: cab, cocinas: cocinasConLineas, lineasSinCocina: lineasByCocina['sin'] ?? [] };
}

export async function crearCotizacion(input: { nombre: string; pais?: string; ciudad?: string | null; cliente_nombre?: string; comprador_nombre?: string; cotizador_por?: 'FIRPLAK' | 'CEMA'; moneda?: 'COP' | 'USD'; trm?: number; sistema_medida?: SistemaMedida; configDefault?: Record<string, unknown> | null; pipelineId?: string }) {
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) throw new Error('No autenticado');
  const { data, error } = await sb.from('cot_cotizaciones').insert({
    nombre: input.nombre,
    ...normalizarUbicacion(input.pais ?? 'Colombia', input.ciudad),
    cliente_nombre: input.cliente_nombre || null,
    comprador_nombre: input.comprador_nombre || null,
    cotizador_por: input.cotizador_por ?? 'FIRPLAK',
    moneda: input.moneda ?? 'USD',
    trm: input.trm ?? 4200,
    sistema_medida: input.sistema_medida ?? 'imperial',
    config_default: input.configDefault ?? null,
    creado_por: user.id,
    ...(input.pipelineId ? { pipeline_origen_id: input.pipelineId } : {}),
  }).select('id').single();
  if (error) throw new Error(error.message);
  // Toda cotización arranca con una cocina por defecto.
  await sb.from('cot_cocinas').insert({ cotizacion_id: data!.id, nombre: 'Cocina 1', orden: 0 });
  return data!.id as string;
}

// ---- Cocinas ----
export async function crearCocina(cotizacionId: string, nombre: string) {
  const sb = await createClient();
  const { count } = await sb.from('cot_cocinas').select('id', { count: 'exact', head: true }).eq('cotizacion_id', cotizacionId);
  const { error } = await sb.from('cot_cocinas').insert({ cotizacion_id: cotizacionId, nombre: nombre || `Cocina ${(count ?? 0) + 1}`, orden: count ?? 0 });
  if (error) throw new Error(error.message);
}

export async function actualizarUbicacionCotizacion(id: string, pais: string, ciudad?: string | null) {
  const sb = await createClient();
  const { error } = await sb.from('cot_cotizaciones').update(normalizarUbicacion(pais, ciudad)).eq('id', id).select('id').single();
  if (error) throw new Error('No se pudo actualizar la ubicación. Comprueba tus permisos sobre la cotización.');
}

export async function actualizarCocina(cocinaId: string, input: { nombre?: string; cantidad?: number } | string) {
  const sb = await createClient();
  const patch: Record<string, unknown> = {};
  if (typeof input === 'string') {
    patch.nombre = input;
  } else {
    if (input.nombre !== undefined) patch.nombre = input.nombre;
    if (input.cantidad !== undefined) patch.cantidad = Math.max(1, Number(input.cantidad));
  }
  const { data: cocina, error } = await sb.from('cot_cocinas').update(patch).eq('id', cocinaId).select('cotizacion_id').single();
  if (error) throw new Error(error.message);
  if (cocina?.cotizacion_id) {
    if (patch.nombre !== undefined) await sincronizarMaterialesCotizacion(cocina.cotizacion_id);
    await recomputarTotales(cocina.cotizacion_id);
  }
}

export async function eliminarCocina(cocinaId: string, cotizacionId: string) {
  const sb = await createClient();
  const { error } = await sb.from('cot_cocinas').delete().eq('id', cocinaId);
  if (error) throw new Error(error.message);
  await recomputarTotales(cotizacionId);
}

export async function duplicarCocina(cocinaId: string, cotizacionId: string) {
  const sb = await createClient();
  const { data, error } = await sb.rpc('cot_duplicar_cocina', {
    p_cotizacion_id: cotizacionId, p_cocina_id: cocinaId,
  });
  if (error) throw new Error(error.message);
  if (typeof data !== 'string' || !data) throw new Error('No se pudo copiar la sección');
  return data;
}

// ---- Módulos (líneas) dentro de una cocina ----
export async function reordenarCocinas(cotizacionId: string, cocinaIds: string[]) {
  if (new Set(cocinaIds).size !== cocinaIds.length) throw new Error('No se pueden repetir secciones al ordenar.');
  const sb = await createClient();
  const { data, error } = await sb.rpc('cot_reordenar_cocinas', {
    p_cotizacion_id: cotizacionId, p_cocina_ids: cocinaIds,
  });
  if (error) throw new Error(error.message);
  if (data !== cotizacionId) throw new Error('No se pudo guardar el orden de las secciones.');
}

export type AgregarLineaInput = CotizarInput & {
  personalizacionMateriales?: PersonalizacionMateriales;
  cantidad: number; prefLabel?: string; dbTipo?: string;
  // Texto libre exclusivo de esta línea; no forma parte de la tipología.
  anotaciones?: string | null;
  // Variantes transversales; se persisten para que sobrevivan al recargar la cotización.
  sistemaFrente?: string; removible?: boolean;
};

// Construye las columnas de una línea a partir del input y el resultado del motor.
// Lo comparten agregarLinea y editarLinea para garantizar el mismo cálculo.
function construirFilaLinea(input: AgregarLineaInput & { herrajesExcluidosEfectivos?: string[] }, res: CotizarResult) {
  const cantidad = input.cantidad || 1;
  // Ver precioUnitario() en module-groups.ts: antes, con margenOverride activo
  // ("lógica unificada"), se guardaba precioCop a secas sin importar conHerrajes
  // — un módulo con herrajes y uno sin herrajes quedaban costando lo mismo.
  const { cop: precioUnitCop, usd: precioUnitUsd } = precioUnitario(input.conHerrajes, res);
  // Los elementos planos (F, PN, TK) se describen con su nombre de producción
  // —FILLER, PANEL, TOEKICK— y **sin** contadores: son una sola pieza, y los
  // `n_puertas`/`n_entrepanos` que arrastraban venían de reglas globales que
  // aplican a todo tipo. Ver `esElementoPlano` en `muebles.ts`. El campo `pref`
  // de la fila conserva el valor original, que alimenta el código comercial.
  const desc = descripcionMueble(input.prefLabel, input.largo, input.alto, input.prof, input.unidad, res.piezas, input.anotaciones);
  return {
    tipo_mueble_id: input.tipoId,
    pref: input.prefLabel ?? null,
    largo: input.largo, alto: input.alto, prof: input.prof, unidad_dim: input.unidad,
    config: {
      preset: input.preset, conHerrajes: input.conHerrajes, /* recargoPct: input.recargoPct, */
      personalizacionMateriales: input.personalizacionMateriales ?? null,
      overrides: input.overrides ?? null, modoFrentes: input.modoFrentes ?? 'normal',
      herrajesExcluidos: input.herrajesExcluidos ?? null,
      herrajesExcluidosEfectivos: input.herrajesExcluidosEfectivos ?? null,
      trm: res.trm, margen: res.margen, margenHerraje: res.margenHerraje,
      margenOverride: input.margenOverride ?? null,
      tarifaMadera: input.tarifaMadera ?? null,
      tarifaHerrajes: input.tarifaHerrajes ?? null,
      descuento: input.descuento ?? null,
      cantoFrentes: input.cantoFrentes ?? null,
      cantoCaja: input.cantoCaja ?? null,
      dbTipo: input.dbTipo ?? null,
      sistemaFrente: input.sistemaFrente ?? 'manija',
      removible: input.removible ?? false,
      rielCodigo: input.rielCodigo ?? null,
      barraCodigo: input.barraCodigo ?? null,
      door: input.door ?? null,
      doorHand: input.doorHand ?? null,
      ...(['W-SM', 'WLD', 'WSM'].includes(res.prefMueble ?? '') ? {
        manoPuerta: requiereManoPuerta(res.prefMueble, res.vars.n_puertas) && manoValida(input.manoPuerta) ? input.manoPuerta : null,
        manoPuertaPendiente: requiereManoPuerta(res.prefMueble, res.vars.n_puertas) && !manoValida(input.manoPuerta),
      } : {}),
      conFondo: input.conFondo !== false,
      preciosTableros: normalizarPreciosTableros(input.preciosTableros),
    },
    cantidad,
    costo_sin_herrajes_cop: res.costoSinHerrajes,
    costo_herrajes_cop: res.costoHerrajes,
    costo_total_cop: res.costoConHerrajes,
    precio_unit_cop: precioUnitCop,
    precio_unit_usd: precioUnitUsd,
    precio_total_cop: precioUnitCop * cantidad,
    precio_total_usd: precioUnitUsd * cantidad,
    descripcion_es: desc,
    anotaciones: normalizarAnotaciones(input.anotaciones),
    breakdown: res,
  };
}

export async function agregarComentarioCotizacion(cotizacionId: string, texto: string) {
  const sb = await createClient();
  const limpio = texto.trim();
  if (!limpio) throw new Error('El comentario no puede estar vacío.');
  if (limpio.length > 2000) throw new Error('El comentario no puede superar 2000 caracteres.');
  const { data, error } = await sb.rpc('cot_agregar_comentario', {
    p_cotizacion_id: cotizacionId,
    p_texto: limpio,
  });
  if (error) throw new Error(error.message);
  return data as ComentarioCotizacion;
}

export function normalizarAnotaciones(value: string | null | undefined) {
  const clean = value?.trim() ?? '';
  if (clean.length > 1000) throw new Error('Las anotaciones no pueden superar 1000 caracteres.');
  return clean || null;
}

export type LineaPersistida = {
  id: string;
  cotizacion_id: string;
  cocina_id: string;
  grupo_id: string;
  posicion_grupo: number;
  tipo_mueble_id: string | null;
  pref: string | null;
  largo: number;
  alto: number;
  prof: number;
  unidad_dim: 'in' | 'cm' | 'mm';
  cantidad: number;
  config: Record<string, unknown> | null;
  codigo_modulo?: string | null;
  descripcion_es?: string | null;
  anotaciones?: string | null;
};

export function inputDesdeLinea(linea: LineaPersistida): AgregarLineaInput {
  const c = linea.config ?? {};
  const excluidos = c.herrajesExcluidosEfectivos ?? c.herrajesExcluidos;
  return {
    tipoId: linea.tipo_mueble_id as string,
    anotaciones: linea.anotaciones ?? null,
    largo: Number(linea.largo), alto: Number(linea.alto), prof: Number(linea.prof),
    unidad: linea.unidad_dim,
    preset: (c.preset ?? {}) as Record<string, string>,
    personalizacionMateriales: (c.personalizacionMateriales ?? undefined) as PersonalizacionMateriales | undefined,
    conHerrajes: c.conHerrajes !== false,
    trm: c.trm == null ? undefined : Number(c.trm),
    overrides: (c.overrides ?? undefined) as Record<string, number> | undefined,
    modoFrentes: (c.modoFrentes ?? 'normal') as CotizarInput['modoFrentes'],
    herrajesExcluidos: Array.isArray(excluidos) ? excluidos.filter((rol): rol is string => typeof rol === 'string') : undefined,
    margenOverride: c.margenOverride == null ? undefined : Number(c.margenOverride),
    tarifaMadera: c.tarifaMadera == null ? undefined : Number(c.tarifaMadera),
    tarifaHerrajes: c.tarifaHerrajes == null ? undefined : Number(c.tarifaHerrajes),
    descuento: c.descuento == null ? undefined : Number(c.descuento),
    cantoFrentes: c.cantoFrentes == null ? undefined : String(c.cantoFrentes),
    cantoCaja: c.cantoCaja == null ? undefined : String(c.cantoCaja),
    rielCodigo: c.rielCodigo == null ? undefined : String(c.rielCodigo),
    barraCodigo: c.barraCodigo == null ? undefined : String(c.barraCodigo),
    cantidad: Number(linea.cantidad || 1),
    prefLabel: linea.pref ?? undefined,
    dbTipo: (c.dbTipo ?? undefined) as string | undefined,
    sistemaFrente: (c.sistemaFrente ?? undefined) as string | undefined,
    removible: c.removible === true,
    door: c.door == null ? undefined : Number(c.door),
    doorHand: c.doorHand === 'L' || c.doorHand === 'R' ? c.doorHand : undefined,
    manoPuerta: manoValida(c.manoPuerta) ? c.manoPuerta : undefined,
    conFondo: c.conFondo !== false,
    preciosTableros: normalizarPreciosTableros(c.preciosTableros),
    // Recalcular no puede fallar por un dato que no existía al guardar; agregar y editar sí lo exigen.
    ...(usaAltoMicroondas(linea.pref) && !Number((c.overrides as Record<string, number> | null)?.MW) ? { altoMwHistorico: true } : {}),
  };
}

async function obtenerSistema(cotizacionId: string): Promise<SistemaMedida> {
  const sb = await createClient();
  const { data, error } = await sb.from('cot_cotizaciones').select('sistema_medida').eq('id', cotizacionId).single();
  if (error || !data) throw new Error('Proyecto no encontrado');
  return (data.sistema_medida ?? 'imperial') as SistemaMedida;
}

/**
 * Orden libre para un grupo nuevo de la cocina.
 *
 * `cot_grupos_modulos` tiene unica `(cocina_id, orden)`. Antes el orden salia del
 * **conteo** de grupos, que solo coincide si los valores son 0..n-1 sin huecos, y
 * `desagruparGrupo` llegaba a insertar varios con un 99999 fijo: desagrupar un
 * grupo de tres modulos reventaba con "duplicate key value violates unique
 * constraint". Con max+1 no hay colision, haya huecos o no; `normalizarGrupos`
 * renumera a 0..n-1 despues.
 */
async function ordenParaGrupoNuevo(
  sb: Awaited<ReturnType<typeof createClient>>,
  cocinaId: string,
): Promise<number> {
  const { data } = await sb.from('cot_grupos_modulos')
    .select('orden').eq('cocina_id', cocinaId)
    .order('orden', { ascending: false }).limit(1).maybeSingle();
  return siguienteOrden((data as { orden: number } | null)?.orden);
}

async function normalizarGrupos(cocinaId: string) {
  const sb = await createClient();
  const { data: grupos, error } = await sb.from('cot_grupos_modulos').select('id').eq('cocina_id', cocinaId).order('orden').order('created_at');
  if (error) throw new Error(error.message);
  for (let i = 0; i < (grupos ?? []).length; i += 1) {
    await sb.from('cot_grupos_modulos').update({ orden: i, etiqueta: `TMP-${grupos![i].id}` }).eq('id', grupos![i].id);
  }
  for (let i = 0; i < (grupos ?? []).length; i += 1) {
    const gid = grupos![i].id;
    await sb.from('cot_grupos_modulos').update({ etiqueta: indiceALetras(i) }).eq('id', gid);
    const { data: lineas } = await sb.from('cot_cotizacion_lineas').select('id').eq('grupo_id', gid).order('posicion_grupo').order('orden');
    for (let p = 0; p < (lineas ?? []).length; p += 1) {
      await sb.from('cot_cotizacion_lineas').update({ posicion_grupo: p + 1, orden: i * 1000 + p }).eq('id', lineas![p].id);
    }
  }
}

export async function recalcularGrupo(
  grupoId: string,
  catalogoPrefetch?: CatalogoPrecompilado,
  sistemaPrefetch?: SistemaMedida
) {
  const sb = await createClient();
  const { data: grupo, error: ge } = await sb.from('cot_grupos_modulos').select('id,cotizacion_id,cocina_id').eq('id', grupoId).single();
  if (ge || !grupo) return;
  const { data, error } = await sb.from('cot_cotizacion_lineas').select('*').eq('grupo_id', grupoId).order('posicion_grupo');
  if (error) throw new Error(error.message);
  const lineas = (data ?? []) as LineaPersistida[];
  if (lineas.length === 0) {
    await sb.from('cot_grupos_modulos').delete().eq('id', grupoId);
    return;
  }
  if (lineas.length > 1 && lineas.some((l) => Number(l.cantidad) !== 1)) {
    throw new Error('Para agrupar módulos, cada línea debe tener cantidad 1.');
  }

  // Las lineas de material suelto no pasan por el motor: no tienen modulo que
  // recalcular. Siempre van solas en su grupo (ver `agregarLineaMaterial`), y se
  // comprueba con `some` para fallar del lado seguro: si alguna vez quedara una
  // mezclada con modulos, se deja el grupo intacto en vez de reventar el
  // recalculo de toda la cotizacion.
  if (grupoSeSaltaElMotor(lineas)) return;

  const [catalogo, proyecto, area] = await Promise.all([
    catalogoPrefetch ?? cargarCatalogoPrecompilado(),
    sb.from('cot_cotizaciones').select('config_default').eq('id', grupo.cotizacion_id).single(),
    sb.from('cot_cocinas').select('nombre').eq('id', grupo.cocina_id).single(),
  ]);
  for (const result of [proyecto, area]) if (result.error) throw new Error(result.error.message);
  const codigosTableros = Object.keys(catalogo.tablerosByCode).map(codigo => ({ codigo }));
  const areaNombre = area.data?.nombre ?? '';
  const configProyecto = proyecto.data?.config_default ?? {};
  const exclusiones = lineas.map(linea => {
    const roles = linea.config?.herrajesExcluidos;
    const individuales = Array.isArray(roles) ? roles.filter((rol): rol is string => typeof rol === 'string') : undefined;
    const pref = catalogo.tiposById[linea.tipo_mueble_id!]?.pref;
    return { individuales, efectivas: exclusionesHerrajesProyecto(individuales, configProyecto.herrajesProyecto, pref, areaNombre) };
  });
  const inputs = lineas.map((linea, i) => {
    const pref = catalogo.tiposById[linea.tipo_mueble_id!]?.pref;
    const guardado = inputDesdeLinea(linea);
    const input = aplicarConfiguracionDbFe(aplicarMaterialesProyecto(guardado, proyecto.data?.config_default ?? {}, pref, area.data?.nombre ?? ''), pref);
    if (guardado.preset.gaveta) input.preset.gaveta = guardado.preset.gaveta;
    return { ...input, herrajesExcluidos: exclusiones[i].efectivas ?? exclusiones[i].individuales, preset: Object.fromEntries(Object.entries(input.preset).map(([rol, codigo]) => [rol, resolverCodigoTablero(codigo, codigosTableros)])) };
  });
  const sistema = sistemaPrefetch ?? await obtenerSistema(grupo.cotizacion_id);
  const calculated = await cotizarGrupo(inputs, catalogo);

  const calculatedRows: { code: string; row: ReturnType<typeof construirFilaLinea> }[] = [];
  for (let i = 0; i < lineas.length; i += 1) {
    const prepared = calculated.preparados[i];
    const pref = sistema === 'metrico'
      ? (prepared?.prefMetrico ?? lineas[i].pref ?? '')
      : (prepared?.prefImperial ?? lineas[i].pref ?? '');
    // El motor solo conoce el prefijo base del tipo (ej. "DB"), no la tipología
    // elegida en el formulario ni el sistema de frente: `codigoComercial` arma el
    // código completo a partir del input de la línea.
    const code = codigoComercial({
      pref,
      largo: inputs[i].largo,
      alto: inputs[i].alto,
      prof: inputs[i].prof,
      zocaloIn: inputs[i].overrides?.zocalo ?? null,
      unidad: inputs[i].unidad,
      sistema,
      sistemaFrente: inputs[i].sistemaFrente,
      dbTipo: inputs[i].dbTipo,
      pcfdCajones: pref === 'PCFD' ? inputs[i].overrides?.n_cajones : undefined,
      door: inputs[i].door,
      doorHand: inputs[i].doorHand,
      manoPuerta: inputs[i].manoPuerta,
      nPuertas: calculated.lineas[i].vars.n_puertas,
      espesorCajaMm: prepared?.calc.tablerosByCode[prepared.calc.preset.caja]?.espesor_mm,
      espesorFrenteMm: prepared?.calc.tablerosByCode[prepared.calc.preset.frente]?.espesor_mm,
      conFondo: inputs[i].conFondo,
    });
    const baseResult = calculated.lineas[i] as CotizarResult;
    const result = {
      ...baseResult,
      prefMueble: pref,
      trm: Number(baseResult.trm ?? inputs[i].trm ?? 4200),
      margen: Number(baseResult.margen ?? calculated.preparados[i]?.margen ?? 0),
    } as CotizarResult;
    const row = construirFilaLinea({ ...inputs[i], prefLabel: pref }, result);
    calculatedRows.push({ code, row });
  }

  const copByLine = distribuirResiduoMoneda(calculatedRows.map(({ row }) => Number(row.precio_total_cop)));
  const usdByLine = distribuirResiduoMoneda(calculatedRows.map(({ row }) => Number(row.precio_total_usd)));
  const codigos = calculatedRows.map(({ code }) => code);
  
  await Promise.all(calculatedRows.map(async ({ row, code }, i) => {
    const quantity = Number(row.cantidad || 1);
    const finalRow = {
      ...row,
      precio_unit_cop: redondearMoneda(copByLine[i] / quantity),
      precio_unit_usd: redondearMoneda(usdByLine[i] / quantity),
      precio_total_cop: copByLine[i],
      precio_total_usd: usdByLine[i],
    };
    const configAnterior = lineas[i].config ?? {};
    const configFinal: Record<string, unknown> = {
      ...configAnterior, ...finalRow.config,
      herrajesExcluidos: exclusiones[i].individuales ?? null,
      herrajesExcluidosEfectivos: exclusiones[i].efectivas ?? null,
    };
    for (const [key, value] of Object.entries(configFinal)) {
      if (value == null && !Object.hasOwn(configAnterior, key)) delete configFinal[key];
    }
    const { error: updateError } = await sb.from('cot_cotizacion_lineas').update({ ...finalRow, config: configFinal, codigo_modulo: code }).eq('id', lineas[i].id);
    if (updateError) throw new Error(updateError.message);
  }));

  const totalCop = redondearMoneda(copByLine.reduce((sum, value) => sum + value, 0));
  const totalUsd = redondearMoneda(usdByLine.reduce((sum, value) => sum + value, 0));
  const { error: groupError } = await sb.from('cot_grupos_modulos').update({
    codigo_grupo: codigoGrupo(codigos), total_cop: totalCop, total_usd: totalUsd,
    breakdown: {
      largo_total_in: calculated.largoTotalIn,
      laterales: calculated.laterales,
      uniones: calculated.uniones,
      piezas_continuas: calculated.piezasContinuas,
    },
  }).eq('id', grupoId);
  if (groupError) throw new Error(groupError.message);
}

export async function agregarLinea(cocinaId: string, input: AgregarLineaInput) {
  const sb = await createClient();
  const variante = await resolverTipologiaFondo(sb, { ...input, altoMwHistorico: undefined });
  const { data: cocina, error: ce } = await sb.from('cot_cocinas').select('id,cotizacion_id').eq('id', cocinaId).single();
  if (ce || !cocina) throw new Error('Cocina no encontrada');
  const cotizacionId = (cocina as { cotizacion_id: string }).cotizacion_id;
  const inputResuelto = await resolverMaterialesDeInput(sb, variante, cocinaId, cotizacionId);

  const res = await cotizar({ ...inputResuelto, herrajesExcluidos: inputResuelto.herrajesExcluidosEfectivos ?? inputResuelto.herrajesExcluidos });
  validarManoPuerta(res.prefMueble, res.vars.n_puertas, inputResuelto.manoPuerta);
  validarMedidasPiezas(res.piezas);
  const { count } = await sb.from('cot_cotizacion_lineas')
    .select('id', { count: 'exact', head: true }).eq('cocina_id', cocinaId);

  const { data: grupo, error: groupError } = await sb.from('cot_grupos_modulos').insert({
    cotizacion_id: cotizacionId,
    cocina_id: cocinaId,
    orden: await ordenParaGrupoNuevo(sb, cocinaId),
    etiqueta: `NUEVO-${crypto.randomUUID()}`,
  }).select('id').single();
  if (groupError || !grupo) throw new Error(groupError?.message ?? 'No se pudo crear el bloque del módulo');

  const { error } = await sb.from('cot_cotizacion_lineas').insert({
    cotizacion_id: cotizacionId,
    cocina_id: cocinaId,
    grupo_id: grupo.id,
    posicion_grupo: 1,
    orden: count ?? 0,
    ...construirFilaLinea(inputResuelto, res),
  });
  if (error) {
    await sb.from('cot_grupos_modulos').delete().eq('id', grupo.id);
    throw new Error(error.message);
  }
  await normalizarGrupos(cocinaId);
  await recalcularGrupo(grupo.id);
  await recomputarTotales(cotizacionId);
  return cotizacionId;
}

// Edita una línea existente recalculando con el motor (mismos datos que al agregar).
export async function editarLinea(lineaId: string, input: AgregarLineaInput) {
  return (await editarLineaConDetalle(lineaId, input)).cotizacionId;
}

export async function editarLineaConDetalle(lineaId: string, input: AgregarLineaInput) {
  const sb = await createClient();
  const variante = await resolverTipologiaFondo(sb, { ...input, altoMwHistorico: undefined });
  const { data: linea, error: le } = await sb.from('cot_cotizacion_lineas').select('*').eq('id', lineaId).single();
  if (le || !linea) throw new Error('Línea no encontrada');
  const cotizacionId = (linea as { cotizacion_id: string }).cotizacion_id;
  const grupoOriginalId = linea.grupo_id;
  const inputResuelto = await resolverMaterialesDeInput(sb, variante, linea.cocina_id, cotizacionId);

  // Validar el resultado independiente antes de crear grupos o modificar filas.
  const inputCalculo = { ...inputResuelto, herrajesExcluidos: inputResuelto.herrajesExcluidosEfectivos ?? inputResuelto.herrajesExcluidos };
  const res = await cotizar(inputCalculo);
  validarManoPuerta(res.prefMueble, res.vars.n_puertas, inputResuelto.manoPuerta);
  validarMedidasPiezas(res.piezas);
  let separar = false;

  if (grupoOriginalId) {
    const { data: groupRows, error: groupError } = await sb.from('cot_cotizacion_lineas').select('*')
      .eq('grupo_id', grupoOriginalId).order('posicion_grupo');
    if (groupError) throw new Error(groupError.message);
    if ((groupRows ?? []).length > 1) {
      const filas = groupRows as LineaPersistida[];
      separar = requiereSepararModulo(inputDesdeLinea(linea), inputResuelto);
      if (!separar) {
        const prospective = filas.map(row => row.id === lineaId ? inputCalculo : inputDesdeLinea(row));
        try { await cotizarGrupo(prospective); } catch (error) {
          const mensaje = error instanceof Error ? error.message : '';
          if (/^(Los módulos (de un grupo|agrupados)|Los frentes pueden|Uno de los tipos seleccionados|Los módulos configurados)/.test(mensaje)) separar = true;
          else throw error;
        }
      }
      if (separar) await cotizarGrupo(filas.filter(row => row.id !== lineaId).map(inputDesdeLinea));
    }
  }

  let nuevoGrupoId: string | undefined;
  if (separar) {
    const { data: nuevoGrupo, error } = await sb.from('cot_grupos_modulos').insert({
      cotizacion_id: cotizacionId, cocina_id: linea.cocina_id,
      orden: await ordenParaGrupoNuevo(sb, linea.cocina_id), etiqueta: `NUEVO-${crypto.randomUUID()}`,
    }).select('id').single();
    if (error || !nuevoGrupo) throw new Error(error?.message ?? 'No se pudo separar el módulo');
    nuevoGrupoId = nuevoGrupo.id;
  }
  const { error } = await sb.from('cot_cotizacion_lineas')
    .update({ ...construirFilaLinea(inputResuelto, res), ...(nuevoGrupoId ? { grupo_id: nuevoGrupoId, posicion_grupo: 1 } : {}) }).eq('id', lineaId);
  if (error) {
    if (nuevoGrupoId) await sb.from('cot_grupos_modulos').delete().eq('id', nuevoGrupoId);
    throw new Error(error.message);
  }
  if (grupoOriginalId) await recalcularGrupo(grupoOriginalId);
  if (nuevoGrupoId) {
    await recalcularGrupo(nuevoGrupoId);
    await normalizarGrupos(linea.cocina_id);
  }
  await recomputarTotales(cotizacionId);
  return { cotizacionId, desagrupado: separar };
}

export async function cambiarGrupoLinea(lineaId: string, etiquetaSolicitada: string) {
  const sb = await createClient();
  const parsed = normalizarEtiquetaGrupo(etiquetaSolicitada);
  const { data: linea, error: lineError } = await sb.from('cot_cotizacion_lineas')
    .select('*').eq('id', lineaId).single();
  if (lineError || !linea) throw new Error('Módulo no encontrado');
  const current = linea as LineaPersistida;
  if (current.config?.clasificacionPdf === 'mesones') throw new Error('Los mesones se mantienen en bloques independientes.');
  if (!current.cocina_id) throw new Error('El módulo no pertenece a una cocina');

  if (!current.grupo_id) {
    const { data: createdG, error: gErr } = await sb.from('cot_grupos_modulos').insert({
      cotizacion_id: current.cotizacion_id,
      cocina_id: current.cocina_id,
      orden: await ordenParaGrupoNuevo(sb, current.cocina_id),
      etiqueta: `NUEVO-${crypto.randomUUID()}`,
    }).select('id').single();
    if (gErr || !createdG) throw new Error(gErr?.message ?? 'No se pudo crear el bloque');
    await sb.from('cot_cotizacion_lineas').update({
      grupo_id: createdG.id,
      posicion_grupo: 1,
    }).eq('id', current.id);
    current.grupo_id = createdG.id;
  }

  const { data: grupos, error: groupsError } = await sb.from('cot_grupos_modulos')
    .select('id,etiqueta,orden').eq('cocina_id', current.cocina_id).order('orden');
  if (groupsError) throw new Error(groupsError.message);
  type GrupoResumen = { id: string; etiqueta: string; orden: number };
  const list = (grupos ?? []) as GrupoResumen[];
  let target: GrupoResumen | null = list.find((g) => g.etiqueta === parsed.letra) ?? null;
  let createdTargetId: string | null = null;

  if (!target) {
    const requestedIndex = Math.min(letrasAIndice(parsed.letra), list.length);
    const { data: created, error } = await sb.from('cot_grupos_modulos').insert({
      cotizacion_id: current.cotizacion_id,
      cocina_id: current.cocina_id,
      orden: list.length,
      etiqueta: `NUEVO-${crypto.randomUUID()}`,
    }).select('id,etiqueta,orden').single();
    if (error || !created) throw new Error(error?.message ?? 'No se pudo crear el grupo');
    const createdRow = created as GrupoResumen;
    createdTargetId = createdRow.id;
    const ordered = [...list, createdRow];
    ordered.splice(requestedIndex, 0, ordered.pop()!);
    for (let i = 0; i < ordered.length; i += 1) {
      await sb.from('cot_grupos_modulos').update({ orden: 10000 + i }).eq('id', ordered[i].id);
    }
    target = createdRow;
  }

  const targetGroup: GrupoResumen = target;
  const { data: targetRows } = await sb.from('cot_cotizacion_lineas').select('*')
    .eq('grupo_id', targetGroup.id).neq('id', lineaId).order('posicion_grupo');
  const prospective = [...((targetRows ?? []) as LineaPersistida[])];
  const requestedPos = Math.max(1, Math.min(parsed.posicion ?? prospective.length + 1, prospective.length + 1));
  prospective.splice(requestedPos - 1, 0, current);
  if (prospective.length > 1) {
    try {
      if (prospective.some(row => row.config?.clasificacionPdf === 'mesones')) {
        throw new Error('Los mesones se mantienen en bloques independientes.');
      }
      if (prospective.some((row) => Number(row.cantidad) !== 1)) {
        throw new Error('Para agrupar módulos, cada línea debe tener cantidad 1.');
      }
      await cotizarGrupo(prospective.map(inputDesdeLinea));
    } catch (error) {
      if (createdTargetId) {
        await sb.from('cot_grupos_modulos').delete().eq('id', createdTargetId);
        await normalizarGrupos(current.cocina_id);
      }
      throw error;
    }
  }

  for (let i = 0; i < prospective.length; i += 1) {
    const { error } = await sb.from('cot_cotizacion_lineas').update({
      grupo_id: targetGroup.id,
      posicion_grupo: i + 1,
    }).eq('id', prospective[i].id);
    if (error) throw new Error(error.message);
  }

  if (current.grupo_id !== targetGroup.id) await recalcularGrupo(current.grupo_id);
  await recalcularGrupo(targetGroup.id);
  await normalizarGrupos(current.cocina_id);
  await recomputarTotales(current.cotizacion_id);
  return current.cotizacion_id;
}

export async function desagruparGrupo(grupoId: string) {
  const sb = await createClient();
  const { data: grupo, error: ge } = await sb.from('cot_grupos_modulos').select('id, cotizacion_id, cocina_id').eq('id', grupoId).single();
  if (ge || !grupo) throw new Error('Grupo no encontrado');

  const { data: lineas, error: le } = await sb.from('cot_cotizacion_lineas').select('id').eq('grupo_id', grupoId).order('posicion_grupo');
  if (le) throw new Error(le.message);
  if (!lineas || lineas.length <= 1) return grupo.cotizacion_id;

  const newGroupIds: string[] = [grupoId];
  for (let i = 1; i < lineas.length; i += 1) {
    const { data: newGrupo, error: groupErr } = await sb.from('cot_grupos_modulos').insert({
      cotizacion_id: grupo.cotizacion_id,
      cocina_id: grupo.cocina_id,
      orden: await ordenParaGrupoNuevo(sb, grupo.cocina_id),
      etiqueta: `NUEVO-${crypto.randomUUID()}`,
    }).select('id').single();
    if (groupErr || !newGrupo) throw new Error(groupErr?.message ?? 'Error al crear nuevo grupo');

    const { error: updateErr } = await sb.from('cot_cotizacion_lineas').update({
      grupo_id: newGrupo.id,
      posicion_grupo: 1,
    }).eq('id', lineas[i].id);
    if (updateErr) throw new Error(updateErr.message);

    newGroupIds.push(newGrupo.id);
  }

  for (const gid of newGroupIds) {
    await recalcularGrupo(gid);
  }

  await normalizarGrupos(grupo.cocina_id);
  await recomputarTotales(grupo.cotizacion_id);
  return grupo.cotizacion_id;
}

export async function reordenarGruposCocina(cocinaId: string, nuevosGrupoIds: string[]) {
  const sb = await createClient();
  const { data: cocina, error: ce } = await sb.from('cot_cocinas').select('cotizacion_id').eq('id', cocinaId).single();
  if (ce || !cocina) throw new Error('Cocina no encontrada');

  for (let i = 0; i < nuevosGrupoIds.length; i += 1) {
    await sb.from('cot_grupos_modulos').update({ orden: 10000 + i }).eq('id', nuevosGrupoIds[i]);
  }
  for (let i = 0; i < nuevosGrupoIds.length; i += 1) {
    await sb.from('cot_grupos_modulos').update({ orden: i }).eq('id', nuevosGrupoIds[i]);
  }

  await normalizarGrupos(cocinaId);
  return cocina.cotizacion_id;
}



export async function actualizarCotizacion(id: string, patch: { nombre?: string; cliente_nombre?: string; comprador_nombre?: string; moneda?: 'COP' | 'USD'; trm?: number; estado?: string; configDefault?: Record<string, unknown> | null; plantillaCema?: CemaTemplate; plantillaFirplak?: FirplakTemplate }) {
  const sb = await createClient();
  if (patch.trm !== undefined && (!Number.isFinite(Number(patch.trm)) || Number(patch.trm) <= 0)) throw new Error('La TRM debe ser mayor que cero.');

  let nuevoMargenOverride: number | null | undefined = undefined;
  let preciosTablerosNuevos: Record<string, number> | undefined;
  let preciosTablerosCambiaron = false;
  let configDefaultParaGuardar = patch.configDefault;
  if (patch.configDefault !== undefined && patch.configDefault !== null) {
    if ('margen' in patch.configDefault) {
      const raw = patch.configDefault.margen;
      if (raw !== '' && raw != null && Number.isFinite(Number(raw))) {
        nuevoMargenOverride = Number(raw) / 100;
      } else {
        nuevoMargenOverride = null;
      }
    }
    if ('preciosTableros' in patch.configDefault) {
      preciosTablerosNuevos = normalizarPreciosTableros(patch.configDefault.preciosTableros);
      configDefaultParaGuardar = { ...patch.configDefault, preciosTableros: preciosTablerosNuevos };
      const { data: actual, error: actualError } = await sb.from('cot_cotizaciones')
        .select('config_default').eq('id', id).single();
      if (actualError) throw new Error(actualError.message);
      const preciosActuales = normalizarPreciosTableros(
        (actual?.config_default as Record<string, unknown> | null)?.preciosTableros,
      );
      const codigos = new Set([...Object.keys(preciosActuales), ...Object.keys(preciosTablerosNuevos)]);
      preciosTablerosCambiaron = [...codigos].some(
        (codigo) => preciosActuales[codigo] !== preciosTablerosNuevos?.[codigo],
      );
    }
  }

  const debeRecalcularLineas = patch.trm !== undefined || nuevoMargenOverride !== undefined || preciosTablerosCambiaron;

  const upd: Record<string, unknown> = {};
  if (patch.nombre !== undefined) upd.nombre = patch.nombre;
  if (patch.cliente_nombre !== undefined) upd.cliente_nombre = patch.cliente_nombre || null;
  if (patch.comprador_nombre !== undefined) upd.comprador_nombre = patch.comprador_nombre || null;
  if (patch.moneda !== undefined) upd.moneda = patch.moneda;
  if (patch.trm !== undefined) upd.trm = patch.trm;
  if (patch.estado !== undefined) upd.estado = patch.estado;
  if (patch.configDefault !== undefined) upd.config_default = configDefaultParaGuardar;
  if (patch.plantillaCema !== undefined) upd.plantilla_cema = patch.plantillaCema;
  if (patch.plantillaFirplak !== undefined) upd.plantilla_firplak = patch.plantillaFirplak;
  const { error } = await sb.from('cot_cotizaciones').update(upd).eq('id', id);
  if (error) throw new Error(error.message);

  if (debeRecalcularLineas) {
    const { data: lineas, error: lineasError } = await sb.from('cot_cotizacion_lineas').select('id,grupo_id,config').eq('cotizacion_id', id);
    if (lineasError) throw new Error(lineasError.message);
    const grupos = new Set<string>();

    await Promise.all(((lineas ?? []) as Array<{ id: string; grupo_id: string | null; config: Record<string, unknown> | null }>).map(async (linea) => {
      const currentConfig = ((linea.config ?? {}) as Record<string, unknown>);
      const configUpdates: Record<string, unknown> = {};
      if (patch.trm !== undefined) {
        configUpdates.trm = Number(patch.trm);
      }
      if (nuevoMargenOverride !== undefined) {
        configUpdates.margenOverride = nuevoMargenOverride;
      }
      if (preciosTablerosCambiaron) {
        configUpdates.preciosTableros = preciosTablerosNuevos ?? {};
      }
      const config = { ...currentConfig, ...configUpdates };
      const { error: configError } = await sb.from('cot_cotizacion_lineas').update({ config }).eq('id', linea.id);
      if (configError) throw new Error(configError.message);
      if (linea.grupo_id) grupos.add(String(linea.grupo_id));
    }));

    const [catalogo, sistema] = await Promise.all([
      cargarCatalogoPrecompilado(),
      obtenerSistema(id),
    ]);

    await Promise.all(Array.from(grupos).map((grupoId) => recalcularGrupo(grupoId, catalogo, sistema)));
    await recomputarTotales(id);
  }
  if (patch.configDefault !== undefined) await sincronizarMaterialesCotizacion(id, { aplicarGavetaGlobal: true });
}

export async function eliminarLinea(cotizacionId: string, lineaId: string) {
  const sb = await createClient();
  const { data: linea } = await sb.from('cot_cotizacion_lineas').select('grupo_id,cocina_id').eq('id', lineaId).single();
  const { error } = await sb.from('cot_cotizacion_lineas').delete().eq('id', lineaId);
  if (error) throw new Error(error.message);
  if (linea?.grupo_id) await recalcularGrupo(linea.grupo_id);
  if (linea?.cocina_id) await normalizarGrupos(linea.cocina_id);
  await recomputarTotales(cotizacionId);
}

export async function eliminarCotizacion(id: string) {
  const sb = await createClient();
  const { error } = await sb.from('cot_cotizaciones').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

export async function duplicarLineaACocina(lineaId: string, nuevaCocinaId: string, cotizacionId: string, nuevaCantidad?: number) {
  const sb = await createClient();
  const { data: lineaOriginal, error: getErr } = await sb.from('cot_cotizacion_lineas').select('*').eq('id', lineaId).single();
  if (getErr || !lineaOriginal) throw new Error('No se pudo encontrar el módulo a copiar');

  const { count } = await sb.from('cot_cotizacion_lineas')
    .select('id', { count: 'exact', head: true }).eq('cocina_id', nuevaCocinaId);

  const { data: grupo, error: groupError } = await sb.from('cot_grupos_modulos').insert({
    cotizacion_id: cotizacionId,
    cocina_id: nuevaCocinaId,
    orden: await ordenParaGrupoNuevo(sb, nuevaCocinaId),
    etiqueta: `COPIA-${crypto.randomUUID()}`,
  }).select('id').single();
  if (groupError || !grupo) throw new Error(groupError?.message ?? 'No se pudo crear el bloque de destino');

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { id, created_at, updated_at, grupo_id, posicion_grupo, codigo_modulo, ...lineaCopy } = lineaOriginal;
  
  const finalCantidad = nuevaCantidad !== undefined ? nuevaCantidad : lineaCopy.cantidad;
  const precio_unit_cop = Number(lineaCopy.precio_unit_cop || 0);
  const precio_unit_usd = Number(lineaCopy.precio_unit_usd || 0);
  
  const { error: insertErr } = await sb.from('cot_cotizacion_lineas').insert({
    ...lineaCopy,
    cocina_id: nuevaCocinaId,
    grupo_id: grupo.id,
    posicion_grupo: 1,
    orden: count ?? 0,
    cantidad: finalCantidad,
    precio_total_cop: precio_unit_cop * finalCantidad,
    precio_total_usd: precio_unit_usd * finalCantidad,
  });
  if (insertErr) {
    await sb.from('cot_grupos_modulos').delete().eq('id', grupo.id);
    throw new Error(insertErr.message);
  }

  await normalizarGrupos(nuevaCocinaId);
  await recalcularGrupo(grupo.id);
  await recomputarTotales(cotizacionId);
}

// Recalcula totales por cocina y del proyecto.
export async function recomputarTotales(cotizacionId: string, cocinasPermitidas?: ReadonlySet<string>) {
  const sb = await createClient();
  const { data: lineas } = await sb.from('cot_cotizacion_lineas')
    .select('cocina_id,precio_total_cop,precio_total_usd').eq('cotizacion_id', cotizacionId);
  const rows = lineas ?? [];

  // Por cocina
  const porCocina: Record<string, { cop: number; usd: number }> = {};
  for (const l of rows) {
    const k = (l as { cocina_id: string | null }).cocina_id;
    if (!k) continue;
    (porCocina[k] ||= { cop: 0, usd: 0 });
    porCocina[k].cop += Number(l.precio_total_cop || 0);
    porCocina[k].usd += Number(l.precio_total_usd || 0);
  }
  const { data: cocinas } = await sb.from('cot_cocinas').select('id, cantidad').eq('cotizacion_id', cotizacionId);
  let total_cop = 0;
  let total_usd = 0;
  for (const c of (cocinas ?? [])) {
    const id = (c as { id: string }).id;
    const cant = Math.max(1, Number((c as { cantidad?: number }).cantidad || 1));
    const base = porCocina[id] ?? { cop: 0, usd: 0 };
    const t_cop = base.cop * cant;
    const t_usd = base.usd * cant;
    if (!cocinasPermitidas || cocinasPermitidas.has(id)) {
      await sb.from('cot_cocinas').update({ total_cop: t_cop, total_usd: t_usd }).eq('id', id);
    }
    total_cop += t_cop;
    total_usd += t_usd;
  }

  // Proyecto
  await sb.from('cot_cotizaciones').update({ total_cop, total_usd }).eq('id', cotizacionId);
}

// Proveedor de cada codigo de tablero, para la propuesta FIRPLAK: sus tablas de
// especificaciones nombran el material y produccion pide ver de quien es
// (PRIMADERA, DURATEX, CHINO...). Devuelve un mapa codigo -> proveedor; un
// codigo sin proveedor registrado simplemente no aparece.
export async function proveedoresDeTableros(codigos: readonly string[]): Promise<Record<string, string>> {
  const unicos = [...new Set(codigos.filter(Boolean))];
  if (!unicos.length) return {};
  const sb = await createClient();
  const { data } = await sb.from('cot_tableros').select('codigo,proveedor').in('codigo', unicos);
  return Object.fromEntries(
    ((data ?? []) as { codigo: string; proveedor: string | null }[])
      .filter((t) => t.proveedor)
      .map((t) => [t.codigo, String(t.proveedor)]),
  );
}

export async function tablerosDeProyecto(): Promise<TableroProyecto[]> {
  const sb = await createClient();
  const { data, error } = await sb.from('cot_tableros').select('codigo,proveedor,sustrato,espesor_mm,color_nombre');
  if (error) throw new Error(error.message);
  return (data ?? []) as TableroProyecto[];
}

async function resolverMaterialesDeInput(sb: Awaited<ReturnType<typeof createClient>>, input: AgregarLineaInput, cocinaId: string, cotizacionId: string): Promise<AgregarLineaInput & { herrajesExcluidosEfectivos?: string[] }> {
  const [area, proyecto, tipo, tableros] = await Promise.all([
    sb.from('cot_cocinas').select('nombre').eq('id', cocinaId).single(),
    sb.from('cot_cotizaciones').select('config_default').eq('id', cotizacionId).single(),
    sb.from('cot_tipos_mueble').select('pref').eq('id', input.tipoId).single(),
    tablerosDeProyecto(),
  ]);
  for (const result of [area, proyecto, tipo]) if (result.error) throw new Error(result.error.message);
  const individual = personalizarMaterialesLinea(input, proyecto.data?.config_default ?? {}, tipo.data?.pref, area.data?.nombre ?? '');
  const resuelto = aplicarConfiguracionDbFe(aplicarMaterialesProyecto(individual, proyecto.data?.config_default ?? {}, tipo.data?.pref, area.data?.nombre ?? ''), tipo.data?.pref);
  if (input.preset.gaveta) resuelto.preset.gaveta = input.preset.gaveta;
  const herrajesExcluidosEfectivos = exclusionesHerrajesProyecto(resuelto.herrajesExcluidos, proyecto.data?.config_default?.herrajesProyecto, tipo.data?.pref, area.data?.nombre ?? '');
  return { ...resuelto, herrajesExcluidosEfectivos, preset: Object.fromEntries(Object.entries(resuelto.preset).map(([rol, codigo]) => [rol, resolverCodigoTablero(codigo, tableros)])) };
}

/** Aplica las características vigentes y recalcula únicamente los grupos afectados. */
export async function sincronizarMaterialesCotizacion(cotizacionId: string, opciones?: { lineasPermitidas?: readonly string[]; aplicarGavetaGlobal?: boolean }) {
  const sb = await createClient();
  const [proyecto, areas, lineas, tipos, tableros] = await Promise.all([
    sb.from('cot_cotizaciones').select('config_default').eq('id', cotizacionId).single(),
    sb.from('cot_cocinas').select('id,nombre').eq('cotizacion_id', cotizacionId),
    sb.from('cot_cotizacion_lineas').select('*').eq('cotizacion_id', cotizacionId),
    sb.from('cot_tipos_mueble').select('id,pref'),
    tablerosDeProyecto(),
  ]);
  for (const result of [proyecto, areas, lineas, tipos]) if (result.error) throw new Error(result.error.message);
  const permitidas = opciones?.lineasPermitidas ? new Set(opciones.lineasPermitidas) : undefined;
  if (permitidas) {
    const alcance = (lineas.data ?? []) as Array<{ id: string; grupo_id: string | null }>;
    const gruposPermitidos = new Set(alcance.filter(l => permitidas.has(l.id)).map(l => l.grupo_id).filter(Boolean));
    if (alcance.some(l => gruposPermitidos.has(l.grupo_id) && !permitidas.has(l.id))) {
      throw new Error('La sincronización limitada no puede recalcular grupos con líneas fuera del alcance.');
    }
  }
  const cfg = structuredClone(proyecto.data?.config_default ?? {}) as ConfigMaterialesProyecto & { herrajesProyecto?: HerrajesProyecto };
  const normalizarPreset = (preset: Record<string, string> | undefined) => preset && Object.fromEntries(Object.entries(preset).map(([rol, codigo]) => [rol, resolverCodigoTablero(codigo, tableros)]));
  cfg.preset = normalizarPreset(cfg.preset);
  for (const key of ['materialesInferiores', 'materialesSuperiores', 'materialesCloset', 'materialesBanos'] as const) {
    if (cfg[key]?.preset) cfg[key]!.preset = normalizarPreset(cfg[key]!.preset);
  }
  if (!permitidas && JSON.stringify(cfg) !== JSON.stringify(proyecto.data?.config_default ?? {})) {
    const { error } = await sb.from('cot_cotizaciones').update({ config_default: cfg }).eq('id', cotizacionId);
    if (error) throw new Error(error.message);
  }
  const nombres = new Map<string, string>(((areas.data ?? []) as Array<{ id: string; nombre: string }>).map(a => [a.id, a.nombre]));
  const prefijos = new Map<string, string>(((tipos.data ?? []) as Array<{ id: string; pref: string }>).map(t => [t.id, t.pref]));
  const grupos = new Set<string>();
  const areasAfectadas = new Set<string>();
  let corregidas = 0;
  for (const linea of lineas.data ?? []) {
    if (permitidas && !permitidas.has(linea.id)) continue;
    if (!linea.tipo_mueble_id) {
      if (linea.config?.material && linea.config.clasificacionPdf !== 'herrajes_otros') {
        const { error } = await sb.from('cot_cotizacion_lineas').update({ config: { ...linea.config, clasificacionPdf: 'herrajes_otros' } }).eq('id', linea.id);
        if (error) throw new Error(error.message);
      }
      continue;
    }
    const actual = inputDesdeLinea(linea as LineaPersistida);
    const pref = prefijos.get(linea.tipo_mueble_id);
    const areaNombre = nombres.get(linea.cocina_id) ?? '';
    const roles = linea.config?.herrajesExcluidos;
    const exclusiones = exclusionesHerrajesProyecto(Array.isArray(roles) ? roles : undefined, cfg.herrajesProyecto, pref, areaNombre);
    const herrajesCambiaron = JSON.stringify(exclusiones ?? null) !== JSON.stringify(linea.config?.herrajesExcluidosEfectivos ?? null);
    const siguiente = aplicarMaterialesProyecto(actual, cfg, pref, areaNombre);
    if (!opciones?.aplicarGavetaGlobal && actual.preset.gaveta) siguiente.preset.gaveta = actual.preset.gaveta;
    siguiente.preset = normalizarPreset(siguiente.preset) ?? {};
    if (!herrajesCambiaron && JSON.stringify(actual.preset) === JSON.stringify(siguiente.preset) && actual.cantoCaja === siguiente.cantoCaja && actual.cantoFrentes === siguiente.cantoFrentes && materialesDelDespieceCoinciden(linea.breakdown, siguiente.preset) && cumpleReglaCantosDelgados(linea.breakdown, siguiente.preset, tableros)) continue;
    const config = { ...linea.config, preset: siguiente.preset, cantoCaja: siguiente.cantoCaja, cantoFrentes: siguiente.cantoFrentes };
    const { error } = await sb.from('cot_cotizacion_lineas').update({ config }).eq('id', linea.id);
    if (error) throw new Error(error.message);
    if (linea.grupo_id) grupos.add(linea.grupo_id);
    if (linea.cocina_id) areasAfectadas.add(linea.cocina_id);
    corregidas += 1;
  }
  if (grupos.size) {
    const catalogo = await cargarCatalogoPrecompilado();
    const sistema = await obtenerSistema(cotizacionId);
    for (const grupoId of grupos) await recalcularGrupo(grupoId, catalogo, sistema);
    await recomputarTotales(cotizacionId, permitidas ? areasAfectadas : undefined);
  }
  return { corregidas, grupos: grupos.size };
}

// Nombre de catalogo de cada herraje, para la lista de la propuesta. Mismo
// criterio que los tableros: un codigo sin registro simplemente no aparece y la
// fila se imprime sin descripcion en vez de con un texto inventado.
export async function nombresDeHerrajes(codigos: readonly string[]): Promise<Record<string, string>> {
  const unicos = [...new Set(codigos.filter(Boolean))];
  if (!unicos.length) return {};
  const sb = await createClient();
  const { data } = await sb.from('cot_herrajes').select('codigo,nombre').in('codigo', unicos);
  return Object.fromEntries(
    ((data ?? []) as { codigo: string; nombre: string | null }[])
      .filter((h) => h.nombre)
      .map((h) => [h.codigo, String(h.nombre)]),
  );
}

// ---------------------------------------------------------------------------
// Lineas de material suelto: tablero, canto o herraje cobrados sin pasar por un
// modulo. La logica de precio vive en `materiales-linea.ts`, que si es
// testeable; aqui solo esta el acceso a datos.
// ---------------------------------------------------------------------------

export type MaterialDisponible = {
  codigo: string;
  etiqueta: string;
  precio: number;
  /** Texto adicional por el que tambien se puede buscar (categoria, proveedor). */
  busqueda?: string;
};

/** Catalogos de Materiales-Parametros, para el selector de la cotizacion. */
export async function getMaterialesDisponibles(): Promise<Record<TipoMaterial, MaterialDisponible[]>> {
  const sb = await createClient();
  const [tableros, cantos, herrajes] = await Promise.all([
    sb.from('cot_tableros').select('codigo,precio_m2,proveedor,espesor_mm').eq('activo', true).order('codigo'),
    sb.from('cot_cantos').select('calibre,precio').eq('activo', true).order('calibre'),
    // `cot_herrajes` nombra esa columna `nombre`, no `descripcion`.
    sb.from('cot_herrajes').select('codigo,precio,nombre,categoria,unidad').eq('activo', true).order('categoria').order('codigo'),
  ]);
  // Un error de consulta devolvia antes una lista vacia, y el formulario decia
  // "0 en catalogo" sin explicar nada. Pedir una columna inexistente se veia
  // igual que un catalogo vacio de verdad.
  for (const [nombre, r] of [['tableros', tableros], ['cantos', cantos], ['herrajes', herrajes]] as const) {
    if (r.error) throw new Error(`No se pudo leer el catalogo de ${nombre}: ${r.error.message}`);
  }
  return {
    tablero: ((tableros.data ?? []) as { codigo: string; precio_m2: number; proveedor: string | null; espesor_mm: number | null }[])
      .map((t) => ({ codigo: t.codigo, precio: Number(t.precio_m2), etiqueta: [t.codigo, t.espesor_mm ? `${t.espesor_mm}mm` : '', t.proveedor ?? ''].filter(Boolean).join(' · '), busqueda: t.proveedor ?? '' })),
    canto: ((cantos.data ?? []) as { calibre: string; precio: number }[])
      .map((c) => ({ codigo: c.calibre, precio: Number(c.precio), etiqueta: `calibre ${c.calibre}` })),
    // Se ofrecen los 19 del catalogo, incluidos los de categoria `consumible`
    // (tarugos, soportes, grapas): tambien se cobran sueltos. La categoria va en
    // la etiqueta y en la busqueda para poder distinguirlos de un vistazo.
    herraje: ((herrajes.data ?? []) as { codigo: string; precio: number; nombre: string | null; categoria: string | null; unidad: string | null }[])
      .map((h) => ({
        codigo: h.codigo,
        precio: Number(h.precio),
        etiqueta: [h.codigo, h.nombre ?? '', h.categoria ? `(${h.categoria})` : ''].filter(Boolean).join(' · '),
        busqueda: [h.categoria ?? '', h.nombre ?? ''].filter(Boolean).join(' '),
      })),
  };
}

/**
 * Agrega a una cocina una linea de material suelto. Va siempre sola en su
 * grupo: `recalcularGrupo` salta los grupos que contienen material, de modo que
 * mezclarla con modulos dejaria esos modulos sin recalcular.
 */
export async function agregarLineaMaterial(
  cocinaId: string,
  entrada: { tipo: TipoMaterial; codigo: string; cantidad: number },
) {
  if (!(Number.isFinite(entrada.cantidad) && entrada.cantidad > 0)) {
    throw new Error('La cantidad debe ser mayor que cero.');
  }
  const sb = await createClient();
  const { data: cocina, error: ce } = await sb.from('cot_cocinas').select('id,cotizacion_id').eq('id', cocinaId).single();
  if (ce || !cocina) throw new Error('Cocina no encontrada');
  const cotizacionId = (cocina as { cotizacion_id: string }).cotizacion_id;

  const catalogo = await getMaterialesDisponibles();
  const item = catalogo[entrada.tipo].find((m) => m.codigo === entrada.codigo);
  if (!item) throw new Error(`No se encontro ${entrada.tipo} con codigo ${entrada.codigo}.`);

  const { data: cab } = await sb.from('cot_cotizaciones').select('trm,config_default').eq('id', cotizacionId).single();
  const cfg = ((cab as { config_default?: Record<string, unknown> } | null)?.config_default ?? {}) as Record<string, unknown>;
  const { data: params } = await sb.from('cot_parametros').select('key,value');
  const P = Object.fromEntries(((params ?? []) as { key: string; value: unknown }[]).map((r) => [r.key, r.value]));
  const num = (v: unknown, d: number) => (v == null || Number.isNaN(Number(v)) ? d : Number(v));

  const precios = calcularPrecioMaterial(
    { ...entrada, precioUnitarioCop: item.precio },
    {
      margenMuebles: num(cfg.margen ?? P.margen_muebles, 0.6),
      margenHerraje: num(cfg.margenHerraje ?? P.margen_herraje, 0.35),
      trm: num((cab as { trm?: number } | null)?.trm, 0),
      descuento: num(cfg.descuento, 0),
    },
  );

  return insertarAdicional(cocinaId, cotizacionId, entrada.codigo,
    { clasificacionPdf: 'herrajes_otros', material: { ...entrada, precioUnitarioCop: item.precio } },
    descripcionMaterial(entrada), precios);
}

export async function obtenerCatalogoMesones(): Promise<CatalogoMesones> {
  const sb = await createClient();
  const { data, error } = await sb.from('cot_parametros').select('value').eq('key', 'mesones').maybeSingle();
  if (error) throw new Error(error.message);
  return (data?.value as CatalogoMesones | undefined) ?? catalogoInicialMesones;
}

export async function obtenerMueblesParaMeson(cocinaId: string) {
  const sb = await createClient();
  const { data: lineas } = await leerCatalogoPaginado<Parameters<typeof mueblesParaMeson>[0][number]>((a, b) =>
    sb.from('cot_cotizacion_lineas')
      .select('id,largo,cantidad,unidad_dim,codigo_modulo,tipo:cot_tipos_mueble(categoria,pref)')
      .eq('cocina_id', cocinaId).order('id').range(a, b));
  return mueblesParaMeson(lineas);
}

export async function agregarLineaMeson(cocinaId: string, materialId: string, opciones: ConfiguracionMeson, lineaId?: string) {
  const sb = await createClient();
  const [area, catalogo, muebles] = await Promise.all([
    sb.from('cot_cocinas').select('cotizacion_id').eq('id', cocinaId).single(),
    obtenerCatalogoMesones(),
    obtenerMueblesParaMeson(cocinaId),
  ]);
  if (area.error || !area.data) throw new Error('Sección no encontrada.');
  const id = area.data.cotizacion_id as string;
  const { data: cab, error } = await sb.from('cot_cotizaciones').select('trm,config_default').eq('id', id).single();
  if (error || !cab) throw new Error('Cotización no encontrada.');
  const material = catalogo.materiales.find(m => m.id === materialId);
  if (!material) throw new Error('Material de mesón no encontrado.');
  const medidas = medidasMesonDesdeMuebles(muebles, opciones);
  const parametros = parametrosParaMeson(catalogo, opciones.tipo ?? 'cocina');
  const resultado = calcularMeson(medidas, material, parametros, Number(cab.trm), Number(cab.config_default?.descuento ?? 0));
  const config = { clasificacionPdf: 'mesones', meson: { medidas, material, parametros, resultado } };
  const descripcion = `${material.nombre} · ${material.origen} · ${resultado.areaSqft.toFixed(2)} ft²`;
  const precios = { costoSinHerrajes: resultado.costoCop, costoHerrajes: 0, costoConHerrajes: resultado.costoCop,
    precioConHerrajesCop: resultado.precioCop, precioConHerrajesUsd: resultado.precioUsd };
  if (!lineaId) return insertarAdicional(cocinaId, id, 'MESON', config, descripcion, precios);

  const { data: linea, error: errorLinea } = await sb.from('cot_cotizacion_lineas')
    .select('config,cantidad').eq('id', lineaId).eq('cocina_id', cocinaId)
    .eq('codigo_modulo', 'MESON').single();
  if (errorLinea || linea?.config?.clasificacionPdf !== 'mesones') throw new Error('Mesón no encontrado.');
  const cantidad = Number(linea.cantidad);
  const { data: actualizada, error: errorGuardado } = await sb.from('cot_cotizacion_lineas').update({
    config: { ...linea.config, ...config }, descripcion_es: descripcion, breakdown: precios,
    costo_sin_herrajes_cop: resultado.costoCop * cantidad, costo_herrajes_cop: 0,
    costo_total_cop: resultado.costoCop * cantidad,
    precio_unit_cop: resultado.precioCop, precio_unit_usd: resultado.precioUsd,
    precio_total_cop: resultado.precioCop * cantidad, precio_total_usd: resultado.precioUsd * cantidad,
  }).eq('id', lineaId).eq('cocina_id', cocinaId).eq('codigo_modulo', 'MESON').select('id').single();
  if (errorGuardado || !actualizada) throw new Error(errorGuardado?.message ?? 'No se pudo guardar el mesón.');
  await normalizarGrupos(cocinaId);
  await recomputarTotales(id);
  return id;
}

async function insertarAdicional<T extends Pick<ReturnType<typeof calcularPrecioMaterial>,
  'costoSinHerrajes' | 'costoHerrajes' | 'costoConHerrajes' | 'precioConHerrajesCop' | 'precioConHerrajesUsd'>>(
  cocinaId: string, cotizacionId: string, codigo: string, config: Record<string, unknown>,
  descripcion: string, precios: T,
) {
  const sb = await createClient();
  const { count } = await sb.from('cot_cotizacion_lineas')
    .select('id', { count: 'exact', head: true }).eq('cocina_id', cocinaId);
  const { data: grupo, error: groupError } = await sb.from('cot_grupos_modulos').insert({
    cotizacion_id: cotizacionId, cocina_id: cocinaId,
    orden: await ordenParaGrupoNuevo(sb, cocinaId), etiqueta: `MAT-${crypto.randomUUID()}`,
  }).select('id').single();
  if (groupError || !grupo) throw new Error(groupError?.message ?? 'No se pudo crear el bloque del material');

  const { error } = await sb.from('cot_cotizacion_lineas').insert({
    cotizacion_id: cotizacionId, cocina_id: cocinaId, grupo_id: grupo.id,
    posicion_grupo: 1, orden: count ?? 0,
    tipo_mueble_id: null, pref: null, sku: codigo,
    codigo_modulo: codigo,
    largo: 0, alto: 0, prof: 0, unidad_dim: 'in',
    cantidad: 1,  // el "cuantos" vive en la cantidad del material, no en la linea
    config,
    costo_sin_herrajes_cop: precios.costoSinHerrajes,
    costo_herrajes_cop: precios.costoHerrajes,
    costo_total_cop: precios.costoConHerrajes,
    precio_unit_cop: precios.precioConHerrajesCop,
    precio_unit_usd: precios.precioConHerrajesUsd,
    precio_total_cop: precios.precioConHerrajesCop,
    precio_total_usd: precios.precioConHerrajesUsd,
    descripcion_es: descripcion,
    breakdown: precios,
  });
  if (error) {
    await sb.from('cot_grupos_modulos').delete().eq('id', grupo.id);
    throw new Error(error.message);
  }
  await normalizarGrupos(cocinaId);
  await recomputarTotales(cotizacionId);
  return cotizacionId;
}
