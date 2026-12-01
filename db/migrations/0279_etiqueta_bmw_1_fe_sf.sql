update public.cot_tipos_mueble
set nombre_es = 'Mbl Inf para microondas con 1 gaveta Riel FE (sin fondo)',
    updated_at = now()
where pref = 'BMW-1-FE-SF'
  and nombre_es is distinct from 'Mbl Inf para microondas con 1 gaveta Riel FE (sin fondo)';
