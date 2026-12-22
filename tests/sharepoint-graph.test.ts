import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';

const graph = createRequire(import.meta.url)('../supabase/functions/_shared/sharepoint.ts') as typeof import('../supabase/functions/_shared/sharepoint');
const config = { tenantId: 'tenant-test', clientId: 'client-test', clientSecret: 'secret-test', siteId: 'site-test', driveId: 'drive-test', parentFolderId: 'base-test' };
const json = (status: number, value: unknown) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });

test('nombre de carpeta mantiene el orden, sanea caracteres y limita a 255 caracteres', () => {
  assert.equal(graph.nombreCarpetaSharePoint({ referencia: 'CEFI-001', proyecto: 'Cocina / Norte', cliente: 'ABC?*' }), 'CEFI-001 - Cocina Norte - ABC');
  assert.equal(graph.nombreCarpetaSharePoint({ referencia: null, proyecto: 'X', cliente: 'Y' }), null);
  assert.ok((graph.nombreCarpetaSharePoint({ referencia: 'CEFI-002', proyecto: 'Proyecto '.repeat(80), cliente: 'Cliente' })?.length ?? 0) <= 255);
});

test('crea/reutiliza carpeta por correo y crea el proyecto bajo ella usando IDs configurados', async () => {
  const calls: Array<{ url: string; method: string }> = [];
  const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    calls.push({ url, method: init?.method ?? 'GET' });
    if (url.includes('login.microsoftonline.com')) return json(200, { access_token: 'token-test' });
    if (url.includes('/sites/site-test/drives?')) return json(200, { value: [{ id: 'drive-test' }] });
    if (url.includes('/items/base-test/children?')) return json(200, { value: [] });
    if (url.endsWith('/items/base-test/children')) return json(201, { id: 'user-folder', name: 'usuario@firplak.com', webUrl: 'https://tenant.sharepoint.com/u', folder: {} });
    if (url.includes('/items/user-folder/children?')) return json(200, { value: [] });
    if (url.endsWith('/items/user-folder/children')) return json(201, { id: 'project-folder', name: 'CEFI-001 - Cocina - Cliente', webUrl: 'https://tenant.sharepoint.com/p', folder: {} });
    throw new Error('URL de prueba inesperada');
  }) as typeof fetch;
  const result = await graph.crearJerarquiaSharePoint(config, 'usuario@firplak.com', { referencia: 'CEFI-001', proyecto: 'Cocina', cliente: 'Cliente' }, fetcher);
  assert.equal(result.id, 'project-folder');
  assert.equal(result.webUrl, 'https://tenant.sharepoint.com/p');
  assert.equal(calls.filter((call) => call.method === 'POST' && call.url.includes('graph.microsoft.com')).length, 2);
  assert.ok(calls.every((call) => !call.url.includes('secret-test') && !call.url.includes('token-test')));
});

test('un conflicto de nombre de proyecto no se adopta sin asociación verificable', async () => {
  const fetcher = (async (input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url.includes('login.microsoftonline.com')) return json(200, { access_token: 'token-test' });
    if (url.includes('/sites/site-test/drives?')) return json(200, { value: [{ id: 'drive-test' }] });
    if (url.includes('/items/base-test/children?')) return json(200, { value: [{ id: 'user-folder', name: 'usuario@firplak.com', folder: {} }] });
    if (url.includes('/items/user-folder/children?')) return json(200, { value: [{ id: 'foreign-folder', name: 'CEFI-001 - Cocina - Cliente', folder: {} }] });
    throw new Error('URL de prueba inesperada');
  }) as typeof fetch;
  await assert.rejects(() => graph.crearJerarquiaSharePoint(config, 'usuario@firplak.com', { referencia: 'CEFI-001', proyecto: 'Cocina', cliente: 'Cliente' }, fetcher), /asociación verificable/);
});

test('modo raiz crea la carpeta de proyecto directamente bajo SHAREPOINT_FOLDER_ID sin carpeta de correo', async () => {
  const calls: Array<{ url: string; method: string; body: string | null }> = [];
  let createdName = '';
  const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const method = init?.method ?? 'GET';
    calls.push({ url, method, body: typeof init?.body === 'string' ? init.body : null });
    if (url.includes('login.microsoftonline.com')) return json(200, { access_token: 'token-test' });
    if (url.includes('/sites/site-test/drives?')) return json(200, { value: [{ id: 'drive-test' }] });
    if (url.includes('/items/base-test/children?')) return json(200, { value: [] });
    if (url.endsWith('/items/base-test/children')) {
      createdName = String((JSON.parse(String(init?.body)) as { name?: unknown }).name ?? '');
      return json(201, { id: 'project-folder', name: createdName, webUrl: 'https://tenant.sharepoint.com/p', folder: {} });
    }
    throw new Error('URL de prueba inesperada');
  }) as typeof fetch;
  const result = await graph.crearJerarquiaSharePoint(config, 'usuario@firplak.com', { referencia: 'CEFI-001', proyecto: 'Cocina', cliente: 'Cliente' }, fetcher, null, { usarCarpetaCorreo: false });
  assert.equal(result.id, 'project-folder');
  assert.equal(result.parentId, 'base-test');
  assert.equal(createdName, 'CEFI-001 - Cocina - Cliente');
  assert.equal(calls.some((call) => call.url.includes('user-folder') || (call.body ?? '').includes('usuario@firplak.com')), false);
  assert.equal(calls.filter((call) => call.method === 'POST' && call.url.includes('graph.microsoft.com')).length, 1);
});

test('modo raiz verifica que la carpeta asociada cuelgue directamente de SHAREPOINT_FOLDER_ID', async () => {
  const fetcher = (async (input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url.includes('login.microsoftonline.com')) return json(200, { access_token: 'token-test' });
    if (url.includes('/sites/site-test/drives?')) return json(200, { value: [{ id: 'drive-test' }] });
    if (url.includes('/items/project-folder?')) return json(200, { id: 'project-folder', name: 'CEFI-001 - Cocina - Cliente', webUrl: 'https://tenant.sharepoint.com/p', parentReference: { id: 'user-folder' }, folder: {} });
    throw new Error('URL de prueba inesperada');
  }) as typeof fetch;
  await assert.rejects(() => graph.crearJerarquiaSharePoint(config, 'usuario@firplak.com', { referencia: 'CEFI-001', proyecto: 'Cocina', cliente: 'Cliente' }, fetcher, 'project-folder', { usarCarpetaCorreo: false }), /ya no coincide/);
});

test('URL solo se considera válida si es HTTPS de SharePoint', () => {
  assert.equal(graph.validarUrlSharePoint('https://tenant.sharepoint.com/sites/carpeta'), true);
  assert.equal(graph.validarUrlSharePoint('http://tenant.sharepoint.com/folder'), false);
  assert.equal(graph.validarUrlSharePoint('https://example.com/folder'), false);
});
