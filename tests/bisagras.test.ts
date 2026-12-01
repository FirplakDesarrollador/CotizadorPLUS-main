import assert from 'node:assert/strict';
import test from 'node:test';
import { cantidadBisagras } from '../src/lib/bisagras';
import { calcularMueble } from '../src/lib/engine';

test('las bandas corresponden al alto de fabricación en mm, cm o pulgadas', () => {
  for (const [mm, esperado] of [[1200, 2], [1201, 3], [1800, 3], [1801, 5], [2400, 5], [2401, 4]]) {
    for (const anchoIn of [mm / 25.4, (mm / 10) / 2.54]) {
      assert.equal(cantidadBisagras([{ pieza: 'puerta', cant: 1, anchoIn }], 'BISAGRA', 4), esperado, String(mm));
    }
  }
});

test('suma alturas por hoja, mantiene el SKU por par y excluye frentes de gaveta', () => {
  const piezas = [
    { pieza: 'puerta_inferior', cant: 2, anchoIn: 2000 / 25.4 },
    { pieza: 'puerta_superior', cant: 1, anchoIn: 1300 / 25.4 },
    { pieza: 'frente_gaveta', cant: 4, anchoIn: 200 / 25.4 },
  ];
  assert.equal(cantidadBisagras(piezas, 'BISAGRAPAR', 4), 6.5);
  assert.equal(cantidadBisagras(piezas, 'BISAGRAPAR', 0), 0);
  assert.equal(cantidadBisagras([{ pieza: 'panel', cant: 1, anchoIn: 90 }], 'BISAGRAPAR', 1), 1);
});

test('el motor pesa el costo de bisagras por par y conserva exclusiones', () => {
  const calc: Parameters<typeof calcularMueble>[0] = {
    dims: { L: 20, A: 1800 / 25.4, P: 16 },
    piezas: [{ nombre: 'frente', rol_tablero: 'frente', formula_cantidad: '1', formula_largo: 'L', formula_ancho: 'A', cantos: {} }],
    reglas: [], preset: { frente: 'C18' }, tablerosByCode: { C18: { codigo: 'C18', precio_m2: 100, espesor_mm: 18 } },
    herrajesPlantilla: [{ rol: 'bisagra', selector_key: 'bisagra', herraje_codigo: 'BISAGRAPAR', formula_cantidad: '1' }],
    herrajesByCode: { BISAGRAPAR: { codigo: 'BISAGRAPAR', precio: 10_000 } },
    cantosByCalibre: {}, consumiblesBySelector: {}, etiquetasUnd: 0, margen: 0, margenHerraje: 0, trm: 4000, desperdicio: 0,
  };
  const resultado = calcularMueble(calc);
  assert.equal(resultado.herrajes[0].cant, 1.5);
  assert.equal(resultado.costoHerrajes, 15_000);
  assert.equal(calcularMueble({ ...calc, modoFrentes: 'sin_frentes' }).costoHerrajes, 0);
  assert.equal(calcularMueble({ ...calc, herrajesExcluidos: ['bisagra'] }).costoHerrajes, 0);
});

test('la cotización aplica herrajes por tipología y soportes por entrepaño físico', () => {
  const pieza = (nombre: string, rol_tablero: string, formula_cantidad: string, formula_ancho = 'A') =>
    ({ nombre, rol_tablero, formula_cantidad, formula_largo: 'L', formula_ancho });
  const calc: Parameters<typeof calcularMueble>[0] = {
    dims: { L: 20, A: 1800 / 25.4, P: 18 },
    piezas: [pieza('puerta', 'frente', '2'), pieza('entrepano', 'caja', '2', 'P'), pieza('entrepano_fijo', 'caja', '1', 'P')],
    reglas: [], preset: { frente: 'C18', caja: 'C18' }, tablerosByCode: { C18: { codigo: 'C18', precio_m2: 100, espesor_mm: 18 } },
    herrajesPlantilla: [], herrajesByCode: {}, cantosByCalibre: {}, consumiblesBySelector: { soporte: 45.7 },
    etiquetasUnd: 0, margen: 0, margenHerraje: 0, trm: 4000, desperdicio: 0,
  };
  const resultado = (pref: string, categoria: string, descripcion_es?: string) =>
    calcularMueble({ ...calc, tipologia: { pref, categoria, descripcion_es } });
  const roles = (r: ReturnType<typeof calcularMueble>) => Object.fromEntries(r.herrajes.map(h => [h.rol, [h.codigo, h.cant]]));
  assert.deepEqual(roles(resultado('B', 'inferior')), {
    pata: ['PATA10AJUST', 4], tornillo: ['TORNILLO858', 16], bisagra: ['BISAGRAPAR', 2], manija: ['MANIJA415', 2],
  });
  assert.deepEqual(roles(resultado('B-SMG-SF', 'inferior')), {
    pata: ['PATA10AJUST', 4], tornillo: ['TORNILLO858', 16], bisagra: ['BISAGRAPAR', 2],
  });
  assert.deepEqual(roles(resultado('TW', 'superior')), { bisagra: ['BISAGRAPAR', 2] });
  assert.deepEqual(roles(resultado('PC-MO', 'inferior')).bisagra, ['BISAGRAPAR', 3]);
  const abierto = resultado('B', 'inferior', 'Mueble sin puerta');
  assert.deepEqual(Object.keys(roles(abierto)), ['pata', 'tornillo']);
  assert.equal(abierto.cantidadesConsumibles.soportes, 12);
  assert.ok(Math.abs(abierto.consumibles.soportes - 548.4) < 0.001);

  const piezas = [pieza('base_gaveta', 'caja', '2'), pieza('trasero_gaveta', 'caja', '2', '183/25.4')];
  const db = (pref: string) => calcularMueble({ ...calc, piezas, tipologia: { pref, categoria: 'inferior' },
    rielCodigo: 'RIELTANDEM', herrajesExcluidos: ['riel'] });
  assert.deepEqual(roles(db('DB')).riel, ['RIELTANDEM', 2]);
  assert.deepEqual(roles(db('DB')).barra, ['BARRAEST', 2]);
  assert.deepEqual(roles(db('DB-2-SMG-FE-SF')).riel, ['RIELFE500', 2]);
  assert.equal(roles(db('DB-2-SMG-FE-SF')).barra, undefined);
});
