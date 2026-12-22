import { createClient } from 'npm:@supabase/supabase-js@2';
import { crearJerarquiaSharePoint, validarUrlSharePoint, verificarCarpetasSharePoint } from '../_shared/sharepoint.ts';

declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (request: Request) => Response | Promise<Response>): void;
};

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
  let operationOwnerId = '';
  let operationClaimed = false;
  let accion: 'crear' | 'verificar' = 'crear';
  const url = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !anonKey || !serviceKey) return jsonResponse(500, { error: 'Configuración interna de Supabase incompleta.' });
  const authClient = createClient(url, anonKey, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false, autoRefreshToken: false } });
  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  try {
    const { data: { user }, error: authError } = await authClient.auth.getUser(token);
    if (authError || !user || !user.email || !user.email_confirmed_at) return jsonResponse(401, { error: 'Se requiere un usuario autenticado con correo verificado.' });
    const body = await request.json().catch(() => null) as { pipelineId?: unknown; accion?: unknown; pipelineIds?: unknown } | null;
    accion = body?.accion === 'verificar' ? 'verificar' : 'crear';
    if (accion === 'verificar') {
      if (!Array.isArray(body?.pipelineIds) || body.pipelineIds.length > 50
        || body.pipelineIds.some((id: unknown) => typeof id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(id))) {
        return jsonResponse(400, { error: 'Identificadores de registro inválidos.' });
      }
      const ids = [...new Set(body.pipelineIds as string[])];
      if (!ids.length) return jsonResponse(200, { ok: true, ausentes: [] });
      const { data: records, error: recordsError } = await admin.from('cot_pipeline')
        .select('id,link_carpeta_sharepoint').in('id', ids);
      if (recordsError) throw new Error('No fue posible consultar los registros del Pipeline.');
      const { data: operations, error: operationsError } = await admin.from('cot_pipeline_sharepoint_operaciones')
        .select('*').in('pipeline_id', ids);
      if (operationsError) throw new Error('No fue posible consultar las operaciones SharePoint.');
      const operationsById = new Map<string, Record<string, unknown>>();
      for (const operation of (operations ?? []) as Array<Record<string, unknown>>) {
        if (typeof operation.pipeline_id === 'string') operationsById.set(operation.pipeline_id, operation);
      }
      const pendientes: Array<{ pipelineId: string; url: string; driveItemId: string | null }> = [];
      for (const record of (records ?? []) as Array<Record<string, unknown>>) {
        if (typeof record.id !== 'string' || typeof record.link_carpeta_sharepoint !== 'string'
          || !validarUrlSharePoint(record.link_carpeta_sharepoint)) continue;
        const driveItemId = operationsById.get(record.id)?.drive_item_id;
        pendientes.push({
          pipelineId: record.id,
          url: record.link_carpeta_sharepoint,
          driveItemId: typeof driveItemId === 'string' ? driveItemId : null,
        });
      }
      if (!pendientes.length) return jsonResponse(200, { ok: true, ausentes: [] });
      const tenantId = Deno.env.get('MS_TENANT_ID');
      const clientId = Deno.env.get('MS_CLIENT_ID');
      const clientSecret = Deno.env.get('MS_CLIENT_SECRET');
      const driveId = Deno.env.get('SHAREPOINT_DRIVE_ID');
      const parentFolderId = Deno.env.get('SHAREPOINT_FOLDER_ID');
      if (!tenantId || !clientId || !clientSecret || !driveId || !parentFolderId) {
        const faltantes = [
          ['MS_TENANT_ID', tenantId], ['MS_CLIENT_ID', clientId], ['MS_CLIENT_SECRET', clientSecret],
          ['SHAREPOINT_DRIVE_ID', driveId], ['SHAREPOINT_FOLDER_ID', parentFolderId],
        ].filter(([, value]) => !value).map(([name]) => name);
        throw new Error(`Configuración Microsoft Graph incompleta. Faltan: ${faltantes.join(', ')}.`);
      }
      const verificacion = await verificarCarpetasSharePoint(
        { tenantId, clientId, clientSecret, driveId, parentFolderId }, pendientes, fetch,
      );
      const ausentes: string[] = [];
      for (const id of verificacion.ausentes) {
        const record = pendientes.find((item) => item.pipelineId === id);
        if (!record) continue;
        const operation = operationsById.get(id);
        if (operation) {
          const { error: resetError } = await admin.from('cot_pipeline_sharepoint_operaciones')
            .update({
              estado: 'pendiente', intentos: 0, bloqueo_hasta: null, drive_item_id: null,
              carpeta_url: null, ultimo_error: null, updated_at: new Date().toISOString(),
            })
            .eq('pipeline_id', id);
          if (resetError) {
            console.error('No se pudo reiniciar la operación SharePoint', { pipelineId: id });
            continue;
          }
        }
        const { data: cleared, error: clearError } = await admin.from('cot_pipeline')
          .update({ link_carpeta_sharepoint: null })
          .eq('id', id)
          .eq('link_carpeta_sharepoint', record.url)
          .select('id');
        if (clearError || !Array.isArray(cleared) || !cleared.length) {
          if (operation) {
            const { error: restoreError } = await admin.from('cot_pipeline_sharepoint_operaciones')
              .update({
                estado: operation.estado, intentos: operation.intentos, bloqueo_hasta: operation.bloqueo_hasta,
                drive_item_id: operation.drive_item_id, carpeta_url: operation.carpeta_url,
                ultimo_error: operation.ultimo_error, updated_at: operation.updated_at,
              })
              .eq('pipeline_id', id)
              .eq('estado', 'pendiente')
              .is('drive_item_id', null);
            if (restoreError) console.error('No se pudo restaurar la operación SharePoint', { pipelineId: id });
          }
          continue;
        }
        ausentes.push(id);
      }
      return jsonResponse(200, { ok: true, ausentes });
    }
    pipelineId = typeof body?.pipelineId === 'string' ? body.pipelineId : '';
    if (!/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(pipelineId)) return jsonResponse(400, { error: 'Identificador de registro inválido.' });

    const { data: record, error: recordError } = await admin.from('cot_pipeline')
      .select('id,codigo,nombre_proyecto,cliente,creado_por,link_carpeta_sharepoint')
      .eq('id', pipelineId).maybeSingle();
    if (recordError || !record || typeof record.creado_por !== 'string') return jsonResponse(403, { error: 'Registro no encontrado o no autorizado.' });
    if (record.creado_por !== user.id) {
      const { data: profile, error: profileError } = await admin.from('cot_perfiles')
        .select('rol').eq('user_id', user.id).maybeSingle();
      if (profileError) throw new Error('No fue posible validar los permisos del usuario.');
      if (profile?.rol !== 'admin') return jsonResponse(403, { error: 'Registro no encontrado o no autorizado.' });
    }
    if (typeof record.link_carpeta_sharepoint === 'string' && validarUrlSharePoint(record.link_carpeta_sharepoint)) {
      return jsonResponse(200, { ok: true, url: record.link_carpeta_sharepoint, existente: true });
    }

    operationOwnerId = record.creado_por;
    const eligibilityQuery = () => admin.from('cot_pipeline_sharepoint_operaciones')
      .select('pipeline_id,creado_por,estado,drive_item_id,carpeta_url')
      .eq('pipeline_id', pipelineId).maybeSingle();
    const initialEligibility = await eligibilityQuery();
    if (initialEligibility.error) throw new Error('No fue posible consultar la operación SharePoint.');
    let eligibility = initialEligibility.data;
    if (eligibility && eligibility.creado_por !== operationOwnerId) return jsonResponse(409, { error: 'El registro no es elegible para crear carpeta.' });
    if (!eligibility) {
      // Historical Pipeline rows have no ledger entry. Authorized manual creation
      // enables one lazily so the atomic claim and completion stay in the RPCs.
      const { error: insertError } = await admin.from('cot_pipeline_sharepoint_operaciones')
        .insert({ pipeline_id: pipelineId, creado_por: operationOwnerId });
      if (insertError && insertError.code !== '23505') throw new Error('No fue posible habilitar la operación SharePoint.');
      const reread = await eligibilityQuery();
      if (reread.error || !reread.data || reread.data.creado_por !== operationOwnerId) {
        return jsonResponse(409, { error: 'El registro no es elegible para crear carpeta.' });
      }
      eligibility = reread.data;
    }

    const { data: claimRows, error: claimError } = await admin.rpc('cot_claim_pipeline_sharepoint', { p_pipeline_id: pipelineId, p_owner: operationOwnerId });
    if (claimError) throw new Error('No fue posible reclamar la operación SharePoint.');
    const claim = Array.isArray(claimRows) ? claimRows[0] : null;
    if (!claim?.claimed) {
      if (claim?.estado === 'creada' && validarUrlSharePoint(claim.carpeta_url)) return jsonResponse(200, { ok: true, url: claim.carpeta_url, existente: true });
      return jsonResponse(202, { ok: false, pendiente: true, error: 'La operación ya está en curso.' });
    }
    operationClaimed = true;

    if (claim.drive_item_id && claim.carpeta_url && validarUrlSharePoint(claim.carpeta_url)) {
      const { error } = await admin.rpc('cot_complete_pipeline_sharepoint', { p_pipeline_id: pipelineId, p_owner: operationOwnerId, p_url: claim.carpeta_url });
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
      p_pipeline_id: pipelineId, p_owner: operationOwnerId, p_drive_item_id: folder.id, p_url: folder.webUrl,
    });
    if (itemError) throw new Error('No fue posible registrar el identificador de la carpeta.');
    const { error: completeError } = await admin.rpc('cot_complete_pipeline_sharepoint', {
      p_pipeline_id: pipelineId, p_owner: operationOwnerId, p_url: folder.webUrl,
    });
    if (completeError) throw new Error('No fue posible guardar el enlace en Pipeline.');
    return jsonResponse(200, { ok: true, url: folder.webUrl });
  } catch (error) {
    const safeError = failCode(error);
    if (accion === 'crear' && pipelineId && operationOwnerId) {
      if (operationClaimed) {
        try {
          await admin.rpc('cot_fail_pipeline_sharepoint', { p_pipeline_id: pipelineId, p_owner: operationOwnerId, p_error: safeError });
        } catch {
          // Preserve the Graph failure response if recording the failure also fails.
        }
      }
    }
    console.error('Fallo en crear-carpeta-sharepoint', { operation: pipelineId || 'sin-id', accion, error: safeError });
    const prefijo = accion === 'verificar' ? 'No se pudo verificar la carpeta SharePoint' : 'No se pudo crear la carpeta SharePoint';
    return jsonResponse(502, { ok: false, error: safeError ? `${prefijo}: ${safeError}` : `${prefijo}.` });
  }
});
