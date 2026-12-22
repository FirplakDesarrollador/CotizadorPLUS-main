-- Espacio para guardar manualmente la URL de la carpeta SharePoint en Pipeline.
alter table public.cot_pipeline
  add column if not exists link_carpeta_sharepoint text;

comment on column public.cot_pipeline.link_carpeta_sharepoint is
  'URL de la carpeta SharePoint asociada al proyecto; se completa cuando esté habilitada la creación de carpetas.';
