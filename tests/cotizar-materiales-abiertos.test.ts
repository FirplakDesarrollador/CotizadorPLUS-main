import assert from 'node:assert/strict';
import test from 'node:test';
import Module, { createRequire } from 'node:module';
import { calcularMueble } from '../src/lib/engine';
import { calcularGrupoFisico } from '../src/lib/group-engine';
import { construirVisualizacion } from '../src/lib/visualizacion';

// Ejecuta el preparador real con catálogo en memoria, sin consultas ni escrituras.
const loader = Module as unknown as { _load: (id: string, ...args: unknown[]) => unknown };
const original = loader._load;
loader._load = function(id, ...args) {
  if (id === 'server-only') return {};
  return original.call(this, id, ...args);
};
const { prepararCotizacion } = createRequire(import.meta.url)('../src/lib/cotizar.ts') as typeof import('../src/lib/cotizar');
loader._load = original;

test('TW-MO respeta la luz inferior, recalcula la puerta y costea un solo fijo', async () => {
  const panel = (nombre: string, rol_tablero: string, formula_largo: string, formula_ancho: string, visualizacion: object) => ({
    nombre, rol_tablero, formula_cantidad: '1', formula_largo, formula_ancho, visualizacion,
  });
  const catalogo: import('../src/lib/cotizar').CatalogoPrecompilado = {
    params: {},
    tiposById: { twmo: { id: 'twmo', pref: 'TW-MO', pref_imperial: 'TW-MO', pref_metrico: 'TW-MO', permite_agrupacion: false, etiquetas_und: 0, margen_key: 'muebles', usa_carton: false, categoria: 'superior' } },
    piezasByTipoId: { twmo: [
      panel('base', 'caja_mo', 'L-2*TF', 'P+5.11811', { funcion: 'base', plano: 'XY', y: 'P-D', z: '0' }),
      panel('tapa', 'caja', 'L-2*TC', 'P', { funcion: 'tapa', plano: 'XY', z: 'A-H' }),
      panel('entrepano_fijo', 'caja', 'L-2*TC', 'P', { funcion: 'estante', plano: 'XY', z: 'MO+TF' }),
      { ...panel('refuerzo_trasero', 'refuerzo', 'L-2*TC', '80/25.4', { funcion: 'travesano_posterior', plano: 'XZ', z: 'I===0 ? A-TC-H : TF' }), formula_cantidad: '2' },
      panel('puerta', 'frente', 'L', 'A-MO-TF-RV', { funcion: 'frente', plano: 'XZ', z: 'A-3.2-H' }),
      panel('fondo', 'fondo', 'L-0.62992', 'A-MO-TF-0.62992', { funcion: 'respaldo', plano: 'XZ', z: 'MO+TF+(A-MO-TF-H)/2' }),
      panel('fondo_mo', 'fondo_mo', 'MO+TF-0.866142', 'L-0.866142', { funcion: 'respaldo', plano: 'XZ', intercambiar: true, z: '(MO+TF-H)/2' }),
    ] },
    reglasByTipoId: {}, reglasGlobales: [], herrajesPlantByTipoId: {}, cantosByCalibre: {}, herrajesByCode: {}, consumiblesBySelector: {},
    tablerosByCode: Object.fromEntries([['C15', 15], ['F18', 18], ['F6', 6], ['B6', 6]].map(([codigo, espesor]) => [codigo, { codigo: String(codigo), espesor_mm: Number(espesor), precio_m2: 1 }])),
  };
  const input = { tipoId: 'twmo', largo: 60, alto: 90, prof: 35, unidad: 'cm' as const, preset: { caja: 'C15', refuerzo: 'C15', frente: 'F18', fondo: 'B6' }, conHerrajes: false };
  await assert.rejects(prepararCotizacion(input, catalogo), /alto libre del microondas/);
  await assert.rejects(prepararCotizacion({ ...input, overrides: { MO: 880 / 25.4 } }, catalogo), /alto libre del microondas/);

  const alturasPuerta = [];
  for (const vano of [280, 330]) {
    const preparado = await prepararCotizacion({ ...input, overrides: { MO: vano / 25.4 } }, catalogo);
    const grupo = calcularGrupoFisico([preparado]);
    const escena = construirVisualizacion([preparado], grupo);
    const base = escena.paneles.find(p => p.nombre === 'base')!;
    const fijo = escena.paneles.find(p => p.nombre === 'entrepano_fijo')!;
    const puerta = escena.paneles.find(p => p.nombre === 'puerta')!;
    assert.equal(escena.paneles.filter(p => p.nombre === 'entrepano_fijo').length, 1);
    const [superior, inferior] = escena.paneles.filter(p => p.funcion === 'travesano_posterior').sort((a, b) => b.z - a.z);
    const tapa = escena.paneles.find(p => p.nombre === 'tapa')!;
    assert.equal(escena.paneles.filter(p => p.funcion === 'travesano_posterior').length, 2);
    assert.deepEqual([superior.nombre, inferior.nombre], ['refuerzo_trasero', 'refuerzo_trasero']);
    assert.ok(Math.abs(superior.z + superior.h - tapa.z) < 0.001);
    assert.ok(Math.abs(inferior.z - base.z - base.h) < 0.001);
    assert.equal(grupo.lineas[0].vars.n_puertas, 1);
    assert.ok(Math.abs(fijo.z - (base.z + base.h) - vano) < 0.001);
    assert.ok(Math.abs(base.d - 480) < 0.001);
    assert.ok(Math.abs(fijo.d - 350) < 0.001);
    assert.ok(puerta.z >= fijo.z - 0.001);
    assert.equal(fijo.material, 'C15');
    assert.equal(base.material, 'F18');
    assert.equal(escena.paneles.find(p => p.nombre === 'fondo_mo')?.material, 'F6');
    assert.equal(escena.paneles.find(p => p.nombre === 'fondo')?.material, 'B6');
    alturasPuerta.push(puerta.h);
  }
  assert.ok(Math.abs(alturasPuerta[0] - alturasPuerta[1] - 50) < 0.001);
});

test('el cálculo real usa el tablero y espesor de frente en caja y refuerzos de los abiertos', async () => {
  for (const pref of ['OBFD', 'OBFD-SM', 'OSBFD-SM', 'OW', 'OW-MO']) {
    const catalogo: import('../src/lib/cotizar').CatalogoPrecompilado = {
      params: {},
      tiposById: { abierto: { id: 'abierto', pref, pref_imperial: pref, pref_metrico: pref, permite_agrupacion: true, etiquetas_und: 0, margen_key: 'muebles', usa_carton: false, categoria: 'cocina' } },
      piezasByTipoId: { abierto: [
        { nombre: 'base', rol_tablero: 'caja', formula_cantidad: '1', formula_largo: 'L-2*TC', formula_ancho: 'P', cantos: {} },
        { nombre: 'refuerzo_trasero', rol_tablero: 'refuerzo', formula_cantidad: '1', formula_largo: 'L-2*TC', formula_ancho: '3', cantos: {} },
        { nombre: 'fondo', rol_tablero: 'fondo', formula_cantidad: '1', formula_largo: 'L-2*TB', formula_ancho: 'A', cantos: {} },
      ] },
      reglasByTipoId: {}, reglasGlobales: [], herrajesPlantByTipoId: {}, cantosByCalibre: {}, herrajesByCode: {}, consumiblesBySelector: {},
      tablerosByCode: {
        C15: { codigo: 'C15', precio_m2: 1, espesor_mm: 15 },
        F18: { codigo: 'F18', precio_m2: 100, espesor_mm: 18 },
        F6: { codigo: 'F6', precio_m2: 80, espesor_mm: 6 },
        B6: { codigo: 'B6', precio_m2: 1, espesor_mm: 6 },
      },
    };
    const input = { tipoId: 'abierto', largo: 60, alto: 80, prof: 30, unidad: 'cm' as const, preset: { caja: 'C15', refuerzo: 'C15', frente: 'F18', fondo: 'B6' }, conHerrajes: false };
    const preparado = await prepararCotizacion(input, catalogo);
    assert.equal(preparado.calc.cantoFrentesEnTodasLasPiezas, true, pref);
    assert.deepEqual(preparado.calc.preset, { caja: 'F18', refuerzo: 'F18', frente: 'F18', fondo: 'F6' });
    const resultado = calcularMueble(preparado.calc);
    for (const rol of ['caja', 'refuerzo']) {
      assert.equal(resultado.maderaPorRol.find(r => r.rol === rol)?.codigo, 'F18');
    }
    assert.ok(Math.abs(resultado.piezas.find(p => p.pieza === 'base')!.largoIn * 25.4 - 564) < 0.01, 'TC usa 18 mm, no los 15 mm anteriores');
    assert.equal(resultado.maderaPorRol.find(r => r.rol === 'fondo')?.codigo, 'F6');
    assert.equal(input.preset.caja, 'C15');
    const filaFondo = resultado.maderaPorRol.find(r => r.rol === 'fondo')!;
    assert.ok(filaFondo, 'el fondo se incluye en consumo y costo');
    assert.ok(Math.abs(resultado.piezas.find(p => p.pieza === 'fondo')!.largoIn * 25.4 - 588) < 0.01, 'TB toma los 6 mm reales del fondo de color');
    assert.ok(Math.abs(filaFondo.costo - filaFondo.m2 * 80) < 0.01, 'el costo usa el precio por m2 de F6, no el blanco B6');

    delete catalogo.tablerosByCode.F6;
    await assert.rejects(prepararCotizacion(input, catalogo), /Fondo del color del frente no disponible/);

  }
});
