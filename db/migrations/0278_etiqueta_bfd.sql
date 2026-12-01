update public.cot_tipos_mueble
set nombre_es = 'Mbl Inf puertas',
    updated_at = now()
where pref = 'BFD'
  and nombre_es is distinct from 'Mbl Inf puertas';
