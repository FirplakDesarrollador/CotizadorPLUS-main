import assert from 'node:assert/strict';
import test from 'node:test';
import { codigoComercial } from '../src/lib/module-groups';
import { nombrePanel, etiquetaTipoModulo, descripcionConNotas, descripcionMueble, normalizarNombresLineas } from '../src/lib/nombres-modulos';
import { getModuloValues, moduloFromValues } from '../src/store/simuladorStore';
import { especificacionesProyecto } from '../src/lib/materiales-proyecto';

test('el selector muestra una sola vez el prefijo visible de BBLFD-SF', () => {
  const etiqueta = 'BBLFD-D-L/R-SF — Mueble inferior esquinero 1 puerta (sin fondo)';
  assert.equal(etiquetaTipoModulo('BBLFD-SF', etiqueta), etiqueta);
});

test('describe el despiece real y corrige una descripción histórica de OW', () => {
  const linea = { tipo_mueble_id: 'ow', pref: 'OW', largo: 30, alto: 18, prof: 12, unidad_dim: 'in' as const,
    descripcion_es: 'OW 30x18x12 in · 2 puerta(s)', breakdown: {
      vars: { n_puertas: 2, n_cajones: 1 }, piezas: [{ pieza: 'entrepano', cant: 1 }, { pieza: 'frente', cant: 0 }],
    } };
  assert.equal(normalizarNombresLineas([linea], [{ id: 'ow', pref: 'OW' }], [], 'imperial')[0].descripcion_es, 'OW 30x18x12 in · 1 entrepaño(s)');
  assert.equal(etiquetaTipoModulo('OW', 'Mbl Sup abierto (sin puertas)'), 'OW — Mbl Sup abierto (sin puertas)');
  assert.equal(etiquetaTipoModulo('OW-MO'), 'OW-MO — Mueble superior abierto para microondas');
  assert.equal(descripcionMueble('DB-2-1INT-SM-FE', 24, 30, 24, 'in', [
    { pieza: 'frente', cant: 2 }, { pieza: 'frente_gaveta_interior', cant: 1 },
    { pieza: 'base_gaveta', cant: 3 }, { pieza: 'fondo_gaveta', cant: 3 },
  ]), 'DB-2-1INT-SM-FE 24x30x24 in · 3 gaveta(s)');
  assert.equal(descripcionMueble('PC', 24, 84, 24, 'in', [
    { pieza: 'puerta_superior', cant: 2 }, { pieza: 'puerta_inferior', cant: 2 },
    { pieza: 'frente_falso', cant: 1 },
  ]), 'PC 24x84x24 in · 4 puerta(s)');
  assert.equal(descripcionMueble('BMW-1-SM', 36, 30, 24, 'in', [
    { pieza: 'frente', cant: 1 }, { pieza: 'base_gaveta', cant: 1 }, { pieza: 'entrepano_fijo', cant: 1 },
  ]), 'BMW-1-SM 36x30x24 in · 1 gaveta(s) · 1 entrepaño(s)');
});

test('PN identifica exclusivamente el frente de 15 mm y conserva largo/alto sin profundidad', () => {
  for (const caja of [15, 18]) for (const frente of [15, 18]) {
    assert.equal(codigoComercial({ pref: 'PN', largo: 600, alto: 2300, prof: 18, unidad: 'mm', sistema: 'metrico', espesorCajaMm: caja, espesorFrenteMm: frente }), `PN60230${frente === 15 ? '-15MM' : ''}`);
  }
  assert.equal(codigoComercial({ pref: 'PN', largo: 60, alto: 230, prof: 1.5, unidad: 'cm', sistema: 'metrico', espesorFrenteMm: 15, sistemaFrente: 'gola', dbTipo: 'DB-2S', conFondo: false }), 'PN60230-15MM');
});

test('proyecta el nombre del catálogo con el despiece, el idioma y los datos históricos', () => {
  const tipo = { id: 'base', pref: 'BFD-SMG-SF', pref_metrico: 'IP-SMG-SF',
    nombre_es: 'Mueble inferior con puertas y gola metálica (sin fondo)',
    nombre_en: 'Base cabinet with doors and metal Gola (without back)' };
  const historica = { tipo_mueble_id: tipo.id, pref: 'IP-SMG-SF', largo: 60, alto: 76, prof: 58,
    unidad_dim: 'cm' as const, descripcion_es: 'IP-SMG-SF 60x76x58 cm · 1 puerta(s)', anotaciones: 'Área de lavado' };
  const conDespiece = { ...historica, breakdown: { piezas: [{ pieza: 'frente', cant: 2 }, { pieza: 'entrepano', cant: 1 }] } };
  const adicional = { ...historica, config: { clasificacionPdf: 'herrajes_otros' }, descripcion_es: 'Guía adicional' };
  const [actual, anterior, extra] = normalizarNombresLineas([conDespiece, historica, adicional], [tipo], [], 'metrico');
  assert.equal(actual.descripcion_es, `${tipo.nombre_es} 60x76x58 cm · 2 puerta(s) · 1 entrepaño(s)`);
  assert.equal(descripcionConNotas(anterior), `${tipo.nombre_es} 60x76x58 cm · 1 puerta(s) · Área de lavado`);
  assert.equal(extra, adicional);
  assert.equal(normalizarNombresLineas([conDespiece], [tipo], [], 'metrico', 'en')[0].descripcion_es,
    `${tipo.nombre_en} 60x76x58 cm · 2 puerta(s) · 1 entrepaño(s)`);
});

test('completa medidas no estándar de otras familias sin cambiar W, torres ni piezas planas', () => {
  const base = { unidad: 'cm' as const, sistema: 'metrico' as const, largo: 65 };
  for (const pref of ['DB-2S-SMG', 'SBFD', 'SDB', 'POD', 'DD']) assert.equal(codigoComercial({ ...base, pref, alto: 78.5, prof: 61 }), `${pref.split('-')[0]}6578.561${pref.includes('-') ? '-'+pref.split('-').slice(1).join('-') : ''}`);
  assert.equal(codigoComercial({ ...base, pref: 'UDB', alto: 73.025, prof: 60.96 }), 'UDB65');
  assert.equal(codigoComercial({ ...base, pref: 'UDB', alto: 78, prof: 61 }), 'UDB657861');
  assert.equal(codigoComercial({ ...base, pref: 'PN', alto: 230, prof: 18 }), 'PN65230');
  assert.equal(codigoComercial({ ...base, pref: 'F', alto: 230, prof: 18 }), 'F65230');
  assert.equal(codigoComercial({ pref: 'W', largo: 29, alto: 36, prof: 12, unidad: 'in', sistema: 'imperial' }), 'W293612');
});

test('Panel usa la nota una sola vez y no modifica su texto original', () => {
  assert.equal(nombrePanel(), 'PN - Panel');
  assert.equal(nombrePanel(' lateral '), 'PN - Panel lateral');
  assert.equal(nombrePanel('Panel lateral'), 'PN - Panel lateral');
  assert.equal(etiquetaTipoModulo('PN', 'Panel (Panel)'), 'PN - Panel');
  assert.equal(descripcionConNotas({ pref: 'PN', descripcion_es: 'PANEL 600x2300x18 mm', anotaciones: 'lateral' }), 'PN - Panel lateral');
});

test('el simulador conserva las notas del panel al editar, copiar y reconstruir su estado', () => {
  const panel = moduloFromValues({ anotaciones: 'lateral', largo: '60', alto: '230' }, 'pn');
  assert.equal(panel.anotaciones, 'lateral');
  assert.equal(getModuloValues(panel).anotaciones, 'lateral');
  assert.equal(moduloFromValues(panel, 'copia').anotaciones, 'lateral');
});

test('el PDF distingue el panel individual de 15 mm de los frentes globales de 18 mm', () => {
  const catalogo = [{ codigo: 'F18', espesor_mm: 18, proveedor: null, sustrato: null, color_nombre: 'Blanco' }, { codigo: 'F15', espesor_mm: 15, proveedor: null, sustrato: null, color_nombre: 'Blanco' }];
  const bloques = especificacionesProyecto({ materialesInferiores: { preset: { frente: 'F18' } } }, catalogo, [{ nombre: 'Cocina', lineas: [{ pref: 'PN', codigo_modulo: 'PN60230-15MM', config: { preset: { frente: 'F15' }, personalizacionMateriales: { preset: { frente: 'F15' }, cantoFrentes: '19x1' } } }] }]);
  assert.ok(bloques[0].filas.some(f => f[1].includes('F18')));
  const individual = bloques.find(b => b.titulo.includes('PN60230-15MM'));
  assert.ok(individual);
  assert.ok(individual.filas.some(f => f[1].includes('F15') && f[1].includes('15 mm')));
  assert.ok(individual.filas.some(f => f[1] === '19x1'));
});

test('reconstruye códigos históricos y descripciones sin alterar cantidades, precios o selecciones', () => {
  const lineas = [{ id: 'db', tipo_mueble_id: 't', pref: 'DB-2S-SMG', largo: 65, alto: 78.5, prof: 61, unidad_dim: 'cm' as const, codigo_modulo: 'DB65-2S-SMG', config: { preset: { caja: 'C15', frente: 'F18' } }, cantidad: 2, precio_total_cop: 1234, anotaciones: null, descripcion_es: 'DB' }];
  const copia = structuredClone(lineas);
  const nuevas = normalizarNombresLineas(lineas, [{ id: 't', pref: 'DB-2S-SMG' }], [{ codigo: 'C15', espesor_mm: 15 }, { codigo: 'F18', espesor_mm: 18 }], 'metrico');
  assert.equal(nuevas[0].codigo_modulo, 'DB6578.561-2S-SMG');
  assert.equal(nuevas[0].precio_total_cop, 1234); assert.equal(nuevas[0].cantidad, 2);
  assert.deepEqual(nuevas[0].config, lineas[0].config); assert.deepEqual(lineas, copia);
});
