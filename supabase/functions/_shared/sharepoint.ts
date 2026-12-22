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

function graphMessage(response: Response, data: Record<string, unknown> | null, action: string): Error {
  const graphError = data?.error && typeof data.error === 'object' ? data.error as Record<string, unknown> : null;
  const code = typeof graphError?.code === 'string' ? graphError.code : '';
  // Omit Graph messages from logs because providers can echo request details.
  return new Error(`Microsoft Graph ${action} (HTTP ${response.status}${code ? `, ${code}` : ''}).`);
}

export async function crearJerarquiaSharePoint(
  config: GraphConfig,
  emailVerificado: string,
  entrada: EntradaCarpetaSharePoint,
  fetcher: typeof fetch = fetch,
  existingProjectItemId: string | null = null,
  opciones: { usarCarpetaCorreo?: boolean } = {},
): Promise<GraphFolder> {
  const projectName = nombreCarpetaSharePoint(entrada);
  if (!projectName) throw new Error('El registro no tiene una referencia válida.');
  const usarCarpetaCorreo = opciones.usarCarpetaCorreo !== false;
  const email = emailVerificado.trim().toLocaleLowerCase('en-US');
  const userFolderName = sanearSegmento(email, 'usuario');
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
  const drives = await graph(`https://graph.microsoft.com/v1.0/sites/${encodeURIComponent(config.siteId)}/drives?$select=id`);
  const siteDrives = Array.isArray(drives.data?.value) ? drives.data.value as Array<{ id?: unknown }> : [];
  if (!drives.response.ok) throw graphMessage(drives.response, drives.data, 'no pudo validar la biblioteca configurada');
  if (!siteDrives.some((drive) => drive.id === config.driveId)) throw new Error('La biblioteca configurada no pertenece al sitio seleccionado.');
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
      // Re-list after conflict to handle two concurrent creators of the same
      // per-user folder. Project folder ownership is checked by its operation row.
      if (created.response.status === 409) {
        const items = await listFolders(parentId);
        const match = items.find((item) => item.name === name && item.folder && typeof item.id === 'string');
        if (match && reuseExisting) return { id: String(match.id), name, webUrl: typeof match.webUrl === 'string' ? match.webUrl : null, parentId };
      }
      throw graphMessage(created.response, created.data, 'no pudo crear la carpeta');
    }
    return { id: String(created.data.id), name, webUrl: typeof created.data.webUrl === 'string' ? created.data.webUrl : null, parentId };
  };

  let parentId = config.parentFolderId;
  if (usarCarpetaCorreo) {
    const userFolder = await folderChild(config.parentFolderId, userFolderName, true);
    parentId = userFolder.id;
  }
  if (existingProjectItemId) {
    const existing = await graph(`https://graph.microsoft.com/v1.0/drives/${encodeURIComponent(config.driveId)}/items/${encodeURIComponent(existingProjectItemId)}?$select=id,name,webUrl,parentReference,folder`);
    const item = existing.data as GraphItem | null;
    if (!existing.response.ok || item?.id !== existingProjectItemId || item.name !== projectName || item.parentReference?.id !== parentId || !item.folder) {
      throw new Error('La carpeta previamente asociada ya no coincide con el registro.');
    }
    return { id: existingProjectItemId, name: projectName, webUrl: typeof item.webUrl === 'string' ? item.webUrl : null, parentId };
  }
  return await folderChild(parentId, projectName, false);
}

export function validarUrlSharePoint(value: string | null): value is string {
  if (!value) return false;
  try { const parsed = new URL(value); return parsed.protocol === 'https:' && /sharepoint\.com$/i.test(parsed.hostname); }
  catch { return false; }
}
