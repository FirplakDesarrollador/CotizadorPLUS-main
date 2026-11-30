-- Monta el mismo par detrás de la carcasa, en los extremos del mueble.
do $$
declare
  filas integer;
begin
  update public.cot_piezas_plantilla p
  set visualizacion = p.visualizacion || '{"z":"I===0 ? A-TC-H : TF"}'::jsonb,
      updated_at = now()
  from public.cot_tipos_mueble t
  where t.id = p.tipo_mueble_id and t.pref = 'TW-MO'
    and p.nombre = 'refuerzo_trasero' and p.formula_cantidad = '2'
    and p.visualizacion->>'funcion' = 'travesano_posterior';

  get diagnostics filas = row_count;
  if filas <> 1 then
    raise exception 'No se encontró un único par de refuerzos traseros para TW-MO';
  end if;
end $$;
