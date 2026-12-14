-- BMW-1 ajusta los frentes a los vanos disponibles. BOMH conserva su hueco de horno paramétrico.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

update public.cot_piezas_plantilla p
set formula_ancho = '(224.93/25.4-TR/2)-30/25.4',
    notas = concat_ws(' | ', nullif(p.notas, ''), 'BMW-1: frente de gaveta ajustado al vano inferior disponible.'),
    updated_at = now()
from public.cot_tipos_mueble t
where t.id=p.tipo_mueble_id
  and t.pref ~ '^BMW-1(-FE)?(-SMG?)?(-SF)?$'
  and p.nombre='frente_gaveta';

update public.cot_piezas_plantilla p
set formula_ancho = 'A-TR-(224.93/25.4-TR/2)-3.2/25.4',
    notas = concat_ws(' | ', nullif(p.notas, ''), 'BMW-1: frente superior ajustado al vano del microondas.'),
    updated_at = now()
from public.cot_tipos_mueble t
where t.id=p.tipo_mueble_id
  and t.pref ~ '^BMW-1(-FE)?(-SMG?)?(-SF)?$'
  and p.nombre='frente';

do $$
begin
  if exists (
    select 1 from public.cot_tipos_mueble t
    join public.cot_piezas_plantilla p on p.tipo_mueble_id=t.id
    where t.pref ~ '^BMW-1(-FE)?(-SMG?)?(-SF)?$'
      and p.nombre in ('frente_gaveta','frente')
      and (p.visualizacion->>'z' is null or p.formula_largo is null)
  ) then raise exception 'BMW-1 debe conservar las posiciones y dimensiones longitudinales existentes de sus frentes'; end if;
  if (select count(*) from public.cot_tipos_mueble where pref ~ '^BMW-1(-FE)?(-SMG?)?(-SF)?$' and activo) < 6 then
    raise exception 'No se encontraron las variantes esperadas de BMW-1';
  end if;
end $$;
commit;
