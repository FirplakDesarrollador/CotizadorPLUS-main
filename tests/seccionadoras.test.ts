import assert from 'node:assert/strict';
import test from 'node:test';
import { CONFIG_OPTIMIZADOR_DEFAULT, cambiarMaquina, normalizarConfig } from '../src/lib/corte/config';
import {
  MAQUINAS, MAQUINA_IDS, alertasMaquina, inferirMaquinaId, laminaCabeEnMaquina,
  laminasMaxPorPila, laminasRecomendadasPorPila,
} from '../src/lib/corte/maquinas';
import { compararParametros } from '../src/app/optimizador/guardados';

// Selector de seccionadora del optimizador: cada máquina tiene una ficha fija
// (límites físicos) y un perfil editable propio que se conserva al cambiar de máquina.

test('por defecto es la Holz-Her con las condiciones confirmadas por producción', () => {
  const c = normalizarConfig(undefined);
  assert.equal(c.maquinaId, 'holzher-6120p');
  assert.equal(c.maquina, MAQUINAS['holzher-6120p'].nombre);
  assert.equal(c.discoMm, 4.4);
  assert.equal(c.refiladoMm, 5);
  assert.deepEqual(c.pilas, [{ espesorMm: 15, laminas: 4 }, { espesorMm: 18, laminas: 3 }]);
  assert.deepEqual(Object.keys(c.perfiles).sort(), [...MAQUINA_IDS].sort(), 'un perfil por máquina');
  assert.deepEqual(c.perfiles['holzher-6120p'].pilas, c.pilas, 'el perfil activo es espejo de los campos sueltos');
});

test('una configuración guardada antes del selector se reconoce por el nombre libre', () => {
  assert.equal(normalizarConfig({ maquina: 'Seccionadora Holz-Her' }).maquinaId, 'holzher-6120p');
  assert.equal(inferirMaquinaId('HUAHUA HP280'), 'huahua-hp280');
  assert.equal(inferirMaquinaId('SCM Sigma Prima'), 'scm-sigma-prima-67p');
  assert.equal(inferirMaquinaId(''), 'holzher-6120p');
  assert.equal(normalizarConfig({ maquinaId: 'inventada', maquina: 'scm' }).maquinaId, 'scm-sigma-prima-67p');
  assert.equal(normalizarConfig({ maquinaId: 'scm-sigma-prima-67p', maquina: 'texto viejo' }).maquina, 'SCM Sigma Prima 67P', 'el nombre sale del catálogo');
});

test('la pila nunca pasa de la salida de sierra de la máquina', () => {
  const scm = MAQUINAS['scm-sigma-prima-67p'];
  assert.equal(laminasMaxPorPila(scm, 18), 3, '3 × 18 = 54 mm ≤ 67 mm');
  assert.equal(laminasRecomendadasPorPila(scm, 18), 2, '2 × 18 = 36 mm ≤ 45 mm');
  assert.equal(laminasMaxPorPila(MAQUINAS['huahua-hp280'], 18), 6);
  assert.equal(laminasMaxPorPila(MAQUINAS['holzher-6120p'], 15), 6);
  const c = normalizarConfig({ maquinaId: 'scm-sigma-prima-67p', pilas: [{ espesorMm: 18, laminas: 5 }, { espesorMm: 15, laminas: 2 }] });
  assert.deepEqual(c.pilas, [{ espesorMm: 15, laminas: 2 }, { espesorMm: 18, laminas: 3 }]);
});

test('los niveles de corte se limitan a los que admite cada máquina', () => {
  assert.equal(normalizarConfig({ maquinaId: 'huahua-hp280', nivelesCorte: 5 }).nivelesCorte, 3);
  assert.equal(normalizarConfig({ maquinaId: 'scm-sigma-prima-67p', nivelesCorte: 5 }).nivelesCorte, 4, 'la SCM admite cortes de cabeza');
  assert.equal(normalizarConfig({ maquinaId: 'holzher-6120p', nivelesCorte: 2 }).nivelesCorte, 2);
});

test('cambiar de máquina guarda los parámetros de la que se deja y carga los de la nueva', () => {
  const holz = normalizarConfig({ ...CONFIG_OPTIMIZADOR_DEFAULT, discoMm: 4.6, refiladoMm: 7, desperdicioMaxPct: 12 });
  const scm = cambiarMaquina(holz, 'scm-sigma-prima-67p');
  assert.equal(scm.maquinaId, 'scm-sigma-prima-67p');
  assert.equal(scm.discoMm, 4.4, 'la SCM arranca con su propio perfil');
  assert.deepEqual(scm.pilas, MAQUINAS['scm-sigma-prima-67p'].perfilDefecto.pilas);
  assert.equal(scm.desperdicioMaxPct, 12, 'los parámetros de planta no dependen de la máquina');
  assert.equal(scm.perfiles['holzher-6120p'].discoMm, 4.6, 'la Holz-Her conserva lo editado');

  const scmEditada = normalizarConfig({ ...scm, discoMm: 4.8 });
  const vuelta = cambiarMaquina(scmEditada, 'holzher-6120p');
  assert.equal(vuelta.discoMm, 4.6);
  assert.equal(vuelta.refiladoMm, 7);
  assert.equal(vuelta.perfiles['scm-sigma-prima-67p'].discoMm, 4.8);
  assert.deepEqual(cambiarMaquina(vuelta, 'holzher-6120p'), vuelta, 'elegir la misma máquina no cambia nada');
});

test('normalizar dos veces da lo mismo (los guardados se comparan por JSON)', () => {
  for (const id of MAQUINA_IDS) {
    const c = normalizarConfig({ maquinaId: id, discoMm: '4,5', pilas: [{ espesorMm: 18, laminas: 9 }] });
    assert.deepEqual(normalizarConfig(c), c);
    assert.equal(JSON.stringify(normalizarConfig(structuredClone(c))), JSON.stringify(c));
  }
});

test('avisa si la lámina no entra en la máquina o si la pila pasa de lo recomendado', () => {
  const scm = MAQUINAS['scm-sigma-prima-67p'];
  assert.equal(laminaCabeEnMaquina(scm, { largoMm: 2440, anchoMm: 1830 }), true);
  assert.equal(laminaCabeEnMaquina(scm, { largoMm: 2800, anchoMm: 2070 }), false, '2070 mm pasa de 1850 mm de profundidad');
  assert.equal(laminaCabeEnMaquina(MAQUINAS['huahua-hp280'], { largoMm: 2800, anchoMm: 2070 }), true, 'ancho sin publicar: no se bloquea');
  assert.equal(laminaCabeEnMaquina(MAQUINAS['huahua-hp280'], { largoMm: 3050, anchoMm: 2900 }), false, 'ningún lado entra en los 2800 mm de corte');
  assert.match(alertasMaquina(scm, { largoMm: 2800, anchoMm: 2070 }, 18, 2).join(' '), /no entra/);
  assert.match(alertasMaquina(scm, null, 18, 3).join(' '), /recomendada/);
  assert.deepEqual(alertasMaquina(MAQUINAS['holzher-6120p'], { largoMm: 2440, anchoMm: 1830 }, 18, 3), []);
});

test('comparar parámetros no repite el cambio en el perfil espejo de la máquina activa', () => {
  const a = normalizarConfig(undefined);
  const b = normalizarConfig({ ...a, discoMm: 5 });
  assert.deepEqual(compararParametros(a, b).map((c) => c.campo), ['discoMm']);
  const otra = cambiarMaquina(a, 'huahua-hp280');
  const campos = compararParametros(a, otra).map((c) => c.campo);
  assert(campos.includes('maquinaId'));
  assert(campos.includes('pilas.0.laminas'));
  assert(!campos.some((c) => c.startsWith('perfiles.huahua-hp280') || c.startsWith('perfiles.holzher-6120p')), 'sin duplicar los perfiles activos');
});
