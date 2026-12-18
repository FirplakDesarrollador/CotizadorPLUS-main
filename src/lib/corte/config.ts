// Parámetros de planta del optimizador de corte. Viven en `cot_parametros` bajo la
// llave `optimizador` (migración 0180) y se editan desde la pestaña Optimizador.
// Módulo puro: sin Next ni Supabase, para poder probarlo igual que el motor.
// Valores confirmados por producción el 2026-10-07; ver docs/plan_optimizador_corte.md §4.1.
// La seccionadora se elige de un catálogo fijo (`maquinas.ts`): su ficha limita la pila
// y los niveles, y cada máquina conserva sus propios parámetros editables en `perfiles`.
import {
  LADOS_REFILADO, MAQUINAS, MAQUINA_IDS, PRIMER_CORTE, esMaquinaId, inferirMaquinaId, laminasMaxPorPila,
  type FichaMaquina, type MaquinaId, type PerfilMaquina, type PrimerCorte, type RefiladoLados,
} from './maquinas';
import type { RefilosLamina } from './medida-corte';

export type FormatoLamina = { codigo: string; largoMm: number; anchoMm: number; activo: boolean };
export type PilaEspesor = { espesorMm: number; laminas: number };
export type TexturaVeta = { nombre: string; rotaVeta: boolean };
export type CriterioOptimizacion = 'desperdicio' | 'laminas' | 'sobrante_ultima' | 'cortes';

export type ConfigOptimizador = {
  /** Seccionadora elegida en el catálogo de planta. */
  maquinaId: MaquinaId;
  /** Nombre de la seccionadora; se deriva de `maquinaId` (no se edita a mano). */
  maquina: string;
  discoMm: number;
  /** Fases de corte de guillotina; ver `PerfilMaquina`. */
  nivelesCorte: number;
  primerCorte: PrimerCorte;
  giraLamina: boolean;
  refiladoMm: number;
  refiladoMaxMm: number;
  refiladoLados: RefiladoLados;
  refiladoFase2Mm: number;
  refiladoFase3Mm: number;
  refilarSoloZonaUsada: boolean;
  sobranteMinLargoMm: number;
  sobranteMinAnchoMm: number;
  sobranteEnUltimaLamina: boolean;
  desperdicioMaxPct: number;
  // Ritmo de la seccionadora. Lo consume `plan-diario.ts`; 0 = sin definir y sin plan de días.
  piezasPorDia: number;
  /** Combinaciones que prueba el acomodo por material antes de quedarse con la mejor. */
  iteraciones: number;
  /** Tope de tiempo por material, en ms: el acomodo corre en el navegador. */
  tiempoMaxMs: number;
  /** D4: margen sobre el ritmo diario, en %. 0 = el ritmo es exacto. */
  toleranciaRitmoPct: number;
  /** D5: dias ademas de los que exige el ritmo, si bajan el desperdicio. */
  diasExtraPermitidos: number;
  /** Tope de tiempo de la busqueda de reparto entre dias, en ms. */
  repartoTiempoMs: number;
  /**
   * Heuristicas de acomodo que se prueban (0 = las 20). La busqueda de reparto usa
   * unas pocas porque acomoda miles de veces; el plan final usa todas.
   */
  heuristicasMax: number;
  pilas: PilaEspesor[];
  formatos: FormatoLamina[];
  texturas: TexturaVeta[];
  criterio: CriterioOptimizacion[];
  /**
   * Parámetros editables de cada seccionadora. Los de la máquina activa son espejo
   * de los campos de arriba (`discoMm`, `pilas`…), que son los que lee el motor.
   */
  perfiles: Record<MaquinaId, PerfilMaquina>;
};

export const CRITERIOS: { key: CriterioOptimizacion; label: string }[] = [
  { key: 'desperdicio', label: 'No superar el desperdicio máximo por material' },
  { key: 'laminas', label: 'Usar menos láminas' },
  { key: 'sobrante_ultima', label: 'Dejar el sobrante en la última lámina, en una sola pieza' },
  { key: 'cortes', label: 'Hacer menos cortes' },
];

const perfilesDefecto = () =>
  Object.fromEntries(MAQUINA_IDS.map((id) => [id, structuredClone(MAQUINAS[id].perfilDefecto)])) as Record<MaquinaId, PerfilMaquina>;

export const CONFIG_OPTIMIZADOR_DEFAULT: ConfigOptimizador = {
  maquinaId: 'holzher-6120p',
  maquina: MAQUINAS['holzher-6120p'].nombre,
  discoMm: 4.4,
  // Provisional: producción aún no confirma los niveles de guillotina.
  nivelesCorte: 3,
  primerCorte: 'libre',
  giraLamina: true,
  refiladoMm: 5,
  refiladoMaxMm: 9,
  refiladoLados: { superior: null, inferior: null, izquierdo: null, derecho: null },
  refiladoFase2Mm: 0,
  refiladoFase3Mm: 0,
  refilarSoloZonaUsada: true,
  sobranteMinLargoMm: 1000,
  sobranteMinAnchoMm: 500,
  sobranteEnUltimaLamina: true,
  desperdicioMaxPct: 15,
  piezasPorDia: 0,
  iteraciones: 2000,
  tiempoMaxMs: 150,
  toleranciaRitmoPct: 0,
  diasExtraPermitidos: 0,
  repartoTiempoMs: 5000,
  heuristicasMax: 0,
  pilas: [
    { espesorMm: 15, laminas: 4 },
    { espesorMm: 18, laminas: 3 },
  ],
  formatos: [
    { codigo: '183X244', largoMm: 2440, anchoMm: 1830, activo: true },
    { codigo: '124X246', largoMm: 2460, anchoMm: 1240, activo: true },
    // Existen en el catálogo pero producción no los confirmó.
    { codigo: '122X244', largoMm: 2440, anchoMm: 1220, activo: false },
    { codigo: '280X207', largoMm: 2800, anchoMm: 2070, activo: false },
  ],
  texturas: [
    { nombre: 'Soft', rotaVeta: true },
    { nombre: 'Rustick', rotaVeta: false },
    { nombre: 'Amazonas', rotaVeta: false },
  ],
  criterio: ['desperdicio', 'laminas', 'sobrante_ultima', 'cortes'],
  perfiles: perfilesDefecto(),
};

const num = (v: unknown, def: number, min = 0, max = Number.POSITIVE_INFINITY) => {
  // `Number(null)` y `Number('')` dan 0, no NaN: sin esto una llave vacia en la base
  // se leeria como cero —disco de 0 mm, busqueda apagada— en vez de tomar el defecto.
  if (v == null || v === '') return def;
  const n = typeof v === 'string' ? Number(v.replace(',', '.')) : Number(v);
  if (!Number.isFinite(n)) return def;
  return Math.min(max, Math.max(min, n));
};
const bool = (v: unknown, def: boolean) => (typeof v === 'boolean' ? v : def);
const texto = (v: unknown, def: string) => (typeof v === 'string' && v.trim() ? v.trim() : def);

// `cot_tableros.formato` mezcla "183X244" y "183x244". La clave canónica es en mayúsculas.
export function normalizarFormato(formato: string | null | undefined): string {
  return String(formato ?? '').trim().toUpperCase().replace(/\s+/g, '');
}

// "183X244" está en cm: lado mayor = largo, lado menor = ancho, en mm.
export function dimsDesdeCodigoFormato(codigo: string): { largoMm: number; anchoMm: number } | null {
  const m = normalizarFormato(codigo).match(/^(\d+(?:\.\d+)?)X(\d+(?:\.\d+)?)$/);
  if (!m) return null;
  const a = Number(m[1]) * 10;
  const b = Number(m[2]) * 10;
  return { largoMm: Math.max(a, b), anchoMm: Math.min(a, b) };
}

// Acepta lo que venga de la base o del formulario y devuelve una configuración completa y válida.
const objeto = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * Normaliza los parámetros editables de una máquina. Cada llave sale de `r`; si falta,
 * de `respaldo` (el perfil guardado de esa máquina) y, si tampoco está, del perfil por
 * defecto de su ficha. La ficha manda: la pila no pasa de la salida de sierra y los
 * niveles no pasan de los que admite la máquina.
 */
function normalizarPerfil(r: Record<string, unknown>, respaldo: Record<string, unknown>, ficha: FichaMaquina): PerfilMaquina {
  const d = ficha.perfilDefecto;
  const pick = (k: keyof PerfilMaquina) => (r[k] !== undefined ? r[k] : respaldo[k]);
  const refiladoMaxMm = num(pick('refiladoMaxMm'), d.refiladoMaxMm, 0, 50);
  const pilasRaw = pick('pilas');
  const pilas = Array.isArray(pilasRaw)
    ? (pilasRaw as Record<string, unknown>[])
        .map((p) => ({ espesorMm: num(p?.espesorMm, NaN, 0, 100), laminas: Math.round(num(p?.laminas, NaN, 1, 50)) }))
        .filter((p) => Number.isFinite(p.espesorMm) && p.espesorMm > 0 && Number.isFinite(p.laminas))
    : structuredClone(d.pilas);
  const ladosRaw = objeto(pick('refiladoLados')) ? pick('refiladoLados') as Record<string, unknown> : {};
  const refiladoLados = Object.fromEntries(LADOS_REFILADO.map((lado) => {
    const v = ladosRaw[lado];
    // Vacío = sin excepción: ese lado usa el refilado general.
    return [lado, v == null || v === '' ? null : num(v, NaN, 0, refiladoMaxMm)];
  }).map(([lado, v]) => [lado, typeof v === 'number' && Number.isFinite(v) ? v : null])) as RefiladoLados;
  const primer = pick('primerCorte');
  return {
    discoMm: num(pick('discoMm'), d.discoMm, 0, 20),
    // Una sola fase no es guillotina: la seccionadora siempre separa tiras y piezas.
    nivelesCorte: Math.round(num(pick('nivelesCorte'), d.nivelesCorte, 2, ficha.nivelesCorteMax)),
    primerCorte: PRIMER_CORTE.some((p) => p.key === primer) ? primer as PrimerCorte : d.primerCorte,
    giraLamina: bool(pick('giraLamina'), d.giraLamina),
    refiladoMm: num(pick('refiladoMm'), d.refiladoMm, 0, refiladoMaxMm),
    refiladoMaxMm,
    refiladoLados,
    refiladoFase2Mm: num(pick('refiladoFase2Mm'), d.refiladoFase2Mm, 0, 50),
    refiladoFase3Mm: num(pick('refiladoFase3Mm'), d.refiladoFase3Mm, 0, 50),
    refilarSoloZonaUsada: bool(pick('refilarSoloZonaUsada'), d.refilarSoloZonaUsada),
    pilas: pilas
      .map((p) => ({ espesorMm: p.espesorMm, laminas: Math.min(p.laminas, laminasMaxPorPila(ficha, p.espesorMm)) }))
      .sort((a, b) => a.espesorMm - b.espesorMm),
  };
}

export function normalizarConfig(raw: unknown): ConfigOptimizador {
  const d = CONFIG_OPTIMIZADOR_DEFAULT;
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const maquinaId: MaquinaId = esMaquinaId(r.maquinaId) ? r.maquinaId : inferirMaquinaId(r.maquina);
  const perfilesRaw = objeto(r.perfiles) ? r.perfiles : {};
  const respaldo = (id: MaquinaId) => (objeto(perfilesRaw[id]) ? perfilesRaw[id] as Record<string, unknown> : {});
  // Los campos sueltos son los de la máquina activa: son los que se editan en pantalla.
  const activo = normalizarPerfil(r, respaldo(maquinaId), MAQUINAS[maquinaId]);
  const perfiles = Object.fromEntries(MAQUINA_IDS.map((id) => [
    id, id === maquinaId ? structuredClone(activo) : normalizarPerfil({}, respaldo(id), MAQUINAS[id]),
  ])) as Record<MaquinaId, PerfilMaquina>;
  const vistos = new Set<string>();
  const formatos = Array.isArray(r.formatos)
    ? (r.formatos as Record<string, unknown>[])
        .map((f) => {
          const codigo = normalizarFormato(String(f?.codigo ?? ''));
          const dims = dimsDesdeCodigoFormato(codigo);
          const largo = num(f?.largoMm, dims?.largoMm ?? NaN, 1, 10000);
          const ancho = num(f?.anchoMm, dims?.anchoMm ?? NaN, 1, 10000);
          return { codigo, largoMm: Math.max(largo, ancho), anchoMm: Math.min(largo, ancho), activo: bool(f?.activo, true) };
        })
        .filter((f) => f.codigo && Number.isFinite(f.largoMm) && Number.isFinite(f.anchoMm) && !vistos.has(f.codigo) && vistos.add(f.codigo))
    : d.formatos;
  const texturas = Array.isArray(r.texturas)
    ? (r.texturas as Record<string, unknown>[])
        .map((t) => ({ nombre: texto(t?.nombre, ''), rotaVeta: bool(t?.rotaVeta, true) }))
        .filter((t) => t.nombre)
    : d.texturas;
  const validos = new Set(CRITERIOS.map((c) => c.key));
  const criterio = Array.isArray(r.criterio)
    ? [...new Set((r.criterio as unknown[]).filter((c): c is CriterioOptimizacion => validos.has(c as CriterioOptimizacion)))]
    : d.criterio;
  for (const c of d.criterio) if (!criterio.includes(c)) criterio.push(c);

  return {
    maquinaId,
    maquina: MAQUINAS[maquinaId].nombre,
    discoMm: activo.discoMm,
    nivelesCorte: activo.nivelesCorte,
    primerCorte: activo.primerCorte,
    giraLamina: activo.giraLamina,
    refiladoMm: activo.refiladoMm,
    refiladoMaxMm: activo.refiladoMaxMm,
    refiladoLados: activo.refiladoLados,
    refiladoFase2Mm: activo.refiladoFase2Mm,
    refiladoFase3Mm: activo.refiladoFase3Mm,
    refilarSoloZonaUsada: activo.refilarSoloZonaUsada,
    sobranteMinLargoMm: num(r.sobranteMinLargoMm, d.sobranteMinLargoMm, 0, 10000),
    sobranteMinAnchoMm: num(r.sobranteMinAnchoMm, d.sobranteMinAnchoMm, 0, 10000),
    sobranteEnUltimaLamina: bool(r.sobranteEnUltimaLamina, d.sobranteEnUltimaLamina),
    desperdicioMaxPct: num(r.desperdicioMaxPct, d.desperdicioMaxPct, 0, 100),
    piezasPorDia: Math.round(num(r.piezasPorDia, d.piezasPorDia, 0, 1_000_000)),
    iteraciones: Math.round(num(r.iteraciones, d.iteraciones, 0, 100_000)),
    tiempoMaxMs: Math.round(num(r.tiempoMaxMs, d.tiempoMaxMs, 0, 10_000)),
    toleranciaRitmoPct: num(r.toleranciaRitmoPct, d.toleranciaRitmoPct, 0, 100),
    diasExtraPermitidos: Math.round(num(r.diasExtraPermitidos, d.diasExtraPermitidos, 0, 365)),
    repartoTiempoMs: Math.round(num(r.repartoTiempoMs, d.repartoTiempoMs, 0, 900_000)),
    heuristicasMax: Math.round(num(r.heuristicasMax, d.heuristicasMax, 0, 100)),
    pilas: activo.pilas,
    formatos,
    texturas,
    criterio,
    perfiles,
  };
}

/**
 * Cambia la seccionadora activa: guarda los parámetros editables de la máquina que
 * deja en su perfil y carga los de la nueva. Lo demás (sobrantes, formatos, texturas,
 * criterio) es de planta y no cambia con la máquina.
 */
export function cambiarMaquina(cfg: ConfigOptimizador, nueva: MaquinaId): ConfigOptimizador {
  const actual = normalizarConfig(cfg);
  if (actual.maquinaId === nueva) return actual;
  const destino = actual.perfiles[nueva];
  return normalizarConfig({ ...actual, ...structuredClone(destino), maquinaId: nueva, maquina: MAQUINAS[nueva].nombre });
}

type ConfigRefilado = Pick<ConfigOptimizador, 'refiladoMm'> & Partial<Pick<ConfigOptimizador, 'refiladoLados'>>;

/**
 * Refilado efectivo de cada lado de la lámina: la excepción del lado si existe, si no
 * el refilado general. Tolera configuraciones guardadas antes de los refilados por lado.
 */
export function refilosLamina(cfg: ConfigRefilado): RefilosLamina {
  const general = Number(cfg.refiladoMm) || 0;
  const lado = (l: (typeof LADOS_REFILADO)[number]) => {
    const v = cfg.refiladoLados?.[l];
    return typeof v === 'number' && Number.isFinite(v) ? v : general;
  };
  return { superior: lado('superior'), inferior: lado('inferior'), izquierdo: lado('izquierdo'), derecho: lado('derecho') };
}

/**
 * Refilado de las fases internas que de verdad se cortan: el de 2.ª fase siempre, el
 * de 3.ª solo si la máquina trabaja con 3 o más fases (con 2 no hay recorte).
 */
export function refilosFases(cfg: Pick<ConfigOptimizador, 'nivelesCorte'> & Partial<Pick<ConfigOptimizador, 'refiladoFase2Mm' | 'refiladoFase3Mm'>>): { fase2: number; fase3: number } {
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);
  return { fase2: n(cfg.refiladoFase2Mm), fase3: cfg.nivelesCorte >= 3 ? n(cfg.refiladoFase3Mm) : 0 };
}

/**
 * Medidas mínimas de un retazo que vale la pena guardar. Con los dos mínimos en 0 no hay
 * criterio definido y cualquier tira contaría como retazo: se usan los valores de planta.
 */
export function minimosSobrante(cfg: Pick<ConfigOptimizador, 'sobranteMinLargoMm' | 'sobranteMinAnchoMm'>): { mayor: number; menor: number } {
  const d = CONFIG_OPTIMIZADOR_DEFAULT;
  const [l, a] = cfg.sobranteMinLargoMm > 0 || cfg.sobranteMinAnchoMm > 0
    ? [cfg.sobranteMinLargoMm, cfg.sobranteMinAnchoMm] : [d.sobranteMinLargoMm, d.sobranteMinAnchoMm];
  return { mayor: Math.max(l, a), menor: Math.min(l, a) };
}

export function formatoConfigurado(cfg: ConfigOptimizador, formato: string | null | undefined): FormatoLamina | null {
  const codigo = normalizarFormato(formato);
  return cfg.formatos.find((f) => f.codigo === codigo) ?? null;
}

/**
 * Pila que se usa al cortar. Si el espesor no está configurado se deduce de los que sí,
 * sin pasar nunca de una altura de paquete ya aprobada: un tablero más delgado toma las
 * láminas del siguiente más grueso, y uno más grueso las que quepan en la pila más alta.
 */
export function pilaEfectiva(cfg: ConfigOptimizador, espesorMm: number | null | undefined): { laminas: number | null; estimada: boolean } {
  const exacta = laminasPorPila(cfg, espesorMm);
  const e = Number(espesorMm);
  if (exacta != null || !(e > 0) || !cfg.pilas.length) return { laminas: exacta, estimada: false };
  const gruesa = cfg.pilas.filter((p) => p.espesorMm > e).sort((a, b) => a.espesorMm - b.espesorMm)[0];
  const alto = Math.max(...cfg.pilas.map((p) => p.espesorMm * p.laminas));
  return { laminas: gruesa ? gruesa.laminas : Math.max(1, Math.floor(alto / e + 1e-9)), estimada: true };
}

// Láminas que la seccionadora corta a la vez para un espesor. null = espesor sin dato.
export function laminasPorPila(cfg: ConfigOptimizador, espesorMm: number | null | undefined): number | null {
  if (espesorMm == null) return null;
  return cfg.pilas.find((p) => Math.abs(p.espesorMm - Number(espesorMm)) < 0.01)?.laminas ?? null;
}
