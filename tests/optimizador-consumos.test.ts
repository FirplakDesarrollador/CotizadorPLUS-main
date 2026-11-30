import assert from 'node:assert/strict';
import test from 'node:test';
import { m2Estimados, resumirConsumosProyecto, tablerosEstimados } from '../src/app/optimizador/consumos';
import type { ModuloHDR } from '../src/app/hdr/actions';

test('suma materiales de toda la cotización con repeticiones y agrupa herrajes por referencia', () => {
  const modulo: ModuloHDR = {
    lineaId: 'm', codigoModulo: 'B30', cocinaNombre: 'Cocina', grupoId: null,
    cantidad: 2, repeticionesArea: 3, ok: true,
    result: {
      maderaPorRol: [
        { rol: 'caja', codigo: 'T', cm2: 10000, m2: 1.15, costo: 0 },
        { rol: 'refuerzo', codigo: 'T', cm2: 5000, m2: 0.575, costo: 0 },
      ],
      cantoPorCalibre: [{ calibre: '19x0,45', metros: 2, longCm: 200, precio: 0, costo: 0 }],
      cantidadesConsumibles: { tarugos: 8, soportes: 4, etiquetas: 0, carton: 0 },
      herrajes: [
        { rol: 'manija', codigo: 'MAN', cant: 2, precio: 0, costo: 0 },
        { rol: 'manija', codigo: null, cant: 1, precio: 0, costo: 0 },
      ],
    } as unknown as Extract<ModuloHDR, { ok: true }>['result'],
  };
  const resumen = resumirConsumosProyecto([modulo, { ...modulo, lineaId: 'error', ok: false, error: 'Sin despiece' }], [
    { tipo: 'tablero', codigo: 'T', cantidad: 3 },
    { tipo: 'canto', codigo: '19X0.45', cantidad: 5 },
    { tipo: 'herraje', codigo: 'MAN', cantidad: 4 },
    { tipo: 'herraje', codigo: 'BIS', cantidad: 1 },
  ]);
  assert.deepEqual(resumen, {
    tableros: [{ codigo: 'T', m2Neto: 9, m2Suelto: 3 }],
    cantos: [{ codigo: '19x0,45', cantidad: 17 }],
    herrajes: [{ codigo: 'BIS', cantidad: 1 }, { codigo: 'MAN', cantidad: 16 }],
    consumibles: [
      { codigo: 'soportes', nombre: 'Soportes', cantidad: 24 },
      { codigo: 'tarugos', nombre: 'Tarugos', cantidad: 48 },
    ],
  });
  assert.equal(m2Estimados(resumen.tableros[0], 0), 12);
  assert.equal(m2Estimados(resumen.tableros[0], 50), 16.5);
});

test('estima tableros completos según el formato de cada referencia', () => {
  assert.equal(tablerosEstimados(12, '183X244'), 3);
  assert.equal(tablerosEstimados(16.5, '183X244'), 4);
  assert.equal(tablerosEstimados(4.4652, '183 x 244'), 1);
  assert.equal(tablerosEstimados(4.4653, '183 x 244'), 2);
  assert.equal(tablerosEstimados(2.41, '100,5 x 240'), 1);
  assert.equal(tablerosEstimados(0, '183X244'), 0);
  assert.equal(tablerosEstimados(12, null), null);
  assert.equal(tablerosEstimados(12, 'sin formato'), null);
});
