import assert from 'node:assert/strict';
import test from 'node:test';
import Module, { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

type AuthState = { user: { id: string } | null; rol: string };
const authState: AuthState = { user: null, rol: 'vendedor' };

const loader = Module as unknown as { _load: (id: string, ...args: unknown[]) => unknown };
const original = loader._load;
loader._load = function (id, ...args) {
  if (id === 'server-only') return {};
  if (String(id).includes('/lib/auth') || id === '@/lib/auth') {
    return { getUserAndRole: async () => authState };
  }
  return original.call(this, id, ...args);
};

const sync = createRequire(import.meta.url)('../src/lib/sync-precios-tableros.ts') as typeof import('../src/lib/sync-precios-tableros');
loader._load = original;

function fakeClient(rows: Record<string, unknown>[], updates: Array<{ table: string; values: Record<string, unknown>; id: unknown }>) {
  return {
    from(table: string) {
      return {
        select() {
          const result = Promise.resolve({ data: table === 'cot_mapeo_precios_tableros' ? rows : [], error: null });
          return Object.assign(result, {
            eq: async () => ({ data: table === 'cot_mapeo_precios_tableros' ? rows.filter((r) => r.activo === true) : [], error: null }),
          });
        },
        update(values: Record<string, unknown>) {
          return {
            eq: async (_col: string, id: unknown) => {
              updates.push({ table, values, id });
              return { error: null };
            },
          };
        },
      };
    },
  } as unknown as Awaited<ReturnType<typeof import('../src/lib/supabase/server').createClient>>;
}

test('tokensIguales acepta el token correcto y rechaza uno distinto', () => {
  assert.equal(sync.tokensIguales('abc123', 'abc123'), true);
  assert.equal(sync.tokensIguales('abc123', 'abc124'), false);
  assert.equal(sync.tokensIguales('corto', 'mucho-mas-largo'), false);
});

test('extraerTokenSync lee Authorization Bearer y x-sync-token', () => {
  assert.equal(sync.extraerTokenSync(new Headers({ authorization: 'Bearer secreto' })), 'secreto');
  assert.equal(sync.extraerTokenSync(new Headers({ 'x-sync-token': 'otro' })), 'otro');
  assert.equal(sync.extraerTokenSync(new Headers()), null);
});

test('autoriza admin, token válido y rechaza anónimo, vendedor y token inválido', async () => {
  const previo = process.env.TABLEROS_SYNC_TOKEN;
  process.env.TABLEROS_SYNC_TOKEN = 'token-cron';
  try {
    authState.user = null;
    authState.rol = 'vendedor';
    assert.deepEqual(await sync.autorizarSyncPreciosTableros(new Headers()), { ok: false, status: 401, error: 'No autenticado' });

    authState.user = { id: 'u1' };
    authState.rol = 'vendedor';
    const vendedor = await sync.autorizarSyncPreciosTableros(new Headers());
    assert.equal(vendedor.ok, false);
    if (!vendedor.ok) assert.equal(vendedor.status, 403);

    authState.rol = 'admin';
    assert.deepEqual(await sync.autorizarSyncPreciosTableros(new Headers()), { ok: true, modo: 'admin' });

    assert.deepEqual(
      await sync.autorizarSyncPreciosTableros(new Headers({ authorization: 'Bearer token-cron' })),
      { ok: true, modo: 'token' },
    );
    const malo = await sync.autorizarSyncPreciosTableros(new Headers({ 'x-sync-token': 'nope' }));
    assert.equal(malo.ok, false);
    if (!malo.ok) assert.equal(malo.status, 401);
  } finally {
    if (previo === undefined) delete process.env.TABLEROS_SYNC_TOKEN;
    else process.env.TABLEROS_SYNC_TOKEN = previo;
  }
});

test('el sync actualiza solo precio_cache y omite SKU inexacto o precio inválido', async () => {
  const updates: Array<{ table: string; values: Record<string, unknown>; id: unknown }> = [];
  const rows = [
    { id: '1', codigo_cotizador: 'PRIST15CONSTRUCTOR', sku_sap_base: 'CMPD06-0001-000-0437', lista_sap: 29, proveedor: 'Primadera', activo: true, precio_cache: 10 },
    { id: '2', codigo_cotizador: 'PRIST18CONSTRUCTOR', sku_sap_base: 'CMPD06-0018-000-1333', lista_sap: 29, proveedor: 'Primadera', activo: true, precio_cache: null },
    { id: '3', codigo_cotizador: 'INACTIVO', sku_sap_base: 'X', lista_sap: 29, proveedor: 'Primadera', activo: false, precio_cache: 1 },
  ];
  const fetchFn = async (url: string) => {
    if (url.includes('CMPD06-0001-000-0437')) {
      return { ok: true, status: 200, json: async () => ({ items: [{ itemCode: 'CMPD06-0001-000-0437', price: 32931 }] }) };
    }
    return { ok: true, status: 200, json: async () => ({ items: [{ itemCode: 'OTRO', price: 99 }] }) };
  };

  const resumen = await sync.sincronizarPreciosTableros(fakeClient(rows, updates), fetchFn);
  assert.equal(resumen.updated.length, 1);
  assert.equal(resumen.updated[0].precio_cache, 32931);
  assert.equal(resumen.skipped.length, 1);
  assert.equal(updates.length, 1);
  assert.equal(updates[0].table, 'cot_mapeo_precios_tableros');
  assert.deepEqual(Object.keys(updates[0].values).sort(), ['precio_actualizado_en', 'precio_cache']);
  assert.equal(updates[0].values.precio_cache, 32931);
});

test('el código de sync y el endpoint no escriben cot_tableros', () => {
  const syncSrc = readFileSync('src/lib/sync-precios-tableros.ts', 'utf8');
  const routeSrc = readFileSync('src/app/api/admin/sync-precios-tableros/route.ts', 'utf8');
  assert.doesNotMatch(syncSrc, /from\('cot_tableros'\)/);
  assert.doesNotMatch(routeSrc, /cot_tableros/);
  assert.match(routeSrc, /autorizarSyncPreciosTableros/);
  assert.match(syncSrc, /createElevatedClient/);
  assert.match(syncSrc, /TABLEROS_SYNC_TOKEN/);
});

test('si la tabla de mapeo no existe, la carga degrada a lista vacía', async () => {
  const sb = {
    from() {
      return {
        select() {
          const result = Promise.resolve({ data: null, error: { message: 'relation does not exist' } });
          return Object.assign(result, { eq: async () => ({ data: null, error: { message: 'relation does not exist' } }) });
        },
      };
    },
  } as unknown as Awaited<ReturnType<typeof import('../src/lib/supabase/server').createClient>>;
  assert.deepEqual(await sync.cargarMapeosPreciosTableros(sb), []);
});
