-- Los tipos paramétricos anuncian el componente sin fijar un conteo por ancho.
update public.cot_tipos_mueble
set nombre_es = case
  when pref in ('OW', 'OW-SF') then 'Mueble superior abierto'
  when pref in ('OW-MO', 'OW-MO-SF') then 'Mueble superior abierto para microondas'
  when pref ~ '^V(-FE)?(-SF)?$' then 'Mueble inferior de baño con gaveta'
    || case when pref like '%-FE%' then ' Full Extension' else '' end || ' y puertas'
  when pref ~ '^(B|UB)-FE(-SF)?$' then 'Mueble inferior con gaveta Full Extension y puertas'
    || case when pref like 'UB-%' then ' (línea U)' else '' end
  when pref ~ '^UV(-SF)?$' then 'Mueble inferior de baño con gaveta y puerta (línea U)'
  when pref ~ '^BFD-SMG(-SF)?$' then 'Mueble inferior con gola metálica, puertas y entrepaño'
  when pref ~ '^SBFD-SMG(-SF)?$' then 'Mueble inferior lavaplatos con gola metálica y puertas'
  when pref ~ '^SB-SM(-SF)?$' then 'Mueble inferior con frente falso, puertas y gola de madera'
end || case when pref like '%-SF' then ' (sin fondo)' else '' end,
    descripcion_es = case
      when pref ~ '^OW(-SF)?$' then 'Superior abierto con entrepaños según altura.'
      when pref ~ '^OW-MO(-SF)?$' then 'Superior abierto con vano para microondas.'
      when pref ~ '^SB-SM(-SF)?$' then 'Mueble inferior con frente falso y número de puertas según el ancho.'
      else descripcion_es
    end,
    updated_at = now()
where activo
  and pref ~ '^(OW(-MO)?|V(-FE)?|(B|UB)-FE|UV|BFD-SMG|SBFD-SMG|SB-SM)(-SF)?$';
