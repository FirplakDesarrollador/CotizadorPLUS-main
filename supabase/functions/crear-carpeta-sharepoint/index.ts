// Deno resolves this npm: specifier at runtime; Node's TypeScript checker uses
// the package types from node_modules for the matching API surface.
declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (request: Request) => Response | Promise<Response>): void;
};

const supabaseModuleSpecifier = 'npm:@supabase/supabase-js@2';
const { createClient } = await import(supabaseModuleSpecifier) as typeof import('@supabase/supabase-js');
const sharepointModuleSpecifier = '../_shared/sharepoint.ts';
const { crearJerarquiaSharePoint, validarUrlSharePoint } = await import(sharepointModuleSpecifier) as typeof import('../_shared/sharepoint');
export {};

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function jsonResponse(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
}

function failCode(error: unknown): string {
  const message = error instanceof Error ? error.message : 'Error desconocido';
  return message.replace(/[^\p{L}\p{N} .,():_/-]/gu, '').slice(0, 300);
}

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return jsonResponse(405, { error: 'Método no permitido.' });
  const authorization = request.headers.get('Authorization');
  const token = authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return jsonResponse(401, { error: 'Autenticación requerida.' });

  let pipelineId = '';
  let ownerId = '';
  let operationClaimed = false;
  const url = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !anonKey || !serviceKey) return jsonResponse(500, { error: 'Configuración interna de Supabase incompleta.' });
  const authClient = createClient(url, anonKey, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false, autoRefreshToken: false } });
  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  try {
    const { data: { user }, error: authError } = await authClient.auth.getUser(token);
    if (authError || !user || !user.email || !user.email_confirmed_at) return jsonResponse(401, { error: 'Se requiere un usuario autenticado con correo verificado.' });
    ownerId = user.id;
    const body = await request.json().catch(() => null) as { pipelineId?: unknown } | null;
    pipelineId = typeof body?.pipelineId === 'string' ? body.pipelineId : '';
    if (!/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(pipelineId)) return jsonResponse(400, { error: 'Identificador de registro inválido.' });

    const { data: record, error: recordError } = await admin.from('cot_pipeline')
      .select('id,codigo,nombre_proyecto,cliente,creado_por,link_carpeta_sharepoint')
      .eq('id', pipelineId).maybeSingle();
    if (recordError || !record || record.creado_por !== ownerId) return jsonResponse(403, { error: 'Registro no encontrado o no autorizado.' });
    const { data: eligibility, error: eligibilityError } = await admin.from('cot_pipeline_sharepoint_operaciones')
      .select('pipeline_id,creado_por,estado,drive_item_id,carpeta_url').eq('pipeline_id', pipelineId).maybeSingle();
    if (eligibilityError || !eligibility || eligibility.creado_por !== ownerId) return jsonResponse(409, { error: 'El registro no es elegible para crear carpeta.' });

    const { data: claimRows, error: claimError } = await admin.rpc('cot_claim_pipeline_sharepoint', { p_pipeline_id: pipelineId, p_owner: ownerId });
    if (claimError) throw new Error('No fue posible reclamar la operación SharePoint.');
    const claim = Array.isArray(claimRows) ? claimRows[0] : null;
    if (!claim?.claimed) {
      if (claim?.estado === 'creada' && validarUrlSharePoint(claim.carpeta_url)) return jsonResponse(200, { ok: true, url: claim.carpeta_url, existente: true });
      return jsonResponse(202, { ok: false, pendiente: true, error: 'La operación ya está en curso.' });
    }
    operationClaimed = true;

    if (claim.drive_item_id && claim.carpeta_url && validarUrlSharePoint(claim.carpeta_url)) {
      const { error } = await admin.rpc('cot_complete_pipeline_sharepoint', { p_pipeline_id: pipelineId, p_owner: ownerId, p_url: claim.carpeta_url });
      if (error) throw new Error('No fue posible finalizar el enlace guardado.');
      return jsonResponse(200, { ok: true, url: claim.carpeta_url, existente: true });
    }

    const tenantId = Deno.env.get('MS_TENANT_ID');
    const clientId = Deno.env.get('MS_CLIENT_ID');
    const clientSecret = Deno.env.get('MS_CLIENT_SECRET');
    const siteId = Deno.env.get('SHAREPOINT_SITE_ID');
    const driveId = Deno.env.get('SHAREPOINT_DRIVE_ID');
    const parentFolderId = Deno.env.get('SHAREPOINT_FOLDER_ID');
    if (!tenantId || !clientId || !clientSecret || !siteId || !driveId || !parentFolderId) {
      const faltantes = [
        ['MS_TENANT_ID', tenantId], ['MS_CLIENT_ID', clientId], ['MS_CLIENT_SECRET', clientSecret],
        ['SHAREPOINT_SITE_ID', siteId], ['SHAREPOINT_DRIVE_ID', driveId], ['SHAREPOINT_FOLDER_ID', parentFolderId],
      ].filter(([, value]) => !value).map(([name]) => name);
      throw new Error(`Configuración Microsoft Graph incompleta. Faltan: ${faltantes.join(', ')}.`);
    }
    const folder = await crearJerarquiaSharePoint(
      { tenantId, clientId, clientSecret, siteId, driveId, parentFolderId }, user.email,
      { referencia: record.codigo, proyecto: record.nombre_proyecto, cliente: record.cliente },
      fetch, claim.drive_item_id ?? null,
    );
    if (!folder.id || !validarUrlSharePoint(folder.webUrl)) throw new Error('Microsoft Graph no devolvió una URL válida.');
    const { error: itemError } = await admin.rpc('cot_record_pipeline_sharepoint_item', {
      p_pipeline_id: pipelineId, p_owner: ownerId, p_drive_item_id: folder.id, p_url: folder.webUrl,
    });
    if (itemError) throw new Error('No fue posible registrar el identificador de la carpeta.');
    const { error: completeError } = await admin.rpc('cot_complete_pipeline_sharepoint', {
      p_pipeline_id: pipelineId, p_owner: ownerId, p_url: folder.webUrl,
    });
    if (completeError) throw new Error('No fue posible guardar el enlace en Pipeline.');
    return jsonResponse(200, { ok: true, url: folder.webUrl });
  } catch (error) {
    const safeError = failCode(error);
    if (pipelineId && ownerId) {
      if (operationClaimed) {
        try {
          await admin.rpc('cot_fail_pipeline_sharepoint', { p_pipeline_id: pipelineId, p_owner: ownerId, p_error: safeError });
        } catch {
          // Preserve the Graph failure response if recording the failure also fails.
        }
      }
    }
    console.error('Fallo en crear-carpeta-sharepoint', { operation: pipelineId || 'sin-id', error: safeError });
    return jsonResponse(502, { ok: false, error: safeError || 'El registro se guardó, pero la carpeta SharePoint no quedó confirmada.' });
  }
});
