import assert from 'node:assert/strict';
import test from 'node:test';
import { minimosSobrante, normalizarConfig, pilaEfectiva } from '../src/lib/corte/config';
import { optimizarMaterial, validarPatron, type PiezaCorte } from '../src/lib/corte/guillotina';
import { planDeCorte, planDiarioDesdePlan, type ModuloProyecto } from '../src/lib/corte/plan-corte';
import { arbolDeCortes } from '../src/lib/corte/programas';
import type { EsquemaMaterial } from '../src/lib/corte/guillotina';

// Regresiones de la revisión del 2026-12-16: cada prueba reproduce un error medido.

const LAMINA = { codigo: '183X244', largoMm: 2440, anchoMm: 1830, activo: true };
const pz = (id: string, largoMm: number, anchoMm: number, cantidad: number): PiezaCorte =>
  ({ id, etiqueta: id, largoMm, anchoMm, cantidad, girable: true });
const TABLEROS = [{ codigo: 'T15', espesor_mm: 15, formato: '183X244' }];
const modulo = (lineaId: string, cant: number, cantidad: number, grupoId: string | null): ModuloProyecto => ({
  lineaId, codigo: lineaId, cocina: 'C', cantidad, grupoId, tableroPorRol: { caja: 'T15' },
  piezas: [{ pieza: 'lateral', rol: 'caja', cant, largoIn: 30, anchoIn: 20, cantoLargos: 0, cantoAnchos: 0, cantoCalibre: null }],
} as unknown as ModuloProyecto);
const planDe = (modulos: ModuloProyecto[], extra = {}) => planDeCorte(
  modulos, TABLEROS, normalizarConfig({ piezasPorDia: 100, iteraciones: 10, tiempoMaxMs: 10, ...extra }), () => 'Soft', { iteracionesMax: 200 });

test('piezas que caben justas usan una lámina y la cota no se infla', () => {
  for (const nivelesCorte of [2, 3]) {
    const p = optimizarMaterial([pz('media', 1212.8, 1820, 2)], LAMINA, normalizarConfig({ nivelesCorte }));
    assert.equal(p.laminas, 1);
    assert.equal(p.laminasMinimas, 1);
    const q = optimizarMaterial([pz('cuarto', (2430 - 3 * 4.4) / 4, (1820 - 3 * 4.4) / 4, 32)], LAMINA, normalizarConfig({ nivelesCorte }));
    assert.equal(q.laminas, 2);
  }
});

test('medidas que difieren 0,1 mm no comparten tira: el esquema se puede cortar con 2 fases', () => {
  let s = 1;
  const r = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const r1 = (n: number) => Math.round(n * 10) / 10;
  for (const nivelesCorte of [2, 3]) {
    const cfg = normalizarConfig({ nivelesCorte, iteraciones: 30, tiempoMaxMs: 20 });
    for (let t = 0; t < 60; t++) {
      const b = 200 + r() * 500;
      const plan = optimizarMaterial([0, 1, 2].map((i) => pz(`p${i}`, r1(300 + r() * 600), r1(b + i * 0.1), 3 + Math.floor(r() * 8))), LAMINA, cfg);
      for (const p of plan.patrones) {
        assert.deepEqual(validarPatron(p, LAMINA, cfg), []);
        assert.ok(arbolDeCortes(p, { plan } as EsquemaMaterial, cfg).fases <= nivelesCorte);
      }
    }
  }
});

test('un mueble con grupo propio se reparte por unidades y ningún día pasa del ritmo', () => {
  const plan = planDe([modulo('B', 30, 10, 'g1')]);
  assert.ok(plan.dias.every((d) => d.piezas <= 100 && !d.alertas?.length), plan.dias.map((d) => d.piezas).join());
  assert.equal(plan.dias.reduce((s, d) => s + d.modulos[0].unidades, 0), 10);
});

test('si los muebles no caben exactos se abre otro día', () => {
  assert.deepEqual(planDe([modulo('A', 6, 50, null)]).dias.length, 4, '16 muebles de 6 piezas por día');
  assert.deepEqual(planDe([modulo('A', 60, 3, null)]).dias.map((d) => d.piezas), [60, 60, 60]);
});

test('fracciones de pieza y grupos de varias líneas siguen juntos, y se avisa si pasan del ritmo', () => {
  const fraccion = planDe([modulo('A', 1.5, 80, 'g1')]);
  assert.equal(fraccion.dias.filter((d) => d.modulos.length).length, 1);
  assert.match(fraccion.dias[0].alertas?.[0] ?? '', /120 piezas pasan del ritmo de 100/);
  const grupo = planDe([modulo('A', 6, 5, 'g'), modulo('B', 6, 5, 'g'), modulo('C', 10, 8, null)]);
  assert.equal(grupo.dias.filter((d) => d.modulos.some((m) => m.codigo === 'A' || m.codigo === 'B')).length, 1);
});

test('la tabla de jornadas son los mismos días de los esquemas', () => {
  const plan = planDe([modulo('A', 7, 30, 'a'), modulo('B', 9, 20, 'b')]);
  const tabla = planDiarioDesdePlan(plan);
  assert.deepEqual(tabla.dias.map((d) => [d.dia, d.piezas]), plan.dias.map((d) => [d.dia, d.piezas]));
  assert.equal(tabla.totalPiezas, 390);
});

test('"óptimo" solo con la cota de área alcanzada', () => {
  const plan = planDe([modulo('A', 7, 30, 'a'), modulo('B', 9, 20, 'b')]);
  const minimas = plan.proyectoCompleto.materiales.reduce((s, m) => s + m.esquema.plan.laminasMinimas, 0);
  assert.equal(plan.reparto.optimo, plan.consolidado.laminas <= minimas);
});

test('el orden de criterios cambia el resultado', () => {
  const piezas = [pz('a', 700, 500, 9), pz('b', 400, 333, 14), pz('c', 900, 250, 7), pz('d', 610, 180, 11)];
  const cortes = (criterio: string[]) => {
    const p = optimizarMaterial(piezas, LAMINA, normalizarConfig({ criterio, iteraciones: 400, tiempoMaxMs: 400 }));
    const franjas = p.patrones.reduce((s, x) => s + x.repeticiones * (new Set(x.colocaciones.map((c) => c.franja)).size
      + new Set(x.colocaciones.map((c) => `${c.franja}-${c.columna}`)).size), 0);
    return { laminas: p.laminas, franjas };
  };
  const menosLaminas = cortes(['laminas']);
  const menosCortes = cortes(['cortes']);
  assert.ok(menosCortes.franjas < menosLaminas.franjas, `${menosCortes.franjas} contra ${menosLaminas.franjas}`);
  assert.ok(menosLaminas.laminas <= menosCortes.laminas);
});

test('sin mínimo de sobrante se usa el de planta, no cualquier tira', () => {
  assert.deepEqual(minimosSobrante({ sobranteMinLargoMm: 0, sobranteMinAnchoMm: 0 }), { mayor: 1000, menor: 500 });
  assert.deepEqual(minimosSobrante({ sobranteMinLargoMm: 300, sobranteMinAnchoMm: 800 }), { mayor: 800, menor: 300 });
});

test('la pila de un espesor sin configurar nunca pasa de una altura ya aprobada', () => {
  const cfg = normalizarConfig({ maquinaId: 'huahua-hp280' });
  assert.deepEqual(pilaEfectiva(cfg, 15), { laminas: 6, estimada: false });
  assert.deepEqual(pilaEfectiva(cfg, 6), { laminas: 6, estimada: true });
  assert.deepEqual(pilaEfectiva(cfg, 36), { laminas: 2, estimada: true });
  assert.deepEqual(pilaEfectiva(cfg, null), { laminas: null, estimada: false });
});

test('el presupuesto corta la búsqueda, pero siempre entrega un acomodo completo', () => {
  const piezas = Array.from({ length: 40 }, (_, i) => pz(`p${i}`, 300 + i * 17, 150 + i * 9, 20));
  const t0 = Date.now();
  const p = optimizarMaterial(piezas, LAMINA, normalizarConfig({}), 0);
  assert.ok(Date.now() - t0 < 2000);
  assert.equal(p.patrones.reduce((s, x) => s + x.repeticiones * x.colocaciones.length, 0), 800);
});

test('una pieza sin medida se informa, no desaparece', () => {
  const p = optimizarMaterial([pz('base', 500, 400, 2), pz('fondo', 500, 0, 3)], LAMINA, normalizarConfig({}));
  assert.deepEqual(p.noCaben, [{ etiqueta: 'fondo (sin medida)', largoMm: 500, anchoMm: 0, cantidad: 3 }]);
});
