update public.cot_tipos_mueble
set nombre_es = 'BBLFD-D-L/R-SF — Mueble inferior esquinero 1 puerta (sin fondo)',
    updated_at = now()
where pref = 'BBLFD-SF'
  and nombre_es is distinct from 'BBLFD-D-L/R-SF — Mueble inferior esquinero 1 puerta (sin fondo)';
