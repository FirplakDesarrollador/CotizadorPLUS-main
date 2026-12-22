import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createRequire } from 'node:module';

const graph = createRequire(import.meta.url)('../supabase/functions/_shared/sharepoint.ts') as typeof import('../supabase/functions/_shared/sharepoint');
const config = { tenantId: 'tenant-test', clientId: 'client-test', clientSecret: 'secret-test', siteId: 'site-test', driveId: 'drive-test', parentFolderId: 'base-test' };
const json = (status: number, value: unknown) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });

test('la Edge Function usa imports estáticos que el bundler de Supabase puede resolver', () => {
  const source = readFileSync(new URL('../supabase/functions/crear-carpeta-sharepoint/index.ts', import.meta.url), 'utf8');
  assert.match(source, /import \{ createClient \} from 'npm:@supabase\/supabase-js@2';/);
  assert.match(source, /import \{ crearJerarquiaSharePoint, validarUrlSharePoint, verificarCarpetasSharePoint \} from '\.\.\/_shared\/sharepoint\.ts';/);
  assert.doesNotMatch(source, /await import\(/);
});

test('nombre de carpeta mantiene el orden, sanea caracteres y limita a 255 caracteres', () => {
  assert.equal(graph.nombreCarpetaSharePoint({ referencia: 'CEFI-001', proyecto: 'Cocina / Norte', cliente: 'ABC?*' }), 'CEFI-001 - Cocina Norte - ABC');
  assert.equal(graph.nombreCarpetaSharePoint({ referencia: null, proyecto: 'X', cliente: 'Y' }), null);
  assert.ok((graph.nombreCarpetaSharePoint({ referencia: 'CEFI-002', proyecto: 'Proyecto '.repeat(80), cliente: 'Cliente' })?.length ?? 0) <= 255);
});

test('crea la carpeta del proyecto directo en la carpeta padre, sin subcarpeta de correo', async () => {
  const calls: Array<{ url: string; method: string }> = [];
  const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    calls.push({ url, method: init?.method ?? 'GET' });
    if (url.includes('login.microsoftonline.com')) return json(200, { access_token: 'token-test' });
    if (url.includes('/sites/site-test/drives?')) return json(200, { value: [{ id: 'drive-test' }] });
    if (url.includes('/items/base-test/children?')) return json(200, { value: [] });
    if (url.endsWith('/items/base-test/children')) return json(201, { id: 'project-folder', name: 'CEFI-001 - Cocina - Cliente', webUrl: 'https://tenant.sharepoint.com/p', folder: {} });
    throw new Error('URL de prueba inesperada');
  }) as typeof fetch;
  const result = await graph.crearJerarquiaSharePoint(config, 'usuario@firplak.com', { referencia: 'CEFI-001', proyecto: 'Cocina', cliente: 'Cliente' }, fetcher);
  assert.equal(result.id, 'project-folder');
  assert.equal(result.webUrl, 'https://tenant.sharepoint.com/p');
  assert.equal(result.parentId, 'base-test');
  assert.equal(calls.filter((call) => call.method === 'POST' && call.url.includes('graph.microsoft.com')).length, 1);
  assert.ok(calls.every((call) => !call.url.includes('usuario@firplak.com') && !call.url.includes('secret-test') && !call.url.includes('token-test')));
});

test('reutiliza el drive_item_id existente solo si sigue bajo la carpeta padre', async () => {
  const fetcher = (async (input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url.includes('login.microsoftonline.com')) return json(200, { access_token: 'token-test' });
    if (url.includes('/sites/site-test/drives?')) return json(200, { value: [{ id: 'drive-test' }] });
    if (url.includes('/items/project-folder?')) return json(200, { id: 'project-folder', name: 'CEFI-001 - Cocina - Cliente', webUrl: 'https://tenant.sharepoint.com/p', folder: {}, parentReference: { id: 'base-test' } });
    throw new Error('URL de prueba inesperada');
  }) as typeof fetch;
  const result = await graph.crearJerarquiaSharePoint(config, 'usuario@firplak.com', { referencia: 'CEFI-001', proyecto: 'Cocina', cliente: 'Cliente' }, fetcher, 'project-folder');
  assert.equal(result.id, 'project-folder');
  assert.equal(result.parentId, 'base-test');
});

test('rechaza el drive_item_id existente si ya no cuelga de la carpeta padre', async () => {
  const fetcher = (async (input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url.includes('login.microsoftonline.com')) return json(200, { access_token: 'token-test' });
    if (url.includes('/sites/site-test/drives?')) return json(200, { value: [{ id: 'drive-test' }] });
    if (url.includes('/items/project-folder?')) return json(200, { id: 'project-folder', name: 'CEFI-001 - Cocina - Cliente', webUrl: 'https://tenant.sharepoint.com/p', folder: {}, parentReference: { id: 'otra-carpeta' } });
    throw new Error('URL de prueba inesperada');
  }) as typeof fetch;
  await assert.rejects(() => graph.crearJerarquiaSharePoint(config, 'usuario@firplak.com', { referencia: 'CEFI-001', proyecto: 'Cocina', cliente: 'Cliente' }, fetcher, 'project-folder'), /ya no coincide/);
});

test('un conflicto de nombre de proyecto no se adopta sin asociación verificable', async () => {
  const fetcher = (async (input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url.includes('login.microsoftonline.com')) return json(200, { access_token: 'token-test' });
    if (url.includes('/sites/site-test/drives?')) return json(200, { value: [{ id: 'drive-test' }] });
    if (url.includes('/items/base-test/children?')) return json(200, { value: [{ id: 'foreign-folder', name: 'CEFI-001 - Cocina - Cliente', folder: {} }] });
    throw new Error('URL de prueba inesperada');
  }) as typeof fetch;
  await assert.rejects(() => graph.crearJerarquiaSharePoint(config, 'usuario@firplak.com', { referencia: 'CEFI-001', proyecto: 'Cocina', cliente: 'Cliente' }, fetcher), /asociación verificable/);
});

test('normaliza una URL de sitio SharePoint al identificador hostname:/ruta', () => {
  assert.equal(graph.normalizarSiteIdSharePoint('https://tenant.sharepoint.com/sites/Proyectos'), 'tenant.sharepoint.com:/sites/Proyectos');
  assert.equal(graph.normalizarSiteIdSharePoint('tenant.sharepoint.com,site-guid,web-guid'), 'tenant.sharepoint.com,site-guid,web-guid');
});

test('si Graph niega listar bibliotecas del sitio, continúa cuando la carpeta padre es accesible', async () => {
  const calls: string[] = [];
  const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    calls.push(`${init?.method ?? 'GET'} ${url}`);
    if (url.includes('login.microsoftonline.com')) return json(200, { access_token: 'token-test' });
    if (url.includes('/sites/site-test/drives?')) return json(403, { error: { code: 'accessDenied' } });
    if (url.includes('/drives/drive-test/items/base-test?')) return json(200, { id: 'base-test', folder: {}, parentReference: { driveId: 'drive-test' } });
    if (url.includes('/items/base-test/children?')) return json(200, { value: [] });
    if (url.endsWith('/items/base-test/children')) return json(201, { id: 'project-folder', name: 'CEFI-001 - Cocina - Cliente', webUrl: 'https://tenant.sharepoint.com/p', folder: {} });
    throw new Error('URL de prueba inesperada');
  }) as typeof fetch;
  const result = await graph.crearJerarquiaSharePoint(config, 'usuario@firplak.com', { referencia: 'CEFI-001', proyecto: 'Cocina', cliente: 'Cliente' }, fetcher);
  assert.equal(result.id, 'project-folder');
  assert.ok(calls.some((call) => call.includes('/items/base-test?')));
});

test('un 403 de Graph explica el permiso de aplicación sin filtrar secretos', async () => {
  const fetcher = (async (input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url.includes('login.microsoftonline.com')) return json(200, { access_token: 'token-test' });
    if (url.includes('/sites/site-test/drives?')) return json(403, { error: { code: 'accessDenied', message: 'secret-test should not leak' } });
    if (url.includes('/drives/drive-test/items/base-test?')) return json(403, { error: { code: 'accessDenied' } });
    throw new Error('URL de prueba inesperada');
  }) as typeof fetch;
  await assert.rejects(
    () => graph.crearJerarquiaSharePoint(config, 'usuario@firplak.com', { referencia: 'CEFI-001', proyecto: 'Cocina', cliente: 'Cliente' }, fetcher),
    (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.match(error.message, /HTTP 403, accessDenied/);
      assert.match(error.message, /Files\.ReadWrite\.All|Sites\.ReadWrite\.All|Sites\.Selected/);
      assert.doesNotMatch(error.message, /secret-test/);
      return true;
    },
  );
});

test('URL solo se considera válida si es HTTPS de SharePoint', () => {
  assert.equal(graph.validarUrlSharePoint('https://tenant.sharepoint.com/sites/carpeta'), true);
  assert.equal(graph.validarUrlSharePoint('http://tenant.sharepoint.com/folder'), false);
  assert.equal(graph.validarUrlSharePoint('https://example.com/folder'), false);
});

test('extrae el nombre de carpeta de enlaces directos y de AllItems.aspx', () => {
  assert.equal(graph.nombreCarpetaDesdeUrlSharePoint('https://tenant.sharepoint.com/sites/CEMAHOME/Documentos%20compartidos/CEFI/Proyectos%20Exterior/26104%20-%20Cliente'), '26104 - Cliente');
  assert.equal(graph.nombreCarpetaDesdeUrlSharePoint('https://firplaksa.sharepoint.com/sites/CEMAHOME/Documentos%20compartidos/Forms/AllItems.aspx?id=%2Fsites%2FCEMAHOME%2FDocumentos%20compartidos%2FCEFI%2FProyectos%20Exterior%2F26104%20-%20Cliente'), '26104 - Cliente');
  assert.equal(graph.nombreCarpetaDesdeUrlSharePoint('https://tenant.sharepoint.com/sites/CEMAHOME/Forms/AllItems.aspx'), null);
  assert.equal(graph.nombreCarpetaDesdeUrlSharePoint('http://tenant.sharepoint.com/sites/carpeta'), null);
});

test('verifica por drive_item_id y solo marca ausente cuando Graph confirma 404', async () => {
  const fetcher = (async (input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url.includes('login.microsoftonline.com')) return json(200, { access_token: 'token-test' });
    if (url.includes('/items/sigue?')) return json(200, { id: 'sigue', name: 'Carpeta', folder: {}, parentReference: { id: 'base-test' } });
    if (url.includes('/items/borrada?')) return json(404, { error: { code: 'itemNotFound' } });
    if (url.includes('/items/error?')) return json(403, { error: { code: 'accessDenied' } });
    throw new Error('URL de prueba inesperada');
  }) as typeof fetch;
  const result = await graph.verificarCarpetasSharePoint(config, [
    { pipelineId: 'a', url: 'https://tenant.sharepoint.com/sites/x', driveItemId: 'sigue' },
    { pipelineId: 'b', url: 'https://tenant.sharepoint.com/sites/y', driveItemId: 'borrada' },
    { pipelineId: 'c', url: 'https://tenant.sharepoint.com/sites/z', driveItemId: 'error' },
  ], fetcher);
  assert.deepEqual(result.ausentes, ['b']);
  assert.deepEqual(result.noVerificadas, ['c']);
});

test('el caso 26106 con enlace directo y drive_item_id se confirma ausente con un 404 de Graph', async () => {
  const url26106 = 'https://firplaksa.sharepoint.com/sites/CEMAHOME/Documentos%20compartidos/CEFI/Proyectos%20Exterior/26106%20-%20ARPRO%20ARQUITECTOS%20INGENIEROS%20S.A%20-%20NOMAD%20CABRERA';
  assert.equal(graph.nombreCarpetaDesdeUrlSharePoint(url26106), '26106 - ARPRO ARQUITECTOS INGENIEROS S.A - NOMAD CABRERA');
  const calls: string[] = [];
  const fetcher = (async (input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    calls.push(url);
    if (url.includes('login.microsoftonline.com')) return json(200, { access_token: 'token-test' });
    if (url.includes('/drives/drive-test/items/01OVMNJ5MA4BIQ7NHCUNFZ4QQ2XIKVI66T?')) return json(404, { error: { code: 'itemNotFound' } });
    throw new Error('URL de prueba inesperada');
  }) as typeof fetch;
  const result = await graph.verificarCarpetasSharePoint(config, [
    { pipelineId: '4b559cc4-a307-46cd-876c-142843da6d23', url: url26106, driveItemId: '01OVMNJ5MA4BIQ7NHCUNFZ4QQ2XIKVI66T' },
  ], fetcher);
  assert.deepEqual(result, { ausentes: ['4b559cc4-a307-46cd-876c-142843da6d23'], noVerificadas: [] });
  assert.equal(calls.filter((url) => url.includes('/drives/drive-test/items/01OVMNJ5MA4BIQ7NHCUNFZ4QQ2XIKVI66T?')).length, 1);
});

test('verifica enlaces históricos por el nombre de la carpeta contra la carpeta padre una sola vez', async () => {
  const calls: string[] = [];
  const fetcher = (async (input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    calls.push(url);
    if (url.includes('login.microsoftonline.com')) return json(200, { access_token: 'token-test' });
    if (url.includes('/items/base-test/children?')) return json(200, { value: [{ id: 'ok', name: '26104 - Colpatria  - Bambue ET II', folder: {} }] });
    throw new Error('URL de prueba inesperada');
  }) as typeof fetch;
  const result = await graph.verificarCarpetasSharePoint(config, [
    { pipelineId: 'existe', url: 'https://firplaksa.sharepoint.com/sites/CEMAHOME/Documentos%20compartidos/Forms/AllItems.aspx?id=%2Fsites%2FCEMAHOME%2FDocumentos%20compartidos%2FCEFI%2FProyectos%20Exterior%2F26104%20-%20Colpatria%20%20-%20Bambue%20ET%20II', driveItemId: null },
    { pipelineId: 'falta', url: 'https://tenant.sharepoint.com/sites/CEMAHOME/Documentos%20compartidos/CEFI/Proyectos%20Exterior/26105%20-%20Borrada', driveItemId: null },
  ], fetcher);
  assert.deepEqual(result.ausentes, ['falta']);
  assert.equal(calls.filter((url) => url.includes('/items/base-test/children?')).length, 1);
});

test('si Graph no permite listar la carpeta padre no marca las carpetas como eliminadas', async () => {
  const fetcher = (async (input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url.includes('login.microsoftonline.com')) return json(200, { access_token: 'token-test' });
    if (url.includes('/items/base-test/children?')) return json(403, { error: { code: 'accessDenied' } });
    throw new Error('URL de prueba inesperada');
  }) as typeof fetch;
  const result = await graph.verificarCarpetasSharePoint(config, [
    { pipelineId: 'a', url: 'https://tenant.sharepoint.com/sites/CEMAHOME/Documentos%20compartidos/CEFI/Proyectos%20Exterior/26105%20-%20Borrada', driveItemId: null },
  ], fetcher);
  assert.deepEqual(result.ausentes, []);
  assert.deepEqual(result.noVerificadas, ['a']);
});
