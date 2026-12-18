// Plan de corte completo: qué se corta cada día, cómo se acomoda en la lámina y
// cuánto cuesta en tableros, desperdicio y cortes.
//
// Compone lo que ya existe, sin lógica nueva de acomodo:
//   plan-diario  →  qué módulos van en cada día
//   lista        →  las piezas de esos módulos, por material
//   guillotina   →  el acomodo de cada material en su lámina
//   secuencia    →  los cortes de ese acomodo
//
// Importa: **optimizar día por día gasta más tablero que optimizar todo junto**,
// porque las piezas de días distintos no pueden compartir lámina. Por eso el plan
// trae también la corrida del proyecto completo, para que se vea lo que cuesta
// repartir la producción en jornadas.
import type { ConfigOptimizador } from './config';
import { construirListaCorte, type ModuloEntrada, type TableroInfo } from './lista';
import { materialPrincipal, type ModuloPlanEntrada, type PlanDiario } from './plan-diario';
import {
  buscarReparto, unidadesDelDia,
  type EntradaReparto, type LineaReparto, type OpcionesBusqueda, type Reparto,
} from './reparto';
import { esquemasDesdeLista, type EsquemaMaterial } from './guillotina';
import { cortesDeMaterial, sumarCortes, CORTES_CERO, type Cortes } from './secuencia';

export type ModuloProyecto = ModuloEntrada & ModuloPlanEntrada & {
  /** Grupo fisico: sus lineas no se separan entre dias. */
  grupoId?: string | null;
};

/** Como se repartieron los muebles entre los dias y que costo decidirlo. */
export type InfoReparto = {
  /** Movimientos de reparto evaluados; distintos de los acomodos de lamina. */
  iteraciones: number;
  /** Se demostro que no existe un reparto mejor. */
  optimo: boolean;
  /** Tableros del reparto codicioso de partida, para ver cuanto gano la busqueda. */
  tablerosInicial: number;
  /** Ni el reparto perfecto baja de aqui. */
  cotaTableros: number;
  semilla: number;
  evaluaciones: number;
  aciertosCache: number;
};

export type TotalesCorte = {
  laminas: number;
  /** Combinaciones de acomodo evaluadas para llegar a este plan. */
  iteraciones: number;
  areaLaminasM2: number;
  areaPiezasM2: number;
  desperdicioPct: number;
  cortes: Cortes;
};

export type MaterialDia = {
  material: string;
  esquema: EsquemaMaterial;
  cortes: Cortes;
};

export type CorteDia = {
  dia: number;
  piezas: number;
  modulos: {
    codigo: string;
    cocina: string;
    unidades: number;
    /** Piezas de esas unidades. Fraccionario en módulos agrupados. */
    piezas: number;
    /** Tablero que más piezas aporta al módulo: el que ordenó el reparto. */
    material: string;
    /** El módulo se corta también en otro día. */
    partido: boolean;
  }[];
  materiales: MaterialDia[];
  sinFormato: string[];
  /** Ej.: un mueble que solo ya pasa del ritmo. No existe en guardados antiguos. */
  alertas?: string[];
  totales: TotalesCorte;
};

export type FilaMaterial = {
  material: string;
  laminas: number;
  iteraciones: number;
  areaLaminasM2: number;
  areaPiezasM2: number;
  desperdicioPct: number;
  cortes: Cortes;
};

export type PlanCorte = {
  ritmo: number;
  reparto: InfoReparto;
  dias: CorteDia[];
  /** Totales sumando todos los días: lo que de verdad se compra y se corta. */
  consolidado: TotalesCorte;
  /**
   * Mismo proyecto cortado de una sola vez: sirve para ver qué cuesta partirlo en
   * días y es lo que se muestra mientras no haya ritmo definido.
   */
  proyectoCompleto: TotalesCorte & { materiales: MaterialDia[]; sinFormato: string[] };
  /** Consolidado abierto por material, sumando los días. */
  porMaterial: FilaMaterial[];
};

const pct = (n: number) => Math.round(n * 1000) / 1000;
const r2 = (n: number) => Math.round(n * 100) / 100;

export type OpcionesPlan = OpcionesBusqueda & {
  /**
   * Tope en ms para los acomodos definitivos (proyecto completo y días). Cada material
   * recibe al menos un acomodo completo, así que un proyecto enorme puede pasarse.
   */
  acomodoMaxMs?: number;
  /** Aviso de avance para la pantalla. */
  alAvanzar?: (etapa: string) => void;
};

/** Tiempos de una corrida en pantalla: los acomodos definitivos tienen el doble que la búsqueda del reparto. */
export const opcionesDePlan = (cfg: ConfigOptimizador): OpcionesPlan => ({
  tiempoMaxMs: cfg.repartoTiempoMs, acomodoMaxMs: Math.max(10_000, cfg.repartoTiempoMs * 2),
});

/**
 * Plan de corte del proyecto, día por día.
 *
 * Con `piezasPorDia` en 0 no hay jornadas: se devuelve el proyecto completo y
 * `dias` vacío, que es lo que la pantalla usa para pedir el ritmo.
 */
export function planDeCorte(
  modulos: readonly ModuloProyecto[],
  tableros: readonly TableroInfo[],
  cfg: ConfigOptimizador,
  texturaDe: (material: string) => string,
  busqueda: OpcionesPlan = {},
): PlanCorte {
  const { acomodoMaxMs, alAvanzar } = busqueda;
  alAvanzar?.('Acomodando el proyecto completo');
  const todoJunto = esquemasDe(modulos, tableros, cfg, texturaDe, acomodoMaxMs == null ? undefined : acomodoMaxMs / 3);
  const ritmo = Math.round(cfg.piezasPorDia);
  const completo = { ...totalesDe(todoJunto.materiales), ...todoJunto };

  if (!(ritmo > 0) || modulos.length === 0) {
    return {
      ritmo, dias: [], consolidado: sumarTotales([]), proyectoCompleto: completo, porMaterial: [],
      reparto: {
        iteraciones: 0, optimo: true, tablerosInicial: 0, cotaTableros: 0,
        semilla: 0, evaluaciones: 0, aciertosCache: 0,
      },
    };
  }

  // Durante la busqueda el acomodo corre en modo rapido (solo las heuristicas
  // deterministas): se evaluan miles de repartos y cada uno acomoda varios dias.
  // El reparto elegido se vuelve a acomodar con la configuracion completa.
  const cfgRapida: ConfigOptimizador = { ...cfg, iteraciones: 0, tiempoMaxMs: 0, heuristicasMax: 4 };
  const entrada = entradaDeReparto(modulos, tableros, cfgRapida, texturaDe, ritmo, cfg);
  const semilla = busqueda.semilla ?? 20261014;
  alAvanzar?.('Repartiendo los muebles entre días');
  const hallado = buscarReparto(entrada, { ...busqueda, semilla });
  const dias = diasDesdeReparto(hallado.reparto, modulos, tableros, cfg, texturaDe, busqueda);
  // Con piezas que no caben, la cota de área no cuenta lo mismo que el plan.
  const completas = dias.every((d) => !d.sinFormato.length && d.materiales.every((m) => !m.esquema.plan.noCaben.length));

  return {
    ritmo,
    dias,
    consolidado: sumarTotales(dias.map((d) => d.totales)),
    proyectoCompleto: completo,
    porMaterial: consolidarPorMaterial(dias),
    reparto: {
      iteraciones: hallado.iteraciones,
      optimo: hallado.optimo && completas,
      tablerosInicial: hallado.tablerosInicial,
      cotaTableros: completo.laminas,
      semilla,
      evaluaciones: hallado.evaluaciones,
      aciertosCache: hallado.aciertosCache,
    },
  };
}

// Traduce el proyecto a lo que la busqueda entiende: lineas con sus unidades, su
// grupo fisico y cuanto cuesta cortar un dia cualquiera.
function entradaDeReparto(
  modulos: readonly ModuloProyecto[],
  tableros: readonly TableroInfo[],
  cfgRapida: ConfigOptimizador,
  texturaDe: (material: string) => string,
  ritmo: number,
  cfg: ConfigOptimizador,
): EntradaReparto {
  const lineas: LineaReparto[] = modulos.map((m) => ({
    lineaId: m.lineaId,
    unidades: Number(m.cantidad) > 0 ? Math.round(Number(m.cantidad)) : 1,
    grupoId: seReparte(m, modulos) ? null : m.grupoId ?? null,
    piezasPorUnidad: piezasDe(m),
  }));

  return {
    lineas,
    piezasPorDia: ritmo,
    toleranciaRitmo: cfg.toleranciaRitmoPct / 100,
    diasExtra: cfg.diasExtraPermitidos,
    cotaDia: (u) => {
      const delDia = modulos.map((m, i) => ({ ...m, cantidad: u[i] })).filter((m) => m.cantidad > 0);
      if (!delDia.length) return 0;
      const lista = construirListaCorte(delDia, [...tableros], cfgRapida);
      return lista.materiales.reduce((total, mat) => total + (mat.laminasMinimas ?? 0), 0);
    },
    evaluarDia: (u) => {
      const delDia = modulos.map((m, i) => ({ ...m, cantidad: u[i] })).filter((m) => m.cantidad > 0);
      const { materiales } = esquemasDe(delDia, tableros, cfgRapida, texturaDe);
      return {
        laminas: materiales.reduce((s, m) => s + m.esquema.plan.laminas, 0),
        areaPiezasM2: materiales.reduce((s, m) => s + m.esquema.plan.areaPiezasM2, 0),
        areaLaminasM2: materiales.reduce((s, m) => s + m.esquema.plan.areaLaminasM2, 0),
      };
    },
  };
}

/**
 * Un módulo que es el único de su grupo se reparte por unidades completas: cada unidad es
 * un mueble (o un conjunto armado) entero. Solo se queda junto si comparte grupo con otra
 * línea o si una unidad trae fracciones de pieza, que se redondearían en cada día.
 */
function seReparte(m: ModuloProyecto, modulos: readonly ModuloProyecto[]): boolean {
  if (!m.grupoId) return true;
  if (modulos.some((x) => x !== m && x.grupoId === m.grupoId)) return false;
  const porMedida = new Map<string, number>();
  for (const p of m.piezas) {
    const clave = [m.tableroPorRol[p.rol] ?? '', p.pieza, p.largoIn, p.anchoIn, p.cantoLargos, p.cantoAnchos, p.cantoCalibre ?? ''].join('|');
    porMedida.set(clave, (porMedida.get(clave) ?? 0) + Math.max(0, p.cant));
  }
  return [...porMedida.values()].every((n) => Math.abs(n - Math.round(n)) < 1e-6);
}

const piezasDe = (m: ModuloProyecto) => m.piezas.reduce((s, p) => s + (p.cant > 0 ? p.cant : 0), 0);

// El reparto elegido, ya acomodado con la configuracion completa.
function diasDesdeReparto(
  reparto: Reparto,
  modulos: readonly ModuloProyecto[],
  tableros: readonly TableroInfo[],
  cfg: ConfigOptimizador,
  texturaDe: (material: string) => string,
  { acomodoMaxMs, alAvanzar }: OpcionesPlan = {},
): CorteDia[] {
  const fin = acomodoMaxMs == null ? null : Date.now() + acomodoMaxMs * (2 / 3);
  const capacidad = Math.round(cfg.piezasPorDia) * (1 + cfg.toleranciaRitmoPct / 100);
  const enVariosDias = modulos.map((_, i) => {
    let n = 0;
    for (let d = 0; d < reparto.dias; d++) if (reparto.matriz[d * reparto.lineas + i] > 0) n++;
    return n > 1;
  });

  const dias: CorteDia[] = [];
  for (let d = 0; d < reparto.dias; d++) {
    const u = unidadesDelDia(reparto, d);
    const delDia = modulos.map((m, i) => ({ ...m, cantidad: u[i] })).filter((m) => m.cantidad > 0);
    if (!delDia.length) continue; // un dia sin trabajo no se muestra.

    alAvanzar?.(`Acomodando el día ${d + 1} de ${reparto.dias}`);
    const { materiales, sinFormato } = esquemasDe(delDia, tableros, cfg, texturaDe,
      fin == null ? undefined : Math.max(0, fin - Date.now()) / (reparto.dias - d));
    const piezas = r2(delDia.reduce((s, m) => s + m.cantidad * piezasDe(m), 0));
    dias.push({
      dia: dias.length + 1,
      piezas,
      alertas: piezas > capacidad + 1e-6
        ? [`${piezas} piezas pasan del ritmo de ${Math.round(cfg.piezasPorDia)}: ${delDia.map((m) => m.codigo).join(', ')} no se puede repartir entre días.`]
        : [],
      modulos: modulos
        .map((m, i) => ({ m, i, unidades: u[i] }))
        .filter((x) => x.unidades > 0)
        .map(({ m, i, unidades }) => ({
          codigo: m.codigo,
          cocina: m.cocina,
          unidades,
          piezas: r2(unidades * piezasDe(m)),
          material: materialPrincipal(m),
          partido: enVariosDias[i],
        })),
      materiales,
      sinFormato,
      totales: totalesDe(materiales),
    });
  }
  return dias;
}

/** Tabla de jornadas con los mismos días de los esquemas y de los programas de corte. */
export function planDiarioDesdePlan(plan: PlanCorte): PlanDiario {
  const total = r2(plan.dias.reduce((s, d) => s + d.piezas, 0));
  return {
    ritmo: plan.ritmo,
    totalPiezas: total,
    diasMinimos: plan.ritmo > 0 ? Math.ceil(total / plan.ritmo) : 0,
    dias: plan.dias.map((d) => ({
      dia: d.dia, piezas: d.piezas, libre: Math.max(0, r2(plan.ritmo - d.piezas)),
      materiales: [...new Set(d.modulos.map((m) => m.material))],
      items: d.modulos.map((m, i) => ({ lineaId: `${d.dia}-${i}`, ...m })),
      alertas: d.alertas ?? [],
    })),
  };
}

function esquemasDe(
  modulos: readonly ModuloProyecto[],
  tableros: readonly TableroInfo[],
  cfg: ConfigOptimizador,
  texturaDe: (material: string) => string,
  presupuestoMs?: number,
): { materiales: MaterialDia[]; sinFormato: string[] } {
  const lista = construirListaCorte([...modulos], [...tableros], cfg);
  const { esquemas, sinFormato } = esquemasDesdeLista(lista, cfg, texturaDe, presupuestoMs);
  return {
    materiales: esquemas.map((esquema) => ({
      material: esquema.material,
      esquema,
      cortes: cortesDeMaterial(esquema.plan.patrones, esquema.plan.formato, esquema.laminasPorPila, cfg),
    })),
    sinFormato,
  };
}

function totalesDe(materiales: readonly MaterialDia[]): TotalesCorte {
  const laminas = materiales.reduce((s, m) => s + m.esquema.plan.laminas, 0);
  const areaLaminasM2 = r2(materiales.reduce((s, m) => s + m.esquema.plan.areaLaminasM2, 0));
  const areaPiezasM2 = r2(materiales.reduce((s, m) => s + m.esquema.plan.areaPiezasM2, 0));
  return {
    laminas, areaLaminasM2, areaPiezasM2,
    iteraciones: materiales.reduce((s, m) => s + m.esquema.plan.iteraciones, 0),
    desperdicioPct: areaLaminasM2 > 0 ? pct((1 - areaPiezasM2 / areaLaminasM2) * 100) : 0,
    cortes: materiales.reduce((acc, m) => sumarCortes(acc, m.cortes), CORTES_CERO),
  };
}

function sumarTotales(totales: readonly TotalesCorte[]): TotalesCorte {
  const laminas = totales.reduce((s, t) => s + t.laminas, 0);
  const areaLaminasM2 = r2(totales.reduce((s, t) => s + t.areaLaminasM2, 0));
  const areaPiezasM2 = r2(totales.reduce((s, t) => s + t.areaPiezasM2, 0));
  return {
    laminas, areaLaminasM2, areaPiezasM2,
    iteraciones: totales.reduce((s, t) => s + t.iteraciones, 0),
    desperdicioPct: areaLaminasM2 > 0 ? pct((1 - areaPiezasM2 / areaLaminasM2) * 100) : 0,
    cortes: totales.reduce((acc, t) => sumarCortes(acc, t.cortes), CORTES_CERO),
  };
}

// El mismo material aparece en varios días: aquí se suma para saber cuánto tablero
// de cada referencia hay que comprar y cuánto se pierde en total.
function consolidarPorMaterial(dias: readonly CorteDia[]): FilaMaterial[] {
  const acc = new Map<string, FilaMaterial>();
  for (const d of dias) {
    for (const m of d.materiales) {
      const fila = acc.get(m.material) ?? {
        material: m.material, laminas: 0, iteraciones: 0, areaLaminasM2: 0, areaPiezasM2: 0,
        desperdicioPct: 0, cortes: CORTES_CERO,
      };
      fila.laminas += m.esquema.plan.laminas;
      fila.iteraciones += m.esquema.plan.iteraciones;
      fila.areaLaminasM2 = r2(fila.areaLaminasM2 + m.esquema.plan.areaLaminasM2);
      fila.areaPiezasM2 = r2(fila.areaPiezasM2 + m.esquema.plan.areaPiezasM2);
      fila.cortes = sumarCortes(fila.cortes, m.cortes);
      acc.set(m.material, fila);
    }
  }
  return [...acc.values()]
    .map((f) => ({ ...f, desperdicioPct: f.areaLaminasM2 > 0 ? pct((1 - f.areaPiezasM2 / f.areaLaminasM2) * 100) : 0 }))
    .sort((a, b) => b.laminas - a.laminas || a.material.localeCompare(b.material));
}
