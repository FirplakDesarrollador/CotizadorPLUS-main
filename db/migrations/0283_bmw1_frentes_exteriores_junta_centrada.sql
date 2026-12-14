-- Alinea ambos frentes BMW-1 al exterior del casco y centra la junta en el entrepaño fijo.
begin;
set local lock_timeout='5s';
set local statement_timeout='30s';

update public.cot_piezas_plantilla p
set formula_largo='L',
    formula_ancho=case
      when p.nombre='frente_gaveta' then 'MW>0 ? (A-1.5*TR-MW-4.8/25.4) : 220.13/25.4'
      when p.nombre='frente' then 'MW>0 ? (1.5*TR+MW-4.8/25.4) : A-229.73/25.4'
      else p.formula_ancho end,
    resta_largo=0, resta_ancho=0,
    visualizacion=coalesce(p.visualizacion,'{}'::jsonb)||case
      when p.nombre='frente_gaveta' then '{"x":"0","y":"-EP","z":"3.2","confirmado":true}'::jsonb
      else '{"x":"0","y":"-EP","z":"MW>0 ? A-1.5*TR-MW+1.6 : 226.53","confirmado":true}'::jsonb
    end,
    updated_at=now()
from public.cot_tipos_mueble t
where t.id=p.tipo_mueble_id and t.pref ~ '^BMW-1(-FE)?(-SMG?)?(-SF)?$'
  and p.nombre in ('frente','frente_gaveta');

update public.cot_piezas_plantilla p
set visualizacion=coalesce(p.visualizacion,'{}'::jsonb)||'{"y":"0","z":"MW>0 ? A-1.5*TR-MW-TR/2 : 224.93-TR/2","confirmado":true}'::jsonb,
    updated_at=now()
from public.cot_tipos_mueble t
where t.id=p.tipo_mueble_id and t.pref ~ '^BMW-1(-FE)?(-SMG?)?(-SF)?$'
  and p.nombre='entrepano_fijo';

do $$
begin
  if exists(select 1 from public.cot_tipos_mueble t join public.cot_piezas_plantilla p on p.tipo_mueble_id=t.id
    where t.pref ~ '^BMW-1(-FE)?(-SMG?)?(-SF)?$' and p.nombre in ('frente','frente_gaveta')
      and (p.formula_largo is distinct from 'L' or p.visualizacion->>'x' is distinct from '0' or p.visualizacion->>'y' is distinct from '-EP')) then
    raise exception 'Los frentes BMW-1 deben cubrir el exterior completo del módulo';
  end if;
end $$;
commit;
