import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CONFIG_OPTIMIZADOR_DEFAULT, cambiarMaquina, normalizarConfig, refilosFases, refilosLamina,
} from '../src/lib/corte/config';
import { optimizarMaterial, validarPatron, type PiezaCorte, type PlanMaterialCorte } from '../src/lib/corte/guillotina';
import { medidaParaCorte } from '../src/lib/corte/medida-corte';
import { cortesDeLamina } from '../src/lib/corte/secuencia';

// Parámetros editables por máquina al estilo de un optimizador de seccionadora:
// fases de corte, dirección del primer corte, refilado por lado y refilado de las
// fases internas (tiras y columnas).

const LAMINA = { codigo: '183X244', largoMm: 2440, anchoMm: 1830, activo: true };
const pz = (etiqueta: string, largoMm: number, anchoMm: number, cantidad: number, girable = true): PiezaCorte =>
  ({ id: etiqueta, etiqueta, largoMm, anchoMm, cantidad, girable });
// Acepta entrada cruda (strings, valores fuera de rango): es lo que valida normalizarConfig.
const conf = (extra: Record<string, unknown>) =>
  normalizarConfig({ ...CONFIG_OPTIMIZADOR_DEFAULT, ...extra });
const colocaciones = (plan: PlanMaterialCorte) => plan.patrones.flatMap((p) => p.colocaciones);
const PIEZAS = [pz('lateral', 720, 560, 10), pz('base', 864, 560, 6), pz('repisa', 830, 520, 8), pz('frente', 396, 446, 12)];

test('por defecto: 3 fases, primer corte libre, sin excepciones de refilado ni refilos internos', () => {
  const c = normalizarConfig(undefined);
  assert.equal(c.nivelesCorte, 3);
  assert.equal(c.primerCorte, 'libre');
  assert.deepEqual(c.refiladoLados, { superior: null, inferior: null, izquierdo: null, derecho: null });
  assert.equal(c.refiladoFase2Mm, 0);
  assert.equal(c.refiladoFase3Mm, 0);
  assert.deepEqual(refilosLamina(c), { superior: 5, inferior: 5, izquierdo: 5, derecho: 5 });
});

test('la normalización valida fases, primer corte y refilados', () => {
  const c = conf({
    nivelesCorte: 1, primerCorte: 'diagonal',
    refiladoLados: { superior: '8', inferior: '', izquierdo: 20, derecho: 'x' },
    refiladoFase2Mm: -3, refiladoFase3Mm: '6,5',
  });
  assert.equal(c.nivelesCorte, 2, 'una sola fase no es guillotina');
  assert.equal(c.primerCorte, 'libre');
  assert.deepEqual(c.refiladoLados, { superior: 8, inferior: null, izquierdo: 9, derecho: null }, 'el lado no pasa del refilado máximo');
  assert.equal(c.refiladoFase2Mm, 0);
  assert.equal(c.refiladoFase3Mm, 6.5);
  assert.deepEqual(refilosLamina(c), { superior: 8, inferior: 5, izquierdo: 9, derecho: 5 });
  // Configuraciones guardadas antes de los refilados por lado: los cuatro lados son el general.
  assert.deepEqual(refilosLamina({ refiladoMm: 7 }), { superior: 7, inferior: 7, izquierdo: 7, derecho: 7 });
});

test('el refilado de 3.ª fase solo cuenta con 3 o más fases', () => {
  assert.deepEqual(refilosFases(conf({ nivelesCorte: 3, refiladoFase2Mm: 4, refiladoFase3Mm: 6 })), { fase2: 4, fase3: 6 });
  assert.deepEqual(refilosFases(conf({ nivelesCorte: 2, refiladoFase2Mm: 4, refiladoFase3Mm: 6 })), { fase2: 4, fase3: 0 });
});

test('cada máquina conserva sus propias fases y refilados', () => {
  const holz = conf({ primerCorte: 'ancho', refiladoFase2Mm: 3, refiladoLados: { superior: 0, inferior: null, izquierdo: null, derecho: null } });
  const scm = cambiarMaquina(holz, 'scm-sigma-prima-67p');
  assert.equal(scm.primerCorte, 'libre');
  assert.equal(scm.refiladoFase2Mm, 0);
  assert.equal(scm.refiladoLados.superior, null);
  const scm4 = normalizarConfig({ ...scm, nivelesCorte: 4, refiladoFase3Mm: 5 });
  const vuelta = cambiarMaquina(scm4, 'holzher-6120p');
  assert.equal(vuelta.primerCorte, 'ancho');
  assert.equal(vuelta.refiladoFase2Mm, 3);
  assert.equal(vuelta.refiladoLados.superior, 0);
  assert.equal(vuelta.perfiles['scm-sigma-prima-67p'].nivelesCorte, 4);
  assert.equal(vuelta.perfiles['scm-sigma-prima-67p'].refiladoFase3Mm, 5);
});

test('una pieza del tamaño de la lámina pierde el refilado real de cada eje', () => {
  const R = { superior: 0, inferior: 10, izquierdo: 12, derecho: 3 };
  assert.deepEqual(medidaParaCorte({ largoMm: 2440, anchoMm: 1830 }, LAMINA, R, false),
    { largoMm: 2425, anchoMm: 1820, medidaConRefilado: { largoMm: 2440, anchoMm: 1830 } });
  // Girada, su ancho corre sobre el largo de la lámina y pierde izquierdo + derecho.
  assert.deepEqual(medidaParaCorte({ largoMm: 600, anchoMm: 2440 }, LAMINA, R, true),
    { largoMm: 600, anchoMm: 2425, medidaConRefilado: { largoMm: 600, anchoMm: 2440 } });
});

test('el acomodo respeta un refilado distinto en cada lado', () => {
  const c = conf({ refiladoLados: { superior: 0, inferior: 9, izquierdo: 8, derecho: 2 } });
  const plan = optimizarMaterial(PIEZAS, LAMINA, c);
  assert.ok(plan.laminas > 0);
  for (const p of plan.patrones) assert.deepEqual(validarPatron(p, LAMINA, c), []);
  const cs = colocaciones(plan);
  assert.ok(cs.every((p) => p.x >= 8 - 0.01 && p.y >= -0.01 && p.x + p.largoMm <= 2438 + 0.01 && p.y + p.anchoMm <= 1821 + 0.01));
  assert.ok(cs.some((p) => Math.abs(p.y) < 0.01), 'sin refilado superior, las piezas arrancan en el borde');
});

test('el primer corte fija la dirección de las tiras', () => {
  const largo = optimizarMaterial(PIEZAS, LAMINA, conf({ primerCorte: 'largo' }));
  const ancho = optimizarMaterial(PIEZAS, LAMINA, conf({ primerCorte: 'ancho' }));
  assert.ok(largo.patrones.every((p) => !p.transpuesta));
  assert.ok(ancho.patrones.every((p) => p.transpuesta === true));
});

test('los refilos de 2.ª y 3.ª fase se descuentan al inicio de cada tira y columna', () => {
  const c = conf({ primerCorte: 'largo', refiladoFase2Mm: 20, refiladoFase3Mm: 15 });
  const plan = optimizarMaterial(PIEZAS, LAMINA, c);
  for (const p of plan.patrones) {
    assert.deepEqual(validarPatron(p, LAMINA, c), []);
    const porFranja = new Map<number, typeof p.colocaciones>();
    for (const col of p.colocaciones) porFranja.set(col.franja!, [...(porFranja.get(col.franja!) ?? []), col]);
    for (const piezas of porFranja.values()) {
      assert.ok(Math.min(...piezas.map((x) => x.x)) >= 5 + 20 - 0.01, 'la tira empieza tras su refilado de 2.ª fase');
    }
    const primeraFranja = porFranja.get(0)!;
    assert.ok(Math.min(...primeraFranja.map((x) => x.y)) >= 5 + 15 - 0.01, 'la columna empieza tras su refilado de 3.ª fase');
  }
  // Con 2 fases no hay recorte de columnas: el refilado de 3.ª fase no aplica.
  const dos = optimizarMaterial(PIEZAS, LAMINA, conf({ primerCorte: 'largo', nivelesCorte: 2, refiladoFase3Mm: 15 }));
  assert.ok(colocaciones(dos).some((x) => Math.abs(x.y - 5) < 0.01));
});

test('los refilos internos suman cortes y los lados se cuentan si no se refila solo la zona usada', () => {
  const base = conf({ primerCorte: 'largo' });
  const patron = optimizarMaterial(PIEZAS, LAMINA, base).patrones[0];
  const sin = cortesDeLamina(patron, LAMINA, base);
  const con = cortesDeLamina(patron, LAMINA, conf({ primerCorte: 'largo', refiladoFase2Mm: 5, refiladoFase3Mm: 5 }));
  assert.equal(con.nivel2 - sin.nivel2, sin.nivel1, 'un corte de 2.ª fase por tira');
  assert.ok(con.nivel3 > sin.nivel3);
  assert.equal(sin.refilado, 2);
  assert.equal(cortesDeLamina(patron, LAMINA, conf({ refilarSoloZonaUsada: false })).refilado, 4);
  assert.equal(cortesDeLamina(patron, LAMINA, conf({ refilarSoloZonaUsada: false, refiladoLados: { superior: 0, inferior: null, izquierdo: null, derecho: null } })).refilado, 3);
});
