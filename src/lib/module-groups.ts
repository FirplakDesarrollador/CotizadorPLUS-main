import type { UnidadDim } from '@/lib/engine';
import { esIndependienteDeFondo, esMuebleSuperior, altoPorDefectoIn } from '@/lib/muebles';
import { codigoConMano, type ManoPuerta } from './mano-puerta';

export type SistemaMedida = 'imperial' | 'metrico';

export function indiceALetras(index: number): string {
  if (!Number.isInteger(index) || index < 0) throw new Error('Índice de grupo inválido');
  let n = index + 1;
  let out = '';
  while (n > 0) {
    n -= 1;
    out = String.fromCharCode(65 + (n % 26)) + out;
    n = Math.floor(n / 26);
  }
  return out;
}

export function letrasAIndice(value: string): number {
  const letters = value.trim().toUpperCase();
  if (!/^[A-Z]+$/.test(letters)) throw new Error('Letra de grupo inválida');
  let n = 0;
  for (const char of letters) n = n * 26 + char.charCodeAt(0) - 64;
  return n - 1;
}

export function normalizarEtiquetaGrupo(value: string): { letra: string; posicion: number | null } {
  const clean = value.trim().toUpperCase().replace(/\s+/g, '');
  const match = /^([A-Z]+)([1-9]\d*)?$/.exec(clean);
  if (!match) throw new Error('Usa una letra de grupo, opcionalmente seguida de una posición: A, A1, A2…');
  return { letra: match[1], posicion: match[2] ? Number(match[2]) : null };
}

export function etiquetaLinea(etiquetaGrupo: string, posicion: number, cantidad: number): string {
  return cantidad > 1 ? `${etiquetaGrupo}${posicion}` : etiquetaGrupo;
}

export function convertirExacto(value: number, from: UnidadDim, to: UnidadDim): number {
  if (from === to) return value;
  const factors: Record<UnidadDim, Record<UnidadDim, number>> = {
    in: { in: 1, cm: 2.54, mm: 25.4 },
    cm: { in: 1 / 2.54, cm: 1, mm: 10 },
    mm: { in: 1 / 25.4, cm: 0.1, mm: 1 },
  };
  // Elimina ruido binario (30.479999999999997) sin redondear a una medida
  // comercial: conserva las 15 cifras significativas fiables de Number.
  return Number((value * factors[from][to]).toPrecision(15));
}

// Interpreta medidas escritas en fracción imperial (ej. "24 7/8", "24-7/8", "7/8")
// además de números planos ("24.875"). Los campos de Largo/Alto/Prof de AddLineForm
// son de texto libre justamente para permitir este formato; sin este parseo,
// Number("24 7/8") da NaN, que Supabase guarda como NULL y se lee de vuelta como 0
// (un módulo "0x0x0" con costo casi nulo en una cotización real).
export function parseMedida(raw: string | number | null | undefined): number {
  if (typeof raw === 'number') return raw;
  if (typeof raw !== 'string') return NaN;
  const s = raw.trim().replace(/["”]/g, '');
  if (s === '') return NaN;
  const directo = Number(s);
  if (!Number.isNaN(directo)) return directo;
  const m = /^(\d+(?:\.\d+)?)?\s*[-\s]?\s*(\d+)\s*\/\s*(\d+)$/.exec(s);
  if (m && Number(m[3]) > 0) {
    const entero = m[1] ? Number(m[1]) : 0;
    return entero + Number(m[2]) / Number(m[3]);
  }
  return NaN;
}

// Selecciona el precio de una línea según incluya o no herrajes. `res.precioCop`
// (del motor) NUNCA incluye herrajes, tenga o no la línea un margenOverride —
// solo `precioConHerrajesCop` (= precioCop + precioHerrajesCop) los suma. Antes
// de este fix, `cotizaciones.ts` tenía una rama "unificada" que, cuando había
// margenOverride, guardaba precioCop a secas sin importar conHerrajes: un
// módulo con herrajes y uno sin herrajes quedaban costando exactamente lo
// mismo en cualquier proyecto/línea con margen manual. Ver tests/precio-herrajes.test.ts.
export function precioUnitario(
  conHerrajes: boolean,
  res: { precioCop: number; precioUsd: number; precioConHerrajesCop: number; precioConHerrajesUsd: number },
): { cop: number; usd: number } {
  return conHerrajes
    ? { cop: res.precioConHerrajesCop, usd: res.precioConHerrajesUsd }
    : { cop: res.precioCop, usd: res.precioUsd };
}

export function anchoCodigo(value: number, unidad: UnidadDim, sistema: SistemaMedida): string {
  // Los formularios calculan el código mientras el usuario escribe. Un campo
  // vacío o una fracción todavía incompleta produce NaN; no debe llegar al
  // cálculo de fracciones ni derribar el renderizado de toda la página.
  if (!Number.isFinite(value)) return '';
  const target: UnidadDim = sistema === 'imperial' ? 'in' : 'cm';
  const converted = convertirExacto(value, unidad, target);
  if (!Number.isFinite(converted)) return '';
  if (sistema === 'imperial') {
    const denominadorBase = 16;
    let entero = Math.floor(converted);
    let numerador = Math.round((converted - entero) * denominadorBase);
    if (numerador === denominadorBase) {
      entero += 1;
      numerador = 0;
    }
    if (numerador === 0) return String(entero);
    const mcd = (a: number, b: number): number => {
      let x = Math.abs(Math.trunc(a));
      let y = Math.abs(Math.trunc(b));
      while (y !== 0) {
        const resto = x % y;
        x = y;
        y = resto;
      }
      return x || 1;
    };
    const divisor = mcd(numerador, denominadorBase);
    const fraccion = `${numerador / divisor}/${denominadorBase / divisor}`;
    return entero === 0 ? fraccion : `${entero} ${fraccion}`;
  }
  // No redondea: solo elimina ceros de presentación introducidos por Number.
  // Los campos especiales se normalizan internamente a pulgadas con seis
  // decimales. Al volver a cm pueden aparecer residuos visibles
  // (`10` -> `10.00000032`). Se usa la misma precision de los formularios.
  return String(Number(converted.toFixed(6)));
}

// La medida va inmediatamente después de la letra base, no al final del código.
// En los prefijos con sufijo separado por guion (B-FE, UB-FE, V-FE) eso significa
// insertarla antes del guion: B-FE + 12" -> `B12-FE`, no `B-FE12`.
// Los prefijos sin guion (B, SBFD, W, DB...) no cambian: la medida sigue al final,
// donde `codigoComercial()` le concatena después el alto o la tipología.
export function codigoModulo(
  pref: string,
  ancho: number,
  unidad: UnidadDim,
  sistema: SistemaMedida,
): string {
  const medida = anchoCodigo(ancho, unidad, sistema);
  const guion = pref.indexOf('-');
  if (guion === -1) return `${pref}${medida}`;
  return `${pref.slice(0, guion)}${medida}${pref.slice(guion)}`;
}

export function sufijoSistemaFrente(sistemaFrente: string | null | undefined): string {
  return sistemaFrente === 'gola' ? '-SM' : '';
}

// Los superiores de la familia W, los paneles PN, los fillers F, los zocalos TK y gaveteros DFE incluyen el alto en el código
// (W2936 = 29 de largo, 36 de alto): a diferencia de los demás tipos su alto sí
// varía y no es un dato implícito del tipo. WCC queda fuera a propósito — es un
// módulo de clóset (categoria='closet'), no un superior de pared.
const PREFS_ALTO_EN_CODIGO = ['W', 'UW', 'OW', 'WBL', 'WER', 'WLD', 'WPC', 'WSM', 'PN', 'F', 'TK', 'DFE'] as const;
const PREFS_TORRE_DIMENSIONES_TK = ['PC', 'PCFD', 'PCFD-MO', 'VPC', 'OVPC'] as const;

function esTorreConDimensionesTk(pref: string): boolean {
  return (PREFS_TORRE_DIMENSIONES_TK as readonly string[]).includes(pref.replace(/-SF$/, ''))
    || /^PC(?:-MO)?(?:-SMG?)?(?:-SF)?$/.test(pref);
}

export function incluyeAltoEnCodigo(pref: string | null | undefined): boolean {
  const base = String(pref ?? '').toUpperCase().split('-')[0];
  return (PREFS_ALTO_EN_CODIGO as readonly string[]).includes(base);
}

export type CodigoComercialInput = {
  manoPuerta?: ManoPuerta | null;
  nPuertas?: number;
  pref: string;
  largo: number;
  alto: number;
  prof?: number;
  unidad: UnidadDim;
  sistema: SistemaMedida;
  sistemaFrente?: string | null;
  dbTipo?: string | null;
  pcfdCajones?: number | null;
  door?: number | null;
  doorHand?: 'L' | 'R' | null;
  espesorCajaMm?: number | null;
  espesorFrenteMm?: number | null;
  conFondo?: boolean;
  /** Altura del zocalo, normalizada a pulgadas en overrides.zocalo. */
  zocaloIn?: number | null;
};

// Código comercial completo de un módulo. Es la única fuente de verdad del orden
// de los segmentos: el Simulador, el formulario de cotizaciones, el recálculo que
// persiste `codigo_modulo` y el buscador de HDR deben producir exactamente la misma
// cadena para el mismo módulo. Antes cada uno lo armaba por su cuenta y divergían
// (el formulario omitía el alto: `W29-SM` en vez de `W2936-SM`).
export function codigoComercial(input: CodigoComercialInput): string {
  const { pref, largo, alto, prof, unidad, sistema } = input;
  const prefNormalizado = String(pref).toUpperCase();
  const prefSinFondo = prefNormalizado.replace(/-SF$/, '');
  const blindSinFondo = /^(BBLFD(?:-D-L\/R-SM)?|WBL-D-L\/R-SM)-SF$/.test(prefNormalizado);
  // SMG18 es una convención del segmento comercial, no una lista cerrada de
  // tipologías. Aplica a cualquier familia que declare un segmento SMG.
  const esSmg = prefNormalizado.split('-').includes('SMG');
  const esTw = prefNormalizado === 'TW' || prefNormalizado === 'TW-MO';
  const esTwSmPush = prefNormalizado === 'TW-SM-PUSH';
  const esTwSmHood = prefNormalizado === 'TW-SM-HOOD';
  let codigo = codigoModulo(blindSinFondo ? prefSinFondo : pref, largo, unidad, sistema);
  // Las nuevas tipologías con sufijo propio (W-SM, OW-MO, W-SM-PUSH) conservan
  // ese sufijo al final: sus medidas variables se insertan antes de él.
  const agregarMedida = (medida: string) => {
    const guion = codigo.indexOf('-');
    codigo = guion === -1 ? codigo + medida : codigo.slice(0, guion) + medida + codigo.slice(guion);
  };
  const esTorreTk = esTorreConDimensionesTk(prefNormalizado);
  // Los inferiores B omiten únicamente sus dimensiones estándar. Se compara
  // en cm antes de formatear para no perder cambios por redondeo imperial.
  const esInferiorB = prefNormalizado.startsWith('B');
  // Las llamadas históricas sin profundidad no representan geometría completa;
  // conservan su etiqueta. Los formularios y líneas persistidas envían los tres ejes.
  const esDb = /^DB(?:-|$)/.test(prefNormalizado) && prof != null;
  const altoCm = convertirExacto(alto, unidad, 'cm');
  const profCm = prof == null ? NaN : convertirExacto(prof, unidad, 'cm');
  const planoSinProfundidad = prefNormalizado === 'PN' || prefNormalizado === 'F';
  const altoEstandar = altoPorDefectoIn(prefNormalizado, 'inferior');
  const altoOtraFamilia = prof != null && !planoSinProfundidad
    && (altoEstandar == null || Math.abs(altoCm - altoEstandar * 2.54) > 0.001);
  const profOtraFamilia = prof != null && !planoSinProfundidad && Number.isFinite(profCm) && Math.abs(profCm - 60.96) > 0.001
    && (!esInferiorB || Math.abs(profCm - 60.9) > 0.001);
  const altoBVariable = (esInferiorB || esDb) && Number.isFinite(altoCm) && Math.abs(altoCm - 76.2) > 0.001;
  const profBVariable = (esInferiorB || esDb) && Number.isFinite(profCm)
    && Math.abs(profCm - 60.96) > 0.001 && (esDb || Math.abs(profCm - 60.9) > 0.001);
  const esSvfdh = /^SVFDH(?:-|$)/.test(prefNormalizado);
  const altoSufijo = (esSvfdh || altoBVariable || altoOtraFamilia || incluyeAltoEnCodigo(pref) || esTw || esTwSmPush || esTwSmHood || esTorreTk)
    ? anchoCodigo(alto, unidad, sistema)
    : '';
  if (altoSufijo) agregarMedida(altoSufijo);
  // Todos los muebles superiores y DFE incluyen la profundidad tras el alto. WCC se
  // excluye porque, aunque su prefijo empieza por W, pertenece a clóset. La
  // regla vive aquí para que Simulador, Cotizaciones, recálculo y HDR nombren
  // el mismo módulo de forma idéntica.
  const esDfe = prefNormalizado.split('-')[0] === 'DFE';
  const incluyeProfundidad = (esMuebleSuperior(prefNormalizado) && prefNormalizado !== 'WCC')
    || profBVariable
    || profOtraFamilia
    || esTorreTk
    || esDfe || esSvfdh;
  const profSufijo = incluyeProfundidad && prof != null
    ? anchoCodigo(prof, unidad, sistema)
    : '';
  if (profSufijo) agregarMedida(profSufijo);
  // PN es una pieza plana: ni estados heredados de gola/cajonera ni la caja
  // deben introducir segmentos ajenos a sus medidas y al material del frente.
  if (planoSinProfundidad) return `${codigo}${Number(input.espesorFrenteMm) === 15 ? '-15MM' : ''}`;
  let dbSufijo = input.dbTipo ? `-${input.dbTipo.split('-').slice(1).join('-')}` : '';
  const esDbFe = /^(DB|IC)-FE(?:-SF)?$/.test(prefNormalizado);
  if (esDbFe && input.dbTipo === 'DB2-1OP') dbSufijo = '-2-1INT';
  if (esDbFe && dbSufijo) {
    codigo = codigo.replace('-FE', `${dbSufijo}-FE`);
    dbSufijo = '';
  }
  const pcfdSufijo = Number(input.pcfdCajones) > 0 ? `-${Number(input.pcfdCajones)}OP-PUSH` : '';
  const llevaSmPropio = prefNormalizado.split('-').some((segmento) => segmento === 'SM' || segmento === 'SMG')
    || prefNormalizado === 'WSM';
  // DB tradicional y sus configuraciones (DB-1S, DB-2S, DB-2, DB-3, DB-4,
  // DB2-1OP) no son variantes SM. Las familias con Gola son tipos separados
  // DB-*-SM / DB-*-SM-FE, por lo que un estado heredado nunca debe convertir
  // DB en `DBXX-...-SM`.
  const bloqueaSmTransversal = prefNormalizado === 'DB' || esDbFe;
  const bblfdSufijo = prefSinFondo === 'BBLFD'
    && input.door != null
    && Number.isFinite(input.door)
    && input.door > 0
    && input.doorHand
    ? `-D${anchoCodigo(input.door, unidad, sistema)}${input.doorHand}`
    : '';
  if ((prefSinFondo === 'WBL-D-L/R-SM' || prefSinFondo === 'BBLFD-D-L/R-SM')
    && input.door != null
    && Number.isFinite(input.door)
    && input.door > 0
    && input.doorHand) {
    codigo = codigo.replace(
      '-D-L/R-SM',
      `-D${anchoCodigo(input.door, unidad, sistema)}${input.doorHand}-SM`,
    );
  }
  const espesorCajaMm = Number(input.espesorCajaMm);
  const espesorFrenteMm = Number(input.espesorFrenteMm);
  const espesorComun = espesorCajaMm === espesorFrenteMm && [15, 18].includes(espesorCajaMm)
    ? espesorCajaMm
    : null;
  const codigoBase = codigo + bblfdSufijo + dbSufijo + pcfdSufijo
    + (llevaSmPropio || bloqueaSmTransversal ? '' : sufijoSistemaFrente(input.sistemaFrente))
    + (blindSinFondo || (input.conFondo === false
      && !esIndependienteDeFondo(prefNormalizado)
      && !prefNormalizado.split('-').includes('SF')) ? '-SF' : '');
  const tkMedida = esTorreTk && input.zocaloIn != null
    ? anchoCodigo(input.zocaloIn, 'in', sistema)
    : '';
  const finalizar = (valor: string) => codigoConMano(tkMedida ? `${valor} TK${tkMedida}` : valor, prefNormalizado, input.nPuertas, input.manoPuerta);
  // SMG integra el espesor común en su segmento, igual que SM: SMG15/SMG18.
  if (esSmg) return finalizar(espesorComun != null
    ? codigoBase.replace('-SMG', `-SMG${espesorComun}`)
    : codigoBase);
  if (espesorComun == null) return finalizar(codigoBase);
  // En muebles superiores W/TW con sistema SM el indicador de espesor forma
  // parte del propio segmento: `-SM15`, `-SM18` o sus variantes `-PUSH`.
  if (esMuebleSuperior(prefNormalizado) && codigoBase.includes('-SM')) {
    return finalizar(codigoBase.replace('-SM', `-SM${espesorComun}`));
  }
  return finalizar(`${codigoBase}-${espesorComun === 18 ? '18MM' : '15MM'}`);
}

export function codigoGrupo(codigos: string[]): string {
  return codigos.join('.');
}

export function redondearMoneda(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function distribuirResiduoMoneda(values: number[]): number[] {
  if (values.length === 0) return [];
  const target = redondearMoneda(values.reduce((sum, value) => sum + value, 0));
  let allocated = 0;
  return values.map((value, index) => {
    const rounded = index === values.length - 1
      ? redondearMoneda(target - allocated)
      : redondearMoneda(value);
    allocated = redondearMoneda(allocated + rounded);
    return rounded;
  });
}

const PASTELES = [
  'bg-blue-50/70', 'bg-emerald-50/70', 'bg-amber-50/70', 'bg-violet-50/70',
  'bg-rose-50/70', 'bg-cyan-50/70', 'bg-lime-50/70', 'bg-orange-50/70',
] as const;

export function colorGrupo(orden: number): string {
  return PASTELES[Math.abs(orden) % PASTELES.length];
}

export type HerrajeDetalle = {
  rol: string;
  codigo: string | null;
  cant: number;
  precio: number;
  costo: number;
};

export type PreciosLinea = {
  unitUsdSin: number;
  totalUsdSin: number;
  unitCopSin: number;
  totalCopSin: number;
  unitUsdCon: number;
  totalUsdCon: number;
  unitCopCon: number;
  totalCopCon: number;
  herrajes: HerrajeDetalle[];
};

export function obtenerPreciosLinea(linea: {
  cantidad?: number;
  precio_unit_usd?: number;
  precio_unit_cop?: number;
  precio_total_usd?: number;
  precio_total_cop?: number;
  costo_sin_herrajes_cop?: number;
  costo_herrajes_cop?: number;
  costo_total_cop?: number;
  config?: { conHerrajes?: boolean; margenOverride?: number } | null;
  breakdown?: {
    precioUsd?: number;
    precioCop?: number;
    precioConHerrajesUsd?: number;
    precioConHerrajesCop?: number;
    herrajes?: HerrajeDetalle[];
    [key: string]: unknown;
  } | null;
}, trm = 4200): PreciosLinea {
  const cant = Math.max(1, Number(linea.cantidad || 1));
  const bd = linea.breakdown;

  let unitUsdSin = Number(bd?.precioUsd ?? 0);
  let unitCopSin = Number(bd?.precioCop ?? 0);
  let unitUsdCon = Number(bd?.precioConHerrajesUsd ?? 0);
  let unitCopCon = Number(bd?.precioConHerrajesCop ?? 0);

  const fallbackUnitUsd = Number(linea.precio_unit_usd || 0);
  const fallbackUnitCop = Number(linea.precio_unit_cop || (fallbackUnitUsd * (trm || 4200)));

  if (!unitUsdCon && !unitCopCon) {
    unitUsdCon = fallbackUnitUsd;
    unitCopCon = fallbackUnitCop;
  }

  if (!unitUsdSin && !unitCopSin) {
    const costoSin = Number(linea.costo_sin_herrajes_cop || 0);
    const costoCon = Number(linea.costo_total_cop || 0);
    if (costoCon > 0 && costoSin > 0 && costoSin < costoCon) {
      const ratio = costoSin / costoCon;
      unitUsdSin = redondearMoneda(unitUsdCon * ratio);
      unitCopSin = redondearMoneda(unitCopCon * ratio);
    } else {
      unitUsdSin = unitUsdCon;
      unitCopSin = unitCopCon;
    }
  }

  const herrajes = ((bd?.herrajes ?? []) as HerrajeDetalle[]).filter((h) => Number(h.cant || 0) > 0);

  return {
    unitUsdSin: redondearMoneda(unitUsdSin),
    totalUsdSin: redondearMoneda(unitUsdSin * cant),
    unitCopSin: redondearMoneda(unitCopSin),
    totalCopSin: redondearMoneda(unitCopSin * cant),
    unitUsdCon: redondearMoneda(unitUsdCon),
    totalUsdCon: redondearMoneda(unitUsdCon * cant),
    unitCopCon: redondearMoneda(unitCopCon),
    totalCopCon: redondearMoneda(unitCopCon * cant),
    herrajes,
  };
}

export type LineaMargenInput = {
  cantidad?: number;
  costo_total_cop?: number;
  costo_sin_herrajes_cop?: number;
  costo_herrajes_cop?: number;
  precio_total_cop?: number;
  breakdown?: {
    precioCop?: number;
    precioConHerrajesCop?: number;
    costoSinHerrajes?: number;
    costoConHerrajes?: number;
    [key: string]: unknown;
  } | null;
};

export type CocinaMargenInput = {
  cantidad?: number;
  lineas: LineaMargenInput[];
};

export type MargenGlobalProyecto = {
  sinHerrajes: number | null;
  conHerrajes: number | null;
};

/**
 * Calcula el margen global (ponderado) del proyecto con y sin herrajes (%):
 * - sinHerrajes: ((Precio s/H - Costo s/H) / Precio s/H) * 100
 * - conHerrajes: ((Precio c/H - Costo c/H) / Precio c/H) * 100
 */
export function calcularMargenGlobalProyecto(
  cocinas: CocinaMargenInput[],
  totalCopCabecera?: number
): MargenGlobalProyecto {
  let totalCostoSin = 0;
  let totalCostoCon = 0;
  let totalPrecioSin = 0;
  let totalPrecioCon = 0;

  for (const c of cocinas) {
    const cantCocina = Math.max(1, Number(c.cantidad || 1));
    let cocinaCostoSin = 0;
    let cocinaCostoCon = 0;
    let cocinaPrecioSin = 0;
    let cocinaPrecioCon = 0;

    for (const l of c.lineas) {
      const cantLinea = Number(l.cantidad || 0);
      const bd = l.breakdown;

      const unitCostoSin = Number(
        l.costo_sin_herrajes_cop ??
        bd?.costoSinHerrajes ??
        (Number(l.costo_total_cop || 0) - Number(l.costo_herrajes_cop || 0))
      );
      const unitCostoCon = Number(
        l.costo_total_cop ??
        bd?.costoConHerrajes ??
        (unitCostoSin + Number(l.costo_herrajes_cop || 0))
      );

      cocinaCostoSin += unitCostoSin * cantLinea;
      cocinaCostoCon += unitCostoCon * cantLinea;

      const unitPrecioCon = Number(
        bd?.precioConHerrajesCop ??
        (l.precio_total_cop != null && cantLinea > 0 ? l.precio_total_cop / cantLinea : 0)
      );
      const unitPrecioSin = Number(
        bd?.precioCop ??
        (unitCostoCon > 0 && unitCostoSin > 0 && unitCostoSin < unitCostoCon
          ? unitPrecioCon * (unitCostoSin / unitCostoCon)
          : unitPrecioCon)
      );

      cocinaPrecioSin += unitPrecioSin * cantLinea;
      cocinaPrecioCon += unitPrecioCon * cantLinea;
    }

    totalCostoSin += cocinaCostoSin * cantCocina;
    totalCostoCon += cocinaCostoCon * cantCocina;
    totalPrecioSin += cocinaPrecioSin * cantCocina;
    totalPrecioCon += cocinaPrecioCon * cantCocina;
  }

  const precioConFinal = totalCopCabecera != null && totalCopCabecera > 0 ? totalCopCabecera : totalPrecioCon;
  const sinHerrajes = totalPrecioSin > 0 ? ((totalPrecioSin - totalCostoSin) / totalPrecioSin) * 100 : null;
  const conHerrajes = precioConFinal > 0 ? ((precioConFinal - totalCostoCon) / precioConFinal) * 100 : null;

  return { sinHerrajes, conHerrajes };
}

