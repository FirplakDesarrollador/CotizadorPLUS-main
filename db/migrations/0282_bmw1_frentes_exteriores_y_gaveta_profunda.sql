-- BMW-1: frentes con ancho exterior y caja de gaveta orientada según profundidad.
begin;
set local lock_timeout='5s';
set local statement_timeout='30s';

update public.cot_piezas_plantilla p
set formula_largo='L',
    formula_ancho=case
      when p.nombre='frente_gaveta' then '(224.93/25.4-TR/2)-30/25.4'
      when p.nombre='frente' then 'A-TR-(224.93/25.4+TR/2+6.4/25.4)'
      else p.formula_ancho end,
    resta_largo=0, resta_ancho=0,
    visualizacion=coalesce(p.visualizacion,'{}'::jsonb)||'{"x":"0","y":"0"}'::jsonb,
    updated_at=now()
from public.cot_tipos_mueble t
where t.id=p.tipo_mueble_id and t.pref ~ '^BMW-1(-FE)?(-SMG?)?(-SF)?$'
  and p.nombre in ('frente','frente_gaveta');

update public.cot_piezas_plantilla p
set formula_largo='(441+(P-21)*17)/25.4', resta_largo=0,
    visualizacion=coalesce(p.visualizacion,'{}'::jsonb)||'{"plano":"XY","intercambiar":true}'::jsonb,
    updated_at=now()
from public.cot_tipos_mueble t
where t.id=p.tipo_mueble_id and t.pref ~ '^BMW-1(-SMG?)?(-SF)?$'
  and p.nombre='base_gaveta';

update public.cot_piezas_plantilla p
set formula_largo='((P >= 24-0.000000001 ? 500 : P >= 21-0.000000001 ? 450 : 350)/25.4)-8/25.4',
    formula_ancho='L-72/25.4', resta_largo=0, resta_ancho=0,
    visualizacion=coalesce(p.visualizacion,'{}'::jsonb)||'{"plano":"XY","intercambiar":true}'::jsonb,
    updated_at=now()
from public.cot_tipos_mueble t
where t.id=p.tipo_mueble_id and t.pref ~ '^BMW-1-FE(-SMG?)?(-SF)?$'
  and p.nombre='fondo_gaveta';

do $$
begin
  if exists(select 1 from public.cot_tipos_mueble t join public.cot_piezas_plantilla p on p.tipo_mueble_id=t.id
    where t.pref ~ '^BMW-1(-FE)?(-SMG?)?(-SF)?$' and p.nombre in ('frente','frente_gaveta') and p.formula_largo is distinct from 'L') then
    raise exception 'Los frentes BMW-1 deben cubrir el ancho exterior del módulo';
  end if;
  if exists(select 1 from public.cot_tipos_mueble t join public.cot_piezas_plantilla p on p.tipo_mueble_id=t.id
    where t.pref ~ '^BMW-1(-SMG?)?(-SF)?$' and p.nombre='base_gaveta' and (p.formula_largo not like '%(P-21)%' or p.visualizacion->>'intercambiar' is distinct from 'true')) then
    raise exception 'La base Tandem BMW-1 debe seguir profundidad y orientación de montaje';
  end if;
end $$;
commit;
