import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { calcularMueble, type CalcInput, type HerrajePlantilla } from '../src/lib/engine';

const reglas = [
  { tipo_mueble_id: null, variable: 'n_puertas', condicion: 'true', valor: '1', prioridad: 10 },
  { tipo_mueble_id: null, variable: 'n_entrepanos', condicion: 'true', valor: '0', prioridad: 10 },
  { tipo_mueble_id: null, variable: 'n_cajones', condicion: 'true', valor: '0', prioridad: 10 },
  { tipo_mueble_id: null, variable: 'n_patas', condicion: 'true', valor: '4', prioridad: 10 },
  { tipo_mueble_id: null, variable: 'gola', condicion: 'true', valor: '0', prioridad: 10 },
];

const bisagra: HerrajePlantilla = { rol: 'bisagra', herraje_codigo: 'BISAGRAPAR', selector_key: 'bisagra', formula_cantidad: 'n_puertas' };
const manija: HerrajePlantilla = { rol: 'manija', herraje_codigo: 'MANIJA415', selector_key: 'manija', formula_cantidad: 'n_puertas + n_cajones' };

function input(pref: string, plantilla: HerrajePlantilla[]): CalcInput {
  return {
    tipologia: { pref, categoria: 'vanity', nombre_es: 'Mbl Inf LVM puertas' },
    dims: { L: 24, A: 28.75, P: 24 },
    piezas: [
      { nombre: 'base', rol_tablero: 'caja', formula_cantidad: '1', formula_largo: 'L', formula_ancho: 'P' },
      { nombre: 'frente', rol_tablero: 'frente', formula_cantidad: 'n_puertas', formula_largo: 'L', formula_ancho: 'A' },
    ],
    reglas,
    preset: { caja: 'CAJA', frente: 'FRENTE' },
    tablerosByCode: {
      CAJA: { codigo: 'CAJA', precio_m2: 1, espesor_mm: 15 },
      FRENTE: { codigo: 'FRENTE', precio_m2: 1, espesor_mm: 18 },
    },
    herrajesPlantilla: plantilla,
    herrajesByCode: {
      PATA10AJUST: { codigo: 'PATA10AJUST', precio: 1987 },
      TORNILLO858: { codigo: 'TORNILLO858', precio: 24.58 },
      BISAGRAPAR: { codigo: 'BISAGRAPAR', precio: 5800 },
      MANIJA415: { codigo: 'MANIJA415', precio: 7450 },
    },
    cantosByCalibre: {}, consumiblesBySelector: {}, etiquetasUnd: 0,
    margen: 0, margenHerraje: 0.35, trm: 3200, desperdicio: 0,
  };
}

test('SVFDH/SVFDH-SF sin patas ni tornillos conservan bisagra y manija', () => {
  for (const pref of ['SVFDH', 'SVFDH-SF']) {
    const r = calcularMueble(input(pref, [bisagra, manija]));
    const codigos = r.herrajes.map(h => h.codigo);
    assert.deepEqual(codigos, ['BISAGRAPAR', 'MANIJA415'], pref);
  }
});

test('SVFDH-SMG/SVFDH-SMG-SF sin patas, tornillos ni manija conservan solo bisagra', () => {
  for (const pref of ['SVFDH-SMG', 'SVFDH-SMG-SF']) {
    const r = calcularMueble(input(pref, [bisagra]));
    assert.deepEqual(r.herrajes.map(h => h.codigo), ['BISAGRAPAR'], pref);
  }
});

test('La migración 0289 retira patas y tornillos de SVFDH* y manijas también de SMG', () => {
  const sql = readFileSync(new URL('../db/migrations/0289_svfdh_sin_patas_tornillos_manijas.sql', import.meta.url), 'utf8');
  assert.match(sql, /t\.pref in \('SVFDH', 'SVFDH-SF', 'SVFDH-SMG', 'SVFDH-SMG-SF'\)/);
  assert.match(sql, /h\.rol in \('pata', 'tornillo'\)/);
  assert.match(sql, /h\.rol = 'manija'[\s\S]*?t\.pref in \('SVFDH-SMG', 'SVFDH-SMG-SF'\)|t\.pref in \('SVFDH-SMG', 'SVFDH-SMG-SF'\)[\s\S]*?h\.rol = 'manija'/);
  assert.match(sql, /h\.herraje_codigo in \('PATA10AJUST', 'TORNILLO858'\)/);
  assert.match(sql, /array\['bisagra', 'manija'\]/);
});
