'use server';
import { revalidatePath } from 'next/cache';
import { getUserAndRole } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { obtenerCatalogoMesones } from '@/lib/cotizaciones';
import { CAMPO_MATERIAL_MESON, PRODUCTO_MESONES, CAMPOS_PIPELINE, DESCONOCIDO_PIPELINE, validarRegistroPipeline, validarUrlPipeline, validarFechaPipeline } from '@/lib/pipeline-campos';
import { CAMPOS_EXTRA_PIPELINE, NUMEROS_PIPELINE } from '@/lib/pipeline';
import { fechaBogota } from '@/lib/dashboard-cotizaciones';
import { ESTADOS_COTIZACION } from '@/lib/pipeline-estados';
import { notificarAdminsEnDesarrollo } from '@/lib/notificar-en-desarrollo';
export async function registrarPipelineAction(_prev: unknown, form: FormData): Promise<{ ok: boolean; error?: string; id?: string; sharepointWarning?: string }> {
  try {
    const { user } = await getUserAndRole();
    if (!user) throw new Error('No autenticado.');
    const requiereMaterial = form.getAll('productos').some(p => String(p).trim() === PRODUCTO_MESONES)
      && Boolean(String(form.get(CAMPO_MATERIAL_MESON) ?? '').trim());
    const materialesMeson = requiereMaterial ? (await obtenerCatalogoMesones()).materiales : [];
    const datos = validarRegistroPipeline(form, materialesMeson);
    const sb = await createClient();
    const { data: inserted, error } = await sb.rpc('cot_registrar_pipeline_cefi', {
      p_datos: { ...datos, fecha_ingreso: fechaBogota() },
    }).single();
    const data = inserted as { id?: string; codigo?: string | null } | null;
    if (error) {
      const codigo = typeof error.code === 'string' ? error.code : '';
      console.error('Error al guardar Registro CEFI', { codigo: codigo || 'sin-codigo' });
      if (codigo === 'PGRST202' || codigo === '42883') {
        throw new Error('Esta rama de Supabase todavía no tiene aplicada la migración 0293. No se guardó el registro; pide aplicar la migración en el backend de pruebas de esta rama.');
      }
      throw new Error(`No se pudo guardar el registro (código ${codigo || 'no disponible'}).`);
    }
    if (!data?.id) {
      throw new Error('No se pudo guardar el registro.');
    }
    let sharepointWarning: string | undefined;
    // Retry once after an invocation-level or Graph error. The Edge operation
    // ledger owns the atomic claim and makes this safe under concurrent calls.
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const { data: folderResult, error: folderError } = await sb.functions.invoke('crear-carpeta-sharepoint', {
        body: { pipelineId: data.id },
      });
      if (!folderError && folderResult?.ok === true) { sharepointWarning = undefined; break; }
      sharepointWarning = 'El registro se guardó, pero la carpeta SharePoint sigue pendiente. Puedes reintentar aquí.';
    }
    revalidatePath('/cotizaciones');
    return { ok: true, id: data.id, sharepointWarning };
  } catch (e) { return { ok: false, error: e instanceof Error ? e.message : 'No se pudo guardar.' }; }
}

export async function reintentarCarpetaPipelineAction(id: string): Promise<{ ok: boolean; url?: string; error?: string }> {
  try {
    const { user } = await getUserAndRole();
    if (!user) throw new Error('No autenticado.');
    const sb = await createClient();
    const { data, error } = await sb.functions.invoke('crear-carpeta-sharepoint', { body: { pipelineId: id } });
    if (error || data?.ok !== true) throw new Error('La carpeta sigue pendiente. Puedes volver a intentar más tarde.');
    revalidatePath('/cotizaciones');
    return { ok: true, url: typeof data.url === 'string' ? data.url : undefined };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'No se pudo reintentar la carpeta.' };
  }
}

export async function crearCarpetaPipelineAction(id: string): Promise<{ ok: boolean; url?: string; error?: string }> {
  try {
    const { user } = await getUserAndRole();
    if (!user) throw new Error('No autenticado.');
    const sb = await createClient();
    const { data, error } = await sb.functions.invoke('crear-carpeta-sharepoint', { body: { pipelineId: id, ubicacion: 'raiz' } });
    let detail = '';
    if (error) {
      const context = (error as { context?: unknown }).context;
      if (context && typeof (context as { json?: unknown }).json === 'function') {
        try {
          const body = await (context as Response).json() as { error?: unknown } | null;
          if (typeof body?.error === 'string') detail = body.error.slice(0, 300);
        } catch {
          // La respuesta de error no trae JSON; se usa el mensaje genérico.
        }
      }
    }
    const url = typeof data?.url === 'string' ? data.url : '';
    if (error || data?.ok !== true || !/^https:\/\/[^\s]+$/i.test(url)) {
      throw new Error(detail || (data?.ok !== true && typeof data?.error === 'string' ? data.error : '') || 'No se pudo crear la carpeta SharePoint.');
    }
    revalidatePath('/cotizaciones');
    return { ok: true, url };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'No se pudo crear la carpeta SharePoint.' };
  }
}

export async function eliminarPipelineAction(id: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const { user, rol } = await getUserAndRole();
    if (!user) throw new Error('No autenticado.');
    const sb = await createClient();
    const actual = await sb.from('cot_pipeline').select('id,creado_por').eq('id', id).maybeSingle();
    if (actual.error || !actual.data) throw new Error('No se encontró el registro del Pipeline.');
    if (actual.data.creado_por !== user.id && rol !== 'admin') throw new Error('No tienes permiso para eliminar esta oportunidad.');
    const { error } = await sb.from('cot_pipeline').delete().eq('id', id);
    if (error) throw new Error('No se pudo eliminar el registro del Pipeline.');
    revalidatePath('/cotizaciones');
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'No se pudo eliminar el registro.' };
  }
}

export async function editarPipelineAction(id: string, cambios: Record<string,string>) {
  try {
    const { user,rol }=await getUserAndRole(); if(!user)throw new Error('No autenticado.');
    const sb=await createClient();
    const actual=await sb.from('cot_pipeline').select('*').eq('id',id).single();
    if(actual.error || !actual.data || (actual.data.creado_por!==user.id && rol!=='admin')) throw new Error('No tienes permiso para editar esta oportunidad.');
    const permitidos=new Set([...CAMPOS_PIPELINE.map(c=>c.key),...CAMPOS_EXTRA_PIPELINE]);
    const desconocidos=new Set<string>(actual.data.campos_desconocidos??[]);
    const patch: Record<string,string|number|boolean|null>={};
    for(const [key,raw] of Object.entries(cambios)) {
      if(!permitidos.has(key))throw new Error('Campo no editable.');
      if(key==='link_carpeta_sharepoint')throw new Error('El enlace SharePoint solo lo actualiza la integración.');
      const value=String(raw).trim();if(value.length>10000)throw new Error('Texto demasiado largo.');
      if(value===DESCONOCIDO_PIPELINE){if(!CAMPOS_PIPELINE.find(c=>c.key===key)?.permiteDesconocido)throw new Error('Este campo requiere información conocida.');patch[key]=null;desconocidos.add(key);continue;}
      if(value)desconocidos.delete(key);
      if(key==='estado' && actual.data.cotizacion_id)throw new Error('El estado se cambia desde la cotización vinculada.');
      if(key==='estado' && !(ESTADOS_COTIZACION as readonly string[]).includes(value))throw new Error('Estado inválido.');
      if(key==='moneda' && !['COP','USD'].includes(value))throw new Error('Moneda inválida.');
      if(key==='tipo_cotizacion' && value && !['FIRPLAK','CEMA'].includes(value))throw new Error('Tipo de cotización inválido.');
      if(key==='pais' && (!value || value.length>100))throw new Error('País inválido.');
      if(key==='ciudad' && value.length>160)throw new Error('Ciudad demasiado larga.');
      if(!actual.data.origen_excel && ['cliente','fecha_ingreso'].includes(key) && !value)throw new Error('Cliente y fecha son obligatorios.');
      patch[key]=value||null;
      if(NUMEROS_PIPELINE.includes(key)){const n=value?Number(value):null;if(n!==null&&!Number.isFinite(n))throw new Error('Número inválido.');patch[key]=n;}
      if(['instalado','fase_cotizacion'].includes(key)){if(!['true','false'].includes(value))throw new Error('Valor booleano inválido.');patch[key]=value==='true';}
      if(key.startsWith('link_')||key==='adjunto_url')patch[key]=validarUrlPipeline(value);
      if(key.startsWith('fecha_'))patch[key]=validarFechaPipeline(value);
    }
    if(!Object.keys(patch).length)return {ok:true,row:actual.data};
    const entraEnDesarrollo=patch.estado==='en_desarrollo'&&actual.data.estado!=='en_desarrollo';
    const result=await sb.from('cot_pipeline').update({...patch,campos_desconocidos:[...desconocidos]}).eq('id',id).select('*').single();
    if(result.error)throw new Error('No se pudieron guardar los cambios.');
    const warning=entraEnDesarrollo?await notificarAdminsEnDesarrollo({cotizacionId:id,nombre:String(actual.data.nombre_proyecto??actual.data.cliente??'Oportunidad'),estadoAnterior:String(actual.data.estado)}):undefined;
    revalidatePath('/cotizaciones');return {ok:true,row:result.data,warning};
  }catch(e){return {ok:false,error:e instanceof Error?e.message:'Error al guardar.'};}
}
