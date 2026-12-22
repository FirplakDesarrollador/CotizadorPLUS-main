begin;

-- Ledger empty on creation: only the authenticated CEFI registration RPC below
-- can add a new eligible row. No historical pipeline rows are backfilled.
create table public.cot_pipeline_sharepoint_operaciones (
  pipeline_id uuid primary key references public.cot_pipeline(id) on delete cascade,
  creado_por uuid not null references auth.users(id),
  estado text not null default 'pendiente' check (estado in ('pendiente','procesando','fallida','creada')),
  intentos integer not null default 0 check (intentos >= 0),
  bloqueo_hasta timestamptz,
  drive_item_id text,
  carpeta_url text,
  ultimo_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint cot_pipeline_sharepoint_url_valida check (carpeta_url is null or carpeta_url ~ '^https://[^ ]+$')
);
alter table public.cot_pipeline_sharepoint_operaciones enable row level security;
revoke all on public.cot_pipeline_sharepoint_operaciones from public, anon, authenticated;
grant select, insert, update on public.cot_pipeline_sharepoint_operaciones to service_role;

-- Inserts the CEFI record and its eligibility row atomically. The reference is
-- assigned by the existing BEFORE INSERT trigger before the returned row.
create or replace function public.cot_registrar_pipeline_cefi(p_datos jsonb)
returns table (id uuid, codigo text)
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_id uuid;
  v_codigo text;
  v_owner uuid := auth.uid();
begin
  if v_owner is null then raise exception 'Autenticación requerida.' using errcode = '42501'; end if;
  if p_datos is null or jsonb_typeof(p_datos) <> 'object' then raise exception 'Datos de registro inválidos.'; end if;

  insert into public.cot_pipeline (
    nombre_proyecto, cliente, pais, ciudad, moneda, productos, asunto_correo,
    tipo_tablero, formato_color, espesor_caja, espesor_puerta, tipo_puerta,
    tipo_gabinete, tipo_rieles, tipo_zocalo, tarifa, instalado, incoterm,
    especificaciones, fecha_limite_envio, notas, tipo_cotizacion, asesor,
    estimador, estado, campos_desconocidos, creado_por, fecha_ingreso
  ) values (
    nullif(p_datos->>'nombre_proyecto',''), nullif(p_datos->>'cliente',''), nullif(p_datos->>'pais',''),
    nullif(p_datos->>'ciudad',''), coalesce(nullif(p_datos->>'moneda',''),'USD'),
    nullif(p_datos->>'productos',''), nullif(p_datos->>'asunto_correo',''), nullif(p_datos->>'tipo_tablero',''),
    nullif(p_datos->>'formato_color',''), nullif(p_datos->>'espesor_caja',''), nullif(p_datos->>'espesor_puerta',''),
    nullif(p_datos->>'tipo_puerta',''), nullif(p_datos->>'tipo_gabinete',''), nullif(p_datos->>'tipo_rieles',''),
    nullif(p_datos->>'tipo_zocalo',''), nullif(p_datos->>'tarifa','')::numeric,
    nullif(p_datos->>'instalado','')::boolean, nullif(p_datos->>'incoterm',''), nullif(p_datos->>'especificaciones',''),
    nullif(p_datos->>'fecha_limite_envio','')::date, nullif(p_datos->>'notas',''), nullif(p_datos->>'tipo_cotizacion',''),
    nullif(p_datos->>'asesor',''), nullif(p_datos->>'estimador',''), coalesce(nullif(p_datos->>'estado',''),'borrador'),
    coalesce(array(select jsonb_array_elements_text(coalesce(p_datos->'campos_desconocidos','[]'::jsonb))), '{}'),
    v_owner, coalesce(nullif(p_datos->>'fecha_ingreso','')::date, (now() at time zone 'America/Bogota')::date)
  ) returning cot_pipeline.id, cot_pipeline.codigo into v_id, v_codigo;

  insert into public.cot_pipeline_sharepoint_operaciones (pipeline_id, creado_por)
  values (v_id, v_owner);
  return query select v_id, v_codigo;
end;
$$;
revoke all on function public.cot_registrar_pipeline_cefi(jsonb) from public, anon;
grant execute on function public.cot_registrar_pipeline_cefi(jsonb) to authenticated;

-- Atomic lease claim. The Edge Function can reclaim a timed-out lease or a
-- failed operation, but cannot claim a completed operation.
create or replace function public.cot_claim_pipeline_sharepoint(p_pipeline_id uuid, p_owner uuid)
returns table (claimed boolean, drive_item_id text, carpeta_url text, estado text)
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  return query
  update public.cot_pipeline_sharepoint_operaciones o
  set estado = 'procesando', intentos = o.intentos + 1, bloqueo_hasta = now() + interval '2 minutes',
      ultimo_error = null, updated_at = now()
  where o.pipeline_id = p_pipeline_id and o.creado_por = p_owner
    and (o.estado in ('pendiente','fallida') or (o.estado = 'procesando' and o.bloqueo_hasta < now()))
  returning true, o.drive_item_id, o.carpeta_url, o.estado;
  if not found then
    return query select false, o.drive_item_id, o.carpeta_url, o.estado
      from public.cot_pipeline_sharepoint_operaciones o where o.pipeline_id = p_pipeline_id and o.creado_por = p_owner;
  end if;
end;
$$;

create or replace function public.cot_record_pipeline_sharepoint_item(p_pipeline_id uuid, p_owner uuid, p_drive_item_id text, p_url text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.cot_pipeline_sharepoint_operaciones
    set drive_item_id = p_drive_item_id, carpeta_url = p_url, updated_at = now()
  where pipeline_id = p_pipeline_id and creado_por = p_owner and estado = 'procesando';
  if not found then raise exception 'Operación SharePoint no reclamada.'; end if;
end;
$$;

create or replace function public.cot_complete_pipeline_sharepoint(p_pipeline_id uuid, p_owner uuid, p_url text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_url !~ '^https://[^ ]+$' then raise exception 'URL SharePoint inválida.'; end if;
  update public.cot_pipeline set link_carpeta_sharepoint = p_url
    where id = p_pipeline_id and creado_por = p_owner;
  if not found then raise exception 'Registro Pipeline no autorizado.'; end if;
  update public.cot_pipeline_sharepoint_operaciones set estado = 'creada', carpeta_url = p_url,
    bloqueo_hasta = null, ultimo_error = null, updated_at = now()
    where pipeline_id = p_pipeline_id and creado_por = p_owner and estado = 'procesando';
  if not found then raise exception 'Operación SharePoint no reclamada.'; end if;
end;
$$;

create or replace function public.cot_fail_pipeline_sharepoint(p_pipeline_id uuid, p_owner uuid, p_error text)
returns void language sql security definer set search_path = public, pg_temp as $$
  update public.cot_pipeline_sharepoint_operaciones set estado = 'fallida', bloqueo_hasta = null,
    ultimo_error = left(coalesce(p_error,'Error desconocido'), 300), updated_at = now()
  where pipeline_id = p_pipeline_id and creado_por = p_owner and estado = 'procesando'
$$;

revoke all on function public.cot_claim_pipeline_sharepoint(uuid,uuid) from public, anon, authenticated;
revoke all on function public.cot_record_pipeline_sharepoint_item(uuid,uuid,text,text) from public, anon, authenticated;
revoke all on function public.cot_complete_pipeline_sharepoint(uuid,uuid,text) from public, anon, authenticated;
revoke all on function public.cot_fail_pipeline_sharepoint(uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.cot_claim_pipeline_sharepoint(uuid,uuid) to service_role;
grant execute on function public.cot_record_pipeline_sharepoint_item(uuid,uuid,text,text) to service_role;
grant execute on function public.cot_complete_pipeline_sharepoint(uuid,uuid,text) to service_role;
grant execute on function public.cot_fail_pipeline_sharepoint(uuid,uuid,text) to service_role;

-- Keep the existing RLS policy intact while reserving this one link for the
-- service-role completion RPC. Normal Pipeline edits cannot forge its value.
create or replace function public.cot_proteger_link_carpeta_sharepoint()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.link_carpeta_sharepoint is distinct from old.link_carpeta_sharepoint
    and coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'El enlace SharePoint solo lo puede guardar la integración.' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function public.cot_proteger_link_carpeta_sharepoint() from public, anon, authenticated;
create trigger cot_pipeline_proteger_link_sharepoint
before update of link_carpeta_sharepoint on public.cot_pipeline
for each row execute function public.cot_proteger_link_carpeta_sharepoint();
commit;
