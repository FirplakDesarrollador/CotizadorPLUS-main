import { calcAreaM2, calcPrecio } from './catalogo-tableros-calculos';

export type MapeoPrecioTablero = {
  id?: string;
  codigo_cotizador: string;
  sku_sap_base: string;
  lista_sap: number;
  proveedor: string;
  descripcion_grupo?: string | null;
  activo: boolean;
  precio_cache: number | null;
  precio_actualizado_en: string | null;
};

export type TableroConPrecioM2 = {
  codigo: string;
  precio_m2: number;
  area_m2?: number | null;
  formato?: string | null;
  precio_real?: number | null;
};

export type OverlayAdminTablero<T extends TableroConPrecioM2> = T & {
  sap_overlay?: boolean;
  sap_precio_m2?: number;
  sap_precio_real?: number | null;
  sap_precio_actualizado_en?: string | null;
};

export function precioCacheValido(mapeo: Pick<MapeoPrecioTablero, 'activo' | 'precio_cache'> | null | undefined): number | null {
  if (!mapeo || mapeo.activo !== true) return null;
  const precio = Number(mapeo.precio_cache);
  return Number.isFinite(precio) && precio > 0 ? precio : null;
}

export function indexarMapeosActivos(mapeos: readonly MapeoPrecioTablero[]): Map<string, MapeoPrecioTablero> {
  const index = new Map<string, MapeoPrecioTablero>();
  for (const mapeo of mapeos) {
    if (precioCacheValido(mapeo) == null) continue;
    index.set(mapeo.codigo_cotizador, mapeo);
  }
  return index;
}

/** Superpone precio_m2 = precio_cache. No muta los objetos de entrada. */
export function overlayPrecioM2Tableros<T extends TableroConPrecioM2>(
  tableros: readonly T[],
  mapeos: readonly MapeoPrecioTablero[],
): T[] {
  const activos = indexarMapeosActivos(mapeos);
  if (activos.size === 0) return tableros.map((tablero) => tablero);
  return tableros.map((tablero) => {
    const cache = precioCacheValido(activos.get(tablero.codigo));
    return cache == null ? tablero : { ...tablero, precio_m2: cache };
  });
}

export function overlayPrecioM2ByCode<T extends TableroConPrecioM2>(
  tablerosByCode: Record<string, T>,
  mapeos: readonly MapeoPrecioTablero[],
): Record<string, T> {
  const activos = indexarMapeosActivos(mapeos);
  if (activos.size === 0) return tablerosByCode;
  const result = { ...tablerosByCode };
  for (const [codigo, mapeo] of activos) {
    const tablero = tablerosByCode[codigo];
    const cache = precioCacheValido(mapeo);
    if (!tablero || cache == null) continue;
    result[codigo] = { ...tablero, precio_m2: cache };
  }
  return result;
}

function areaTablero(tablero: TableroConPrecioM2): number | null {
  const area = Number(tablero.area_m2);
  if (Number.isFinite(area) && area > 0) return area;
  return typeof tablero.formato === 'string' ? calcAreaM2(tablero.formato) : null;
}

/**
 * Overlay de Admin: conserva precio_m2/precio_real de catálogo para que Editar
 * no persista el caché SAP en cot_tableros. La vista usa sap_precio_*.
 */
export function overlayAdminTableros<T extends TableroConPrecioM2>(
  tableros: readonly T[],
  mapeos: readonly MapeoPrecioTablero[],
): OverlayAdminTablero<T>[] {
  const activos = indexarMapeosActivos(mapeos);
  return tableros.map((tablero) => {
    const mapeo = activos.get(tablero.codigo);
    const cache = precioCacheValido(mapeo);
    if (!mapeo || cache == null) return tablero;
    return {
      ...tablero,
      sap_overlay: true,
      sap_precio_m2: cache,
      sap_precio_real: calcPrecio(cache, areaTablero(tablero)),
      sap_precio_actualizado_en: mapeo.precio_actualizado_en,
    };
  });
}

export function extraerPrecioSapExacto(
  payload: unknown,
  skuSapBase: string,
): { ok: true; price: number } | { ok: false; reason: string } {
  if (!payload || typeof payload !== 'object') {
    return { ok: false, reason: 'Respuesta SAP vacía o inválida' };
  }
  const items = (payload as { items?: unknown }).items;
  if (!Array.isArray(items)) {
    return { ok: false, reason: 'La respuesta SAP no incluye items' };
  }
  const exacto = items.find((item) => {
    if (!item || typeof item !== 'object') return false;
    return (item as { itemCode?: unknown }).itemCode === skuSapBase;
  }) as { price?: unknown } | undefined;
  if (!exacto) {
    return { ok: false, reason: `SKU exacto ${skuSapBase} no encontrado en la lista SAP` };
  }
  const price = Number(exacto.price);
  if (!Number.isFinite(price) || price <= 0) {
    return { ok: false, reason: `Precio SAP inválido para ${skuSapBase}` };
  }
  return { ok: true, price };
}

export function urlConsultaSapPrecio(listaSap: number, skuSapBase: string, baseUrl = process.env.CONSULTA_SAP_URL || 'https://consulta-sap.vercel.app'): string {
  const url = new URL('/api/sap/price-lists', baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`);
  url.searchParams.set('priceListNo', String(listaSap));
  url.searchParams.set('search', skuSapBase);
  url.searchParams.set('limit', '10');
  return url.toString();
}
