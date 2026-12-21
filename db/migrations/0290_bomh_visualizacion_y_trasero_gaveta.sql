-- BOMH-1 y todas sus variantes: frente_izq/frente_der se ubican entre el
-- entrepaño fijo y el refuerzo delantero, y el entrepaño fijo se desplaza con
-- el alto libre del horno (horno_alto). En variantes sin FE, trasero_gaveta
-- sigue la altura real de frente_gaveta: 68 mm por debajo de 180 mm y 183 mm
-- desde 180 mm.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

update public.cot_piezas_plantilla p
set visualizacion = coalesce(p.visualizacion, '{}'::jsonb) || jsonb_build_object(
      'version', 1,
      'funcion', 'frente',
      'plano', 'XZ',
      'intercambiar', false,
      'x', case when p.nombre = 'frente_izq' then 'TC' else 'L-TC-W' end,
      'y', '0',
      'z', 'MW > 0 ? A-80-MW : FI+TR',
      'confirmado', true,
      'nota', 'Frente lateral del horno: largo igual al alto libre del horno y ancho (L - largo del horno) / 2; queda entre el entrepaño fijo y el refuerzo delantero.'
    ),
    updated_at = now()
from public.cot_tipos_mueble t
where t.id = p.tipo_mueble_id
  and t.pref ~ '^BOMH-1(-FE)?(-SM|-SMG)?(-SF)?$'
  and p.nombre in ('frente_izq', 'frente_der');

update public.cot_piezas_plantilla p
set visualizacion = coalesce(p.visualizacion, '{}'::jsonb) || jsonb_build_object(
      'y', '0',
      'z', 'MW > 0 ? A-80-TR-MW : FI',
      'confirmado', true,
      'nota', 'Entrepaño fijo con profundidad de base, detrás de los frentes; su posición sigue el alto libre del horno (horno_alto).'
    ),
    updated_at = now()
from public.cot_tipos_mueble t
where t.id = p.tipo_mueble_id
  and t.pref ~ '^BOMH-1(-FE)?(-SM|-SMG)?(-SF)?$'
  and p.nombre = 'entrepano_fijo';

update public.cot_piezas_plantilla p
set formula_ancho = '(A-80/25.4-TR-horno_alto)<180/25.4 ? 68/25.4 : 183/25.4',
    resta_ancho = 0,
    updated_at = now()
from public.cot_tipos_mueble t
where t.id = p.tipo_mueble_id
  and t.pref ~ '^BOMH-1(-SF)?$'
  and p.nombre = 'trasero_gaveta';

update public.cot_piezas_plantilla p
set formula_ancho = '(fijo_inferior_z-30/25.4-3.2/25.4)<180/25.4 ? 68/25.4 : 183/25.4',
    resta_ancho = 0,
    updated_at = now()
from public.cot_tipos_mueble t
where t.id = p.tipo_mueble_id
  and t.pref ~ '^BOMH-1(-SM|-SMG)(-SF)?$'
  and p.nombre = 'trasero_gaveta';
commit;
