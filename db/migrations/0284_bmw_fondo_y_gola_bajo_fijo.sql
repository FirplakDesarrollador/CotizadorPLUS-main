-- BMW-1: fondo hasta la cara superior del fijo y sistema SM bajo el fijo inferior.
begin;
set local lock_timeout='5s';
set local statement_timeout='30s';

update public.cot_piezas_plantilla p
set formula_largo='MW > 0 ? A-1.5*TR-MW+TR/2 : 224.93/25.4+TR/2',
    resta_largo=0,
    visualizacion=coalesce(p.visualizacion,'{}'::jsonb)||
      '{"z":"0","nota":"Fondo inferior desde la base hasta la cara superior del entrepaño fijo."}'::jsonb,
    updated_at=now()
from public.cot_tipos_mueble t
where p.tipo_mueble_id=t.id and p.nombre='fondo'
  and t.pref ~ '^BMW-1(-FE)?(-SMG?)?(-SF)?$';

update public.cot_reglas_config r
set valor='MW > 0 ? A-1.5*TR-MW-TR/2 : 224.93/25.4-TR/2',
    notas='Cara inferior dinámica del entrepaño fijo; pulgadas', updated_at=now()
from public.cot_tipos_mueble t
where r.tipo_mueble_id=t.id and r.variable='fijo_inferior_z'
  and t.pref ~ '^BMW-1(-FE)?-SMG?(-SF)?$';

update public.cot_piezas_plantilla p
set visualizacion=coalesce(p.visualizacion,'{}'::jsonb)||
      '{"funcion":"travesano_frontal","plano":"XZ","intercambiar":false,"x":"TC","y":"20","z":"FI-H","confirmado":true,"nota":"Refuerzo vertical bajo la cara inferior del entrepaño fijo."}'::jsonb,
    updated_at=now()
from public.cot_tipos_mueble t
where p.tipo_mueble_id=t.id and p.nombre='refuerzo_delantero_gola'
  and t.pref ~ '^BMW-1(-FE)?-SM(-SF)?$';

update public.cot_piezas_plantilla p
set visualizacion=coalesce(p.visualizacion,'{}'::jsonb)||
      '{"funcion":"gola","plano":"XY","intercambiar":false,"x":"TC","y":"0","z":"FI-80-H","confirmado":true,"nota":"Gola horizontal inmediatamente debajo del refuerzo vertical."}'::jsonb,
    updated_at=now()
from public.cot_tipos_mueble t
where p.tipo_mueble_id=t.id and p.nombre='gola_madera'
  and t.pref ~ '^BMW-1(-FE)?-SM(-SF)?$';

commit;
