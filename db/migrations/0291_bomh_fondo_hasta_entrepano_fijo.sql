-- BOMH-1 y todas sus variantes: el fondo termina alineado con la cara
-- superior del entrepaño fijo, que se desplaza con el alto libre del horno
-- (horno_alto) o con el claro del microondas (MW).
begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

update public.cot_piezas_plantilla p
set formula_largo = 'MW > 0 ? A-80/25.4-MW : A-80/25.4-horno_alto',
    resta_largo = 0,
    visualizacion = coalesce(p.visualizacion, '{}'::jsonb) || jsonb_build_object(
      'z', '0',
      'confirmado', true,
      'nota', 'Fondo inferior desde la cara inferior de la base hasta la cara superior variable del entrepaño fijo (horno_alto o claro MW).'
    ),
    updated_at = now()
from public.cot_tipos_mueble t
where t.id = p.tipo_mueble_id
  and t.pref ~ '^BOMH-1(-FE)?(-SM|-SMG)?(-SF)?$'
  and p.nombre = 'fondo';

do $$
declare piezas integer; tipos integer;
begin
  select count(*) into piezas
  from public.cot_piezas_plantilla p join public.cot_tipos_mueble t on t.id=p.tipo_mueble_id
  where t.pref ~ '^BOMH-1(-FE)?(-SM|-SMG)?(-SF)?$'
    and p.nombre='fondo'
    and p.formula_largo = 'MW > 0 ? A-80/25.4-MW : A-80/25.4-horno_alto'
    and p.resta_largo = 0;
  select count(distinct t.id) into tipos
  from public.cot_tipos_mueble t join public.cot_piezas_plantilla p on p.tipo_mueble_id=t.id
  where t.pref ~ '^BOMH-1(-FE)?(-SM|-SMG)?(-SF)?$' and p.nombre='fondo';
  if piezas <> tipos then
    raise exception 'Fondo BOMH no alineado al entrepaño fijo: % fondos, % tipologías', piezas, tipos;
  end if;
end $$;

commit;
