// Programas de corte para las seccionadoras: un programa por material y por día.
//
// - **PTX (Pattern Exchange)**: formato de intercambio entre optimizadores y
//   seccionadoras. Se escribe según Magi-Cut Interface Guide V11, cap. 3.
// - **WinCut (.001, .002… + lista)**: formato de las SCM Sigma. No tiene especificación
//   pública: se dedujo de archivos de muestra y se debe validar en la máquina.
//
// Los dos salen del mismo árbol de cortes, que se arma con las franjas y columnas del
// acomodo: lo que se ve en el esquema es lo que se corta. Ver WikiLLM/wiki/programas_corte.md.
// Módulo puro: sin Next, sin Supabase y sin ZIP.
import { cambiarMaquina, pilaEfectiva, refilosFases, refilosLamina, type ConfigOptimizador } from './config';
import { validarPatron, type EsquemaMaterial, type Patron } from './guillotina';
import { MAQUINAS, PRIMER_CORTE, alertasMaquina, type MaquinaId } from './maquinas';
import type { MaterialDia, PlanCorte } from './plan-corte';

export type ArchivoPrograma = { ruta: string; contenido: string };
export type ProyectoPrograma = { codigo: string; nombre: string };
export type ProgramaMaterial = {
  dia: number;
  material: string;
  laminas: number;
  archivos: ArchivoPrograma[];
  avisos: string[];
  /** Motivo por el que no se pudo generar; con error no hay archivos. */
  error: string | null;
};

/** Formatos que se entregan para cada seccionadora. */
export const FORMATOS_MAQUINA: Record<MaquinaId, { ptx: true; origenPtx: 0 | 2; wincut: boolean; etiqueta: string }> = {
  'huahua-hp280': { ptx: true, origenPtx: 0, wincut: false, etiqueta: 'PTX' },
  'holzher-6120p': { ptx: true, origenPtx: 0, wincut: false, etiqueta: 'PTX' },
  'scm-sigma-prima-67p': { ptx: true, origenPtx: 2, wincut: true, etiqueta: 'PTX + WinCut' },
};

// ---------------------------------------------------------------------------
// Árbol de cortes
// ---------------------------------------------------------------------------

const TOL = 0.06;
const r1 = (n: number) => Math.round(n * 10) / 10;

/** Lo que queda al final de un nivel, ya descontada la sierra del último corte. */
type Resto = { medida: number; reutilizable: boolean };
/** Pieza dentro de su columna. `corte4` = es más angosta que la columna. */
type CortePieza = { alto: number; grupo: number; corte4: { largo: number; resto: Resto | null } | null };
type CorteColumna = {
  ancho: number;
  /** La pieza sale directa del corte transversal, sin recorte. */
  directa: number | null;
  refilo: number;
  piezas: CortePieza[];
  resto: Resto | null;
};
type CorteTira = { alto: number; refilo: number; columnas: CorteColumna[]; resto: Resto | null };
export type ArbolCorte = {
  /** Medida de la lámina a lo largo de las tiras y a través de ellas. */
  largo: number; ancho: number;
  transpuesta: boolean;
  refilo: number;
  tiras: CorteTira[];
  resto: Resto | null;
  /** Fases de guillotina que de verdad usa el esquema. */
  fases: number;
};

function agrupar<T, K>(xs: readonly T[], clave: (x: T) => K): T[][] {
  const m = new Map<K, T[]>();
  for (const x of xs) m.set(clave(x), [...(m.get(clave(x)) ?? []), x]);
  return [...m.values()];
}

/** Reconstruye los cortes de una lámina. Lanza si el acomodo no se puede cortar así. */
export function arbolDeCortes(patron: Patron, esquema: EsquemaMaterial, cfg: ConfigOptimizador): ArbolCorte {
  const { formato } = esquema.plan;
  const t = patron.transpuesta === true;
  const R = refilosLamina(cfg);
  const k = cfg.discoMm;
  const largo = t ? formato.anchoMm : formato.largoMm;
  const ancho = t ? formato.largoMm : formato.anchoMm;
  const refiloTira = (t ? R.superior : R.izquierdo) + refilosFases(cfg).fase2;
  const refilo = t ? R.izquierdo : R.superior;

  // Coordenadas de la tira: `a` corre a lo largo de ella y `b` a través.
  const piezas = patron.colocaciones.map((c) => {
    if (c.franja == null || c.columna == null) throw new Error('El acomodo es de una versión anterior: vuelve a optimizar.');
    return {
      franja: c.franja, columna: c.columna, grupo: c.grupo,
      a: t ? c.y : c.x, b: t ? c.x : c.y,
      largo: t ? c.anchoMm : c.largoMm, alto: t ? c.largoMm : c.anchoMm,
    };
  });
  const sobrantes = patron.sobrantes.map((s) => ({
    a: t ? s.y : s.x, b: t ? s.x : s.y, largo: t ? s.anchoMm : s.largoMm, util: s.reutilizable,
  }));
  const util = (a: number, b: number) =>
    sobrantes.some((s) => s.util && Math.abs(s.a - a) < 1 && Math.abs(s.b - b) < 1);
  const resto = (medida: number, reutilizable: boolean): Resto | null =>
    (medida > TOL ? { medida, reutilizable } : null);
  const igual = (x: number, y: number, que: string) => {
    if (Math.abs(x - y) > TOL) throw new Error(`Acomodo inconsistente en ${que} (${r1(x)} ≠ ${r1(y)} mm).`);
  };

  let fases = 2;
  let b0 = refilo;
  const tiras = agrupar(piezas, (p) => p.franja).sort((p, q) => p[0].franja - q[0].franja).map((franja): CorteTira => {
    const inicio = Math.min(...franja.map((p) => p.b));
    const fin = Math.max(...franja.map((p) => p.b + p.alto));
    // El refilado de 3.ª fase va dentro de la tira: cada columna se escuadra aparte.
    const refilo3 = inicio - b0;
    if (refilo3 < -TOL) throw new Error('Acomodo inconsistente: dos tiras se solapan.');
    let a0 = refiloTira;
    const columnas = agrupar(franja, (p) => p.columna).sort((p, q) => p[0].columna - q[0].columna).map((col): CorteColumna => {
      const orden = [...col].sort((p, q) => p.b - q.b);
      const anchoCol = Math.max(...orden.map((p) => p.largo));
      orden.forEach((p) => igual(p.a, a0, 'el inicio de una columna'));
      let bp = inicio;
      for (const p of orden) { igual(p.b, bp, 'una pieza apilada'); bp += p.alto + k; }
      const colInicio = a0;
      a0 += anchoCol + k;
      const unica = orden.length === 1 && refilo3 <= TOL && Math.abs(orden[0].alto - (fin - inicio)) <= TOL;
      if (unica) return { ancho: anchoCol, directa: orden[0].grupo, refilo: 0, piezas: [], resto: null };
      fases = Math.max(fases, 3);
      return {
        ancho: anchoCol, directa: null, refilo: refilo3 > TOL ? refilo3 : 0,
        piezas: orden.map((p): CortePieza => {
          if (anchoCol - p.largo <= TOL) return { alto: p.alto, grupo: p.grupo, corte4: null };
          fases = 4;
          return { alto: p.alto, grupo: p.grupo, corte4: { largo: p.largo, resto: resto(anchoCol - p.largo - k, false) } };
        }),
        resto: resto(fin - bp, util(colInicio, bp)),
      };
    });
    b0 = fin + k;
    return {
      alto: fin - (inicio - Math.max(0, refilo3)), refilo: refiloTira, columnas,
      resto: resto(largo - a0, util(a0, inicio)),
    };
  });

  for (const [medida, que] of [[refilo, 'inicial de la lámina'], [refiloTira, 'de las tiras'],
    ...tiras.flatMap((x) => x.columnas.map((c) => [c.refilo, 'de 3.ª fase'] as const))] as const) {
    if (medida > TOL && medida - k < 0.05) {
      throw new Error(`El refilado ${que} (${r1(medida)} mm) no alcanza para el disco de ${k} mm: súbelo en los parámetros de la máquina.`);
    }
  }
  // Lo que sobra al final de la lámina se busca por su inicio a través de las tiras.
  const utilFinal = sobrantes.some((s) => s.util && Math.abs(s.b - b0) < 1);
  return { largo, ancho, transpuesta: t, refilo, tiras, resto: resto(ancho - b0, utilFinal), fases };
}

// ---------------------------------------------------------------------------
// PTX
// ---------------------------------------------------------------------------

const CRLF = '\r\n';
const dim = (n: number) => n.toFixed(1);

/** Los controles no aceptan tildes ni separadores dentro de un campo. */
const limpiar = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^\x20-\x7e]/g, ' ').replace(/[",;=]/g, ' ').replace(/\s+/g, ' ').trim();
const texto = (s: string, max: number) => limpiar(s).slice(0, max).trim();
/** Códigos: mayúsculas y sin espacios, porque el receptor los convierte al importar. */
const codigo = (s: string, max = 50) => limpiar(s).toUpperCase().replace(/[^A-Z0-9._-]+/g, '_').slice(0, max);
const nombreCarpeta = (s: string, max = 60) => codigo(s, max).replace(/^[._]+|[._]+$/g, '') || 'SIN_NOMBRE';

/** Nombre del grupo con el mismo número que muestra el esquema: 02_LATERAL. */
const codigoPieza = (g: { grupo: number; etiqueta: string }) => codigo(`${String(g.grupo).padStart(2, '0')}_${g.etiqueta}`);

type FilaCorte = { funcion: number; medida: number; veces: number; parte: string; cantidad: number; nota?: string };

export function programaPtx(
  esquema: EsquemaMaterial, arboles: readonly ArbolCorte[], cfg: ConfigOptimizador,
  proyecto: ProyectoPrograma, dia: number,
): string {
  const { plan } = esquema;
  const k = cfg.discoMm;
  const pila = esquema.laminasPorPila ?? 1;
  const veta = esquema.girable ? 0 : 1;
  const R = refilosLamina(cfg);
  const { fase2, fase3 } = refilosFases(cfg);
  const mat = codigo(esquema.material);
  const etiquetaDia = dia > 0 ? `D${String(dia).padStart(2, '0')}` : 'TOTAL';

  const sobrantes: { largo: number; ancho: number; cantidad: number }[] = [];
  const bloques: string[] = [];
  const producidas = new Map<number, number>();

  plan.patrones.forEach((patron, i) => {
    const arbol = arboles[i];
    const n = patron.repeticiones;
    const filas: FilaCorte[] = [{ funcion: 0, medida: arbol.largo, veces: 0, parte: '0', cantidad: 0, nota: 'MAIN' }];
    const refilo = (fase: number, medida: number) => {
      if (medida > TOL) filas.push({ funcion: 90 + fase, medida: medida - k, veces: 1, parte: '0', cantidad: 0 });
    };
    // El resto no lleva corte (veces = 0). Si sirve, se declara como retazo.
    const final = (fase: number, r: Resto | null, otra: number, aLoLargo: boolean) => {
      if (!r) return;
      if (!r.reutilizable) { filas.push({ funcion: 90 + fase, medida: r.medida, veces: 0, parte: '0', cantidad: 0 }); return; }
      const [a, b] = aLoLargo ? [r.medida, otra] : [otra, r.medida];
      sobrantes.push({ largo: arbol.transpuesta ? b : a, ancho: arbol.transpuesta ? a : b, cantidad: n });
      filas.push({ funcion: fase, medida: r.medida, veces: 0, parte: `X${sobrantes.length}`, cantidad: n });
    };
    const pieza = (funcion: number, medida: number, grupo: number) => {
      producidas.set(grupo, (producidas.get(grupo) ?? 0) + n);
      const ultima = filas[filas.length - 1];
      // Cortes iguales seguidos son una sola línea con repetición.
      if (ultima.funcion === funcion && ultima.parte === String(grupo) && ultima.veces > 0 && Math.abs(ultima.medida - medida) < 0.01) {
        ultima.veces += 1;
        ultima.cantidad += n;
      } else filas.push({ funcion, medida, veces: 1, parte: String(grupo), cantidad: n });
    };

    refilo(1, arbol.refilo);
    for (const tira of arbol.tiras) {
      filas.push({ funcion: 1, medida: tira.alto, veces: 1, parte: '0', cantidad: 0, nota: 'RIP' });
      refilo(2, tira.refilo);
      for (const col of tira.columnas) {
        if (col.directa != null) { pieza(2, col.ancho, col.directa); continue; }
        filas.push({ funcion: 2, medida: col.ancho, veces: 1, parte: '0', cantidad: 0 });
        refilo(3, col.refilo);
        for (const p of col.piezas) {
          if (!p.corte4) { pieza(3, p.alto, p.grupo); continue; }
          filas.push({ funcion: 3, medida: p.alto, veces: 1, parte: '0', cantidad: 0 });
          pieza(4, p.corte4.largo, p.grupo);
          final(4, p.corte4.resto, p.alto, true);
        }
        final(3, col.resto, col.ancho, false);
      }
      final(2, tira.resto, tira.alto, true);
    }
    final(1, arbol.resto, arbol.largo, false);

    bloques.push(`PATTERNS,1,${i + 1},1,${arbol.transpuesta ? 1 : 0},${n},${Math.ceil(n / pila)},${pila},`);
    filas.forEach((f, j) => bloques.push(
      `CUTS,1,${i + 1},${j + 1},0,${f.funcion},${dim(f.medida)},${f.veces},${f.parte},${f.cantidad}${f.nota ? `,${f.nota}` : ''}`,
    ));
  });

  for (const g of plan.grupos) {
    if ((producidas.get(g.grupo) ?? 0) !== g.cantidad) {
      throw new Error(`El esquema corta ${producidas.get(g.grupo) ?? 0} de ${g.cantidad} piezas (${g.grupo}) ${g.etiqueta}.`);
    }
  }

  const fases = Math.max(cfg.nivelesCorte, ...arboles.map((a) => a.fases));
  return [
    `HEADER,1,${texto(`${etiquetaDia} ${esquema.material}`, 25)},0,${FORMATOS_MAQUINA[cfg.maquinaId].origenPtx},1`,
    `JOBS,1,${codigo(`${proyecto.codigo || 'PROYECTO'}-${etiquetaDia}`)},${texto(proyecto.nombre, 50)},,,,1`,
    ...plan.grupos.map((g) =>
      `PARTS_REQ,1,${g.grupo},${codigoPieza(g)},1,${dim(g.largoMm)},${dim(g.anchoMm)},${g.cantidad},0,0,${veta},${g.cantidad}`),
    `BOARDS,1,1,${mat},1,${dim(plan.formato.largoMm)},${dim(plan.formato.anchoMm)},${plan.laminas},${plan.laminas},0.000,0`,
    `MATERIALS,1,1,${mat},${texto(esquema.material, 50)},${dim(esquema.espesorMm ?? 0)},${pila},${dim(k)},${dim(k)},`
      + [R.superior, R.inferior, R.izquierdo + fase2, R.derecho, 0, fase3, 0].map(dim).join(',')
      + `,${fases},0,${cfg.giraLamina ? 1 : 0},0`,
    ...sobrantes.map((s, i) => `OFFCUTS,1,${i + 1},X${String(i + 1).padStart(4, '0')},1,${dim(s.largo)},${dim(s.ancho)},${s.cantidad},${veta}`),
    ...bloques,
  ].join(CRLF) + CRLF;
}

// ---------------------------------------------------------------------------
// WinCut (SCM Sigma)
// ---------------------------------------------------------------------------

/** Programa WinCut de un esquema: Y = tira, X = transversal, U = recorte, V = 4.ª fase. */
export function programaWincut(esquema: EsquemaMaterial, arbol: ArbolCorte): string {
  const filas: [string, number, number][] = [];
  const refilo = (eje: string, medida: number) => { if (medida > TOL) filas.push([`R${eje}`, medida, 1]); };
  const corte = (eje: string, medida: number) => {
    const u = filas[filas.length - 1];
    if (u?.[0] === eje && Math.abs(u[1] - medida) < 0.01) u[2] += 1;
    else filas.push([eje, medida, 1]);
  };
  // Dentro de un nivel van primero los cortes simples y, tras una marca `U*`/`V*`, los
  // que llevan recorte: así separa WinCut los dos tipos en las muestras.
  const porTipo = <T,>(xs: readonly T[], compuesto: (x: T) => boolean, marca: string, emitir: (x: T) => void) => {
    const simples = xs.filter((x) => !compuesto(x));
    const compuestos = xs.filter(compuesto);
    simples.forEach(emitir);
    if (simples.length && compuestos.length) filas.push([marca, 0, 0]);
    compuestos.forEach(emitir);
  };

  refilo('Y', arbol.refilo);
  arbol.tiras.forEach((tira, i) => {
    // Una tira que ocupa justo lo que queda no se corta: WinCut la marca `Y*`.
    if (i === arbol.tiras.length - 1 && !arbol.resto) filas.push(['Y*', 0, 0]);
    else filas.push(['Y', tira.alto, 1]);
    refilo('X', tira.refilo);
    porTipo(tira.columnas, (c) => c.directa == null, 'U*', (col) => {
      if (col.directa != null) { corte('X', col.ancho); return; }
      filas.push(['X', col.ancho, 1]);
      refilo('U', col.refilo);
      porTipo(col.piezas, (p) => p.corte4 != null, 'V*', (p) => {
        if (!p.corte4) { corte('U', p.alto); return; }
        filas.push(['U', p.alto, 1], ['V', p.corte4.largo, 1]);
      });
    });
  });

  const espesor = esquema.espesorMm ?? 0;
  const seis = (n: number) => n.toFixed(6);
  return [
    '[Intestazione]',
    `Descrizione=${texto(esquema.material, 50)}`,
    `Lunghezza=${seis(arbol.largo)}`,
    `Larghezza=${seis(arbol.ancho)}`,
    `Spessore=${seis(espesor)}`,
    `AltPacco=${seis(espesor * (esquema.laminasPorPila ?? 1))}`,
    '', '[Righe]', `NumeroRighe=${filas.length}`,
    ...filas.map(([eje, medida, veces], i) => `${i + 1}=${eje},${seis(medida)},${veces},${[0, 0, 0, 0].map(seis).join(',')}`),
    '', '[Dati]', 'NumeroDati=0',
  ].join(CRLF) + CRLF;
}

function listaWincut(nombre: string, programas: { archivo: string; laminas: number }[]): string {
  return [
    '[Intestazione]', `Descrizione=${nombre}`, '',
    '[Righe]', `NumeroRighe=${programas.length}`,
    ...programas.map((p, i) => `${i + 1}=.\\prg\\${p.archivo},${p.laminas},${i === 0 ? 1 : 0}`),
  ].join(CRLF) + CRLF;
}

// ---------------------------------------------------------------------------
// Un programa por material y por día
// ---------------------------------------------------------------------------

export function programaDeMaterial(
  material: MaterialDia, dia: number, cfg: ConfigOptimizador, proyecto: ProyectoPrograma,
): ProgramaMaterial {
  const { esquema } = material;
  const { plan } = esquema;
  const avisos: string[] = [];
  const base = { dia, material: esquema.material, laminas: plan.laminas, avisos };
  const ficha = MAQUINAS[cfg.maquinaId];
  try {
    if (!plan.patrones.length) throw new Error('No hay esquemas de corte para este material.');
    if (!(Number(esquema.espesorMm) > 0)) throw new Error('El tablero no tiene espesor en el catálogo.');
    // Última barrera: nunca sale un archivo con piezas encimadas o fuera de la lámina.
    plan.patrones.forEach((p, i) => {
      const [problema] = validarPatron(p, plan.formato, cfg);
      if (problema) throw new Error(`El esquema ${i + 1} no se puede cortar (${problema}): vuelve a optimizar.`);
    });
    const arboles = plan.patrones.map((p) => arbolDeCortes(p, esquema, cfg));
    const ptx = programaPtx(esquema, arboles, cfg, proyecto, dia);

    if (esquema.laminasPorPila == null) avisos.push('Sin pila definida para este espesor: el programa corta de a una lámina.');
    else if (pilaEfectiva(cfg, esquema.espesorMm).estimada) {
      avisos.push(`Pila de ${esquema.laminasPorPila} estimada para ${esquema.espesorMm} mm: confírmala en Parámetros de planta.`);
    }
    const nominales = plan.grupos.flatMap((g) => (g.medidaConRefilado
      ? [`${g.etiqueta} ${g.medidaConRefilado.largoMm}x${g.medidaConRefilado.anchoMm} sale de ${g.largoMm}x${g.anchoMm}`] : []));
    if (nominales.length) avisos.push(`Piezas del tamaño de la lámina, que pierden el refilado: ${nominales.join('; ')}.`);
    avisos.push(...alertasMaquina(ficha, plan.formato, esquema.espesorMm, esquema.laminasPorPila));
    const pasadas = arboles.flatMap((a, i) => (a.fases > cfg.nivelesCorte ? [i + 1] : []));
    if (pasadas.length) {
      avisos.push(`Los esquemas ${pasadas.join(', ')} llevan un corte de 4.ª fase (pieza más angosta que su columna) y la máquina está en ${cfg.nivelesCorte} fases: confirma que lo admite o termina esas piezas aparte.`);
    }
    if (plan.noCaben.length) {
      avisos.push(`Piezas fuera del programa porque no caben en la lámina o no tienen medida: ${plan.noCaben.map((p) => `${p.etiqueta} ${p.largoMm}x${p.anchoMm} (${p.cantidad})`).join('; ')}.`);
    }

    const carpeta = dia > 0 ? `Dia_${String(dia).padStart(2, '0')}` : 'Proyecto_completo';
    const nombre = nombreCarpeta(`${dia > 0 ? `D${String(dia).padStart(2, '0')}_` : ''}${esquema.material}`);
    const archivos: ArchivoPrograma[] = [{ ruta: `${carpeta}/${nombre}.ptx`, contenido: ptx }];
    if (FORMATOS_MAQUINA[cfg.maquinaId].wincut) {
      const programas = arboles.map((a, i) => ({
        archivo: `${nombre}.${String(i + 1).padStart(3, '0')}`, laminas: plan.patrones[i].repeticiones, contenido: programaWincut(esquema, a),
      }));
      archivos.push(
        { ruta: `${carpeta}/WinCut/${nombre}/lst/${nombre}.001`, contenido: listaWincut(nombre, programas) },
        ...programas.map((p) => ({ ruta: `${carpeta}/WinCut/${nombre}/prg/${p.archivo}`, contenido: p.contenido })),
      );
    }
    return { ...base, archivos, error: null };
  } catch (e) {
    return { ...base, archivos: [], error: e instanceof Error ? e.message : 'No se pudo generar el programa.' };
  }
}

/**
 * Por qué el acomodo hecho con `a` no se puede cortar con los parámetros de `b`. Vacío =
 * sirve tal cual. Disco y refilados deben ser iguales porque fijan las posiciones; fases,
 * primer corte y giro solo estorban si `b` es más restrictiva. La pila no mueve piezas.
 */
export function diferenciasDeAcomodo(a: ConfigOptimizador, b: ConfigOptimizador): string[] {
  const [ra, rb] = [refilosLamina(a), refilosLamina(b)];
  const [fa, fb] = [refilosFases(a), refilosFases(b)];
  const mm = (x: number) => `${x} mm`;
  const si = (x: boolean) => (x ? 'sí' : 'no');
  const primero = (c: ConfigOptimizador) => PRIMER_CORTE.find((p) => p.key === c.primerCorte)?.label ?? c.primerCorte;
  const filas: [string, string, string][] = [
    ['disco', mm(a.discoMm), mm(b.discoMm)],
    ...(a.nivelesCorte > b.nivelesCorte ? [['fases de corte', String(a.nivelesCorte), String(b.nivelesCorte)] as [string, string, string]] : []),
    ...(b.primerCorte !== 'libre' ? [['primer corte', primero(a), primero(b)] as [string, string, string]] : []),
    ...(a.giraLamina && !b.giraLamina ? [['giro de lámina', si(true), si(false)] as [string, string, string]] : []),
    ...(['superior', 'inferior', 'izquierdo', 'derecho'] as const).map((l): [string, string, string] => [`refilado ${l}`, mm(ra[l]), mm(rb[l])]),
    ['refilado de 2.ª fase', mm(fa.fase2), mm(fb.fase2)],
    ['refilado de 3.ª fase', mm(fa.fase3), mm(fb.fase3)],
  ];
  return filas.filter(([, x, y]) => x !== y).map(([que, x, y]) => `${que}: ${x} → ${y}`);
}

/**
 * Programas del mismo plan para cualquiera de las seccionadoras, con la pila y los
 * formatos de la elegida. Si sus parámetros exigen otro acomodo no se exporta nada: se
 * devuelven las diferencias para volver a optimizar con ella.
 */
export function programasParaMaquina(
  plan: PlanCorte, cfgPlan: ConfigOptimizador, maquinaId: MaquinaId, proyecto: ProyectoPrograma,
): { cfg: ConfigOptimizador; diferencias: string[]; programas: ProgramaMaterial[] } {
  const cfg = cambiarMaquina(cfgPlan, maquinaId);
  const diferencias = diferenciasDeAcomodo(cfgPlan, cfg);
  if (diferencias.length) return { cfg, diferencias, programas: [] };
  const conPila = (ms: readonly MaterialDia[]) => ms.map((m) => ({
    ...m, esquema: { ...m.esquema, laminasPorPila: pilaEfectiva(cfg, m.esquema.espesorMm).laminas },
  }));
  const ajustado: PlanCorte = {
    ...plan,
    dias: plan.dias.map((d) => ({ ...d, materiales: conPila(d.materiales) })),
    proyectoCompleto: { ...plan.proyectoCompleto, materiales: conPila(plan.proyectoCompleto.materiales) },
  };
  return { cfg, diferencias, programas: programasDelPlan(ajustado, cfg, proyecto) };
}

/** Todos los programas del plan. Sin días definidos se entrega el proyecto completo. */
export function programasDelPlan(plan: PlanCorte, cfg: ConfigOptimizador, proyecto: ProyectoPrograma): ProgramaMaterial[] {
  const dias = plan.dias.length ? plan.dias : [{ dia: 0, ...plan.proyectoCompleto }];
  const programas = dias.flatMap((d) => [
    ...d.materiales.map((m) => programaDeMaterial(m, d.dia, cfg, proyecto)),
    ...d.sinFormato.map((material): ProgramaMaterial => ({
      dia: d.dia, material, laminas: 0, archivos: [], avisos: [], error: 'El tablero no tiene formato de lámina configurado.',
    })),
  ]);
  // Dos materiales que solo difieren en signos no pueden pisarse el archivo.
  const usadas = new Set<string>();
  for (const p of programas) {
    if (p.archivos.some((a) => usadas.has(a.ruta))) {
      Object.assign(p, { archivos: [], error: 'Otro material del mismo día produce el mismo nombre de archivo.' });
    }
    p.archivos.forEach((a) => usadas.add(a.ruta));
  }
  return programas;
}

export function nombreZipProgramas(cfg: ConfigOptimizador, proyecto: ProyectoPrograma): string {
  return `Programas_${nombreCarpeta(proyecto.codigo || proyecto.nombre, 40)}_${nombreCarpeta(MAQUINAS[cfg.maquinaId].nombre)}.zip`;
}

/** Resumen que acompaña los programas: qué archivo es cada cosa y qué revisar antes de cortar. */
export function leemeProgramas(
  programas: readonly ProgramaMaterial[], cfg: ConfigOptimizador, proyecto: ProyectoPrograma,
  /** Lo que afecta al proyecto entero: módulos sin calcular, texturas sin confirmar… */
  pendientes: readonly string[] = [],
): string {
  const ficha = MAQUINAS[cfg.maquinaId];
  const R = refilosLamina(cfg);
  return [
    `PROGRAMAS DE CORTE - ${proyecto.codigo} ${proyecto.nombre}`.trim(),
    `Seccionadora: ${ficha.nombre}`,
    `Disco ${cfg.discoMm} mm. Refilado con disco incluido: superior ${R.superior}, inferior ${R.inferior}, izquierdo ${R.izquierdo}, derecho ${R.derecho} mm.`,
    '',
    'Sirven solo para esta seccionadora y estos parámetros. Para otra máquina, elígela en el panel de descarga del optimizador.',
    'ANTES DE PRODUCIR: importa un programa, compara el dibujo de la máquina con el esquema del optimizador y corta una lámina de prueba.',
    ...pendientes.map((p) => `ATENCIÓN: ${p}`),
    '',
    'PTX: un archivo por material y por día. El número de cada pieza (02_LATERAL) es el mismo del esquema.',
    ...(FORMATOS_MAQUINA[cfg.maquinaId].wincut
      ? ['WinCut: en cada material, lst tiene la lista con las láminas de cada esquema y prg un programa por esquema. Conserva juntas las dos carpetas.'] : []),
    '',
    ...programas.flatMap((p) => [
      `${p.dia > 0 ? `Día ${p.dia}` : 'Proyecto completo'} - ${p.material}: ${p.error ? `NO GENERADO. ${p.error}` : `${p.laminas} lámina(s) - ${p.archivos[0].ruta}`}`,
      ...p.avisos.map((a) => `   AVISO: ${a}`),
    ]),
  ].join(CRLF) + CRLF;
}
