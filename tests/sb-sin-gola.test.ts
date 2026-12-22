import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { calcularMueble, type CalcInput, type Pieza, type Regla } from '../src/lib/engine';
import { calcularGrupoFisico, type PreparedGroupMember } from '../src/lib/group-engine';
import { construirVisualizacion } from '../src/lib/visualizacion';
import { normalizarPlantillasFabricacion } from '../src/lib/reglas-fabricacion';
import { orientarPieza } from '../src/lib/muebles';

// SB es la copia de SB-SM sin gola_madera ni refuerzo_horizontal. La puerta
// conserva la orientacion normalizada (largo = ancho real, ancho = alto) y su
// alto es A - 4.8189 (122,4 mm del frente falso) - RV (3,2 mm de reveal).
const piezas: Pieza[] = [
  { nombre: 'base', rol_tablero: 'caja', formula_cantidad: '1', formula_largo: 'L-2*TC', formula_ancho: 'P-0.70866-TB', cantos: { largos: 2, anchos: 0 }, tarugos: 8 },
  { nombre: 'lateral', rol_tablero: 'caja', formula_cantidad: '2', formula_largo: 'A', formula_ancho: 'P', cantos: { largos: 2, anchos: 2 } },
  {
    nombre: 'refuerzo_delantero', rol_tablero: 'caja', formula_cantidad: '1',
    formula_largo: 'L-2*TC', formula_ancho: '6', cantos: { largos: 2, anchos: 0 }, tarugos: 4,
    visualizacion: {
      version: 1, funcion: 'travesano_frontal', plano: 'XZ', y: '0', z: 'A-6*25.4',
      confirmado: true, nota: 'Refuerzo delantero vertical en contacto con la cara posterior de los frentes.',
    },
  },
  { nombre: 'refuerzo_trasero', rol_tablero: 'refuerzo', formula_cantidad: '2', formula_largo: 'L-2*TC', formula_ancho: '3.14961', cantos: { largos: 2, anchos: 0 }, tarugos: 4 },
  {
    nombre: 'frente', rol_tablero: 'frente', formula_cantidad: 'n_puertas',
    formula_largo: '(L-n_puertas*RV)/n_puertas', formula_ancho: 'A-4.8189-RV',
    cantos: { largos: 2, anchos: 2 },
    visualizacion: {
      version: 1, funcion: 'frente', plano: 'XZ', intercambiar: false, confirmado: true,
      nota: 'Puerta inferior a 3,2 mm bajo el frente falso, sin gola de madera.',
    },
  },
  {
    nombre: 'frente_falso', rol_tablero: 'frente', formula_cantidad: '1',
    formula_largo: 'L-RV', formula_ancho: '4.8189', cantos: { largos: 2, anchos: 2 },
    visualizacion: {
      version: 1, funcion: 'frente_falso', plano: 'XZ', intercambiar: false, confirmado: true,
      nota: 'Frente falso superior.',
    },
  },
  {
    nombre: 'fondo', rol_tablero: 'fondo', formula_cantidad: '1',
    formula_largo: 'A-0.07874', formula_ancho: 'L-0.62992', cantos: {},
    visualizacion: {
      version: 1, funcion: 'respaldo', plano: 'XZ', intercambiar: true, y: 'P-TC-TB', confirmado: true,
    },
  },
];

const reglas: Regla[] = [
  { tipo_mueble_id: null, variable: 'n_puertas', condicion: 'L < 24', valor: '1', prioridad: 10 },
  { tipo_mueble_id: null, variable: 'n_puertas', condicion: 'L >= 24', valor: '2', prioridad: 20 },
  { tipo_mueble_id: null, variable: 'n_puertas', condicion: 'true', valor: '1', prioridad: 99 },
  { tipo_mueble_id: null, variable: 'n_entrepanos', condicion: 'true', valor: '0', prioridad: 10 },
  { tipo_mueble_id: null, variable: 'n_cajones', condicion: 'true', valor: '0', prioridad: 10 },
  { tipo_mueble_id: null, variable: 'n_patas', condicion: 'true', valor: '4', prioridad: 10 },
  { tipo_mueble_id: null, variable: 'gola', condicion: 'true', valor: '0', prioridad: 10 },
];

function input(): CalcInput {
  return {
    dims: { L: 30, A: 30, P: 24 }, piezas, reglas,
    preset: { caja: 'CAJA', refuerzo: 'REFUERZO', frente: 'FRENTE', fondo: 'FONDO' },
    tablerosByCode: {
      CAJA: { codigo: 'CAJA', precio_m2: 1, espesor_mm: 15 },
      REFUERZO: { codigo: 'REFUERZO', precio_m2: 1, espesor_mm: 15 },
      FRENTE: { codigo: 'FRENTE', precio_m2: 1, espesor_mm: 18 },
      FONDO: { codigo: 'FONDO', precio_m2: 1, espesor_mm: 6 },
    },
    // SB-SM no usa manijas; SB conserva los mismos herrajes heredados.
    herrajesPlantilla: [
      { rol: 'pata', herraje_codigo: 'PATA10AJUST', selector_key: 'pata', formula_cantidad: 'n_patas' },
      { rol: 'tornillo', herraje_codigo: 'TORNILLO858', selector_key: 'tornillo', formula_cantidad: 'n_patas*4' },
      { rol: 'bisagra', herraje_codigo: 'BISAGRAPAR', selector_key: 'bisagra', formula_cantidad: 'n_puertas' },
    ],
    herrajesByCode: {
      PATA10AJUST: { codigo: 'PATA10AJUST', precio: 1 },
      TORNILLO858: { codigo: 'TORNILLO858', precio: 1 },
      BISAGRAPAR: { codigo: 'BISAGRAPAR', precio: 1 },
    },
    cantosByCalibre: {}, consumiblesBySelector: {}, etiquetasUnd: 0,
    margen: 0, margenHerraje: 0, trm: 1, desperdicio: 0,
  };
}

const mm = (inches: number) => inches * 25.4;
const pieza = (r: ReturnType<typeof calcularMueble>, nombre: string) => r.piezas.find((p) => p.pieza === nombre)!;
const approx = (actual: number, esperado: number, etiqueta: string) =>
  assert.ok(Math.abs(actual - esperado) < 0.1, `${etiqueta}: ${actual.toFixed(2)} mm ≈ ${esperado} mm`);

test('SB conserva el despiece de SB-SM sin gola_madera ni refuerzo_horizontal', () => {
  const r = calcularMueble(input());
  assert.equal(r.vars.n_entrepanos, 0);
  assert.equal(r.vars.n_cajones, 0);
  assert.equal(r.vars.gola, 0);
  assert.equal(r.vars.n_puertas, 2);
  assert.equal(pieza(r, 'gola_madera'), undefined, 'SB no lleva gola_madera');
  assert.equal(pieza(r, 'refuerzo_horizontal'), undefined, 'SB no lleva refuerzo_horizontal');
  assert.equal(r.piezas.length, 7, 'SB debe tener siete piezas');

  approx(mm(pieza(r, 'base').largoIn), 732, 'largo de base');
  approx(mm(pieza(r, 'base').anchoIn), 585.6, 'profundidad de base');
  assert.equal(pieza(r, 'lateral').cant, 2);
  approx(mm(pieza(r, 'lateral').largoIn), 762, 'alto de lateral');
  approx(mm(pieza(r, 'lateral').anchoIn), 609.6, 'profundidad de lateral');
  approx(mm(pieza(r, 'refuerzo_delantero').largoIn), 732, 'largo del refuerzo delantero');
  approx(mm(pieza(r, 'refuerzo_delantero').anchoIn), 152.4, 'alto del refuerzo delantero');
  assert.equal(pieza(r, 'refuerzo_trasero').cant, 2);
  approx(mm(pieza(r, 'refuerzo_trasero').largoIn), 732, 'largo del refuerzo trasero');
  approx(mm(pieza(r, 'refuerzo_trasero').anchoIn), 80, 'alto del refuerzo trasero');
  approx(mm(pieza(r, 'fondo').largoIn), 760, 'alto del fondo');
  approx(mm(pieza(r, 'fondo').anchoIn), 746, 'largo del fondo');

  assert.equal(r.herrajes.some((h) => h.rol === 'manija'), false, 'SB no debe agregar manijas');
});

test('SB corta las puertas 3,2 mm por debajo del frente falso y las presenta con el alto primero', () => {
  const r = calcularMueble(input());
  const puerta = pieza(r, 'frente');
  const falso = pieza(r, 'frente_falso');

  assert.equal(puerta.cant, 2);
  approx(mm(puerta.largoIn), 377.8, 'ancho de cada puerta');
  approx(mm(puerta.anchoIn), 636.4, 'alto de puerta = A - 122,4 - 3,2 mm');
  assert.equal(falso.cant, 1);
  approx(mm(falso.largoIn), 758.8, 'ancho del frente falso');
  approx(mm(falso.anchoIn), 122.4, 'alto del frente falso');

  const presentada = orientarPieza({ pieza: puerta.pieza, rol: puerta.rol, largoIn: puerta.largoIn, anchoIn: puerta.anchoIn });
  approx(mm(presentada.largoIn), 636.4, 'despiece: alto de puerta primero');
  approx(mm(presentada.anchoIn), 377.8, 'despiece: ancho de puerta después');
});

test('SB monta la puerta a 3,2 mm del frente falso y sin gola ni refuerzo horizontal', () => {
  const member: PreparedGroupMember = { pref: 'SB', permiteAgrupacion: false, calc: input() };
  const scene = construirVisualizacion([member], calcularGrupoFisico([member]));

  assert.equal(
    scene.paneles.some((p) => p.nombre === 'gola_madera' || p.nombre === 'refuerzo_horizontal' || p.funcion === 'gola'),
    false,
    'no deben dibujarse gola_madera ni refuerzo_horizontal',
  );

  const puertas = scene.paneles.filter((p) => p.funcion === 'frente');
  assert.equal(puertas.length, 2);
  const falso = scene.paneles.find((p) => p.funcion === 'frente_falso')!;
  const refuerzo = scene.paneles.find((p) => p.nombre === 'refuerzo_delantero')!;
  assert.ok(falso && refuerzo);

  approx(falso.h, 122.4, 'alto visual del frente falso');
  approx(falso.z, 762 - 122.4, 'el frente falso remata en el borde superior');
  approx(refuerzo.h, 152.4, 'alto visual del refuerzo delantero');
  approx(refuerzo.z, 762 - 152.4, 'el refuerzo delantero remata en el borde superior');
  approx(refuerzo.y, 0, 'el refuerzo arranca en el plano frontal de la carcasa');

  for (const puerta of puertas) {
    approx(puerta.h, 636.4, 'alto visual de la puerta');
    approx(puerta.z, 0, 'la puerta arranca en la base');
    approx(falso.z - (puerta.z + puerta.h), 3.2, 'reveal de 3,2 mm entre la puerta y el frente falso');
    assert.equal(refuerzo.y, puerta.y + puerta.d, 'el refuerzo queda pegado a la cara posterior de la puerta');
  }
});

test('SB normaliza al vuelo la puerta si llega con los ejes heredados sin invertir', () => {
  const heredadas = piezas.map((p) => (p.nombre === 'frente'
    ? {
        ...p,
        formula_largo: 'A-4.8189-RV',
        formula_ancho: '(L-n_puertas*RV)/n_puertas',
        visualizacion: { ...p.visualizacion, intercambiar: true },
      }
    : p));
  const normalizadas = normalizarPlantillasFabricacion(heredadas, 'SB');
  const frente = normalizadas.find((p) => p.nombre === 'frente')!;
  assert.equal(frente.formula_largo, '(L-n_puertas*RV)/n_puertas');
  assert.equal(frente.formula_ancho, 'A-4.8189-RV');
  assert.equal(frente.visualizacion?.intercambiar, false);
});

test('La migración 0286 define SB como copia de SB-SM con las dos piezas retiradas', () => {
  const sql = readFileSync(new URL('../db/migrations/0286_sb_sin_gola.sql', import.meta.url), 'utf8');
  assert.match(sql, /where pref = 'SB-SM'/);
  assert.match(sql, /and nombre in \('gola_madera', 'refuerzo_horizontal'\)/);
  assert.match(sql, /formula_ancho = 'A-4\.8189-RV'/);
  assert.match(sql, /formula_largo = '\(L-n_puertas\*RV\)\/n_puertas'/);
  assert.match(sql, /formula_largo = 'L-RV',\s*formula_ancho = '4\.8189'[\s\S]*?and nombre = 'frente_falso'/);
});
