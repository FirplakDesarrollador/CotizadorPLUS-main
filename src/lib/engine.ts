// ============================================================================
// Motor de cálculo del Cotizador PLUS (portado y validado contra el Excel CEMA).
// Reproduce al centavo: tablero (área+desperdicio) + canto (por aristas) +
// consumibles + herrajes + cadena de precio (margen/recargo/TRM).
// Es agnóstico de framework: recibe los datos (plantillas, catálogos, parámetros)
// y devuelve el desglose completo.
// ============================================================================

import type { MontajeConfig } from './visualizacion-config';
import { noLlevaCanto } from './cantos';
import { cantidadBisagras } from './bisagras';
import { gavetasDescripcion, puertasDescripcion } from './muebles';
import { herrajesFijosDbFe } from './gavetas';

export const IN2CM = 2.54;
const norm = (s: unknown) => String(s ?? '').toUpperCase().replace(/\s+/g, '');

// --- Evaluador de fórmulas (autoría admin; vars confiables) ---
const ALLOWED = /^[0-9+\-*/().\s A-Za-z_<>=!&|?:]*$/;
export function evalExpr(expr: string | number | null | undefined, vars: Record<string, number | boolean>): number | boolean {
  if (expr === null || expr === undefined || expr === '') return 0;
  // The production DSL generator can emit P--4.5 (P minus a negative offset).
  // Separate the two minus tokens so JS does not parse a postfix decrement.
  const s = String(expr).replace(/--(?=\d|\.)/g, '- -');
  if (!ALLOWED.test(s)) throw new Error(`Expresión no permitida: ${s}`);
  const keys = Object.keys(vars);
  const fn = new Function(...keys, `"use strict"; return (${s});`);
  const v = fn(...keys.map((k) => vars[k]));
  return typeof v === 'boolean' ? v : Number(v);
}

// --- Tipos ---
export type Dims = { L: number; A: number; P: number };
export type UnidadDim = 'in' | 'cm' | 'mm';

export type Regla = { variable: string; condicion: string; valor: string; prioridad: number; tipo_mueble_id: string | null };
export type Pieza = {
  visualizacion?: MontajeConfig | null;
  nombre: string; rol_tablero: string;
  formula_cantidad: string; formula_largo: string | null; formula_ancho: string | null;
  resta_largo?: number; resta_ancho?: number;
  cantos?: { calibre?: string; largos?: number; anchos?: number; despEdges?: number; forceCalibre?: boolean } | null;
  tarugos?: number; soportes?: number;
  modo_agrupacion?: 'local' | 'continua' | 'continua_opcional' | 'lateral_compartido';
  clave_fusion?: string | null;
  formula_largo_grupo?: string | null;
};
export type HerrajePlantilla = { rol: string; herraje_codigo: string | null; selector_key: string | null; formula_cantidad: string };
export type Tablero = { codigo: string; precio_m2: number; espesor_mm?: number | null; formato?: string | null };
export type Canto = { calibre: string; precio: number };
export type Herraje = { codigo: string; precio: number; categoria?: string | null };
export type Parametros = {
  desperdicio_madera: number;
  margenes: Record<string, number>;
  // recargo_extra: number; // DESACTIVADO: Se manejará rentabilidad con márgenes
  trm: { valor: number; modo?: string };
};

export type Preset = Record<string, string>; // rol_tablero -> codigo de tablero

export type CalcInput = {
  dims: Dims;
  unidad?: UnidadDim;
  piezas: Pieza[];
  herrajesPlantilla?: HerrajePlantilla[];
  reglas: Regla[];
  preset: Preset;
  tablerosByCode: Record<string, Tablero>;
  cantosByCalibre: Record<string, Canto>;   // clave normalizada (norm())
  herrajesByCode: Record<string, Herraje>;
  consumiblesBySelector: Record<string, number>; // selector_key -> precio
  etiquetasUnd: number;
  usaCarton?: boolean;
  margen: number;
  margenHerraje?: number; // margen propio de herrajes (ej. 0.35). Default 0.35.
  // recargo: number;     // DESACTIVADO: recargo cliente (ej. 0.10)
  trm: number;
  desperdicio: number;
  overrides?: Record<string, number>; // forzar n_puertas, etc.
  modoFrentes?: 'normal' | 'sin_frentes' | 'solo_frentes'; // O* = sin_frentes ; KF-* = solo_frentes
  herrajesExcluidos?: string[]; // roles de herraje a excluir de esta línea
  descuento?: number;           // descuento final (ej. 0.10). Se aplica al precio.
  cantoFrentes?: string;        // override de calibre de canto para piezas de frente (por proyecto)
  cantoCaja?: string;           // override de calibre de canto para piezas de caja (por proyecto)
  cantoFrentesEnTodasLasPiezas?: boolean; // abiertos: mismo canto de frente en cada arista existente
  rielCodigo?: string;          // código de riel ('RIELTANDEM', etc.)
  barraCodigo?: string;
  tipologia?: { pref: string; categoria: string; nombre_es?: string | null; descripcion_es?: string | null };
};

// Convierte dimensiones de la unidad de entrada a pulgadas (el motor trabaja en pulgadas).
export function toInches(value: number, unidad: UnidadDim): number {
  if (unidad === 'in') return value;
  if (unidad === 'cm') return value / 2.54;
  return value / 25.4; // mm
}

// Separación (reveal) entre frentes contiguos y entre frente y caja: 3.2 mm.
// Confirmado contra 1.937 hojas de ruta de producción (ver
// WikiLLM/wiki/validacion_hojas_de_ruta.md §7).
export const REVEAL_MM = 3.2;
export const REVEAL_IN = REVEAL_MM / 25.4;

// Deriva variables (n_puertas, n_entrepanos, n_patas, n_cajones...) desde reglas.
// `extra` aporta al contexto de evaluación las constantes geométricas (RV, TC, TF, TB).
// Los overrides se inyectan TAMBIÉN en el contexto, no solo al final: una regla puede
// depender de una variable que el usuario fijó a mano (p. ej. `alto_frente_pequeno`
// depende de `n_cajones_pequenos`, que viene de la tipología DB elegida en el formulario).
export function derivarVars(
  reglas: Regla[],
  dims: Dims,
  overrides: Record<string, number> = {},
  extra: Record<string, number> = {},
): Record<string, number> {
  const out: Record<string, number> = {};
  const byVar: Record<string, Regla[]> = {};
  for (const r of reglas) (byVar[r.variable] ||= []).push(r);
  for (const rs of Object.values(byVar)) rs.sort((a, b) => a.prioridad - b.prioridad);

  // Una regla puede depender de otra variable derivada en la misma tanda (ej.
  // alto_frente_pequeno depende de alto_frente_pequeno_base) y el orden de
  // llegada de `reglas` no está garantizado — la consulta de cotizar.ts no
  // lleva ORDER BY. Se resuelve en varias pasadas, reintentando lo que quede
  // bloqueado por un ReferenceError de dependencia, hasta que no haya más
  // progreso (dependencia circular o variable inexistente: error explícito).
  let pendientes = Object.keys(byVar);
  while (pendientes.length > 0) {
    const siguientes: string[] = [];
    for (const variable of pendientes) {
      // Las líneas históricas sin Alto MW evalúan las reglas con 0, igual que
      // el cálculo de piezas; así una regla BMW no rompe por variable ausente.
      const ctx = { MW: 0, ...dims, ...extra, ...out, ...overrides };
      let bloqueada = false;
      for (const r of byVar[variable]) {
        try {
          if (evalExpr(r.condicion, ctx) === true) {
            out[variable] = Number(evalExpr(r.valor, ctx));
            break;
          }
        } catch {
          bloqueada = true;
          break;
        }
      }
      if (bloqueada) siguientes.push(variable);
    }
    if (siguientes.length === pendientes.length) {
      throw new Error(`No se pudieron resolver las reglas de: ${siguientes.join(', ')} (¿dependencia circular o variable inexistente?)`);
    }
    pendientes = siguientes;
  }
  return { ...out, ...overrides };
}

export type Breakdown = {
  vars: Record<string, number>;
  piezas: { pieza: string; rol: string; cant: number; largoIn: number; anchoIn: number; areaCm2: number; cantoLargos: number; cantoAnchos: number; cantoCalibre: string | null; origen?: string; compartida?: boolean; claveFusion?: string }[];
  // `cm2`/`longCm` son la medida NETA que sale del despiece; `m2`/`metros` son el
  // consumo facturable, ya con la merma. `m2 * precio_m2` y `metros * precio`
  // reproducen el costo salvo redondeo, así que la cantidad explica lo que se cobra.
  // Se guardan con más decimales de los que se muestran para no arrastrar ese error.
  maderaPorRol: { rol: string; codigo: string; cm2: number; m2: number; costo: number }[];
  cantoPorCalibre: { calibre: string; longCm: number; metros: number; precio: number; costo: number }[];
  // Merma de madera aplicada (0.10 = 10%). El canto no usa este factor: su merma son
  // 5 cm por arista, ya sumados dentro de `longCm`.
  desperdicio: number;
  consumibles: Record<string, number>;
  cantidadesConsumibles: Record<string, number>;
  herrajes: { rol: string; codigo: string | null; cant: number; precio: number; costo: number }[];
  costoMadera: number;
  costoCanto: number;
  costoConsumibles: number;
  costoSinHerrajes: number;
  costoHerrajes: number;
  costoConHerrajes: number;
  // Precio del mueble (sin herrajes) — se mantiene por compatibilidad.
  precioCop: number;
  // precioCopConRecargo: number; // DESACTIVADO
  precioUsd: number;
  // Herrajes con margen propio (margenHerraje).
  precioHerrajesCop: number;
  // precioHerrajesCopConRecargo: number; // DESACTIVADO
  precioHerrajesUsd: number;
  // Total con herrajes (mueble con su margen + herrajes con el suyo).
  precioConHerrajesCop: number;
  // precioConHerrajesCopConRecargo: number; // DESACTIVADO
  precioConHerrajesUsd: number;
  margenHerraje: number;
};

// Espesor (en pulgadas) del tablero asignado a un rol dentro del preset.
// Devuelve 0 si el rol no está en el preset o el tablero no declara espesor.
export function espesorRolIn(inp: Pick<CalcInput, 'preset' | 'tablerosByCode'>, rol: string): number {
  const codigo = inp.preset[rol];
  if (!codigo) return 0;
  return Number(inp.tablerosByCode[codigo]?.espesor_mm ?? 0) / 25.4;
}

// Constantes geométricas disponibles para toda fórmula de pieza y de regla.
// TC/TR/TF/TB salen del espesor real del tablero elegido para cada rol, así que el
// despiece sigue al material en vez de asumir 15 mm. Las hojas de ruta confirman
// que el descuento interior es exactamente 2 × espesor del lateral (§3 de la wiki).
// Debe usarse en TODO punto donde se evalúen fórmulas — también en group-engine —
// o una fórmula que referencie TC lanzará ReferenceError.
export function geoVars(inp: Pick<CalcInput, 'preset' | 'tablerosByCode'>): Record<string, number> {
  return {
    RV: REVEAL_IN,
    TC: espesorRolIn(inp, 'caja'),
      TR: espesorRolIn(inp, inp.preset.refuerzo ? 'refuerzo' : 'caja'),
    TF: espesorRolIn(inp, 'frente'),
    TB: espesorRolIn(inp, 'fondo'),
  };
}

export function calcularMueble(inp: CalcInput): Breakdown {
  const dims = inp.dims;
  const geo = geoVars(inp);
  const vars = derivarVars(inp.reglas, dims, inp.overrides || {}, geo);
  // Alto MW es una cota de claro libre usada por las fórmulas de paneles; 0 en líneas previas.
  // Legacy cotizaciones pueden no guardar las cotas del entrepaño fijo. Las
  // fórmulas antiguas que las referencian deben evaluar con cero en ese caso.
  const V: Record<string, number> = {
    MW: 0, fijo_inferior_z: 0, fijo_superior_z: 0,
    ...dims, ...geo, ...vars,
  };
  const num = (e: string | number | null | undefined) => Number(evalExpr(e, V));

  const areaPorRol: Record<string, number> = {};
  const cantoPorCal: Record<string, { lenIn: number; edges: number }> = {};
  let tarugos = 0, soportes = 0;
  const piezasDet: Breakdown['piezas'] = [];

  const modo = inp.modoFrentes ?? 'normal';
  for (const pz of inp.piezas) {
    if (pz.rol_tablero === 'gaveta' && Number(inp.tablerosByCode[inp.preset.gaveta]?.espesor_mm) !== 15) throw new Error('Tablero Gaveta debe ser de 15 mm.');
    const esFrente = pz.rol_tablero === 'frente' || /frente/i.test(pz.nombre);
    if (modo === 'sin_frentes' && esFrente) continue;       // open: caja sin puertas/frentes
    if (modo === 'solo_frentes' && !esFrente) continue;     // kit de frentes: solo puertas/frentes
    const cant = num(pz.formula_cantidad);
    // Una dimensión negativa no es física: significa que la geometría de esa pieza no
    // aplica a esta medida (ej. la gaveta de BBL, cuyo `L-30.70` solo tiene sentido por
    // encima de 30.7"). Sin acotar, el área sale negativa y RESTA tablero y canto al
    // mueble, abaratándolo. Se acota a 0: la pieza no aporta, en vez de descontar.
    let lIn = Math.max(0, num(pz.formula_largo) - (pz.resta_largo || 0));
    let aIn = Math.max(0, num(pz.formula_ancho) - (pz.resta_ancho || 0));

    // Regla: Si el mueble usa RIELTANDEM, si alguna medida es ~68.3 mm o variación (ej. 2.6875 in = 68.26 mm),
    // se estandariza a exactamente 68 mm (68 / 25.4 in).
    const rielEsTandem = (!inp.rielCodigo || inp.rielCodigo === 'RIELTANDEM') &&
      (!inp.herrajesPlantilla || inp.herrajesPlantilla.length === 0 || inp.herrajesPlantilla.some((h) => h.herraje_codigo === 'RIELTANDEM'));
    if (rielEsTandem) {
      if (Math.abs(lIn * 25.4 - 68.2625) < 0.35 || Math.abs(lIn * 25.4 - 68.3) < 0.35) {
        lIn = 68 / 25.4;
      }
      if (Math.abs(aIn * 25.4 - 68.2625) < 0.35 || Math.abs(aIn * 25.4 - 68.3) < 0.35) {
        aIn = 68 / 25.4;
      }
    }

    // Los rails/refuerzos y las Golas de catálogo nominal 80 mm llegan de la
    // conversión histórica 3.14961 in. Normalizar antes de calcular área evita
    // exponer 80.01 mm y mantiene costo, canto y despiece sobre 80 mm exactos.
    if (/^(refuerzo(?:_|$)|gola_madera$)/i.test(pz.nombre)) {
      if (Math.abs(lIn * 25.4 - 80) <= 0.05) lIn = 80 / 25.4;
      if (Math.abs(aIn * 25.4 - 80) <= 0.05) aIn = 80 / 25.4;
    }

    const area = cant * lIn * aIn * IN2CM * IN2CM;
    // Solo suma área si la pieza tiene rol de tablero; piezas "canto-only" (sin rol) aportan únicamente canto.
    if (pz.rol_tablero) areaPorRol[pz.rol_tablero] = (areaPorRol[pz.rol_tablero] || 0) + area;
    const c = pz.cantos || {};
    let cantoLargos = 0, cantoAnchos = 0, cantoCalibreResuelto: string | null = null;
    const tabCode = inp.preset[pz.rol_tablero];
    const tab = inp.tablerosByCode[tabCode || ''];
    if (c.calibre && !noLlevaCanto(tab?.espesor_mm)) {
      let cal = c.calibre;
      // Calibre del canto por espesor del tablero Y rol: el FRENTE (canto visible) usa 1mm;
      // la caja e interiores (refuerzo/fondo) usan 0.45mm. (Antes mapeaba TODO 18mm a 22x1,
      // sobre-cobrando el canto de la caja.)
      const esp = Number(tab?.espesor_mm);
      // Una hoja de ruta puede exigir un canto distinto al derivado por rol
      // (p. ej. carcasa abierta de 18mm con canto visible de 1mm). En ese caso
      // la plantilla lo declara explícitamente y conserva el calibre de corte.
      if (!c.forceCalibre) {
        if (esp === 18) cal = (pz.rol_tablero === 'frente') ? '22x1' : '22x0,45';
        else if (esp === 15) cal = (pz.rol_tablero === 'frente') ? '19x1' : '19x0,45';
        if (pz.rol_tablero === 'frente' && inp.cantoFrentes) cal = inp.cantoFrentes;
        if (pz.rol_tablero === 'caja' && inp.cantoCaja) cal = inp.cantoCaja;
      }
      if (inp.cantoFrentesEnTodasLasPiezas || pz.rol_tablero === 'caja_mo') {
        const espFrente = Number(inp.tablerosByCode[inp.preset.frente]?.espesor_mm);
        cal = inp.cantoFrentes || (espFrente === 15 ? '19x1' : '22x1');
      }
      const largos = c.largos || 0, anchos = c.anchos || 0;
      cantoLargos = largos; cantoAnchos = anchos; cantoCalibreResuelto = cal;
      // Se agrupa por la clave NORMALIZADA, no por el texto tal cual. El calibre puede
      // llegar de tres sitios con grafías distintas (la plantilla de la pieza, el valor
      // derivado del espesor, o el override del formulario que viene de `cot_cantos`);
      // agrupar por el texto crudo partía un mismo canto en dos filas del listado.
      const e = (cantoPorCal[norm(cal)] ||= { lenIn: 0, edges: 0 });
      e.lenIn += cant * (largos * lIn + anchos * aIn);
      if (/refuerzo/i.test(pz.nombre)) {
        // el refuerzo posterior siempre suma 8 cm de espesor
        e.lenIn += cant * (8 / IN2CM);
      }
      // aristas para el desperdicio (5cm c/u). Si despEdges está definido, se usa; si no, largos+anchos.
      const de = (c.despEdges !== undefined && c.despEdges !== null) ? c.despEdges : (largos + anchos);
      e.edges += cant * de;
    }
    tarugos += cant * Number(pz.tarugos || 0);
    soportes += cant * (inp.tipologia && /^entrepano(?:_|$)/i.test(pz.nombre)
      ? (lIn > 0 && aIn > 0 ? 4 : 0) : Number(pz.soportes || 0));
    piezasDet.push({
      pieza: pz.nombre, rol: pz.rol_tablero, cant, largoIn: +lIn.toFixed(6), anchoIn: +aIn.toFixed(6), areaCm2: +area.toFixed(2),
      cantoLargos, cantoAnchos, cantoCalibre: cantoCalibreResuelto,
    });
  }

  // Madera. El desperdicio (tarifa madera) es el ÚNICO factor de merma; se fija por proyecto
  // (ej. 10%) o global (15%). No se aplica un markup adicional encima (evita doble conteo).
  let costoMadera = 0; const maderaPorRol: Breakdown['maderaPorRol'] = [];
  for (const [rol, cm2] of Object.entries(areaPorRol)) {
    const tab = inp.tablerosByCode[inp.preset[rol]];
    if (!tab) throw new Error(`Falta tablero para rol "${rol}": ${inp.preset[rol]}`);
    const m2 = cm2 * (1 + inp.desperdicio) / 10000;
    const costo = m2 * Number(tab.precio_m2);
    costoMadera += costo;
    maderaPorRol.push({ rol, codigo: inp.preset[rol], cm2: +cm2.toFixed(2), m2: +m2.toFixed(6), costo: +costo.toFixed(2) });
  }

  // Canto
  let costoCanto = 0; const cantoPorCalibre: Breakdown['cantoPorCalibre'] = [];
  for (const [cal, e] of Object.entries(cantoPorCal)) {
    const cz = inp.cantosByCalibre[cal];
    if (!cz) throw new Error(`Falta canto calibre "${cal}"`);
    const longCm = e.lenIn * IN2CM + e.edges * 5;
    const metros = longCm / 100;
    const costo = metros * Number(cz.precio);
    costoCanto += costo;
    // Se reporta la grafía del catálogo, que es la que ve el usuario al elegirlo.
    cantoPorCalibre.push({ calibre: cz.calibre, longCm: +longCm.toFixed(2), metros: +metros.toFixed(4), precio: Number(cz.precio), costo: +costo.toFixed(2) });
  }

  // Consumibles
  const pc = (sel: string) => Number(inp.consumiblesBySelector[sel] || 0);
  const dimsArr = [dims.L, dims.A, dims.P].sort((a, b) => b - a);
  // Carcasa "abierta" (O*, modo sin_frentes): en el Excel CEMA el costo de cartón (columna Z)
  // es 0 en las 36 filas O*/sin_frentes revisadas — sin puertas que proteger no se empaca en cartón.
  const cartonUnd = (inp.usaCarton === false || modo === 'sin_frentes') ? 0
    : Math.round((((dimsArr[0] * 2 * IN2CM) / 200) * ((dimsArr[1] * 2 * IN2CM) / 130)) * 10) / 10;
  const consumibles = {
    tarugos: tarugos * pc('tarugo'),
    soportes: soportes * pc('soporte'),
    carton: cartonUnd * pc('carton'),
    etiquetas: inp.etiquetasUnd * pc('etiqueta'),
  };
  const cantidadesConsumibles = {
    tarugos,
    soportes,
    carton: cartonUnd,
    etiquetas: inp.etiquetasUnd,
  };
  const costoConsumibles = Object.values(consumibles).reduce((a, b) => a + b, 0);

  const costoSinHerrajes = costoMadera + costoCanto + costoConsumibles;

  // Herrajes
  let costoHerrajes = 0; const herrajesDet: Breakdown['herrajes'] = [];
  const ESTRUCTURAL = new Set(['pata', 'tornillo', 'riel', 'barra']);
  const HERRAJE_DE_PUERTA = new Set(['manija', 'bisagra']);
  // Se deriva del despiece efectivo para cubrir tipos O* y modo sin_frentes.
  const tieneFrentes = piezasDet.some((pieza) => pieza.rol === 'frente' && pieza.cant > 0);
  // Cada trasero alto de gaveta (183mm) requiere un par de barras
  // estabilizadoras. Se deriva del despiece real, no de una tipología manual.
  const paresBarras = piezasDet.reduce((total, pieza) => (
    /^trasero_gaveta/.test(pieza.pieza) && Math.abs(pieza.anchoIn * 25.4 - 183) < 1
      ? total + pieza.cant
      : total
  ), 0);
  // Herrajes excluidos manualmente por la línea (por rol). Permite Open con/sin bisagras,
  // KF sin hardware, o casos donde el cliente compra ciertos herrajes aparte (Omar/Infinitum).
  const excluidos = new Set((inp.herrajesExcluidos || []).map((r) => String(r).toLowerCase()));
  const tipo = inp.tipologia;
  const pref = tipo?.pref ?? '';
  const inferior = tipo?.categoria === 'inferior';
  const superior = tipo?.categoria === 'superior';
  const sinPuertas = /^O(?:W|BFD|SBFD)(?=-|$)/i.test(pref)
    || /\bsin puertas?\b/i.test(`${tipo?.nombre_es ?? ''} ${tipo?.descripcion_es ?? ''}`);
  const puertas = sinPuertas ? [] : piezasDet.filter(p => p.largoIn > 0 && p.anchoIn > 0 && puertasDescripcion(pref, [p]) > 0);
  const nPuertas = puertas.reduce((total, pieza) => total + pieza.cant, 0);
  const alacena = /^(?:AL|OVPC|PC|PCFD|VPC|WPC)(?:-|$)/i.test(pref) || /\balacena\b/i.test(tipo?.nombre_es ?? '');
  const sinManijas = vars.gola === 1 || /(?:^|-)SMG?(?:-|$)/i.test(pref);
  const plantilla = inp.herrajesPlantilla ?? [];
  const fijados = new Map<string, { codigo: string; cantidad: number }>();
  if (tipo && inp.herrajesPlantilla) {
    if (inferior && modo !== 'solo_frentes') {
      fijados.set('pata', { codigo: 'PATA10AJUST', cantidad: 4 });
      fijados.set('tornillo', { codigo: 'TORNILLO858', cantidad: 16 });
    }
    if (inferior || superior || alacena) {
      const plantillaBisagras = plantilla.find(h => h.rol === 'bisagra');
      const paresPlantilla = nPuertas > 0 ? num(plantillaBisagras?.formula_cantidad) || nPuertas : 0;
      fijados.set('bisagra', { codigo: 'BISAGRAPAR', cantidad: alacena ? cantidadBisagras(puertas, 'BISAGRAPAR', paresPlantilla) : nPuertas });
    }
    if (inferior && nPuertas > 0) {
      fijados.set('manija', { codigo: 'MANIJA415', cantidad: nPuertas > 0 && !sinManijas ? nPuertas + gavetasDescripcion(piezasDet) : 0 });
    }
    if (/^DB(?:-|$)/i.test(pref) && modo !== 'solo_frentes') {
      const fe = herrajesFijosDbFe(pref);
      const riel = plantilla.find(h => h.rol === 'riel');
      const codigo = fe ? 'RIELFE500' : inp.rielCodigo ?? riel?.herraje_codigo ?? 'RIELTANDEM';
      fijados.set('riel', { codigo, cantidad: num(riel?.formula_cantidad) || gavetasDescripcion(piezasDet) || vars.n_cajones || 0 });
    }
  }
  if (/^BMW-1(?:-FE)?(?:-SMG?)?(?:-SF)?$/i.test(pref) && modo !== 'solo_frentes') {
    const rielFe = /-FE(?:-|$)/i.test(pref);
    const rielPlantilla = plantilla.find(h => h.rol === 'riel');
    fijados.set('riel', { codigo: rielFe ? 'RIELFE500' : inp.rielCodigo || rielPlantilla?.herraje_codigo || 'RIELTANDEM', cantidad: gavetasDescripcion(piezasDet) || vars.n_cajones || 0 });
  }
  let tieneBarraPlantilla = false;
  for (const hp of plantilla) {
    const rolHerraje = String(hp.rol).toLowerCase();
    if (fijados.has(rolHerraje)) continue;
    if (rolHerraje === 'barra' && herrajesFijosDbFe(pref)) continue;
    // Un módulo sin puertas/frentes no puede cotizar manijas ni bisagras.
    if ((!tieneFrentes || sinPuertas) && HERRAJE_DE_PUERTA.has(rolHerraje)) continue;
    // Kit de frentes: solo herraje de puerta.
    if (modo === 'solo_frentes' && ESTRUCTURAL.has(rolHerraje)) continue;
    // Sistema de frente gola/SM: conserva bisagras y herrajes funcionales, pero no lleva manijas.
    if (sinManijas && rolHerraje === 'manija') continue;
    if (excluidos.has(rolHerraje)) continue;
    const esBarra = rolHerraje === 'barra';
    if (esBarra) tieneBarraPlantilla = true;
    const cant = esBarra ? paresBarras : rolHerraje === 'bisagra'
      ? cantidadBisagras(piezasDet, hp.herraje_codigo, num(hp.formula_cantidad))
      : num(hp.formula_cantidad);
    // BMW-1 usa la barra estándar cuando la línea no eligió una; el resto de
    // tipologías sigue exigiendo la selección explícita del tipo de barra.
    const esBmw = /^BMW-1/i.test(pref);
    if (cant > 0 && ((rolHerraje === 'riel' && inp.rielCodigo === '') || (esBarra && !esBmw && inp.barraCodigo === ''))) throw new Error(`Selecciona el tipo de ${rolHerraje}.`);
    const codigo = rolHerraje === 'riel' ? (inp.rielCodigo || hp.herraje_codigo) : esBarra ? (inp.barraCodigo || (esBmw ? 'BARRAEST' : hp.herraje_codigo)) : hp.herraje_codigo;
    const precio = Number((inp.herrajesByCode[codigo || ''] || {}).precio || 0);
    const costo = cant * precio;
    costoHerrajes += costo;
    herrajesDet.push({ rol: hp.rol, codigo, cant, precio, costo: +costo.toFixed(2) });
  }
  for (const [rol, { codigo, cantidad }] of fijados) {
    if (!(cantidad > 0) || (rol !== 'riel' && excluidos.has(rol))) continue;
    if (!codigo) throw new Error(`Selecciona el tipo de ${rol}.`);
    const precio = Number(inp.herrajesByCode[codigo]?.precio || 0);
    const costo = cantidad * precio;
    costoHerrajes += costo;
    herrajesDet.push({ rol, codigo, cant: cantidad, precio, costo: +costo.toFixed(2) });
  }
  // Algunas plantillas heredadas no incluyen la fila de barra. Si el cálculo
  // lleva herrajes y existen traseros de 183mm, se agrega el par estándar.
  if (paresBarras > 0 && !tieneBarraPlantilla && (plantilla.length || fijados.has('riel')) && modo !== 'solo_frentes' && !excluidos.has('barra') && !herrajesFijosDbFe(pref)) {
    if (inp.barraCodigo === '') throw new Error('Selecciona el tipo de barra.');
    const codigo = inp.barraCodigo || 'BARRAEST';
    const precio = Number(inp.herrajesByCode[codigo]?.precio || 0);
    const costo = paresBarras * precio;
    costoHerrajes += costo;
    herrajesDet.push({ rol: 'barra', codigo, cant: paresBarras, precio, costo: +costo.toFixed(2) });
  }

  const costoConHerrajes = costoSinHerrajes + costoHerrajes;
  // const recF = 1 - inp.recargo;          // recargo/adicional: SOLO al mueble (igual que el Excel)
  const descF = 1 - (inp.descuento || 0);
  const margenHerraje = inp.margenHerraje ?? 0.35;

  // Mueble: su margen, luego recargo (adicional) y descuento.
  const precioCop = costoSinHerrajes / (1 - inp.margen);
  // const precioCopConRecargo = (precioCop / recF) * descF;
  const precioUsd = (precioCop * descF) / inp.trm; // Se remueve precioCopConRecargo

  // Herrajes: su propio margen. El recargo/adicional NO se aplica al herraje (como el Excel); el descuento sí.
  const precioHerrajesCop = costoHerrajes > 0 ? costoHerrajes / (1 - margenHerraje) : 0;
  // const precioHerrajesCopConRecargo = precioHerrajesCop * descF;
  const precioHerrajesUsd = (precioHerrajesCop * descF) / inp.trm; // Se remueve precioHerrajesCopConRecargo

  // Total con herrajes = mueble (margen + recargo) + herrajes (margen propio), con descuento.
  const precioConHerrajesCop = precioCop + precioHerrajesCop;
  // const precioConHerrajesCopConRecargo = precioCopConRecargo + precioHerrajesCopConRecargo;
  const precioConHerrajesUsd = ((precioCop * descF) + (precioHerrajesCop * descF)) / inp.trm; // Se remueve precioConHerrajesCopConRecargo

  return {
    vars, piezas: piezasDet, maderaPorRol, cantoPorCalibre, consumibles, cantidadesConsumibles, herrajes: herrajesDet,
    desperdicio: inp.desperdicio,
    costoMadera, costoCanto, costoConsumibles, costoSinHerrajes, costoHerrajes, costoConHerrajes,
    precioCop, /* precioCopConRecargo, */ precioUsd,
    precioHerrajesCop, /* precioHerrajesCopConRecargo, */ precioHerrajesUsd,
    precioConHerrajesCop, /* precioConHerrajesCopConRecargo, */ precioConHerrajesUsd,
    margenHerraje,
  };
}

export const normCalibre = norm;
