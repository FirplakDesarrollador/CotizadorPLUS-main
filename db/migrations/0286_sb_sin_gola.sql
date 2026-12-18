-- SB: copia curada de SB-SM sin gola de madera ni refuerzo horizontal.
-- Conserva piezas, reglas, herrajes y agrupacion de SB-SM; la unica excepcion
-- funcional es la puerta, que queda a 3,2 mm (RV) bajo el frente falso:
-- alto de puerta = A - 4.8189 (122,4 mm del frente falso) - RV.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

do $$
declare
  origen public.cot_tipos_mueble%rowtype;
  destino public.cot_tipos_mueble%rowtype;
begin
  select * into strict origen from public.cot_tipos_mueble where pref = 'SB-SM';

  -- SB es nueva: se conserva toda la configuracion de SB-SM y solo se cambia
  -- la identidad, los textos y el estado activo.
  if not exists (select 1 from public.cot_tipos_mueble where pref = 'SB') then
    insert into public.cot_tipos_mueble
    select (jsonb_populate_record(null::public.cot_tipos_mueble,
      to_jsonb(origen) || jsonb_build_object(
        'id', gen_random_uuid(),
        'pref', 'SB',
        'pref_imperial', 'SB',
        'pref_metrico', 'SB',
        'nombre_es', 'Mbl Inf con frente falso y puertas, sin gola',
        'nombre_en', 'Base cabinet false front doors, no gola',
        'descripcion_es', 'Copia de SB-SM sin gola de madera ni refuerzo horizontal; puertas a 3,2 mm del frente falso.',
        'descripcion_en', 'SB-SM copy without wood gola or horizontal rail; doors 3.2 mm below the false front.',
        'notas', 'Sin gola de madera, sin refuerzo horizontal y sin manijas. Puerta inferior con reveal de 3,2 mm respecto al frente falso.',
        'activo', true,
        'created_at', now(),
        'updated_at', now()))).*;
  end if;

  select * into strict destino from public.cot_tipos_mueble where pref = 'SB';

  -- Mantiene la configuracion de catalogo alineada con SB-SM en cada ejecucion.
  update public.cot_tipos_mueble set
    pref_imperial = 'SB',
    pref_metrico = 'SB',
    nombre_es = 'Mbl Inf con frente falso y puertas, sin gola',
    nombre_en = 'Base cabinet false front doors, no gola',
    categoria = origen.categoria,
    margen_key = origen.margen_key,
    margen_pct = origen.margen_pct,
    familia_code = origen.familia_code,
    descripcion_es = 'Copia de SB-SM sin gola de madera ni refuerzo horizontal; puertas a 3,2 mm del frente falso.',
    descripcion_en = 'SB-SM copy without wood gola or horizontal rail; doors 3.2 mm below the false front.',
    notas = 'Sin gola de madera, sin refuerzo horizontal y sin manijas. Puerta inferior con reveal de 3,2 mm respecto al frente falso.',
    activo = true,
    etiquetas_und = origen.etiquetas_und,
    usa_carton = origen.usa_carton,
    permite_agrupacion = origen.permite_agrupacion,
    grupo_optimizador = origen.grupo_optimizador,
    updated_at = now()
  where id = destino.id;

  delete from public.cot_piezas_plantilla where tipo_mueble_id = destino.id;
  insert into public.cot_piezas_plantilla
  select (jsonb_populate_record(null::public.cot_piezas_plantilla,
    to_jsonb(p) || jsonb_build_object(
      'id', gen_random_uuid(),
      'tipo_mueble_id', destino.id,
      'created_at', now(),
      'updated_at', now()))).*
  from public.cot_piezas_plantilla p where p.tipo_mueble_id = origen.id;

  delete from public.cot_reglas_config where tipo_mueble_id = destino.id;
  insert into public.cot_reglas_config
  select (jsonb_populate_record(null::public.cot_reglas_config,
    to_jsonb(r) || jsonb_build_object(
      'id', gen_random_uuid(),
      'tipo_mueble_id', destino.id,
      'created_at', now(),
      'updated_at', now()))).*
  from public.cot_reglas_config r where r.tipo_mueble_id = origen.id;

  delete from public.cot_herrajes_plantilla where tipo_mueble_id = destino.id;
  insert into public.cot_herrajes_plantilla
  select (jsonb_populate_record(null::public.cot_herrajes_plantilla,
    to_jsonb(h) || jsonb_build_object(
      'id', gen_random_uuid(),
      'tipo_mueble_id', destino.id,
      'created_at', now(),
      'updated_at', now()))).*
  from public.cot_herrajes_plantilla h where h.tipo_mueble_id = origen.id;

  -- Sin gola de madera ni refuerzo horizontal: se retiran ambas piezas.
  delete from public.cot_piezas_plantilla
  where tipo_mueble_id = destino.id
    and nombre in ('gola_madera', 'refuerzo_horizontal');

  -- Puerta inferior: conserva la orientacion normalizada (largo = ancho real,
  -- ancho = alto) y termina a 3,2 mm de la cara inferior del frente falso.
  -- 4.8189 in = 122,4 mm de frente falso; RV = 3,2 mm.
  update public.cot_piezas_plantilla set
    formula_largo = '(L-n_puertas*RV)/n_puertas',
    formula_ancho = 'A-4.8189-RV',
    resta_largo = 0,
    resta_ancho = 0,
    notas = 'Puerta bajo el frente falso: alto A menos 122,4 mm del frente falso y reveal de 3,2 mm (A-4.8189-RV).',
    visualizacion = coalesce(visualizacion, '{}'::jsonb) ||
      '{"version":1,"funcion":"frente","plano":"XZ","intercambiar":false,"confirmado":true,"nota":"Puerta inferior a 3,2 mm bajo el frente falso, sin gola de madera."}'::jsonb,
    updated_at = now()
  where tipo_mueble_id = destino.id and nombre = 'frente';

  -- Frente falso en orientacion normalizada (largo = ancho real, ancho = alto).
  update public.cot_piezas_plantilla set
    formula_largo = 'L-RV',
    formula_ancho = '4.8189',
    visualizacion = coalesce(visualizacion, '{}'::jsonb) ||
      '{"intercambiar":false}'::jsonb,
    updated_at = now()
  where tipo_mueble_id = destino.id and nombre = 'frente_falso';
end $$;

do $$
declare
  destino uuid;
begin
  select id into strict destino from public.cot_tipos_mueble where pref = 'SB' and activo;

  if (select count(*) from public.cot_piezas_plantilla where tipo_mueble_id = destino) <> 7 then
    raise exception 'SB debe quedar con siete piezas (SB-SM sin gola_madera ni refuerzo_horizontal)';
  end if;
  if exists (
    select 1 from public.cot_piezas_plantilla
    where tipo_mueble_id = destino and nombre in ('gola_madera', 'refuerzo_horizontal')
  ) then
    raise exception 'SB no debe conservar gola_madera ni refuerzo_horizontal';
  end if;
  if not exists (
    select 1 from public.cot_piezas_plantilla
    where tipo_mueble_id = destino and nombre = 'frente'
      and formula_cantidad = 'n_puertas'
      and formula_largo = '(L-n_puertas*RV)/n_puertas'
      and formula_ancho = 'A-4.8189-RV'
      and coalesce(visualizacion->>'intercambiar', '') = 'false'
  ) then
    raise exception 'La puerta de SB debe quedar a 3,2 mm del frente falso (A-4.8189-RV)';
  end if;
  if not exists (
    select 1 from public.cot_piezas_plantilla
    where tipo_mueble_id = destino and nombre = 'frente_falso'
      and formula_largo = 'L-RV' and formula_ancho = '4.8189'
  ) then
    raise exception 'El frente falso de SB debe conservar 122,4 mm (4.8189) de alto';
  end if;
  if (select count(*) from public.cot_reglas_config where tipo_mueble_id = destino)
     <> (select count(*) from public.cot_reglas_config r
         join public.cot_tipos_mueble t on t.id = r.tipo_mueble_id
         where t.pref = 'SB-SM') then
    raise exception 'SB debe conservar todas las reglas de SB-SM';
  end if;
  if not exists (
    select 1 from public.cot_reglas_config
    where tipo_mueble_id = destino and variable = 'n_entrepanos' and valor = '0'
  ) or not exists (
    select 1 from public.cot_reglas_config
    where tipo_mueble_id = destino and variable = 'n_cajones' and valor = '0'
  ) then
    raise exception 'SB debe conservar las reglas sin entrepano ni cajones de SB-SM';
  end if;
  if (select count(*) from public.cot_herrajes_plantilla where tipo_mueble_id = destino)
     <> (select count(*) from public.cot_herrajes_plantilla h
         join public.cot_tipos_mueble t on t.id = h.tipo_mueble_id
         where t.pref = 'SB-SM') then
    raise exception 'SB debe conservar todos los herrajes de SB-SM';
  end if;
  if exists (
    select 1 from public.cot_herrajes_plantilla
    where tipo_mueble_id = destino and rol = 'manija'
  ) then
    raise exception 'SB no debe agregar manijas: SB-SM no las lleva';
  end if;
end $$;
commit;
