import assert from 'node:assert/strict';
import test from 'node:test';
import Module, { createRequire } from 'node:module';

let order: string[] = [];
let insertResult: { data: unknown; error: unknown } = { data: { id: 'nuevo', codigo: '26123' }, error: null };
let invokeError: unknown = null;
let lastInvoke: unknown = null;
let raizResult: { data: unknown; error: unknown } = { data: null, error: null };
const loader = Module as unknown as { _load: (id: string, ...args: unknown[]) => unknown };
const original = loader._load;
loader._load = function (id, ...args) {
  const name = id.replace(/\\/g, '/');
  if (name === 'server-only') return {};
  if (name === 'next/cache') return { revalidatePath: () => {} };
  if (name.includes('/lib/auth')) return { getUserAndRole: async () => ({ user: { id: 'usuario-1' }, rol: 'vendedor' }) };
  if (name.includes('/lib/supabase/server')) return { createClient: async () => ({
    rpc: (fn: string, args: unknown) => ({ single: async () => { order.push(`rpc:${fn}`); assert.ok(args); return insertResult; } }),
    functions: { invoke: async (fn: string, options: unknown) => {
      order.push(`edge:${fn}`); lastInvoke = options;
      const body = (options as { body?: { ubicacion?: unknown } } | null)?.body;
      if (body?.ubicacion === 'raiz') return raizResult;
      assert.deepEqual(options, { body: { pipelineId: 'nuevo' } });
      return { data: invokeError ? null : { ok: true }, error: invokeError };
    } },
  }) };
  return original.call(this, id, ...args);
};
const actions = createRequire(import.meta.url)('../src/app/cotizaciones/pipeline/actions.ts') as typeof import('../src/app/cotizaciones/pipeline/actions');
loader._load = original;

function form() {
  const data = new FormData();
  data.set('nombre_proyecto', 'Proyecto Norte'); data.set('cliente', 'Cliente Sur'); data.set('pais', 'Colombia'); data.set('moneda', 'USD');
  return data;
}

test('el alta CEFI inserta primero y luego invoca una sola vez la Edge Function', async () => {
  order = []; insertResult = { data: { id: 'nuevo', codigo: '26123' }, error: null }; invokeError = null;
  const result = await actions.registrarPipelineAction(null, form());
  assert.equal(result.ok, true);
  assert.deepEqual(order, ['rpc:cot_registrar_pipeline_cefi', 'edge:crear-carpeta-sharepoint']);
});

test('un fallo de Graph conserva el alta y devuelve estado de carpeta pendiente', async () => {
  order = []; insertResult = { data: { id: 'nuevo', codigo: '26123' }, error: null }; invokeError = new Error('Graph simulado');
  const result = await actions.registrarPipelineAction(null, form());
  assert.equal(result.ok, true);
  assert.equal(result.id, 'nuevo');
  assert.match(result.sharepointWarning ?? '', /sigue pendiente/);
  assert.deepEqual(order, ['rpc:cot_registrar_pipeline_cefi', 'edge:crear-carpeta-sharepoint', 'edge:crear-carpeta-sharepoint']);
});

test('si la inserción falla, la Edge Function no se invoca', async () => {
  order = []; insertResult = { data: null, error: { message: 'DB error' } }; invokeError = null;
  const result = await actions.registrarPipelineAction(null, form());
  assert.equal(result.ok, false);
  assert.deepEqual(order, ['rpc:cot_registrar_pipeline_cefi']);
});

test('un RPC ausente explica que la migración de la rama no está aplicada', async () => {
  order = []; insertResult = { data: null, error: { code: 'PGRST202', message: 'function not found' } }; invokeError = null;
  const result = await actions.registrarPipelineAction(null, form());
  assert.equal(result.ok, false);
  assert.match(result.error ?? '', /migración 0293/);
  assert.deepEqual(order, ['rpc:cot_registrar_pipeline_cefi']);
});

test('Crear desde Pipeline invoca la Edge Function con ubicacion raiz y devuelve la URL', async () => {
  order = []; lastInvoke = null;
  raizResult = { data: { ok: true, url: 'https://tenant.sharepoint.com/sites/CEMAHOME/Proyectos%20Exterior/26123' }, error: null };
  const result = await actions.crearCarpetaPipelineAction('fila-1');
  assert.deepEqual(result, { ok: true, url: 'https://tenant.sharepoint.com/sites/CEMAHOME/Proyectos%20Exterior/26123' });
  assert.deepEqual(order, ['edge:crear-carpeta-sharepoint']);
  assert.deepEqual(lastInvoke, { body: { pipelineId: 'fila-1', ubicacion: 'raiz' } });
});

test('Crear desde Pipeline conserva el detalle del error y rechaza URLs sin HTTPS', async () => {
  raizResult = { data: null, error: { context: { json: async () => ({ error: 'No se pudo crear la carpeta SharePoint: Conflicto de nombre' }) } } };
  const failed = await actions.crearCarpetaPipelineAction('fila-1');
  assert.equal(failed.ok, false);
  assert.match(failed.error ?? '', /Conflicto de nombre/);

  raizResult = { data: { ok: true, url: 'http://tenant.sharepoint.com/carpeta' }, error: null };
  const insecure = await actions.crearCarpetaPipelineAction('fila-1');
  assert.equal(insecure.ok, false);
  assert.match(insecure.error ?? '', /No se pudo crear la carpeta SharePoint/);
});
