-- BOMH-1 y todas sus variantes: los frentes laterales del horno (frente_izq y
-- frente_der) toman como largo visible el alto libre del horno y como ancho
-- visible (L - largo del horno) / 2. El motor guarda los frentes con los ejes
-- intercambiados respecto al despiece, por eso formula_largo corresponde al
-- ancho visible y formula_ancho al largo visible.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

update public.cot_piezas_plantilla p
set formula_largo = '(L-horno_largo)/2',
    formula_ancho = 'horno_alto',
    resta_largo = 0,
    resta_ancho = 0,
    notas = case
      when p.nombre = 'frente_izq'
        then 'FRENTE IZQ C; largo igual al alto libre del horno y ancho (L - largo del horno) / 2.'
      else
        'FRENTE DER C; largo igual al alto libre del horno y ancho (L - largo del horno) / 2.'
    end,
    visualizacion = coalesce(p.visualizacion, '{}'::jsonb) || jsonb_build_object(
      'version', 1,
      'funcion', 'frente',
      'plano', 'XZ',
      'intercambiar', false,
      'confirmado', true,
      'nota', 'Frente lateral del horno: largo igual al alto libre del horno y ancho (L - largo del horno) / 2.'
    ),
    updated_at = now()
from public.cot_tipos_mueble t
where t.id = p.tipo_mueble_id
  and t.pref ~ '^BOMH-1'
  and p.nombre in ('frente_izq', 'frente_der');

do $$
declare
  v_tipos integer;
  v_piezas integer;
begin
  select count(*) into v_tipos
  from public.cot_tipos_mueble t
  where t.pref ~ '^BOMH-1';

  select count(*) into v_piezas
  from public.cot_piezas_plantilla p
  join public.cot_tipos_mueble t on t.id = p.tipo_mueble_id
  where t.pref ~ '^BOMH-1'
    and p.nombre in ('frente_izq', 'frente_der')
    and p.formula_largo = '(L-horno_largo)/2'
    and p.formula_ancho = 'horno_alto'
    and p.resta_largo = 0
    and p.resta_ancho = 0
    and p.visualizacion->>'funcion' = 'frente'
    and p.visualizacion->>'plano' = 'XZ'
    and p.visualizacion->>'intercambiar' = 'false'
    and p.visualizacion ? 'x'
    and p.visualizacion ? 'z';

  if v_tipos = 0 or v_piezas <> v_tipos * 2 then
    raise exception 'Los frentes laterales BOMH-1 no quedaron actualizados: % piezas para % tipologias', v_piezas, v_tipos;
  end if;
end $$;

commit;
