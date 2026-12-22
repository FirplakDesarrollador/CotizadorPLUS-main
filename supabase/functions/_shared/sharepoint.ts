export type EntradaCarpetaSharePoint = {
  referencia: string | null;
  proyecto: string | null;
  cliente: string | null;
};

const INVALID_FOLDER_CHARS = /["*:<>?/\\|\u0000-\u001F\u007F]/g;
const MAX_FOLDER_NAME = 255;

function sanearSegmento(valor: string | null | undefined, respaldo: string): string {
  const limpio = String(valor ?? '').normalize('NFC').replace(INVALID_FOLDER_CHARS, ' ')
    .replace(/\s+/g, ' ').trim().replace(/[.\s]+$/g, '');
  return limpio && limpio !== '.' && limpio !== '..' ? limpio : respaldo;
}

export function nombreCarpetaSharePoint(entrada: EntradaCarpetaSharePoint): string | null {
  const referencia = sanearSegmento(entrada.referencia, '');
  if (!referencia) return null;
  const proyecto = sanearSegmento(entrada.proyecto, 'Sin proyecto');
  const cliente = sanearSegmento(entrada.cliente, 'Sin cliente');
  const nombre = `${referencia} - ${proyecto} - ${cliente}`.slice(0, MAX_FOLDER_NAME).replace(/[.\s]+$/g, '');
  return nombre || 'Sin nombre';
}

export type GraphConfig = { tenantId: string; clientId: string; clientSecret: string; siteId: string; driveId: string; parentFolderId: string };
export type GraphFolder = { id: string; name: string; webUrl: string | null; parentId: string | null };

type GraphItem = { id?: unknown; name?: unknown; webUrl?: unknown; parentReference?: { id?: unknown }; folder?: unknown };
type GraphResponse = { response: Response; data: Record<string, unknown> | null };

async function json(response: Response): Promise<Record<string, unknown> | null> {
  try { const value = await response.json(); return value && typeof value === 'object' ? value as Record<string, unknown> : null; }
  catch { return null; }
}

export function normalizarSiteIdSharePoint(valor: string): string {
  const raw = valor.trim();
  if (!raw) return raw;
  try {
    const url = new URL(raw);
    if (url.protocol === 'https:' && /(?:^|\.)sharepoint\.com$/i.test(url.hostname)) {
      const path = decodeURIComponent(url.pathname).replace(/\/+$/, '');
      return !path || path === '/' ? url.hostname : `${url.hostname}:${path.startsWith('/') ? path : `/${path}`}`;
    }
  } catch {
    // El valor ya es un identificador de sitio, no una URL.
  }
  return raw;
}

function encodeSiteIdSharePoint(siteId: string): string {
  const separator = siteId.indexOf(':/');
  if (separator === -1) return encodeURIComponent(siteId);
  const host = siteId.slice(0, separator);
  const path = siteId.slice(separator + 2).split('/').filter(Boolean).map(encodeURIComponent).join('/');
  return `${encodeURIComponent(host)}:/${path}`;
}

function graphMessage(response: Response, data: Record<string, unknown> | null, action: string): Error {
  const graphError = data?.error && typeof data.error === 'object' ? data.error as Record<string, unknown> : null;
  const code = typeof graphError?.code === 'string' ? graphError.code : '';
  // Omit Graph messages from logs because providers can echo request details.
  const base = `Microsoft Graph ${action} (HTTP ${response.status}${code ? `, ${code}` : ''}).`;
  if (response.status === 401 || /invalid_client|unauthorized/i.test(code)) {
    return new Error(`${base} Revisa MS_TENANT_ID, MS_CLIENT_ID y MS_CLIENT_SECRET del registro de aplicación.`);
  }
  if (response.status === 403 || /accessdenied|authorization_requestdenied/i.test(code)) {
    return new Error(`${base} La aplicación no tiene permiso sobre el sitio o la biblioteca. Concede Files.ReadWrite.All o Sites.ReadWrite.All de aplicación con consentimiento de administrador, o Sites.Selected con escritura en el sitio.`);
  }
  if (response.status === 404 || /itemnotfound|invalidrequest/i.test(code)) {
    return new Error(`${base} Revisa SHAREPOINT_SITE_ID, SHAREPOINT_DRIVE_ID y SHAREPOINT_FOLDER_ID.`);
  }
  return new Error(base);
}

export async function crearJerarquiaSharePoint(
  config: GraphConfig,
  emailVerificado: string,
  entrada: EntradaCarpetaSharePoint,
  fetcher: typeof fetch = fetch,
  existingProjectItemId: string | null = null,
): Promise<GraphFolder> {
  const projectName = nombreCarpetaSharePoint(entrada);
  if (!projectName) throw new Error('El registro no tiene una referencia válida.');
  // El correo se conserva en la firma por compatibilidad con la Edge Function;
  // la carpeta del proyecto se crea directo en SHAREPOINT_FOLDER_ID.
  void emailVerificado;
  const tokenResponse = await fetcher(`https://login.microsoftonline.com/${encodeURIComponent(config.tenantId)}/oauth2/v2.0/token`, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams({ client_id: config.clientId, client_secret: config.clientSecret, scope: 'https://graph.microsoft.com/.default', grant_type: 'client_credentials' }),
  });
  const tokenData = await json(tokenResponse);
  if (!tokenResponse.ok || typeof tokenData?.access_token !== 'string') throw graphMessage(tokenResponse, tokenData, 'no pudo autenticar');
  const token = tokenData.access_token;
  const graph = async (url: string, init?: RequestInit): Promise<GraphResponse> => {
    const response = await fetcher(url, { ...init, headers: { Accept: 'application/json', Authorization: `Bearer ${token}`, ...(init?.body ? { 'Content-Type': 'application/json' } : {}) } });
    return { response, data: await json(response) };
  };
  const siteId = normalizarSiteIdSharePoint(config.siteId);
  const drives = await graph(`https://graph.microsoft.com/v1.0/sites/${encodeSiteIdSharePoint(siteId)}/drives?$select=id`);
  const siteDrives = Array.isArray(drives.data?.value) ? drives.data.value as Array<{ id?: unknown }> : [];
  if (drives.response.ok) {
    if (!siteDrives.some((drive) => drive.id === config.driveId)) throw new Error('La biblioteca configurada no pertenece al sitio seleccionado.');
  } else {
    // Las carpetas se crean con driveId. Si Graph niega listar las bibliotecas
    // del sitio, se confirma que la carpeta padre configurada sí es accesible.
    const parent = await graph(`https://graph.microsoft.com/v1.0/drives/${encodeURIComponent(config.driveId)}/items/${encodeURIComponent(config.parentFolderId)}?$select=id,folder,parentReference`);
    const parentDriveId = parent.data?.parentReference && typeof parent.data.parentReference === 'object'
      ? (parent.data.parentReference as { driveId?: unknown }).driveId
      : undefined;
    if (!parent.response.ok || !parent.data?.folder) {
      throw graphMessage(
        parent.response.ok ? drives.response : parent.response,
        parent.response.ok ? drives.data : parent.data,
        parent.response.ok ? 'no pudo validar la biblioteca configurada' : 'no pudo leer la carpeta padre configurada',
      );
    }
    if (typeof parentDriveId === 'string' && parentDriveId !== config.driveId) {
      throw new Error('La carpeta padre no pertenece a la biblioteca configurada.');
    }
  }
  const listFolders = async (parentId: string): Promise<GraphItem[]> => {
    const items: GraphItem[] = [];
    let nextUrl: string | null = `https://graph.microsoft.com/v1.0/drives/${encodeURIComponent(config.driveId)}/items/${encodeURIComponent(parentId)}/children?$select=id,name,webUrl,parentReference,folder`;
    for (let page = 0; nextUrl && page < 100; page += 1) {
      if (new URL(nextUrl).hostname !== 'graph.microsoft.com') throw new Error('Graph devolvió una paginación no confiable.');
      const listed = await graph(nextUrl);
      if (!listed.response.ok) throw graphMessage(listed.response, listed.data, 'no pudo consultar carpetas');
      if (Array.isArray(listed.data?.value)) items.push(...listed.data.value as GraphItem[]);
      nextUrl = typeof listed.data?.['@odata.nextLink'] === 'string' ? listed.data['@odata.nextLink'] : null;
    }
    if (nextUrl) throw new Error('La lista de carpetas excede el límite de páginas.');
    return items;
  };
  const folderChild = async (parentId: string, name: string, reuseExisting: boolean): Promise<GraphFolder> => {
    const listUrl = `https://graph.microsoft.com/v1.0/drives/${encodeURIComponent(config.driveId)}/items/${encodeURIComponent(parentId)}/children`;
    const children = await listFolders(parentId);
    const existing = children.find((item) => item.name === name && item.folder && typeof item.id === 'string');
    if (existing) {
      if (!reuseExisting) throw new Error('Conflicto de nombre: carpeta existente sin asociación verificable al registro.');
      return { id: String(existing.id), name, webUrl: typeof existing.webUrl === 'string' ? existing.webUrl : null, parentId };
    }
    const created = await graph(listUrl.split('?')[0]!, {
      method: 'POST', body: JSON.stringify({ name, folder: {}, '@microsoft.graph.conflictBehavior': 'fail' }),
    });
    if (!created.response.ok || !created.data || typeof created.data.id !== 'string') {
      // Re-list after conflict only when reuse is allowed. Project folder
      // ownership is checked by its operation row, not by a matching name.
      if (created.response.status === 409) {
        const items = await listFolders(parentId);
        const match = items.find((item) => item.name === name && item.folder && typeof item.id === 'string');
        if (match && reuseExisting) return { id: String(match.id), name, webUrl: typeof match.webUrl === 'string' ? match.webUrl : null, parentId };
      }
      throw graphMessage(created.response, created.data, 'no pudo crear la carpeta');
    }
    return { id: String(created.data.id), name, webUrl: typeof created.data.webUrl === 'string' ? created.data.webUrl : null, parentId };
  };

  if (existingProjectItemId) {
    const existing = await graph(`https://graph.microsoft.com/v1.0/drives/${encodeURIComponent(config.driveId)}/items/${encodeURIComponent(existingProjectItemId)}?$select=id,name,webUrl,parentReference,folder`);
    const item = existing.data as GraphItem | null;
    if (!existing.response.ok || item?.id !== existingProjectItemId || item.name !== projectName || item.parentReference?.id !== config.parentFolderId || !item.folder) {
      throw new Error('La carpeta previamente asociada ya no coincide con el registro.');
    }
    return { id: existingProjectItemId, name: projectName, webUrl: typeof item.webUrl === 'string' ? item.webUrl : null, parentId: config.parentFolderId };
  }
  return await folderChild(config.parentFolderId, projectName, false);
}

export type CarpetaSharePointAVerificar = {
  pipelineId: string;
  url: string;
  driveItemId: string | null;
};

export type ResultadoVerificacionSharePoint = {
  ausentes: string[];
  noVerificadas: string[];
};

function decodificarSegmento(valor: string): string {
  try { return decodeURIComponent(valor); } catch { return valor; }
}

export function nombreCarpetaDesdeUrlSharePoint(value: string): string | null {
  if (!validarUrlSharePoint(value)) return null;
  try {
    const url = new URL(value);
    const rawId = url.searchParams.get('id');
    let path = rawId ?? decodificarSegmento(url.pathname);
    if (/^https?:\/\//i.test(path)) {
      try { path = new URL(path).pathname; } catch { /* se conserva la ruta recibida */ }
    }
    const segments = path.split('/').map((part) => part.trim()).filter(Boolean);
    const name = segments.at(-1) ?? '';
    if (!name || /\.aspx$/i.test(name) || name === '.' || name === '..') return null;
    return name;
  } catch {
    return null;
  }
}

function normalizarNombreCarpetaSharePoint(value: string): string {
  return value.normalize('NFC').trim().toLocaleLowerCase('es');
}

function esNoEncontradoEnGraph(resultado: GraphResponse): boolean {
  const error = resultado.data?.error && typeof resultado.data.error === 'object'
    ? resultado.data.error as Record<string, unknown>
    : null;
  const code = typeof error?.code === 'string' ? error.code.toLowerCase() : '';
  return resultado.response.status === 404 || resultado.response.status === 410 || code === 'itemnotfound';
}

export async function verificarCarpetasSharePoint(
  config: Pick<GraphConfig, 'tenantId' | 'clientId' | 'clientSecret' | 'driveId' | 'parentFolderId'>,
  carpetas: CarpetaSharePointAVerificar[],
  fetcher: typeof fetch = fetch,
): Promise<ResultadoVerificacionSharePoint> {
  const ausentes: string[] = [];
  const noVerificadas: string[] = [];
  if (!carpetas.length) return { ausentes, noVerificadas };
  const tokenResponse = await fetcher(`https://login.microsoftonline.com/${encodeURIComponent(config.tenantId)}/oauth2/v2.0/token`, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams({ client_id: config.clientId, client_secret: config.clientSecret, scope: 'https://graph.microsoft.com/.default', grant_type: 'client_credentials' }),
  });
  const tokenData = await json(tokenResponse);
  if (!tokenResponse.ok || typeof tokenData?.access_token !== 'string') throw graphMessage(tokenResponse, tokenData, 'no pudo autenticar');
  const token = tokenData.access_token;
  const graph = async (url: string): Promise<GraphResponse> => {
    const response = await fetcher(url, { headers: { Accept: 'application/json', Authorization: `Bearer ${token}` } });
    return { response, data: await json(response) };
  };
  const itemUrl = (id: string) => `https://graph.microsoft.com/v1.0/drives/${encodeURIComponent(config.driveId)}/items/${encodeURIComponent(id)}?$select=id,name,webUrl,folder,parentReference`;
  let hijos: GraphItem[] | null | undefined;
  const cargarHijos = async (): Promise<GraphItem[] | null> => {
    if (hijos !== undefined) return hijos;
    const items: GraphItem[] = [];
    let nextUrl: string | null = `https://graph.microsoft.com/v1.0/drives/${encodeURIComponent(config.driveId)}/items/${encodeURIComponent(config.parentFolderId)}/children?$select=id,name,webUrl,parentReference,folder`;
    try {
      for (let page = 0; nextUrl && page < 100; page += 1) {
        if (new URL(nextUrl).hostname !== 'graph.microsoft.com') { hijos = null; return hijos; }
        const listed = await graph(nextUrl);
        if (!listed.response.ok) { hijos = null; return hijos; }
        if (Array.isArray(listed.data?.value)) items.push(...listed.data.value as GraphItem[]);
        nextUrl = typeof listed.data?.['@odata.nextLink'] === 'string' ? listed.data['@odata.nextLink'] : null;
      }
      if (nextUrl) { hijos = null; return hijos; }
      hijos = items;
    } catch {
      hijos = null;
    }
    return hijos;
  };

  for (const carpeta of carpetas) {
    if (carpeta.driveItemId) {
      const item = await graph(itemUrl(carpeta.driveItemId));
      if (item.response.ok) {
        if (item.data?.id === carpeta.driveItemId && item.data?.folder && typeof item.data.folder === 'object') continue;
        noVerificadas.push(carpeta.pipelineId);
      } else if (esNoEncontradoEnGraph(item)) {
        ausentes.push(carpeta.pipelineId);
      } else {
        noVerificadas.push(carpeta.pipelineId);
      }
      continue;
    }
    const nombre = nombreCarpetaDesdeUrlSharePoint(carpeta.url);
    if (!nombre) { noVerificadas.push(carpeta.pipelineId); continue; }
    const children = await cargarHijos();
    if (!children) { noVerificadas.push(carpeta.pipelineId); continue; }
    const esperado = normalizarNombreCarpetaSharePoint(nombre);
    const encontrado = children.some((child) => child.folder && typeof child.id === 'string'
      && typeof child.name === 'string' && normalizarNombreCarpetaSharePoint(child.name) === esperado);
    if (!encontrado) ausentes.push(carpeta.pipelineId);
  }
  return { ausentes, noVerificadas };
}

export function validarUrlSharePoint(value: string | null): value is string {
  if (!value) return false;
  try { const parsed = new URL(value); return parsed.protocol === 'https:' && /sharepoint\.com$/i.test(parsed.hostname); }
  catch { return false; }
}
