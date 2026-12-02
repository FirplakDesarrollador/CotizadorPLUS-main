// Catálogo de seccionadoras de la planta para el optimizador de corte.
//
// Cada máquina tiene dos tipos de datos:
// - **Ficha fija**: lo que define la máquina físicamente (salida de sierra, largo y
//   ancho de corte, niveles que admite, pinzas…). No se edita en pantalla: si cambia,
//   es porque cambió la máquina, y se corrige aquí.
// - **Perfil editable**: lo que producción ajusta día a día (disco, refilado, niveles,
//   pila por espesor, giro). Cada máquina guarda el suyo en `ConfigOptimizador.perfiles`.
//
// Las restricciones de la ficha se aplican al normalizar la configuración
// (`normalizarConfig`): la pila nunca supera la altura máxima de corte y los niveles
// nunca pasan de los que admite la máquina.
//
// Fuentes: placas de las máquinas, catálogos de fabricante (Huahua HP280, Holz-Her
// TECTRA 6120 2017/2019, SCM Sigma 2013 y Sigma Prima 50/67 2010) y recomendaciones
// de herramienta de Leuco. Ver WikiLLM/wiki/seccionadoras.md.
// Módulo puro: sin Next ni Supabase.
import type { FormatoLamina, PilaEspesor } from './config';

export const MAQUINA_IDS = ['huahua-hp280', 'holzher-6120p', 'scm-sigma-prima-67p'] as const;
export type MaquinaId = (typeof MAQUINA_IDS)[number];

/**
 * Dirección del primer corte (1.ª fase), como en los optimizadores de seccionadora:
 * - `largo`: tiras a todo el largo de la lámina (cortes longitudinales primero).
 * - `ancho`: tiras a todo el ancho (cortes transversales primero).
 * - `libre`: se prueban las dos y gana la que rinda más (si la lámina gira).
 */
export type PrimerCorte = 'libre' | 'largo' | 'ancho';
export const PRIMER_CORTE: { key: PrimerCorte; label: string }[] = [
  { key: 'libre', label: 'El que rinda más (prueba los dos)' },
  { key: 'largo', label: 'A lo largo: tiras de largo completo' },
  { key: 'ancho', label: 'A lo ancho: tiras de ancho completo' },
];

export const LADOS_REFILADO = ['superior', 'inferior', 'izquierdo', 'derecho'] as const;
export type LadoRefilado = (typeof LADOS_REFILADO)[number];
/** Refilado propio de cada lado de la lámina; `null` = usa el refilado general. */
export type RefiladoLados = Record<LadoRefilado, number | null>;

/** Parámetros que producción puede cambiar en cada máquina. */
export type PerfilMaquina = {
  discoMm: number;
  /** Fases de corte de guillotina (2 = tiras y piezas; 3 = con recorte; 4 = corte de cabeza). */
  nivelesCorte: number;
  primerCorte: PrimerCorte;
  giraLamina: boolean;
  /** Refilado general de la lámina, por lado (1.ª fase). */
  refiladoMm: number;
  refiladoMaxMm: number;
  /** Excepciones por lado al refilado general. */
  refiladoLados: RefiladoLados;
  /** Refilado al inicio de cada tira antes de separar sus piezas (2.ª fase). */
  refiladoFase2Mm: number;
  /** Refilado al inicio de cada columna antes de recortar sus piezas (3.ª fase). */
  refiladoFase3Mm: number;
  refilarSoloZonaUsada: boolean;
  pilas: PilaEspesor[];
};

export type DatoFicha = { etiqueta: string; valor: string };

export type FichaMaquina = {
  id: MaquinaId;
  nombre: string;
  /** Placa: año y serie, para identificar la máquina en planta. */
  placa: string;
  /** Altura máxima de paquete = salida de sierra (mm). Restricción dura. */
  alturaPaqueteMaxMm: number;
  /**
   * Altura de paquete recomendada para melamina (mm): la sierra debe sobresalir
   * unos 20–25 mm por encima del paquete para que el canto salga limpio.
   */
  alturaPaqueteRecomendadaMm: number;
  /** Niveles de guillotina que admite la máquina. Restricción dura. */
  nivelesCorteMax: number;
  /**
   * Lámina más grande que entra a la máquina (mm). `null` = el fabricante no lo
   * publica. Si el catálogo ofrece varias versiones se toma la menor hasta que
   * planta confirme la instalada.
   */
  largoCorteMaxMm: number | null;
  anchoCorteMaxMm: number | null;
  /** Rango razonable del ancho de corte del disco (mm), para avisar errores de digitación. */
  discoRangoMm: [number, number];
  /** Estado de los valores editables por defecto (se muestra en pantalla). */
  estadoParametros: string;
  /** Datos fijos de la ficha técnica, para mostrar. */
  ficha: DatoFicha[];
  /** Lo que falta medir o confirmar en planta. */
  porVerificar: string[];
  perfilDefecto: PerfilMaquina;
};

const perfil = (p: Partial<PerfilMaquina> & Pick<PerfilMaquina, 'pilas'>): PerfilMaquina => ({
  discoMm: 4.4,
  nivelesCorte: 3,
  primerCorte: 'libre',
  giraLamina: true,
  refiladoMm: 5,
  refiladoMaxMm: 9,
  refiladoLados: { superior: null, inferior: null, izquierdo: null, derecho: null },
  refiladoFase2Mm: 0,
  refiladoFase3Mm: 0,
  refilarSoloZonaUsada: true,
  ...p,
});

export const MAQUINAS: Record<MaquinaId, FichaMaquina> = {
  'huahua-hp280': {
    id: 'huahua-hp280',
    nombre: 'Huahua HP280',
    placa: 'Computer Beam Saw · 2025 · serie J00793',
    alturaPaqueteMaxMm: 120,
    alturaPaqueteRecomendadaMm: 100,
    nivelesCorteMax: 3,
    largoCorteMaxMm: 2800,
    anchoCorteMaxMm: null,
    discoRangoMm: [3.2, 5.6],
    estadoParametros: 'Valores de arranque recomendados (2026-12-01). Confirmar con producción y un corte de prueba.',
    ficha: [
      { etiqueta: 'Largo de corte', valor: '2800 mm' },
      { etiqueta: 'Sierra principal', valor: 'Ø380 mm, eje 75 mm, 4000 rpm (opción Ø450)' },
      { etiqueta: 'Incisor', valor: 'Ø200 mm, eje 50 mm, 5200 rpm' },
      { etiqueta: 'Motores', valor: '18,5 kW principal / 2,2 kW incisor' },
      { etiqueta: 'Carro de sierra', valor: 'avance 0–100 m/min, retorno 0–120 m/min' },
      { etiqueta: 'Empujador', valor: '85 m/min' },
      { etiqueta: 'Pinzas', valor: 'doble dedo neumáticas (cantidad sin publicar)' },
      { etiqueta: 'Ranurado / cortes de cabeza', valor: 'no publicados' },
      { etiqueta: 'Carga', valor: 'manual, mesa de rodillos y 3 mesas de colchón de aire' },
      { etiqueta: 'Avance sugerido en melamina', valor: '≈ 23 m/min (sierra de 72 dientes, 0,08 mm/diente)' },
    ],
    porVerificar: [
      'Ancho máximo de empuje',
      'Cantidad de pinzas y profundidad de agarre',
      'Kerf real con incisor (corte de prueba)',
    ],
    perfilDefecto: perfil({ pilas: [{ espesorMm: 15, laminas: 6 }, { espesorMm: 18, laminas: 5 }] }),
  },
  'holzher-6120p': {
    id: 'holzher-6120p',
    nombre: 'Holz-Her TECTRA 6120P',
    placa: 'Horizontal Pressure Beam Saw · 2018 · serie 294/1-802 (DBS18V1)',
    alturaPaqueteMaxMm: 95,
    alturaPaqueteRecomendadaMm: 75,
    nivelesCorteMax: 3,
    // Versión más pequeña del catálogo (3100 × 3100); la otra es 4400 × 4250.
    largoCorteMaxMm: 3100,
    anchoCorteMaxMm: 3100,
    discoRangoMm: [3.2, 5.6],
    estadoParametros: 'Condiciones confirmadas por producción el 07-10-2026. Los niveles de corte son provisionales.',
    ficha: [
      { etiqueta: 'Versión', valor: 'TECTRA 6120 power (sierra Ø380; si mide Ø350 es classic: 82 mm)' },
      { etiqueta: 'Largo × ancho de corte', valor: '3100 × 3100 o 4400 × 4250 mm' },
      { etiqueta: 'Sierra principal', valor: 'Ø380 mm, 11 kW (15 kW opc.)' },
      { etiqueta: 'Incisor', valor: 'Ø180 mm, 2,2 kW, velocidad regulable' },
      { etiqueta: 'Carro de sierra', valor: 'avance 1–100 m/min, retorno 130 m/min' },
      { etiqueta: 'Empujador', valor: '25 m/min posicionamiento, 100 m/min retorno' },
      { etiqueta: 'Pinzas', valor: '3 de doble dedo' },
      { etiqueta: 'Ranurado', valor: 'sí, 0–30 mm, en avance y retorno' },
      { etiqueta: 'Postformado', valor: 'sí, sierra Ø280 mm' },
      { etiqueta: 'Refilado', valor: 'topes neumáticos de refilado' },
      { etiqueta: 'Carga', valor: 'manual' },
    ],
    porVerificar: [
      'Diámetro de la sierra principal (confirma la versión)',
      'Largo y ancho de corte instalados',
      'rpm de sierra e incisor (no publicadas)',
      'Profundidad de agarre de las pinzas',
    ],
    // Pila confirmada por producción el 2026-10-07 (migración 0180).
    perfilDefecto: perfil({ pilas: [{ espesorMm: 15, laminas: 4 }, { espesorMm: 18, laminas: 3 }] }),
  },
  'scm-sigma-prima-67p': {
    id: 'scm-sigma-prima-67p',
    nombre: 'SCM Sigma Prima 67P',
    placa: 'Sezionatrice SEZ.MON.T1 · 2016 · serie AE/034723 · 4400 kg',
    alturaPaqueteMaxMm: 67,
    alturaPaqueteRecomendadaMm: 45,
    // 4 solo con cortes de cabeza (software Cutty Plus).
    nivelesCorteMax: 4,
    // Versión más pequeña del catálogo: 3300 de largo y 1850 de profundidad.
    largoCorteMaxMm: 3300,
    anchoCorteMaxMm: 1850,
    discoRangoMm: [3.2, 5.6],
    estadoParametros: 'Valores de arranque recomendados (2026-12-01). Confirmar con producción y un corte de prueba.',
    ficha: [
      { etiqueta: 'Largo de corte', valor: '3300, 3800 o 4300 mm' },
      { etiqueta: 'Profundidad sobre plataforma', valor: '1850 o 2200 mm' },
      { etiqueta: 'Sierra principal', valor: 'Ø320 mm, eje 80 mm, 4600 rpm a 50 Hz, 7 kW (9 opc.)' },
      { etiqueta: 'Incisor', valor: 'Ø160 mm, eje 55 mm, 6300 rpm a 50 Hz, 1,3 kW' },
      { etiqueta: 'Carro de sierra', valor: '0–80 m/min (0–100 opc.)' },
      { etiqueta: 'Empujador', valor: '0–50 m/min (0–70 opc.)' },
      { etiqueta: 'Pinzas', valor: '5 de serie (hasta 9–11); viga de presión ranurada' },
      { etiqueta: 'Alineador lateral', valor: 'automático, de serie' },
      { etiqueta: 'Cortes de cabeza (4.º nivel)', valor: 'solo con el software Cutty Plus' },
      { etiqueta: 'Ranurado', valor: 'opcional' },
      { etiqueta: 'Carga', valor: 'plataforma elevadora, pila máx. 600 mm' },
    ],
    porVerificar: [
      'Frecuencia real (la placa marca 43 Hz) y rpm con tacómetro',
      'Largo y profundidad de corte instalados',
      'Software de máquina: Cutty Plus para cortes de cabeza',
      'Opción de ranurado',
    ],
    perfilDefecto: perfil({ pilas: [{ espesorMm: 15, laminas: 3 }, { espesorMm: 18, laminas: 2 }] }),
  },
};

export const MAQUINA_DEFECTO: MaquinaId = 'holzher-6120p';

export function esMaquinaId(v: unknown): v is MaquinaId {
  return typeof v === 'string' && (MAQUINA_IDS as readonly string[]).includes(v);
}

/**
 * Configuraciones guardadas antes del selector solo tenían el nombre libre de la
 * máquina ("Seccionadora Holz-Her"): se reconoce la marca y, si no hay ninguna, se
 * toma la Holz-Her, que es la que producción confirmó.
 */
export function inferirMaquinaId(nombre: unknown): MaquinaId {
  const t = String(nombre ?? '').toLowerCase();
  if (t.includes('huahua') || t.includes('hp280')) return 'huahua-hp280';
  if (t.includes('scm') || t.includes('sigma')) return 'scm-sigma-prima-67p';
  return MAQUINA_DEFECTO;
}

export function fichaMaquina(id: MaquinaId): FichaMaquina {
  return MAQUINAS[id];
}

/** Láminas que caben en la salida de sierra para un espesor (mínimo 1). */
export function laminasMaxPorPila(ficha: FichaMaquina, espesorMm: number): number {
  if (!(espesorMm > 0)) return 1;
  return Math.max(1, Math.floor(ficha.alturaPaqueteMaxMm / espesorMm + 1e-9));
}

/** Láminas recomendadas para buen canto en melamina (mínimo 1). */
export function laminasRecomendadasPorPila(ficha: FichaMaquina, espesorMm: number): number {
  if (!(espesorMm > 0)) return 1;
  return Math.max(1, Math.floor(ficha.alturaPaqueteRecomendadaMm / espesorMm + 1e-9));
}

/** La lámina entra a la máquina en alguna de sus dos orientaciones. */
export function laminaCabeEnMaquina(ficha: FichaMaquina, formato: Pick<FormatoLamina, 'largoMm' | 'anchoMm'>): boolean {
  const L = ficha.largoCorteMaxMm ?? Number.POSITIVE_INFINITY;
  const A = ficha.anchoCorteMaxMm ?? Number.POSITIVE_INFINITY;
  return (formato.largoMm <= L && formato.anchoMm <= A) || (formato.anchoMm <= L && formato.largoMm <= A);
}

/** Avisos de la máquina para un material: lámina que no entra y pila sobre lo recomendado. */
export function alertasMaquina(
  ficha: FichaMaquina,
  formato: Pick<FormatoLamina, 'largoMm' | 'anchoMm'> | null,
  espesorMm: number | null,
  laminasPila: number | null,
): string[] {
  const alertas: string[] = [];
  if (formato && !laminaCabeEnMaquina(ficha, formato)) {
    const cap = `${ficha.largoCorteMaxMm ?? '—'} × ${ficha.anchoCorteMaxMm ?? '—'} mm`;
    alertas.push(`La lámina ${formato.largoMm} × ${formato.anchoMm} mm no entra en la ${ficha.nombre} (${cap})`);
  }
  if (espesorMm != null && espesorMm > 0 && laminasPila != null) {
    const altura = Math.round(laminasPila * espesorMm * 10) / 10;
    if (altura > ficha.alturaPaqueteRecomendadaMm) {
      alertas.push(`Pila de ${altura} mm sobre la altura recomendada de la ${ficha.nombre} (${ficha.alturaPaqueteRecomendadaMm} mm)`);
    }
  }
  return alertas;
}
