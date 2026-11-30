import assert from 'node:assert/strict';
import test from 'node:test';
import { agruparHerrajesProyecto, exclusionesHerrajesProyecto } from '../src/lib/herrajes-proyecto';

test('agrupa roles y referencias por familia sin duplicados ni herrajes de closet', () => {
  const tipos = [{ id: 'b', pref: 'B' }, { id: 'bfd', pref: 'BFD' }, { id: 'w', pref: 'W' }, { id: 'v', pref: 'V' }, { id: 'cc', pref: 'CC' }];
  const referencias = {
    b: [{ rol: 'PATA', codigo: 'P1' }, { rol: 'riel', codigo: null }],
    bfd: [{ rol: 'pata', codigo: 'P1' }, { rol: 'pata', codigo: 'P2' }],
    w: [{ rol: 'bisagra', codigo: 'B1' }],
    v: [{ rol: 'manija', codigo: 'M1' }],
    cc: [{ rol: 'manija', codigo: 'SOLO-CLOSET' }],
  };
  assert.deepEqual(agruparHerrajesProyecto(tipos, referencias), {
    inferior: [{ rol: 'pata', codigo: 'P1, P2' }, { rol: 'riel', codigo: null }],
    superior: [{ rol: 'bisagra', codigo: 'B1' }],
    banos: [{ rol: 'manija', codigo: 'M1' }],
  });
});

test('los ajustes de herrajes tienen alcance por familia y respetan la prioridad de closet', () => {
  const proyecto = { inferior: { pata: false }, superior: { manija: true }, banos: { riel: false } };
  assert.deepEqual(exclusionesHerrajesProyecto(['MANIJA'], proyecto, 'B', 'Cocina'), ['manija', 'pata']);
  assert.deepEqual(exclusionesHerrajesProyecto(['MANIJA'], proyecto, 'W', 'Cocina'), []);
  assert.deepEqual(exclusionesHerrajesProyecto(undefined, proyecto, 'V', 'Baño'), ['riel']);
  assert.equal(exclusionesHerrajesProyecto(['MANIJA'], proyecto, 'W', 'Closet principal'), undefined);
  assert.equal(exclusionesHerrajesProyecto(['MANIJA'], { superior: {} }, 'W', 'Cocina'), undefined);
});
