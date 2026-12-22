-- 2026-12-21: SVFDH y SVFDH-SF dejan de llevar patas y tornillos 5/8;
-- SVFDH-SMG y SVFDH-SMG-SF tampoco llevan manijas (frente gola metálica).
-- Conservan únicamente las bisagras de la plantilla.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

do $$
declare
  faltantes text;
begin
  select string_agg(p, ', ') into faltantes
  from unnest(array['SVFDH', 'SVFDH-SF', 'SVFDH-SMG', 'SVFDH-SMG-SF']) p
  where not exists (select 1 from public.cot_tipos_mueble t where t.pref = p);
  if faltantes is not null then
    raise exception 'Tipologías SVFDH ausentes: %', faltantes;
  end if;

  delete from public.cot_herrajes_plantilla h
  using public.cot_tipos_mueble t
  where h.tipo_mueble_id = t.id
    and t.pref in ('SVFDH', 'SVFDH-SF', 'SVFDH-SMG', 'SVFDH-SMG-SF')
    and h.rol in ('pata', 'tornillo')
    and h.herraje_codigo in ('PATA10AJUST', 'TORNILLO858');

  delete from public.cot_herrajes_plantilla h
  using public.cot_tipos_mueble t
  where h.tipo_mueble_id = t.id
    and t.pref in ('SVFDH-SMG', 'SVFDH-SMG-SF')
    and h.rol = 'manija'
    and h.herraje_codigo = 'MANIJA415';

  if exists (
    select 1
    from public.cot_herrajes_plantilla h
    join public.cot_tipos_mueble t on t.id = h.tipo_mueble_id
    where t.pref in ('SVFDH', 'SVFDH-SF', 'SVFDH-SMG', 'SVFDH-SMG-SF')
      and (
        h.rol in ('pata', 'tornillo')
        or (t.pref in ('SVFDH-SMG', 'SVFDH-SMG-SF') and h.rol = 'manija')
      )
  ) then
    raise exception 'SVFDH/SVFDH-SMG conserva patas, tornillos o manijas que debían retirarse';
  end if;

  if exists (
    select 1
    from public.cot_tipos_mueble t
    where t.pref in ('SVFDH', 'SVFDH-SF')
      and (
        select array_agg(distinct h.rol order by h.rol)
        from public.cot_herrajes_plantilla h
        where h.tipo_mueble_id = t.id
      ) is distinct from array['bisagra', 'manija']
  ) then
    raise exception 'SVFDH/SVFDH-SF debe conservar únicamente bisagra y manija';
  end if;

  if exists (
    select 1
    from public.cot_tipos_mueble t
    where t.pref in ('SVFDH-SMG', 'SVFDH-SMG-SF')
      and (
        select array_agg(distinct h.rol order by h.rol)
        from public.cot_herrajes_plantilla h
        where h.tipo_mueble_id = t.id
      ) is distinct from array['bisagra']
  ) then
    raise exception 'SVFDH-SMG/SVFDH-SMG-SF debe conservar únicamente bisagra';
  end if;

  if (
    select count(*)
    from public.cot_herrajes_plantilla h
    join public.cot_tipos_mueble t on t.id = h.tipo_mueble_id
    where t.pref in ('SVFDH', 'SVFDH-SF', 'SVFDH-SMG', 'SVFDH-SMG-SF')
      and h.rol = 'bisagra'
      and h.herraje_codigo = 'BISAGRAPAR'
  ) <> 4 then
    raise exception 'Las cuatro tipologías SVFDH deben conservar su bisagra BISAGRAPAR';
  end if;
end $$;
commit;
