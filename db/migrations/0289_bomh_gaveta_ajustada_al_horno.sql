-- BOMH-1: conserva el refuerzo superior de 80 mm y distribuye el resto de la
-- altura desde el claro del horno hacia abajo, incluida la gaveta inferior.
begin;

update public.cot_piezas_plantilla p
set visualizacion = jsonb_set(coalesce(p.visualizacion, '{}'::jsonb), '{z}', to_jsonb('A-80/25.4-TR-horno_alto'::text), true)
from public.cot_tipos_mueble t
where t.id = p.tipo_mueble_id
  and t.pref ~ '^BOMH-1(-FE)?(-SM|-SMG)?(-SF)?$'
  and p.nombre in ('entrepano_fijo');

update public.cot_piezas_plantilla p
set visualizacion = jsonb_set(coalesce(p.visualizacion, '{}'::jsonb), '{z}', to_jsonb('A-80/25.4-horno_alto'::text), true)
from public.cot_tipos_mueble t
where t.id = p.tipo_mueble_id
  and t.pref ~ '^BOMH-1(-FE)?(-SM|-SMG)?(-SF)?$'
  and p.nombre in ('frente_izq', 'frente_der');

update public.cot_piezas_plantilla p
set formula_ancho = 'A-80/25.4-TR-horno_alto', resta_ancho = 0
from public.cot_tipos_mueble t
where t.id = p.tipo_mueble_id
  and t.pref ~ '^BOMH-1(-FE)?(-SF)?$'
  and p.nombre = 'frente_gaveta';

update public.cot_reglas_config r
set condicion = 'true', valor = 'A-80/25.4-TR-horno_alto', prioridad = 1
from public.cot_tipos_mueble t
where t.id = r.tipo_mueble_id
  and t.pref ~ '^BOMH-1(-FE)?(-SM|-SMG)?(-SF)?$'
  and r.variable in ('fijo_superior_z', 'fijo_inferior_z');

insert into public.cot_reglas_config (tipo_mueble_id, variable, condicion, valor, prioridad)
select t.id, variable.nombre, 'true', 'A-80/25.4-TR-horno_alto', 1
from public.cot_tipos_mueble t
cross join (values ('fijo_superior_z'), ('fijo_inferior_z')) as variable(nombre)
where t.pref ~ '^BOMH-1(-FE)?(-SM|-SMG)?(-SF)?$'
  and not exists (
    select 1 from public.cot_reglas_config r
    where r.tipo_mueble_id = t.id and r.variable = variable.nombre
  );

do $$
declare piezas integer; tipos integer;
begin
  select count(*) into piezas
  from public.cot_piezas_plantilla p join public.cot_tipos_mueble t on t.id=p.tipo_mueble_id
  where t.pref ~ '^BOMH-1(-FE)?(-SM|-SMG)?(-SF)?$'
    and p.nombre='frente_gaveta'
    and p.formula_ancho = case when t.pref ~ '-SMG?(-SF)?$'
      then 'fijo_inferior_z-30/25.4-3.2/25.4'
      else 'A-80/25.4-TR-horno_alto' end;
  select count(distinct t.id) into tipos
  from public.cot_tipos_mueble t join public.cot_piezas_plantilla p on p.tipo_mueble_id=t.id
  where t.pref ~ '^BOMH-1(-FE)?(-SM|-SMG)?(-SF)?$' and p.nombre='frente_gaveta';
  if piezas <> tipos then
    raise exception 'Gaveta BOMH no ajustada al horno: % frentes, % tipologías', piezas, tipos;
  end if;
end $$;

commit;
