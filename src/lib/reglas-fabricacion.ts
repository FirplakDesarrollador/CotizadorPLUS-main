import type { Pieza, Regla } from './engine';
import { toInches, type UnidadDim } from './engine';

const FRENTES_HEREDADOS = new Set(['BLS', 'BLS-RS-SM', 'BOV', 'BOV-SF', 'CC', 'POD', 'UV', 'UDB', 'UVFD', 'USVFD', 'WLD', 'WER', 'WPC', 'BOMH-1', 'BOMH-1-FE', 'KF', 'SLOC', 'SB', 'SB-SM', 'SBAS']);

/** Geometría de fabricación BOV, separada de la normalización histórica de ejes. */
export function ajustarGeometriaBov<T extends Pieza>(piezas: readonly T[], pref: string): T[] {
  if (!/^BOV(?:-SMG)?(?:-SF)?$/.test(pref)) return [...piezas];
  // STEP HRJ BOV8078.561-SMG: seis paneles; el frente baja a z=0 y la
  // base comienza detrás de su espesor, sin descontar el refuerzo posterior.
  if (pref === 'BOV-SMG' || pref === 'BOV-SMG-SF') return piezas
    .filter(p => p.nombre !== 'refuerzo_delantero')
    .map(p => {
      if (p.nombre === 'base') return { ...p, formula_ancho: 'P-TF', visualizacion: { ...p.visualizacion, version: 1, funcion: 'base', plano: 'XY', intercambiar: false, x: 'TC', y: 'TF', z: '0', confirmado: true } };
      if (p.nombre === 'frente') return { ...p, formula_largo: 'L-2*TC', formula_ancho: 'A-73/25.4', ...(pref === 'BOV-SMG' ? { tarugos: 8 } : {}), visualizacion: { ...p.visualizacion, version: 1, funcion: 'frente', plano: 'XZ', intercambiar: false, x: 'TC', y: '0', z: '0', confirmado: true } };
      if (pref === 'BOV-SMG' && p.nombre === 'refuerzo_trasero') return { ...p, visualizacion: { ...p.visualizacion, version: 1, funcion: 'travesano_posterior', plano: 'XZ', intercambiar: false, y: 'P-EP-(I===0 ? 0.2 : 0)', z: 'I===0 ? TC : A-H', confirmado: true } };
      return p;
    });
  return piezas.map(original => {
    let p = original;
    if (p.nombre === 'base') p = { ...p, formula_ancho: 'P-TR' };
    if (p.nombre === 'frente') p = { ...p, formula_largo: 'L-2*TC', formula_ancho: pref.includes('-SMG') ? 'A-TC-73/25.4' : 'A-TC', visualizacion: { ...p.visualizacion, version: 1, funcion: 'frente', plano: 'XZ', intercambiar: false, x: 'TC', y: '0', z: 'TC', confirmado: true } };
    if (p.nombre === 'refuerzo_delantero') p = { ...p, visualizacion: { ...p.visualizacion, version: 1, funcion: 'travesano_frontal', plano: 'XZ', intercambiar: false, y: 'TF', confirmado: true } };
    return p;
  });
}

/** Normaliza ejes geométricos; orientarPieza muestra después el alto del frente primero. */
export function normalizarPlantillasFabricacion<T extends Pieza>(piezas: readonly T[], pref: string): T[] {
  const corregida = /^(?:PC(?:-MO)?-SMG?|(?:BMW|BOMH)-1(?:-FE)?-SMG?)(?:-SF)?$/.test(pref);
  const base = piezas.find(p => p.nombre === 'base' || p.nombre === 'base_tapa');
  return piezas.map(original => {
    let p = original;
    if (pref === 'SVFDH-SMG' && p.nombre === 'frente') p = { ...p, formula_ancho: 'A-30/25.4' };
    if (/^SVFDH-SMG(?:-SF)?$/.test(pref) && p.nombre === 'refuerzo_delantero') p = { ...p, formula_ancho: '80/25.4' };
    if (/^S?BFD-SMG(?:-SF)?$/.test(pref) && p.nombre === 'frente') p = { ...p, formula_cantidad: 'n_puertas', formula_largo: '(L-n_puertas*RV)/n_puertas' };
    if (/^DB(?:-|$)/.test(pref) && !/-FE(?:-|$)/.test(pref) && p.nombre === 'base_gaveta') p = { ...p, cantos: { ...p.cantos, largos: 2, anchos: 0 } };
    const largo = String(p.formula_largo ?? ''), ancho = String(p.formula_ancho ?? '');
    const esBmw1 = /^BMW-1(?:-FE)?(?:-SMG?)?(?:-SF)?$/i.test(pref);
    const invertida = (/\bA\b/.test(largo) && !/\bA\b/.test(ancho)) || (!/\bL\b/.test(largo) && /\bL\b/.test(ancho));
    if ((FRENTES_HEREDADOS.has(pref) || /^BOMH-1(?:-FE)?-SMG?(?:-SF)?$/.test(pref)) && p.rol_tablero === 'frente' && /^(frente|puerta)(_|$)/.test(p.nombre) && invertida) {
      p = { ...p, formula_largo: p.formula_ancho, formula_ancho: p.formula_largo, ...(p.visualizacion ? { visualizacion: { ...p.visualizacion, intercambiar: false } } : {}) };
    }
    if (corregida && base && /^refuerzo_delantero(?:_|$)/.test(p.nombre)) p = {
      ...p, formula_largo: base.formula_largo, resta_largo: base.resta_largo,
      formula_ancho: '80/25.4', resta_ancho: 0,
    };
    if (esBmw1 && p.nombre === 'fondo') p = {
      ...p,
      // El respaldo termina en la cara superior del entrepaño fijo; su altura
      // sigue el vano MW en lugar de conservar la cota histórica de 241,33 mm.
      formula_largo: 'MW > 0 ? A-1.5*TR-MW+TR/2 : 224.93/25.4+TR/2',
      resta_largo: 0,
      visualizacion: { ...p.visualizacion, z: '0', confirmado: true,
        nota: 'Fondo inferior desde la base hasta la cara superior del entrepaño fijo.' },
    };
    const esBmwMw = /^BMW-1(?:-FE)?(?:-SMG?)?(?:-SF)?$/i.test(pref);
    const esBomhMw = /^BOMH-1(?:-FE)?(?:-SMG?)?(?:-SF)?$/i.test(pref);
    if (esBomhMw && /^(frente_izq|frente_der)$/.test(p.nombre)) p = {
      ...p, formula_largo: '(L-horno_largo)/2', formula_ancho: 'horno_alto',
      resta_largo: 0, resta_ancho: 0,
      visualizacion: {
        ...p.visualizacion, x: p.nombre === 'frente_izq' ? 'TC' : 'L-TC-W',
        y: '0', plano: 'XZ', funcion: 'frente', intercambiar: false,
        z: 'MW > 0 ? A-80-MW : FI+TR',
        nota: 'Frente lateral del horno: largo igual al alto libre del horno y ancho (L - largo del horno) / 2; queda entre el entrepaño fijo y el refuerzo delantero.',
        confirmado: true,
      },
    };
    if (esBomhMw && p.nombre === 'frente_gaveta' && !/-SMG?(?:-SF)?$/.test(pref)) p = {
      ...p, formula_ancho: 'A-80/25.4-TR-horno_alto', resta_ancho: 0,
    };
    if (esBomhMw && p.nombre === 'entrepano_fijo') p = {
      ...p, visualizacion: {
        ...p.visualizacion, y: '0', z: 'MW > 0 ? A-80-TR-MW : FI', confirmado: true,
        nota: 'Entrepaño fijo con profundidad de base, detrás de los frentes; su posición sigue el alto libre del horno (horno_alto).',
      },
    };
    if (esBmwMw && p.nombre === 'frente_gaveta') p = {
      ...p, formula_largo: 'L-RV',
      // Del borde inferior del fijo, 30 mm de construcción, hasta 3,2 mm
      // sobre la base. El fijo se desplaza con el claro Alto MW.
      formula_ancho: 'fijo_inferior_z-30/25.4-3.2/25.4',
      resta_largo: 0, resta_ancho: 0,
      visualizacion: { ...p.visualizacion, plano: 'XZ', funcion: 'frente_gaveta', intercambiar: false,
        z: '3.2', x: '1.6', y: '-EP', confirmado: true,
        nota: 'Frente de gaveta desde 30 mm bajo el fijo hasta 3,2 mm sobre la base; ancho L-3,2 mm.' },
    };
    if (esBmwMw && p.nombre === 'frente') p = {
      ...p, formula_largo: 'L-RV',
      // La cara inferior coincide con la cara inferior del fijo; la superior
      // conserva la luz de 3,2 mm bajo el borde nominal del módulo.
      formula_ancho: 'A-3.2/25.4-fijo_inferior_z',
      resta_largo: 0, resta_ancho: 0,
      visualizacion: { ...p.visualizacion, plano: 'XZ', funcion: 'frente', intercambiar: false,
        z: 'FI', x: '1.6', y: '-EP', confirmado: true,
        nota: 'Frente superior a ras de la cara inferior del fijo y con 3,2 mm de luz superior; ancho L-3,2 mm.' },
    };
    if (esBmwMw && p.nombre === 'entrepano_fijo') p = {
      ...p,
        visualizacion: { ...p.visualizacion, y: '0', z: 'FI', confirmado: true,
        nota: 'El entrepaño fijo se desplaza con el claro Alto MW y queda entre ambos frentes.' },
    };
    if (esBomhMw && p.nombre === 'fondo') {
      p = {
        ...p,
        // La cara superior del fondo coincide con la cara superior del
        // entrepaño fijo: A - 80 - horno_alto (con MW > 0, A - 80 - MW).
        formula_largo: 'MW > 0 ? A-80/25.4-MW : A-80/25.4-horno_alto',
        resta_largo: 0,
        visualizacion: { ...p.visualizacion, z: '0', confirmado: true,
          nota: 'Fondo inferior desde la cara inferior de la base hasta la cara superior variable del entrepaño fijo (horno_alto o claro MW).' },
      };
    }
    if (/^BOMH-1(?:-SMG?)?(?:-SF)?$/i.test(pref) && p.nombre === 'trasero_gaveta') {
      // La altura del trasero de cajón sigue al frente real: por debajo de
      // 180 mm la gaveta es baja (68 mm); desde 180 mm conserva el trasero
      // alto de 183 mm. Las variantes FE tienen su propia regla.
      const frente = /-SMG?(?:-SF)?$/i.test(pref)
        ? 'fijo_inferior_z-30/25.4-3.2/25.4'
        : 'A-80/25.4-TR-horno_alto';
      p = { ...p, formula_ancho: `(${frente})<180/25.4 ? 68/25.4 : 183/25.4`, resta_ancho: 0 };
    }
    const carcasa = (/^base(?:_|$)/.test(p.nombre) && !/^base_gaveta(?:_|$)/.test(p.nombre))
      || /^tapa(?:_|$)/.test(p.nombre) || /refuerzo|gola/.test(p.nombre)
      || (pref === 'TW-MO' && p.nombre === 'entrepano_fijo');
    if (carcasa && p.cantos) p = { ...p, cantos: { ...p.cantos, largos: Number(p.cantos.largos ?? 0) || Number(p.cantos.anchos ?? 0), anchos: 0 } };
    return p;
  });
}

/** El intervalo 21–24 pulgadas usa una puerta; las elecciones explícitas siguen siendo overrides. */
export function normalizarReglasPuertas<T extends Regla>(reglas: readonly T[]): T[] {
  return reglas.map(r => r.variable === 'n_puertas' && /^\s*L\s*<=\s*21\s*$/.test(r.condicion) ? { ...r, condicion: 'L < 24' } : r);
}

/**
 * Reglas geométricas de fabricación. En todas las variantes BMW-1 la cara
 * inferior del entrepaño fijo sigue el claro Alto MW; el catálogo histórico
 * la conserva fija en 224,93 mm y dejaría el mecanizado SMG fuera de nivel.
 */
export function normalizarReglasFabricacion<T extends Regla>(reglas: readonly T[], pref: string): T[] {
  const normalizadas = normalizarReglasPuertas(reglas);
  if (/^BOMH-1(?:-FE)?(?:-SMG?)?(?:-SF)?$/i.test(pref)) {
    const valor = 'A-80/25.4-TR-horno_alto';
    const resultado: T[] = [];
    const vistas = new Set<string>();
    for (const regla of normalizadas) {
      if (regla.variable === 'fijo_inferior_z' || regla.variable === 'fijo_superior_z') {
        resultado.push({ ...regla, condicion: 'true', valor, prioridad: 1 });
        vistas.add(regla.variable);
      } else resultado.push(regla);
    }
    for (const variable of ['fijo_superior_z', 'fijo_inferior_z']) {
      if (!vistas.has(variable)) resultado.push({ variable, condicion: 'true', valor, prioridad: 1, tipo_mueble_id: null } as T);
    }
    return resultado;
  }
  if (!/^BMW-1(?:-FE)?(?:-SMG?)?(?:-SF)?$/i.test(pref)) return normalizadas;
  const valor = 'MW > 0 ? A-1.5*TR-MW-TR/2 : 224.93/25.4-TR/2';
  const resultado: T[] = [];
  const vistas = new Set<string>();
  for (const r of normalizadas) {
    if (r.variable === 'fijo_inferior_z' || r.variable === 'fijo_superior_z') {
      resultado.push({ ...r, condicion: 'true', valor, prioridad: 1 });
      vistas.add(r.variable);
    } else {
      resultado.push(r);
    }
  }
  for (const variable of ['fijo_superior_z', 'fijo_inferior_z']) {
    if (!vistas.has(variable)) {
      resultado.push({ variable, condicion: 'true', valor, prioridad: 1, tipo_mueble_id: null } as T);
    }
  }
  return resultado;
}

/** El segundo eje de los entrepaños es su profundidad de fabricación. */
export function ajustarEntrepanos<T extends Pieza>(piezas: readonly T[], pref: string): T[] {
  const tipo = pref.trim().toUpperCase();
  const fijoComoBase = /^(?:PC-MO(?:-SMG?)?|(?:BMW|BOMH)-1(?:-FE)?(?:-SMG?)?)(?:-SF)?$/.test(tipo);
  const base = piezas.find(p => p.nombre === 'base' || p.nombre === 'base_tapa');
  const formula = tipo === 'B-SF' ? '350/25.4'
    : /^(B|B-FE)(?:-SF)?$/.test(tipo) ? '300/25.4'
    : 'P <= 23.000000001 ? P-1.5 : P-2';
  return piezas.map(p => fijoComoBase && base && p.nombre === 'entrepano_fijo'
    ? { ...p, formula_largo: base.formula_largo, formula_ancho: base.formula_ancho,
      resta_largo: base.resta_largo, resta_ancho: base.resta_ancho,
      visualizacion: { ...p.visualizacion, y: base.visualizacion?.y ?? '0' } }
    : /^entrepano(?:_|$)/i.test(p.nombre) && !(tipo === 'TW-MO' && p.nombre === 'entrepano_fijo')
    ? { ...p, formula_ancho: formula, resta_ancho: 0 }
    : p);
}

type ModuloEditable = { preset: Record<string, string>; cantoCaja?: string; largo: number; alto: number; prof: number; unidad: UnidadDim; cantidad?: number };

/** Solo los cambios geométricos o de cantidad requieren separar una línea del grupo. */
export function requiereSepararModulo(antes: ModuloEditable, despues: ModuloEditable): boolean {
  return (['largo', 'alto', 'prof'] as const).some(eje => Math.abs(toInches(antes[eje], antes.unidad) - toInches(despues[eje], despues.unidad)) > 0.000001)
    || Number(despues.cantidad ?? 1) !== 1;
}
