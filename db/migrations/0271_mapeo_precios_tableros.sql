-- ============================================================================
-- Cotizador PLUS — Caché de precios SAP de tableros
--
-- Aislamiento de producción:
--   * Prefijo cot_ y referencia lógica a cot_tableros.codigo (sin FK física).
--   * Esta migración NO altera ni escribe cot_tableros.
--   * El sync posterior solo actualiza precio_cache y precio_actualizado_en
--     de esta tabla.
--
-- Aplicar en el SQL Editor de Supabase (el dueño la ejecuta a mano).
-- Es idempotente: se puede correr más de una vez sin duplicar filas ni políticas.
-- ============================================================================

create table if not exists public.cot_mapeo_precios_tableros (
  id                      uuid primary key default gen_random_uuid(),
  codigo_cotizador        text not null unique,  -- ref. lógica a cot_tableros.codigo
  sku_sap_base            text not null,
  lista_sap               integer not null,
  proveedor               text not null,
  descripcion_grupo       text,
  activo                  boolean not null default true,
  precio_cache            numeric,               -- COP/m², sin IVA, desde SAP
  precio_actualizado_en   timestamptz,
  created_at              timestamptz not null default now()
);

comment on table public.cot_mapeo_precios_tableros is
  'Mapeo de códigos de cot_tableros a SKU/lista SAP. El precio cacheado se superpone en memoria; no muta cot_tableros.';
comment on column public.cot_mapeo_precios_tableros.codigo_cotizador is
  'Referencia lógica a cot_tableros.codigo. Sin FK física para no acoplar producción.';
comment on column public.cot_mapeo_precios_tableros.precio_cache is
  'Último precio SAP en COP/m² sin IVA. El motor y Admin lo usan solo si activo=true y precio_cache>0.';

alter table public.cot_mapeo_precios_tableros enable row level security;

drop policy if exists cot_mapeo_precios_tableros_sel on public.cot_mapeo_precios_tableros;
drop policy if exists cot_mapeo_precios_tableros_ins on public.cot_mapeo_precios_tableros;
drop policy if exists cot_mapeo_precios_tableros_upd on public.cot_mapeo_precios_tableros;
drop policy if exists cot_mapeo_precios_tableros_del on public.cot_mapeo_precios_tableros;

-- Lectura: cualquier usuario autenticado (cotizador y admin necesitan el overlay).
-- Escritura: solo admin. service_role (sync por token) ignora RLS.
create policy cot_mapeo_precios_tableros_sel on public.cot_mapeo_precios_tableros
  for select using (public.cot_is_authenticated());
create policy cot_mapeo_precios_tableros_ins on public.cot_mapeo_precios_tableros
  for insert with check (public.cot_is_admin());
create policy cot_mapeo_precios_tableros_upd on public.cot_mapeo_precios_tableros
  for update using (public.cot_is_admin()) with check (public.cot_is_admin());
create policy cot_mapeo_precios_tableros_del on public.cot_mapeo_precios_tableros
  for delete using (public.cot_is_admin());

grant select, insert, update, delete on public.cot_mapeo_precios_tableros to authenticated;
grant all on public.cot_mapeo_precios_tableros to service_role;

-- Semilla inicial. ON CONFLICT no pisa caché ni SKU ya cargados.
insert into public.cot_mapeo_precios_tableros
  (codigo_cotizador, sku_sap_base, lista_sap, proveedor, descripcion_grupo, activo)
values
  ('PRIST15CONSTRUCTOR', 'CMPD06-0001-000-0437', 29, 'Primadera', 'Primadera constructor 15 mm', true),
  ('PRIST18CONSTRUCTOR', 'CMPD06-0018-000-1333', 29, 'Primadera', 'Primadera constructor 18 mm', true)
on conflict (codigo_cotizador) do nothing;
