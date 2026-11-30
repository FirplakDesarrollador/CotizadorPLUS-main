-- TW-MO combina el TW y el OW-MO vigentes en un módulo vertical.
-- MO es la luz entre la cara superior de la base y la cara inferior del fijo.
do $$
declare
  tw_id uuid;
  mo_id uuid;
  nuevo_id uuid;
begin
  select id into strict tw_id from public.cot_tipos_mueble where pref = 'TW';
  select id into strict mo_id from public.cot_tipos_mueble where pref = 'OW-MO';

  insert into public.cot_tipos_mueble (
    pref, pref_imperial, pref_metrico, nombre_es, nombre_en, categoria,
    margen_key, margen_pct, familia_code, descripcion_es, descripcion_en,
    activo, etiquetas_und, usa_carton, permite_agrupacion
  )
  select 'TW-MO', 'TW-MO', 'TW-MO', 'Superior basculante con vano para microondas',
    'Lift-up wall cabinet with microwave opening', categoria, margen_key, margen_pct,
    familia_code, 'TW superior y microondas inferior con entrepaño fijo compartido.',
    'Upper lift-up cabinet and lower microwave opening with a shared fixed shelf.',
    true, etiquetas_und, usa_carton, false
  from public.cot_tipos_mueble where id = tw_id
  returning id into nuevo_id;

  insert into public.cot_reglas_config
    (tipo_mueble_id, variable, condicion, valor, prioridad, activo, notas)
  select nuevo_id, variable,
    regexp_replace(condicion, '\mA\M', '(A-MO-TF)', 'g'),
    regexp_replace(valor, '\mA\M', '(A-MO-TF)', 'g'),
    prioridad, activo, notas
  from public.cot_reglas_config where tipo_mueble_id = tw_id;

  insert into public.cot_herrajes_plantilla
    (tipo_mueble_id, rol, herraje_codigo, selector_key, formula_cantidad, orden, notas)
  select nuevo_id, rol, herraje_codigo, selector_key,
    regexp_replace(formula_cantidad, '\mA\M', '(A-MO-TF)', 'g'),
    orden, notas
  from public.cot_herrajes_plantilla where tipo_mueble_id = tw_id;

  insert into public.cot_piezas_plantilla (
    tipo_mueble_id, nombre, rol_tablero, formula_cantidad, formula_largo, formula_ancho,
    resta_largo, resta_ancho, cantos, tarugos, soportes, orden, notas, modo_agrupacion, visualizacion
  )
  select nuevo_id, pieza.nombre, p.rol_tablero,
    case when p.nombre = 'base_tapa' then '1'
      else regexp_replace(p.formula_cantidad, '\mA\M', '(A-MO-TF)', 'g') end,
    regexp_replace(p.formula_largo, '\mA\M', '(A-MO-TF)', 'g'),
    case when p.nombre in ('puerta', 'frente')
      then 'A-MO-TF-RV'
      else regexp_replace(p.formula_ancho, '\mA\M', '(A-MO-TF)', 'g') end,
    p.resta_largo, p.resta_ancho, p.cantos, p.tarugos, p.soportes,
    p.orden + 100 + pieza.posicion, p.notas, 'local',
    coalesce(p.visualizacion, '{}'::jsonb) || jsonb_strip_nulls(jsonb_build_object(
      'funcion', case pieza.nombre when 'entrepano_fijo' then 'estante' when 'tapa' then 'tapa' end,
      'z', case
        when pieza.nombre = 'entrepano_fijo' then 'MO+TF'
        when pieza.nombre = 'tapa' then 'A-H'
        when p.nombre = 'lateral' then 'MO+TF'
        when p.nombre = 'entrepano' then 'MO+TF+TC+(I+1)*(A-MO-TF-2*TC-H)/(N+1)'
        when p.nombre = 'fondo' then 'MO+TF+(A-MO-TF-H)/2'
        when p.nombre = 'refuerzo_trasero' then 'I===0 ? A-H : MO+TF'
        when p.nombre in ('puerta', 'frente') then 'A-3.2-H'
      end,
      'confirmado', true
    ))
  from public.cot_piezas_plantilla p
  cross join lateral unnest(case p.nombre
    when 'base_tapa' then array['entrepano_fijo', 'tapa']
    when 'base' then array['entrepano_fijo']
    else array[p.nombre] end) with ordinality as pieza(nombre, posicion)
  where p.tipo_mueble_id = tw_id;

  insert into public.cot_piezas_plantilla (
    tipo_mueble_id, nombre, rol_tablero, formula_cantidad, formula_largo, formula_ancho,
    resta_largo, resta_ancho, cantos, tarugos, soportes, orden, notas, modo_agrupacion, visualizacion
  )
  select nuevo_id, case when p.nombre = 'base' then 'base' else p.nombre || '_mo' end,
    case when p.rol_tablero = 'fondo' then 'fondo_mo' else 'caja_mo' end,
    regexp_replace(p.formula_cantidad, '\mA\M', '(MO+TF)', 'g'),
    regexp_replace(regexp_replace(p.formula_largo, '\mTC\M', 'TF', 'g'), '\mA\M', '(MO+TF)', 'g'),
    regexp_replace(regexp_replace(p.formula_ancho, '\mTC\M', 'TF', 'g'), '\mA\M', '(MO+TF)', 'g'),
    p.resta_largo, p.resta_ancho, p.cantos, p.tarugos, p.soportes, p.orden, p.notas, 'local',
    coalesce(p.visualizacion, '{}'::jsonb) || jsonb_strip_nulls(jsonb_build_object(
      'y', case when p.nombre = 'base' then 'P-D' when p.nombre = 'fondo' then 'P-TF-D' end,
      'z', case
        when p.nombre in ('base', 'lateral') then '0'
        when p.nombre = 'fondo' then '(MO+TF-H)/2'
        when p.nombre = 'refuerzo_trasero' then 'I===0 ? MO+TF-H : TF'
      end,
      'confirmado', true
    ))
  from public.cot_piezas_plantilla p
  where p.tipo_mueble_id = mo_id and p.nombre <> 'tapa';

  if (select count(*) from public.cot_piezas_plantilla
      where tipo_mueble_id = nuevo_id and nombre = 'entrepano_fijo' and formula_cantidad = '1') <> 1
    or (select count(*) from public.cot_piezas_plantilla
        where tipo_mueble_id = nuevo_id and nombre = 'base') <> 1
    or (select count(*) from public.cot_piezas_plantilla
        where tipo_mueble_id = nuevo_id and nombre in ('puerta', 'frente')) <> 1 then
    raise exception 'TW-MO requiere un entrepaño fijo, una base y una puerta superior';
  end if;
end $$;
