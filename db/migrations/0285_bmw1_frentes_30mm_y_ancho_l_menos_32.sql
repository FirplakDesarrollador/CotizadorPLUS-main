-- BMW-1: frentes con ancho L-3,2 mm, 30 mm reales entre frentes y arranque
-- del frente superior en la cara inferior del entrepaño fijo.
begin;
set local lock_timeout='5s';
set local statement_timeout='30s';

update public.cot_reglas_config r
set valor='MW > 0 ? A-1.5*TR-MW-TR/2 : 224.93/25.4-TR/2',
    condicion='true',
    prioridad=1,
    notas='Cara inferior dinámica del entrepaño fijo; pulgadas', updated_at=now()
from public.cot_tipos_mueble t
where r.tipo_mueble_id=t.id
  and r.variable in ('fijo_inferior_z','fijo_superior_z')
  and t.pref ~ '^BMW-1(-FE)?(-SMG?)?(-SF)?$';

update public.cot_piezas_plantilla p
set formula_largo='L-RV',
    formula_ancho='fijo_inferior_z-30/25.4-3.2/25.4',
    resta_largo=0, resta_ancho=0,
    visualizacion=coalesce(p.visualizacion,'{}'::jsonb)||
      '{"funcion":"frente_gaveta","plano":"XZ","intercambiar":false,"x":"1.6","y":"-EP","z":"3.2","confirmado":true,"nota":"Frente de gaveta desde 30 mm bajo el fijo hasta 3,2 mm sobre la base; ancho L-3,2 mm."}'::jsonb,
    updated_at=now()
from public.cot_tipos_mueble t
where p.tipo_mueble_id=t.id and p.nombre='frente_gaveta'
  and t.pref ~ '^BMW-1(-FE)?(-SMG?)?(-SF)?$';

update public.cot_piezas_plantilla p
set formula_largo='L-RV',
    formula_ancho='A-3.2/25.4-fijo_inferior_z',
    resta_largo=0, resta_ancho=0,
    visualizacion=coalesce(p.visualizacion,'{}'::jsonb)||
      '{"funcion":"frente","plano":"XZ","intercambiar":false,"x":"1.6","y":"-EP","z":"FI","confirmado":true,"nota":"Frente superior a ras de la cara inferior del fijo y con 3,2 mm de luz superior; ancho L-3,2 mm."}'::jsonb,
    updated_at=now()
from public.cot_tipos_mueble t
where p.tipo_mueble_id=t.id and p.nombre='frente'
  and t.pref ~ '^BMW-1(-FE)?(-SMG?)?(-SF)?$';

update public.cot_piezas_plantilla p
set visualizacion=coalesce(p.visualizacion,'{}'::jsonb)||
      '{"y":"0","z":"FI","confirmado":true,"nota":"El entrepaño fijo se desplaza con el claro Alto MW y queda entre ambos frentes."}'::jsonb,
    updated_at=now()
from public.cot_tipos_mueble t
where p.tipo_mueble_id=t.id and p.nombre='entrepano_fijo'
  and t.pref ~ '^BMW-1(-FE)?(-SMG?)?(-SF)?$';

do $$
begin
  if exists(
    select 1
    from public.cot_tipos_mueble t
    join public.cot_piezas_plantilla p on p.tipo_mueble_id=t.id
    where t.pref ~ '^BMW-1(-FE)?(-SMG?)?(-SF)?$'
      and p.nombre in ('frente','frente_gaveta')
      and (p.formula_largo is distinct from 'L-RV'
        or p.visualizacion->>'x' is distinct from '1.6'
        or p.visualizacion->>'y' is distinct from '-EP'
        or p.visualizacion->>'plano' is distinct from 'XZ')
  ) then
    raise exception 'Los frentes BMW-1 deben medir L-3,2 mm y quedar centrados fuera del casco';
  end if;
  if exists(
    select 1
    from public.cot_tipos_mueble t
    join public.cot_piezas_plantilla p on p.tipo_mueble_id=t.id
    where t.pref ~ '^BMW-1(-FE)?(-SMG?)?(-SF)?$'
      and p.nombre='entrepano_fijo'
      and p.visualizacion->>'z' is distinct from 'FI'
  ) then
    raise exception 'El entrepaño fijo BMW-1 debe visualizarse en su cara inferior (FI)';
  end if;
end $$;
commit;
