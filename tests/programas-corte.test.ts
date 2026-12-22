import assert from 'node:assert/strict';
import test from 'node:test';
import { CONFIG_OPTIMIZADOR_DEFAULT, cambiarMaquina, normalizarConfig, type ConfigOptimizador } from '../src/lib/corte/config';
import { optimizarMaterial, type EsquemaMaterial, type Patron, type PiezaCorte } from '../src/lib/corte/guillotina';
import type { MaterialDia, PlanCorte } from '../src/lib/corte/plan-corte';
import { leemeProgramas, nombreZipProgramas, programaDeMaterial, programasDelPlan, programasParaMaquina } from '../src/lib/corte/programas';
import { CORTES_CERO } from '../src/lib/corte/secuencia';

const LAMINA = { codigo: '183X244', largoMm: 2440, anchoMm: 1830, activo: true };
const PROYECTO = { codigo: 'COT-001', nombre: 'Cocina, "señal" 180' };
const pz = (etiqueta: string, largoMm: number, anchoMm: number, cantidad: number, girable = true): PiezaCorte =>
  ({ id: etiqueta, etiqueta, largoMm, anchoMm, cantidad, girable });
const conf = (extra: Record<string, unknown> = {}) =>
  normalizarConfig({ ...CONFIG_OPTIMIZADOR_DEFAULT, iteraciones: 20, tiempoMaxMs: 0, ...extra });
// Varias pruebas parten del mismo esquema: se resuelve una vez y cada una recibe su copia.
const planes = new Map<string, EsquemaMaterial['plan']>();
const planDe = (piezas: PiezaCorte[], cfg: ConfigOptimizador) => {
  const clave = JSON.stringify([piezas, cfg]);
  if (!planes.has(clave)) planes.set(clave, optimizarMaterial(piezas, LAMINA, cfg));
  return structuredClone(planes.get(clave)!);
};
const material = (nombre: string, piezas: PiezaCorte[], cfg: ConfigOptimizador, extra: Partial<EsquemaMaterial> = {}): MaterialDia => ({
  material: nombre, cortes: CORTES_CERO,
  esquema: {
    material: nombre, proveedor: 'CHINO', espesorMm: 15, laminasPorPila: 4, textura: 'Soft',
    girable: piezas.every((p) => p.girable), plan: planDe(piezas, cfg), ...extra,
  },
});
// Las del pantallazo de planta.
const PIEZAS = [pz('base', 1170, 594.6, 72), pz('lateral', 762, 609.6, 216), pz('entrepano', 576.5, 558.8, 72), pz('refuerzo_delantero', 1170, 80, 288)];

// ---------------------------------------------------------------------------
// Lector independiente: solo ve el texto del archivo, con la semántica de la guía
// (medidas relativas, trims por fase sin sierra, veces = 0 es material que queda).
// ---------------------------------------------------------------------------
type Rect = { grupo: string; x: number; y: number; l: number; a: number };
function leerPtx(txt: string) {
  assert.ok(/^[\x20-\x7e\r\n]+$/.test(txt), 'solo ASCII');
  const filas = txt.trimEnd().split('\r\n').map((l) => l.split(','));
  const de = (t: string) => filas.filter((f) => f[0] === t);
  const [mat] = de('MATERIALS');
  const k = Number(mat[7]);
  const L = Number(de('BOARDS')[0][5]);
  const A = Number(de('BOARDS')[0][6]);
  const patrones = de('PATTERNS').map((p) => {
    const turn = p[4] === '1';
    const piezas: Rect[] = [];
    // pos[f] = avance de la fase f; tam[f] = medida del último subpanel de la fase f.
    const pos = [0, 0, 0, 0, 0];
    const tam = [0, 0, 0, 0, 0];
    const ini = [0, 0, 0, 0, 0];
    const limite = (f: number) => (f === 1 ? (turn ? L : A) : f === 2 ? (turn ? A : L) : tam[f - 2]);
    const cortes = de('CUTS').filter((c) => c[2] === p[2]);
    cortes.forEach((c, i) => {
      assert.equal(Number(c[3]), i + 1, 'CUT_INDEX consecutivo');
      const fn = Number(c[5]); const d = Number(c[6]); const veces = Number(c[7]);
      if (fn === 0) return;
      assert.ok(d > 0, 'sin registros de medida cero');
      const f = fn % 10 === 0 ? 0 : fn >= 90 ? fn - 90 : fn;
      if (veces === 0) {
        assert.ok(Math.abs(pos[f] + d - limite(f)) < 0.35, `el resto cierra la fase ${f}: ${pos[f]} + ${d} = ${limite(f)}`);
        return;
      }
      for (let v = 0; v < veces; v++) {
        ini[f] = pos[f]; tam[f] = d; pos[f] += d + k;
        for (let g = f + 1; g < 5; g++) pos[g] = 0;
        assert.ok(ini[f] + d <= limite(f) + 0.35, `el corte de fase ${f} cabe en su panel`);
        if (fn < 90 && c[8] !== '0') {
          // Fases impares cortan a través de las tiras; las pares, a lo largo.
          const bTira = ini[1]; const aCol = ini[2];
          const a0 = f === 4 ? aCol + ini[4] : aCol;
          const b0 = f >= 3 ? bTira + ini[3] : bTira;
          const la = f === 4 ? tam[4] : tam[2];
          const lb = f >= 3 ? tam[3] : tam[1];
          piezas.push(turn ? { grupo: c[8], x: b0, y: a0, l: lb, a: la } : { grupo: c[8], x: a0, y: b0, l: la, a: lb });
        }
      }
      if (fn < 90 && c[8] !== '0') assert.equal(Number(c[9]), veces * Number(p[5]), 'QTY_PARTS = repeticiones x láminas');
    });
    return { run: Number(p[5]), ciclos: Number(p[6]), pila: Number(p[7]), piezas };
  });
  return { filas, de, patrones };
}
function mismasPiezas(leidas: Rect[], patron: Patron) {
  assert.equal(leidas.length, patron.colocaciones.length);
  const libres = [...leidas];
  for (const c of patron.colocaciones) {
    const i = libres.findIndex((r) => r.grupo === String(c.grupo)
      && [r.x - c.x, r.y - c.y, r.l - c.largoMm, r.a - c.anchoMm].every((d) => Math.abs(d) < 0.35));
    assert.ok(i >= 0, `falta (${c.grupo}) en ${c.x},${c.y} de ${c.largoMm}x${c.anchoMm}`);
    libres.splice(i, 1);
  }
}

test('PTX del ejemplo de planta: registros, cantidades y pila', () => {
  const cfg = conf();
  const m = material('CHICARB15BLANCO NACIONAL', PIEZAS, cfg);
  const p = programaDeMaterial(m, 1, cfg, PROYECTO);
  assert.equal(p.error, null);
  assert.deepEqual(p.archivos.map((a) => a.ruta), ['Dia_01/D01_CHICARB15BLANCO_NACIONAL.ptx']);
  const { filas, de, patrones } = leerPtx(p.archivos[0].contenido);
  assert.deepEqual([...new Set(filas.map((f) => f[0]))].slice(0, 5), ['HEADER', 'JOBS', 'PARTS_REQ', 'BOARDS', 'MATERIALS']);
  assert.ok(de('HEADER')[0][2].length <= 25, 'TITLE admite 25 caracteres');
  assert.deepEqual(de('PARTS_REQ').map((f) => [f[3], Number(f[7]), Number(f[11])]),
    m.esquema.plan.grupos.map((g) => [`0${g.grupo}_${g.etiqueta.toUpperCase()}`, g.cantidad, g.cantidad]));
  assert.equal(patrones.reduce((s, x) => s + x.run, 0), m.esquema.plan.laminas);
  for (const x of patrones) { assert.equal(x.pila, 4); assert.equal(x.ciclos, Math.ceil(x.run / 4)); }
  patrones.forEach((x, i) => mismasPiezas(x.piezas, m.esquema.plan.patrones[i]));
});

test('la aritmética coincide con el ejemplo oficial: trim sin sierra y resto al final', () => {
  // Refilado 10 y disco 4,8 dan un trim de 5,2, como en la ayuda de Magi-Cut.
  const cfg = conf({ discoMm: 4.8, refiladoMm: 10, refiladoMaxMm: 12, primerCorte: 'largo' });
  const m = material('MAT', [pz('puerta', 870, 585, 4, false)], cfg);
  const { de } = leerPtx(programaDeMaterial(m, 1, cfg, PROYECTO).archivos[0].contenido);
  const cortes = de('CUTS').map((c) => c.slice(5, 10).join(','));
  assert.deepEqual(cortes.slice(0, 5), ['0,2440.0,0,0,0', '91,5.2,1,0,0', '1,585.0,1,0,0', '92,5.2,1,0,0', '2,870.0,2,1,2']);
  assert.ok(cortes.includes('92,680.4,0,0,0') || cortes.some((c) => /^2,680\.4,0,X\d+,1$/.test(c)), '2440 - 10 - 2 x 874,8');
});

test('leer el PTX devuelve exactamente el esquema, en muchas combinaciones', () => {
  let s = 7;
  const azar = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
  let transpuestas = 0; let cuartas = 0; let refilos3 = 0;
  for (let i = 0; i < 250; i++) {
    let cfg = conf({
      iteraciones: 5, nivelesCorte: 2 + (i % 2), primerCorte: (['libre', 'largo', 'ancho'] as const)[i % 3],
      refiladoFase2Mm: i % 5 === 0 ? 6 : 0, refiladoFase3Mm: i % 7 === 0 ? 6 : 0,
      refiladoLados: i % 4 === 0 ? { superior: 8, inferior: 0, izquierdo: 6, derecho: 0 } : undefined,
    });
    if (i % 3 === 1) cfg = { ...cambiarMaquina(cfg, 'scm-sigma-prima-67p'), iteraciones: 5, nivelesCorte: i % 2 ? 4 : 3 };
    const piezas = Array.from({ length: 2 + Math.floor(azar() * 6) }, (_, j) =>
      pz(`p${j}`, Math.round((150 + azar() * 1100) * 10) / 10, Math.round((60 + azar() * 600) * 10) / 10, 1 + Math.floor(azar() * 14), azar() > 0.3));
    const m = material(`M${i}`, piezas, cfg);
    const p = programaDeMaterial(m, 1 + (i % 4), cfg, PROYECTO);
    assert.equal(p.error, null, `caso ${i}: ${p.error}`);
    const txt = p.archivos[0].contenido;
    leerPtx(txt).patrones.forEach((x, j) => mismasPiezas(x.piezas, m.esquema.plan.patrones[j]));
    if (/PATTERNS,1,\d+,1,1,/.test(txt)) transpuestas++;
    if (/CUTS,1,\d+,\d+,0,4,/.test(txt)) { cuartas++; assert.equal(cfg.nivelesCorte, 4, `caso ${i}: 4.ª fase en una máquina de ${cfg.nivelesCorte}`); }
    if (/CUTS,1,\d+,\d+,0,93,\d+\.\d,1,/.test(txt)) refilos3++;
  }
  // El barrido solo prueba algo si de verdad pasó por los casos difíciles.
  assert.ok(transpuestas > 20 && cuartas > 5 && refilos3 > 5, `${transpuestas} / ${cuartas} / ${refilos3}`);
});

test('un esquema guardado con 4.ª fase avisa si la máquina está en 3', () => {
  const cuatro = { ...cambiarMaquina(conf(), 'scm-sigma-prima-67p'), nivelesCorte: 4, primerCorte: 'largo' as const };
  const m = material('MAT', [pz('alta', 1200, 1820, 1, false), pz('baja', 1200, 1300, 1, false), pz('angosta', 700, 500, 1, false)], cuatro);
  assert.deepEqual(programaDeMaterial(m, 1, cuatro, PROYECTO).avisos.filter((a) => a.includes('4.ª fase')), []);
  const p = programaDeMaterial(m, 1, { ...cuatro, nivelesCorte: 3 }, PROYECTO);
  assert.ok(p.avisos.some((a) => a.includes('4.ª fase')));
});

test('un esquema con piezas encimadas no se exporta', () => {
  const cfg = conf();
  const m = structuredClone(material('MAT', PIEZAS, cfg));
  m.esquema.plan.patrones[0].colocaciones[1].x = m.esquema.plan.patrones[0].colocaciones[0].x;
  m.esquema.plan.patrones[0].colocaciones[1].y = m.esquema.plan.patrones[0].colocaciones[0].y;
  const p = programaDeMaterial(m, 1, cfg, PROYECTO);
  assert.deepEqual(p.archivos, []);
  assert.match(p.error ?? '', /no se puede cortar/);
});

test('los retazos útiles se declaran y los cortes apuntan a ellos', () => {
  const cfg = conf();
  const m = material('MAT', [pz('base', 1170, 594.6, 2)], cfg);
  assert.ok(m.esquema.plan.sobrantesReutilizables > 0);
  const { de } = leerPtx(programaDeMaterial(m, 1, cfg, PROYECTO).archivos[0].contenido);
  const refs = de('CUTS').map((c) => c[8]).filter((x) => x.startsWith('X'));
  assert.equal(refs.length, de('OFFCUTS').length);
  assert.deepEqual(refs, de('OFFCUTS').map((o) => `X${o[2]}`));
  assert.equal(refs.length, m.esquema.plan.sobrantesReutilizables);
});

test('SCM: además del PTX sale WinCut con una lista y un programa por esquema', () => {
  const cfg = { ...cambiarMaquina(conf(), 'scm-sigma-prima-67p'), iteraciones: 20, tiempoMaxMs: 0 };
  const m = material('CHICARB15BLANCO NACIONAL', PIEZAS, cfg, { laminasPorPila: 3 });
  const p = programaDeMaterial(m, 2, cfg, PROYECTO);
  const lista = p.archivos.find((a) => a.ruta.includes('/lst/'))!;
  const prg = p.archivos.filter((a) => a.ruta.includes('/prg/'));
  assert.equal(prg.length, m.esquema.plan.patrones.length);
  const laminas = [...lista.contenido.matchAll(/^\d+=\.\\prg\\(.+),(\d+),[01]\r$/gm)];
  assert.deepEqual(laminas.map((x) => Number(x[2])), m.esquema.plan.patrones.map((x) => x.repeticiones));
  laminas.forEach((x, i) => assert.ok(prg[i].ruta.endsWith(`/${x[1]}`)));
  prg.forEach((a, i) => {
    const filas = [...a.contenido.matchAll(/^\d+=([A-Z]{1,2}\*?),([\d.]+),(\d+),/gm)].map((x) => ({ eje: x[1], d: Number(x[2]), n: Number(x[3]) }));
    assert.equal(Number(a.contenido.match(/NumeroRighe=(\d+)/)![1]), filas.length);
    const ancho = Number(a.contenido.match(/Larghezza=([\d.]+)/)![1]);
    // RY incluye la sierra; cada tira suma la suya.
    const usado = filas.reduce((s, f) => s + (f.eje === 'RY' ? f.d : f.eje === 'Y' ? f.n * (f.d + cfg.discoMm) : 0), 0);
    assert.ok(usado <= ancho + 0.01, `las tiras caben: ${usado} de ${ancho}`);
    // Cada X sin recorte, cada U sin cuarta fase y cada V es una pieza.
    const piezas = filas.reduce((s, f, j) => {
      const sig = filas[j + 1]?.eje ?? '';
      if (f.eje === 'X' && !['U', 'RU'].includes(sig)) return s + f.n;
      if (f.eje === 'U' && sig !== 'V') return s + f.n;
      return f.eje === 'V' ? s + f.n : s;
    }, 0);
    assert.equal(piezas, m.esquema.plan.patrones[i].colocaciones.length);
  });
});

test('no entrega un programa que la máquina cortaría mal', () => {
  const cfg = conf({ refiladoMm: 3 });
  const corto = programaDeMaterial(material('MAT', PIEZAS, cfg), 1, cfg, PROYECTO);
  assert.match(corto.error ?? '', /no alcanza para el disco/);
  assert.equal(corto.archivos.length, 0);

  const ok = conf();
  assert.match(programaDeMaterial(material('MAT', PIEZAS, ok, { espesorMm: null }), 1, ok, PROYECTO).error ?? '', /espesor/);

  const alterado = material('MAT', PIEZAS, ok);
  alterado.esquema.plan.patrones[0].colocaciones.pop();
  assert.notEqual(programaDeMaterial(alterado, 1, ok, PROYECTO).error, null, 'faltan piezas frente a la lista');
});

test('un programa por material y día, sin pisar nombres, y el LEEME lo explica', () => {
  const cfg = conf();
  const [a, b] = [material('BLANCO 15', PIEZAS, cfg), material('BLANCO/15', PIEZAS, cfg)];
  const plan = {
    dias: [{ dia: 1, materiales: [a, b], sinFormato: ['SIN LAMINA'] }, { dia: 2, materiales: [a], sinFormato: [] }],
    proyectoCompleto: { materiales: [a], sinFormato: [] },
  } as unknown as PlanCorte;
  const programas = programasDelPlan(plan, cfg, PROYECTO);
  assert.deepEqual(programas.map((p) => [p.dia, p.material, p.error === null]),
    [[1, 'BLANCO 15', true], [1, 'BLANCO/15', false], [1, 'SIN LAMINA', false], [2, 'BLANCO 15', true]]);
  const leeme = leemeProgramas(programas, cfg, PROYECTO);
  assert.match(leeme, /NO GENERADO/);
  assert.match(leeme, /Dia_02\/D02_BLANCO_15\.ptx/);
  assert.equal(nombreZipProgramas(cfg, PROYECTO), 'Programas_COT-001_HOLZ-HER_TECTRA_6120P.zip');

  const sinDias = programasDelPlan({ ...plan, dias: [] }, cfg, PROYECTO);
  assert.equal(sinDias[0].archivos[0].ruta, 'Proyecto_completo/BLANCO_15.ptx');
});

test('el mismo plan se exporta para cada seccionadora con su pila y sus formatos', () => {
  const cfg = conf();
  const m = material('BLANCO', PIEZAS, cfg);
  const plan = { dias: [{ dia: 1, materiales: [m], sinFormato: [] }], proyectoCompleto: { materiales: [m], sinFormato: [] } } as unknown as PlanCorte;
  for (const [id, pila, origen, archivos] of [
    ['holzher-6120p', 4, '0', 1], ['huahua-hp280', 6, '0', 1], ['scm-sigma-prima-67p', 3, '2', 2 + m.esquema.plan.patrones.length],
  ] as const) {
    const r = programasParaMaquina(plan, cfg, id, PROYECTO);
    assert.deepEqual(r.diferencias, []);
    assert.equal(r.cfg.maquinaId, id);
    assert.equal(r.programas[0].error, null);
    assert.equal(r.programas[0].archivos.length, archivos);
    const { de, patrones } = leerPtx(r.programas[0].archivos[0].contenido);
    assert.equal(de('HEADER')[0][4], origen);
    assert.equal(de('MATERIALS')[0][6], String(pila));
    patrones.forEach((x, i) => {
      assert.equal(x.ciclos, Math.ceil(x.run / pila));
      mismasPiezas(x.piezas, m.esquema.plan.patrones[i]);
    });
  }
  assert.equal(m.esquema.laminasPorPila, 4, 'el plan en pantalla no se toca');
});

test('si la otra seccionadora necesita otro acomodo no se exporta y se dice por qué', () => {
  const base = conf();
  const cfg = conf({ perfiles: { ...base.perfiles, 'huahua-hp280': { ...base.perfiles['huahua-hp280'], discoMm: 4.8, refiladoMm: 8 } } });
  const m = material('BLANCO', PIEZAS, cfg);
  const plan = { dias: [{ dia: 1, materiales: [m], sinFormato: [] }], proyectoCompleto: { materiales: [m], sinFormato: [] } } as unknown as PlanCorte;
  const r = programasParaMaquina(plan, cfg, 'huahua-hp280', PROYECTO);
  assert.deepEqual(r.programas, []);
  assert.ok(r.diferencias.includes('disco: 4.4 mm → 4.8 mm'));
  assert.ok(r.diferencias.includes('refilado superior: 5 mm → 8 mm'));
  // Optimizado con ella, sí sale.
  const propio = material('BLANCO', PIEZAS, r.cfg);
  const plan2 = { dias: [{ dia: 1, materiales: [propio], sinFormato: [] }], proyectoCompleto: { materiales: [propio], sinFormato: [] } } as unknown as PlanCorte;
  assert.equal(programasParaMaquina(plan2, r.cfg, 'huahua-hp280', PROYECTO).programas[0].error, null);
});

test('perfiles de planta: 2 fases se cortan en una máquina de 3, pero no al revés', () => {
  const base = conf();
  const cfg = conf({ nivelesCorte: 2, perfiles: base.perfiles });
  const m = material('BLANCO', PIEZAS, cfg);
  const plan = { dias: [{ dia: 1, materiales: [m], sinFormato: [] }], proyectoCompleto: { materiales: [m], sinFormato: [] } } as unknown as PlanCorte;
  for (const id of ['huahua-hp280', 'scm-sigma-prima-67p'] as const) {
    const r = programasParaMaquina(plan, cfg, id, PROYECTO);
    assert.deepEqual(r.diferencias, [], id);
    leerPtx(r.programas[0].archivos[0].contenido).patrones.forEach((x, i) => mismasPiezas(x.piezas, m.esquema.plan.patrones[i]));
    // Al volver, la Holz-Her guarda sus 2 fases y un plan de 3 ya no le sirve.
    const tres = programasParaMaquina(plan, r.cfg, 'holzher-6120p', PROYECTO);
    assert.deepEqual(tres.programas, []);
    assert.ok(tres.diferencias.some((d) => d.startsWith('fases de corte')));
  }
});
