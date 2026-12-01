import { codigoComercial, type SistemaMedida } from './module-groups';
import type { UnidadDim } from './engine';
import { manoValida } from './mano-puerta';
import { contarEntrepanos, esElementoPlano, etiquetaDescripcion, gavetasDescripcion, puertasDescripcion } from './muebles';

export const esPanel = (pref: string | null | undefined) => /^PN(?:$|[-\d\s])/i.test(String(pref ?? '').trim());
export function nombrePanel(nota?: string | null): string {
  const detalle = (nota ?? '').trim().replace(/^PN\s*[-–—]\s*/i, '').replace(/^Panel(?:\s+|$)/i, '').replace(/\s+/g, ' ').trim();
  return `PN - Panel${detalle ? ` ${detalle}` : ''}`;
}
export function etiquetaTipoModulo(pref: string, nombre?: string | null): string {
  if (esPanel(pref)) return nombrePanel();
  if (!nombre && /^OW(?:-MO)?(?:-SF)?$/i.test(pref)) {
    return `${pref} — Mueble superior abierto${pref.includes('-MO') ? ' para microondas' : ''}${pref.endsWith('-SF') ? ' (sin fondo)' : ''}`;
  }
  if (!nombre) return pref;
  const prefEnNombre = pref === 'BBLFD' || pref === 'BBLFD-SF'
    ? pref.replace('BBLFD', 'BBLFD-D-L/R')
    : pref;
  return nombre === prefEnNombre || nombre.startsWith(`${prefEnNombre} `) ? nombre : `${prefEnNombre} — ${nombre}`;
}
export function descripcionConNotas(linea: { pref?: string | null; descripcion_es?: string | null; anotaciones?: string | null }): string {
  return esPanel(linea.pref) ? nombrePanel(linea.anotaciones) : [linea.descripcion_es, linea.anotaciones].filter(Boolean).join(' · ');
}

export function descripcionMueble(
  pref: string | null | undefined, largo: number, alto: number, prof: number, unidad: UnidadDim,
  piezas: readonly { pieza: string; cant: number }[], anotaciones?: string | null, nombreTipo?: string | null,
): string {
  if (esPanel(pref)) return nombrePanel(anotaciones);
  const medidas = `${nombreTipo || etiquetaDescripcion(pref)} ${largo}x${alto}x${prof} ${unidad}`.trim();
  if (esElementoPlano(pref)) return medidas;
  const componentes = [
    [puertasDescripcion(pref, piezas), 'puerta(s)'],
    [gavetasDescripcion(piezas), 'gaveta(s)'],
    [contarEntrepanos(piezas), 'entrepaño(s)'],
  ] as const;
  return [medidas, ...componentes.filter(([cantidad]) => cantidad > 0).map(([cantidad, nombre]) => `${cantidad} ${nombre}`)].join(' · ');
}

export type LineaParaNombre = { tipo_mueble_id: string | null; pref?: string | null; codigo_modulo?: string | null; descripcion_es?: string | null; anotaciones?: string | null; largo: number; alto: number; prof: number; unidad_dim: UnidadDim; config?: Record<string, unknown> | null; breakdown?: { vars?: Record<string, number>; piezas?: { pieza: string; cant: number }[] } | null };
export type TipoParaNombre = { id: string; pref: string; pref_imperial?: string | null; pref_metrico?: string | null; nombre_es?: string | null; nombre_en?: string | null };
export type TableroParaNombre = { codigo: string; espesor_mm?: number | null };

/** Proyección de lectura: no modifica precios, selecciones ni snapshots históricos. */
export function normalizarNombresLineas<T extends LineaParaNombre>(lineas: readonly T[], tipos: readonly TipoParaNombre[], tableros: readonly TableroParaNombre[], sistema: SistemaMedida, idioma: 'es' | 'en' = 'es'): T[] {
  const porTipo = new Map(tipos.map(t => [t.id, t]));
  const espesores = new Map(tableros.map(t => [t.codigo, t.espesor_mm]));
  return lineas.map(linea => {
    const cfg = linea.config ?? {};
    if (cfg.material || cfg.clasificacionPdf === 'herrajes_otros' || cfg.clasificacionPdf === 'mesones') return linea;
    const tipo = linea.tipo_mueble_id ? porTipo.get(linea.tipo_mueble_id) : undefined;
    if (!tipo) return linea;
    const preset = (cfg.preset ?? {}) as Record<string, string>;
    const overrides = (cfg.overrides ?? {}) as Record<string, number>;
    const pref = (sistema === 'metrico' ? tipo.pref_metrico : tipo.pref_imperial) || tipo.pref;
    const codigo_modulo = codigoComercial({
      pref, largo: Number(linea.largo), alto: Number(linea.alto), prof: Number(linea.prof), unidad: linea.unidad_dim, sistema,
      espesorCajaMm: espesores.get(preset.caja), espesorFrenteMm: espesores.get(preset.frente),
      sistemaFrente: cfg.sistemaFrente as string | undefined, dbTipo: cfg.dbTipo as string | undefined,
      door: cfg.door == null ? undefined : Number(cfg.door), doorHand: cfg.doorHand as 'L' | 'R' | undefined,
      conFondo: cfg.conFondo !== false, zocaloIn: overrides.zocalo,
      pcfdCajones: pref === 'PCFD' ? overrides.n_cajones : undefined,
      manoPuerta: manoValida(cfg.manoPuerta) ? cfg.manoPuerta : undefined,
      nPuertas: overrides.n_puertas ?? linea.breakdown?.vars?.n_puertas,
    });
    const piezas = linea.breakdown?.piezas;
    const prefVisible = linea.pref?.trim() || tipo.pref;
    const nombreTipo = (idioma === 'en' ? tipo.nombre_en : tipo.nombre_es)?.trim();
    const textoHistorico = /^OW(?:-|$)/i.test(tipo.pref)
      ? linea.descripcion_es?.replace(/\s*·\s*\d+\s+puerta(?:\(s\)|s)?/gi, '')
      : linea.descripcion_es;
    let descripcion_es = textoHistorico;
    if (Array.isArray(piezas) || esPanel(tipo.pref) || (nombreTipo && !textoHistorico)) {
      descripcion_es = descripcionMueble(tipo.pref, Number(linea.largo), Number(linea.alto), Number(linea.prof), linea.unidad_dim, piezas ?? [], linea.anotaciones, nombreTipo || etiquetaDescripcion(prefVisible));
    } else if (nombreTipo && textoHistorico?.startsWith(`${etiquetaDescripcion(prefVisible)} `)) {
      descripcion_es = `${nombreTipo}${textoHistorico.slice(etiquetaDescripcion(prefVisible).length)}`;
    }
    return { ...linea, pref: prefVisible, codigo_modulo, descripcion_es };
  });
}
