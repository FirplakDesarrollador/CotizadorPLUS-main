import type { FormatoLamina } from './config';

type Medida = { largoMm: number; anchoMm: number };
export type MedidaCorte = Medida & { medidaConRefilado?: Medida };

/**
 * Refilado efectivo de cada lado de la lámina, en mm. El largo de la lámina corre de
 * izquierda a derecha y el ancho de arriba abajo, como en los esquemas.
 */
export type RefilosLamina = { superior: number; inferior: number; izquierdo: number; derecho: number };

/** Un número se toma como el mismo refilado en los cuatro lados (configuraciones antiguas). */
export function comoRefilos(refilado: number | RefilosLamina): RefilosLamina {
  return typeof refilado === 'number'
    ? { superior: refilado, inferior: refilado, izquierdo: refilado, derecho: refilado }
    : refilado;
}

/** Lo que se pierde por refilado a lo largo (izquierdo + derecho) y a lo ancho (superior + inferior). */
export function margenesRefilado(refilado: number | RefilosLamina): { largo: number; ancho: number } {
  const r = comoRefilos(refilado);
  return { largo: r.izquierdo + r.derecho, ancho: r.superior + r.inferior };
}

/** Si una medida coincide con el lado bruto de la lámina, contiene los dos refilos de ese eje. */
export function medidaParaCorte(
  pieza: Medida, formato: FormatoLamina, refilado: number | RefilosLamina, girable: boolean,
): MedidaCorte | null {
  const m = margenesRefilado(refilado);
  function ajustar(limiteLargo: number, limiteAncho: number, margenLargo: number, margenAncho: number): MedidaCorte | null {
    const ajustarEje = (medida: number, limite: number, margen: number) =>
      margen > 0 && Math.abs(medida - limite) <= 0.05 ? limite - margen : medida;
    const largoMm = ajustarEje(pieza.largoMm, limiteLargo, margenLargo);
    const anchoMm = ajustarEje(pieza.anchoMm, limiteAncho, margenAncho);
    if (!(largoMm > 0 && anchoMm > 0 && largoMm <= limiteLargo - margenLargo && anchoMm <= limiteAncho - margenAncho)) return null;
    return largoMm !== pieza.largoMm || anchoMm !== pieza.anchoMm
      ? { largoMm, anchoMm, medidaConRefilado: { largoMm: pieza.largoMm, anchoMm: pieza.anchoMm } }
      : { largoMm, anchoMm };
  }
  const directa = ajustar(formato.largoMm, formato.anchoMm, m.largo, m.ancho);
  if (directa && !directa.medidaConRefilado) return directa;
  // Girada, el largo de la pieza corre sobre el ancho de la lámina y pierde sus refilos.
  const girada = girable ? ajustar(formato.anchoMm, formato.largoMm, m.ancho, m.largo) : null;
  return girada && !girada.medidaConRefilado ? girada : directa ?? girada;
}

export function areaConSierra(pieza: Medida, formato: FormatoLamina, refilado: number | RefilosLamina, discoMm: number): number {
  const m = margenesRefilado(refilado);
  const largoUtil = formato.largoMm - m.largo;
  const anchoUtil = formato.anchoMm - m.ancho;
  const lado = (medida: number) => medida === largoUtil || medida === anchoUtil ? medida : medida + discoMm;
  return lado(pieza.largoMm) * lado(pieza.anchoMm);
}

/**
 * Cota inferior de láminas por área. Cada pieza ocupa su medida más una sierra y la
 * lámina útil se amplía en una sierra por eje, porque la última pieza de cada fila no la
 * necesita: así dos piezas que caben justas cuentan como una lámina, no como dos.
 */
export function laminasMinimasPorArea(
  piezas: readonly (Medida & { cantidad: number })[], formato: FormatoLamina, refilado: number | RefilosLamina, discoMm: number,
): number {
  const m = margenesRefilado(refilado);
  const util = (formato.largoMm - m.largo + discoMm) * (formato.anchoMm - m.ancho + discoMm);
  const area = piezas.reduce((s, p) => s + p.cantidad * (p.largoMm + discoMm) * (p.anchoMm + discoMm), 0);
  return area > 0 && util > 0 ? Math.max(1, Math.ceil(area / util - 1e-9)) : 0;
}
