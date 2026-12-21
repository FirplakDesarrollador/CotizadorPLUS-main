begin;

-- Backfill de las cotizaciones existentes. Los cÃ³digos V<n> de la lista se
-- dejan fuera; las cotizaciones sin coincidencia ocupan consecutivos libres.
update public.cot_cotizaciones as c set codigo = m.codigo
from (values
  ('5be965e1-b00a-478d-96b4-7e8a9a9b7dfb'::uuid, '26096'), -- Edificio Santa Barbara
  ('9346e365-625e-4037-a021-474a013c52dd'::uuid, '26082'), -- Entrevillas
  ('c3337f2b-03f3-461b-8ee3-a3e031ff6bda'::uuid, '26099'), -- Kundara Campestre
  ('0d284630-21a9-4463-b117-f38ff679c2f2'::uuid, '26097'), -- Beacon Hill
  ('d91c087e-9125-493d-8dfa-fade3340b8cf'::uuid, '26098'), -- Casa Poro
  ('f77bc777-0594-415f-9bfa-de346889d9b0'::uuid, '26095'), -- MalecÃ³n 72
  ('94daaa25-b226-47e5-9ce8-4a2956bf3a87'::uuid, '26001'), -- 26041v3 no se usa
  ('e9f64019-f7c5-4af9-aaeb-a8bf8d0f9b1e'::uuid, '26080'), -- Satori
  ('dbf6dee2-1690-47a4-b8aa-3a0c1a0e37b6'::uuid, '26002'), -- Casa modelo A
  ('d2800b0c-ec7f-4ed6-a4cd-0b54238159a9'::uuid, '26079'), -- Eleven
  ('137cc046-7ee3-4678-83b9-aaee10e0564b'::uuid, '26PRB01'), -- Prueba Optimizador
  ('bfd9fa88-97cf-43eb-90d2-7e4af0cb3f56'::uuid, '26003'), -- Bosketo
  ('55a9984e-53ab-44b7-bdd8-8581235b647d'::uuid, '26004'), -- Florida Polytechnic
  ('d6795e3a-7d7f-4b88-87d0-f5706f238e80'::uuid, '26PRB02'), -- Pb shores prueba
  ('b33af2d4-f376-4bd3-990f-bdf3a213e0bf'::uuid, '26005'), -- Terrazul
  ('4addc417-5d19-4956-b606-7b5d3c7bfcca'::uuid, '26101'), -- Liberty Square BLDG 1
  ('be39fc50-3aa7-419d-abfd-eeaf3cf0eb19'::uuid, '26102'), -- Playa Escondida
  ('52038fa4-6b35-4463-b702-2dbf76a4d47d'::uuid, '26006'), -- Seenda
  ('d416bc78-17d0-40b0-8b9e-14d1d38f1a41'::uuid, '26007'), -- Baia Kristal
  ('535c4a3d-c4b8-43ac-8ab8-9bdeb0891fe2'::uuid, '26078'), -- Coliving
  ('cb46028c-1c8d-4ee5-800c-664eb76c71f2'::uuid, '26093'), -- Blue Homes
  ('de8aa421-ca7e-4e1e-b46b-cfc0949a20a6'::uuid, '26008'), -- Piazza
  ('1c8f128f-7078-4be4-98b6-5fca33f9c3c4'::uuid, '26104'), -- Bambue
  ('e4479c9c-4fb6-4fe7-b198-9cf3074aeded'::uuid, '26009'), -- Axis Living
  ('1ce29463-f2d3-4145-91e0-269e1e3c5802'::uuid, '26010'), -- Constructora A+C
  ('8c04d3e3-064b-4873-8823-13b968e8ae5e'::uuid, '26011'), -- Missoni
  ('8104750a-0765-444d-92dc-a234a2d03ecc'::uuid, '26105')  -- WSD Brooksville
) as m(id, codigo)
where c.id = m.id;

update public.cot_pipeline p set codigo = c.codigo
from public.cot_cotizaciones c
where p.cotizacion_id = c.id and p.codigo is distinct from c.codigo;

create or replace function public.cot_referencia_siguiente(p_fecha timestamptz default now(), p_prueba boolean default false)
returns text language plpgsql security definer set search_path=public,pg_temp as $$
declare
  yy text := to_char(p_fecha at time zone 'America/Bogota', 'YY');
  n integer;
  candidato text;
begin
  perform pg_advisory_xact_lock(hashtext('cotizador-referencia-' || yy));
  if p_prueba then
    select coalesce(max(substring(ref from 6 for 2)::integer), 0) + 1 into n
    from (
      select codigo as ref from public.cot_cotizaciones
      union all
      select codigo as ref from public.cot_pipeline
    ) referencias
    where ref ~ ('^' || yy || 'PRB[0-9]{2}$');
    loop
      if n > 99 then raise exception 'Se agotaron las referencias de prueba para el aÃ±o 20'; end if;
      candidato := yy || 'PRB' || lpad(n::text, 2, '0');
      exit when not exists (
        select 1 from public.cot_cotizaciones where codigo = candidato
        union all
        select 1 from public.cot_pipeline where codigo = candidato
      );
      n := n + 1;
    end loop;
    return candidato;
  end if;
  select coalesce(max(substring(ref from 3 for 3)::integer), 0) + 1 into n
  from (
    select codigo as ref from public.cot_cotizaciones
    union all
    select codigo as ref from public.cot_pipeline
  ) referencias
  where ref ~ ('^' || yy || '[0-9]{3}$');
  loop
    if n > 999 then raise exception 'Se agotaron las referencias para el aÃ±o 20'; end if;
    candidato := yy || lpad(n::text, 3, '0');
    exit when not exists (
      select 1 from public.cot_cotizaciones where codigo = candidato
      union all
      select 1 from public.cot_pipeline where codigo = candidato
    );
    n := n + 1;
  end loop;
  return candidato;
end $$;
revoke all on function public.cot_referencia_siguiente(timestamptz, boolean) from public, anon;
grant execute on function public.cot_referencia_siguiente(timestamptz, boolean) to authenticated, service_role;

create or replace function public.cot_asignar_referencia_cotizacion()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare referencia_pipeline text;
begin
  if new.pipeline_origen_id is not null then
    select codigo into referencia_pipeline from public.cot_pipeline where id = new.pipeline_origen_id;
  end if;
  if referencia_pipeline ~ '^[0-9]{5}$' or referencia_pipeline ~ '^[0-9]{2}PRB[0-9]{2}$' then
    new.codigo := referencia_pipeline;
  elsif new.codigo is null or new.codigo !~ '^[0-9]{5}$' then
    new.codigo := public.cot_referencia_siguiente(coalesce(new.created_at, now()), new.nombre ~* '(^|[^[:alnum:]])pruebas?([^[:alnum:]]|$)');
  end if;
  return new;
end $$;
revoke all on function public.cot_asignar_referencia_cotizacion() from public, anon;
grant execute on function public.cot_asignar_referencia_cotizacion() to authenticated, service_role;
create trigger cot_cotizaciones_asignar_referencia
before insert on public.cot_cotizaciones
for each row execute function public.cot_asignar_referencia_cotizacion();

create or replace function public.cot_asignar_referencia_pipeline()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if new.origen_excel is null then
    new.codigo := public.cot_referencia_siguiente(coalesce(new.created_at, now()), new.nombre_proyecto ~* '(^|[^[:alnum:]])pruebas?([^[:alnum:]]|$)');
  end if;
  return new;
end $$;
revoke all on function public.cot_asignar_referencia_pipeline() from public, anon;
grant execute on function public.cot_asignar_referencia_pipeline() to authenticated, service_role;
create trigger cot_pipeline_asignar_referencia
before insert on public.cot_pipeline
for each row execute function public.cot_asignar_referencia_pipeline();

comment on column public.cot_cotizaciones.codigo is 'Referencia inmutable de cotizaciÃ³n: YY + consecutivo de tres cifras, o YYPRBnn para pruebas.';
comment on column public.cot_pipeline.codigo is 'Referencia de Cotizador PLUS; coincide con la cotizaciÃ³n vinculada.';
commit;
