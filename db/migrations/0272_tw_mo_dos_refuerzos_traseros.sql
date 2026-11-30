-- TW-MO conserva solo el par de refuerzos traseros del gabinete superior.
do $$
declare
  tipo_id uuid;
begin
  select id into strict tipo_id
  from public.cot_tipos_mueble where pref = 'TW-MO';

  delete from public.cot_piezas_plantilla
  where tipo_mueble_id = tipo_id and nombre = 'refuerzo_trasero_mo';

  if (select count(*) from public.cot_piezas_plantilla
      where tipo_mueble_id = tipo_id and nombre like 'refuerzo_trasero%') <> 1
    or not exists (
      select 1 from public.cot_piezas_plantilla
      where tipo_mueble_id = tipo_id and nombre = 'refuerzo_trasero'
        and formula_cantidad = '2'
    ) then
    raise exception 'TW-MO requiere exactamente dos piezas de Refuerzo trasero';
  end if;
end $$;
