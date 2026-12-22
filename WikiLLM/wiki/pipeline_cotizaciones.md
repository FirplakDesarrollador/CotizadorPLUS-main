# Pipeline CEFI y cotizaciones

## Navegación y alcance

Un único espacio `/cotizaciones`: lista y creación de proyectos, `?vista=registro`,
`?vista=pipeline` y `?vista=dashboard`. Las vistas auxiliares ocupan todo el ancho;
Volver retorna a la lista. La lista conserva dos columnas y su tabla tiene
altura fija, scroll propio y cabecera sticky. A 1100 px la cuadrícula se apila.

La barra Registro/Pipeline/Dashboard se encuentra dentro de la columna derecha,
encima de la tarjeta del listado y separada de Guía/Tips. Cada botón aumenta
su tamaño visual un 0,5 % mediante `scale(1.005)`. En las vistas de ancho
completo la barra acompaña a Volver en su propia fila.

Registro exige cliente, país y moneda para crear el borrador en Pipeline. Aplica la fecha de Bogotá al guardarlo y ordena los registros del mismo día por hora de creación. El enlace de confirmación abre el detalle del registro guardado. Registro reúne los campos de Form CEFI más Asesor y Estimador. Al marcar Mesones, Material por producto muestra el catálogo de Materiales y Parámetros → Mesones. El servidor valida el ID y guarda el nombre y origen dentro del registro. Los productos de gabinete conservan sus tipos de tablero. Ubicación se
divide en país y ciudad. Productos admite selección múltiple y el punto 7
captura el material por cada producto elegido y lo guarda como objeto JSON
en `tipo_tablero`. El formulario pide confirmar antes de guardar y permite omitir los campos opcionales. La tarifa (punto 15)
solo se habilita para USA/Estados Unidos y no es obligatoria. El punto 14 solo
ofrece zócalo de madera y PVC; el punto 15 (margen adicional) ya no se captura.
El adjunto es solo una URL: no hay subida de archivos. La acción valida las
opciones, fechas, tarifa, URLs y normaliza la tarifa fuera de Estados Unidos,
e inserta únicamente `cot_pipeline` con el creador de sesión.

Pipeline tiene búsqueda literal, filtros por estado/país/asesor/estimador,
orden por fecha, páginas de 25 y monitor de estados. El drawer muestra todos
los campos, permite editar solo columnas autorizadas y conserva la identidad
de importación, el origen y los metadatos. Los históricos incompletos muestran
Sin dato; no se inventan clientes ni fechas. Los registros vinculados cambian
su estado desde la cotización, no desde el drawer.

## Datos, estados y permisos

- `0238_pipeline_estados_unificados`: amplía el CHECK de cotizaciones sin
  actualizar filas. Catálogo: borrador, enviada, en_pausa, reproceso, aprobada,
  rechazada, descartada. El resumen agrupa pendientes=borrador;
  en curso=en_pausa+reproceso; cerradas=enviada+aprobada;
  perdidas=rechazada+descartada. `cerrada` no es un estado válido.
- `0239_pipeline_cefi`: tabla independiente con campos comerciales, moneda,
  configuración solicitada, fechas, importes separados USD/COP y enlaces.
  Incluye `tipo_origen`, `origen_excel` y `clave_importacion` para preservar
  el Excel. Cliente y fecha de ingreso solo pueden ser nulos con origen histórico,
  excepción autorizada por el usuario. La creación por formulario los exige.
- `0240_pipeline_vinculo`: columna opcional única `pipeline_origen_id` en
  cotizaciones, FK y trigger de sincronización. No modifica filas históricas.
- `0241_pipeline_consultas`: RPC `cot_pipeline_filtradas`,
  `cot_pipeline_resumen`, `cot_pipeline_opciones`. Son SECURITY INVOKER,
  `search_path=public,pg_temp`, sin SQL dinámico y con RLS.

RLS reproduce el patrón existente: lectura para autenticados; INSERT requiere
`creado_por=auth.uid()`; UPDATE/DELETE solo dueño o admin, con WITH CHECK.
Se revocan permisos de public/anon y se otorgan a authenticated/service_role.
El frontend utiliza sesión y cookies; nunca la clave de servicio. Los históricos
importados no reciben un propietario inventado (`creado_por` nulo): los edita
admin. Índices en estado, país, fechas, cotización y creador.

## Crear y vincular una cotización

Crear cotización guarda una preselección local con solo pipelineId, cliente,
país, ciudad y nombre. Viaja a `/cotizaciones?pipeline=<id>`; el formulario
comprueba el ID y recupera únicamente esos campos. Moneda, TRM, empresa,
familias y materiales siguen a cargo del cotizador. La preselección se borra
solo después del éxito; si el guardado falla se conserva.

La acción valida acceso al origen antes de llamar a la creación normal. El
INSERT incluye el origen opcional y su trigger enlaza la oportunidad dentro
de la misma transacción. La unicidad impide dos creaciones concurrentes;
si falla el enlace se revierte el INSERT completo. Reintentar un origen ya
vinculado abre su cotización. No se cambió el motor ni la configuración de
materiales.

El mismo trigger propaga cambios de estado hacia Pipeline bajo RLS. No hay
sincronización inversa. El FK `cot_pipeline.cotizacion_id` usa ON DELETE SET
NULL: borrar una cotización conserva la oportunidad y su último estado.

## Importación CEFI del 2026-11-05

El script `scripts/importar-pipeline-cefi.mjs` hace preflight sin flags;
`--apply` inserta. Requiere el Excel local y las credenciales administrativas
ya configuradas. Nunca actualiza registros importados.

La hoja tiene 444 filas después del encabezado, pero 439–445 están vacías:
el usuario autorizó importar **437** y omitir **7**. Primera aplicación:
444 leídas, 437 insertadas, 0 duplicadas, 7 vacías, 0 errores.
Segunda aplicación de control: 0 insertadas, 437 duplicadas omitidas.

Se preservan las 39 columnas, encabezados, valores, fórmulas, textos formateados,
comentarios y enlaces en `origen_excel`. Las fechas numéricas usan origen
1899-12-30 y UTC. Faltan 34 clientes y 35 fechas de ingreso: permanecen nulos.
Estados importados: enviada 379, descartada 33, en_pausa 16, reproceso 3,
rechazada 2, borrador 4. El tipo Excel/TEOWIN/Plus se conserva en `tipo_origen`;
no se sustituye por FIRPLAK/CEMA. Las tasas auxiliares Sep/Oct 4100/3050 no
son TRM de esas oportunidades y no se asignaron a ninguna fila.

El primer preflight rechazó dos fechas límite sin insertar nada. Con aprobación
expresa: fila 201 `27/04/02026` se interpreta como 2026-04-27; fila 301 `-`
permanece nula. Los originales se conservan. Fila 327 `USD 28.678,5` se
interpreta como 28678,5 USD y conserva el texto original.

La identidad de importación es SHA256 de código, oportunidad, fecha y cliente
originales; queda persistida e inmutable al editar. Por eso una nueva corrida
no reinserta un histórico que luego se editó manualmente. No se confunden filas
vacías con oportunidades ni se crean cotizaciones a partir del Excel.

## Dashboard único

Los KPIs, filtros, gráficas, orden, paginación y CSV existentes continúan en
`?vista=dashboard`. El formulario de filtros incluye el hidden vista=dashboard.
La ruta antigua responde HTTP 301 conservando sus parámetros mediante un Route
Handler: `redirect()` de Next usa 307, no el código requerido.

El bloque Pipeline consulta el histórico de oportunidades de todas las fechas
y lo identifica explícitamente. Sus importes no se suman a las cotizaciones:
son oportunidades y pueden no estar vinculadas. Incluye total, pendientes,
en pausa, vencidas sin cotización, FOB USD/COP, estados y primeras 25
oportunidades; el detalle completo y sus filtros están en Pipeline.

Los componentes del dashboard se movieron a `src/app/cotizaciones/`.
La acción CSV se llama `dashboard-actions.ts` para evitar colisionar con el
`actions.ts` existente de cotizaciones. Solo queda el handler de compatibilidad
bajo `dashboard/`; se retiraron su página, loading y error originales.

## Pruebas, seguridad y límites

Los checkpoints antes/después de las fases se guardan fuera de Git en
`artifacts/`. Las 11 cotizaciones conservaron 7 borrador y 4 enviadas en
todas las fases. Hay respaldo legible previo en
`artifacts/backup-cotizaciones-pre-pipeline.json`. No se emitió UPDATE/DELETE
sobre cotizaciones, líneas o versiones para implementar/probar el módulo.

Pruebas SQL transaccionales: catálogo/agrupación, RLS ajena, enlace atómico,
unicidad y RPC del dashboard. La sincronización de estado usa el trigger real
en una tabla temporal de eventos. No se prueba borrando cotizaciones reales:
se comprueba el FK ON DELETE SET NULL. Los fixtures se revierten con rollback.

Pruebas de navegador con Playwright/Chromium local (plugin Browser no
disponible): registro completo, edición/recarga, filtros, preselección,
CSV, redirect 301, navegación, paginación y scroll. Solo sus propios fixtures
Pipeline se insertan/editan/eliminan. No se crean cotizaciones persistentes.
Anchos 1440, 1280 y 1100: sin overflow horizontal del documento y cabecera fija.

Las suites `tests/pipeline-*.test.ts` protegen normalización, importación,
deduplicación tras edición, preselección, validación, permisos de acciones y
consultas paginadas. El manifiesto las asigna a persistencia. No se cambia la
línea base ni las aserciones anteriores. Ver el informe final en artifacts
para los resultados de compuerta y auditoría finales.

## Cierre de verificación

`quality:plan` sin archivos de código huérfanos; `quality:gate` aprobado con
99 suites, exit 0, sin regresiones de tipos/lint. `quality:learn -- --strict`
sin HIGH; la última ejecución tiene siete avisos de latencia (dos MED y
cinco LOW) del optimizador y cliente Supabase, ajenos a Pipeline. Se conciliaron las 437 filas contra los 39
valores de origen y todos los campos importados: cero diferencias.

Las 11 cabeceras coinciden exactamente con las columnas del respaldo previo,
incluidos importes, estados y ubicación. Auditorías de propuestas y herrajes
en modo estricto sin diferencias ni errores. KUNDARA y Milán Closet generaron
dos PDF por proyecto con texto idéntico entre cargas, 10 y 4 páginas
respectivamente; páginas renderizadas revisadas. Para respetar la prohibición
de UPDATE a cotizaciones se generaron desde el navegador sin ejecutar
Guardar e imprimir, que guarda la plantilla. No se cambió el PDF ni su código.

El reporte completo, con conteos antes/después por fase, versiones de
migraciones, listado de archivos y límites de QA, queda fuera de Git en
`artifacts/pipeline-informe-final.md`. Al cerrar la implementación inicial
todavía no se había realizado commit, push ni despliegue remoto.

## Publicación autorizada: 2026-11-05

Se prepara la promoción completa LIz → DEV → main, incluido el ajuste de los
botones sobre la tarjeta y el PDF Form CEFI de referencia, sin modificar su
contenido. Se verificaron las migraciones 0238–0241 mediante el script
idempotente: ya estaban registradas y no se reaplicaron. El preflight del
importador tiene 437 duplicados existentes y cero filas pendientes; las siete
vacías siguen omitidas. Las 11 cotizaciones mantienen siete borrador y cuatro
enviadas. La publicación exige la suite completa y learn sin HIGH antes del
commit. Los respaldos de artifacts y el Excel fuente permanecen fuera de Git.

La auditoría del contenido preparado detectó una asociación nominal faltante:
las pruebas directas del validador estaban en pipeline-registro.test.ts. Se
renombraron a pipeline-campos.test.ts sin cambiar sus aserciones; se agregaron
pruebas dedicadas del vínculo (dueño/admin, sesión, reintentos y errores) y de
filtros/enlaces. Se repite la suite completa antes de publicar.

Validación de publicación: suite completa aprobada con 101 archivos de pruebas,
20 casos específicos Pipeline aprobados y learn estricto sin HIGH. Sin
regresiones de TypeScript, ESLint o tests y sin cambios de la línea base.

## Referencias y datos desconocidos: 2026-11-05

La columna Referencia muestra el valor guardado en `cot_pipeline.codigo` para
cotizaciones PLUS vinculadas y abre `/cotizaciones/{id}`. La referencia se fija
al crear el registro o cotización: `YY` más consecutivo de tres cifras, o
`YYPRBnn` para nombres que contienen prueba/pruebas. Las cotizaciones originadas
en pipeline heredan el mismo valor y la impresión CEMA/FIRPLAK usa ese código.
El contador se calcula en hora de Bogotá y no cambia referencias históricas al
cambiar el año. La migración `0288_referencias_cotizacion.sql` asigna referencias
a cotizaciones existentes y sincroniza las filas de pipeline vinculadas.
El código histórico permanece en `codigo` y `origen_excel`, pero deja de ser
editable y se elimina del prefijo del nombre cuando coincide exactamente.
La búsqueda admite también la referencia PLUS; no cambia la cotización.

La migración 0242 incorpora `campos_desconocidos` y permite instalado nulo.
Los campos del registro requieren una respuesta explícita: los opcionales
admiten Desconocido, que guarda null más su marcador. Nombre, cliente, país y
moneda requieren valores concretos. Los históricos sin marcador conservan
Sin dato. Al editar con un valor conocido se elimina el marcador correspondiente.

`scripts/sincronizar-referencias-pipeline.ts` permite revisar y aplicar relaciones
explícitas uno a uno, con respaldo previo y control de concurrencia por updated_at.
Se limpiaron 374 nombres y vincularon ocho coincidencias claras de 437 registros.
Las 11 cotizaciones se compararon antes y después sin modificaciones.
Tras confirmación explícita del usuario se agregaron Satori cocinas a 26080
DYCO Satori y ELEVEN Apto modelo a 26053 Eleven Showroom (no Cocina Modelo).
El usuario identificó después Condominio V como 26041 Ramstack - CONDOS V,
Costa Rica. Se vincula esa oportunidad, sin asociar Condominio el Roble.
El total queda en once oportunidades vinculadas a las once cotizaciones.

Relacionados: [Dashboard](dashboard_cotizaciones.md),
[protocolo PDF](protocolo_pdf_cotizaciones.md),
[ubicación y RLS](clientes_supabase_rls.md).

## Campos de Registro y carpeta SharePoint

El formulario de Registro CEFI omite los campos anteriores `link_documentos`
(punto 20) y `adjunto_url` (punto 23). Las etiquetas visibles restantes se
renumeran consecutivamente del 1 al 23. Al pie del formulario se muestra el
aviso solicitado sobre la futura creación de una carpeta.

Al guardar un Registro CEFI nuevo, `cot_registrar_pipeline_cefi` inserta el
registro y una operación elegible SharePoint en una transacción. El trigger
existente asigna `codigo` antes de devolver la fila. La Server Action invoca la
Edge Function `crear-carpeta-sharepoint`, que valida la sesión, correo Auth
confirmado y propiedad, reclama la operación con bloqueo atómico, crea la
carpeta `referencia - proyecto - cliente` directo dentro de
`SHAREPOINT_FOLDER_ID` (`CEFI/Proyectos Exterior`) con Microsoft Graph, sin
subcarpeta del correo, y persiste `webUrl` en `link_carpeta_sharepoint`. En el
alta, la función solo consume operaciones que nacieron en esa inserción; las
importaciones y ediciones no crean filas en el ledger. La creación manual desde
Pipeline puede habilitar perezosamente una fila para registros históricos (ver
abajo). `cotizaciones.ts` no programa carpetas.

La migración `0293_pipeline_sharepoint_operaciones` crea el ledger vacío, sin
backfill. El estado fallido se puede reintentar desde el aviso del formulario;
la Edge Function vuelve a validar dueño y elegibilidad. Si Graph devuelve un
conflicto y el ledger no tiene el DriveItem asociado, la operación falla de
forma segura: no adopta una carpeta solo porque coincida el nombre. No se
modifican permisos de SharePoint ni políticas RLS de `cot_pipeline`; un trigger
reserva la escritura del enlace al rol `service_role`.
Si el PostgREST no encuentra `cot_registrar_pipeline_cefi`, la Server Action
identifica que falta la migración `0293` en ese backend y no intenta invocar la
Edge Function.
`link_documentos` y `adjunto_url` históricos permanecen en la base.

### Creación manual desde Pipeline (2026-12-22)

En la tabla del Pipeline, la celda `Carpeta SharePoint` muestra un botón
`Crear` cuando el registro no tiene enlace válido (en lugar de `Sin dato`). El
botón llama a la Server Action `crearCarpetaPipelineAction`, que exige sesión e
invoca la Edge Function `crear-carpeta-sharepoint` con `{ pipelineId }`; mientras
procesa muestra `Creando…` y un error en línea por fila si falla. Al responder
con una URL HTTPS, la celda cambia de inmediato a un botón `Abrir carpeta` y
refresca la vista; los registros que ya tenían enlace también muestran
`Abrir carpeta` como botón. Los clics de la celda SharePoint no abren el modal
de detalle.

La Edge Function autoriza al propietario (`creado_por`) o a un administrador
(`cot_perfiles.rol = 'admin'`), devuelve de forma idempotente el enlace
existente si ya lo hay y, para registros históricos sin fila en el ledger,
crea perezosamente la fila de `cot_pipeline_sharepoint_operaciones` con
`service_role` antes de usar los RPC de reclamación y cierre. La carpeta se crea
directo bajo `SHAREPOINT_FOLDER_ID` (`Proyectos Exterior`), como las carpetas
existentes. El despliegue de la Edge Function es necesario para que este flujo
opere online.

### Verificación de carpeta eliminada y reactivación de Crear (2026-12-22)

Al cargar el Pipeline, `cargarPipeline` reúne los registros visibles (y el
seleccionado) con un enlace HTTPS de SharePoint e invoca la Edge Function
`crear-carpeta-sharepoint` con `{ accion: 'verificar', pipelineIds }`. La Edge
Function usa Microsoft Graph para confirmar que cada carpeta sigue existiendo:
los registros con `drive_item_id` en el ledger consultan
`GET /drives/{drive-id}/items/{item-id}` y se consideran existentes si Graph
devuelve una carpeta; los enlaces históricos sin `drive_item_id` extraen el
nombre de la carpeta desde la URL (ruta directa o parámetro `id` de
`AllItems.aspx`) y lo comparan una sola vez contra los hijos de
`SHAREPOINT_FOLDER_ID`. Un 404 (`itemNotFound`), 410 o la ausencia del nombre en
la carpeta padre confirman que la carpeta fue eliminada; un 403, error de red,
respuesta inesperada o URL no interpretable no borra el enlace.

Si la carpeta falta, la Edge Function reinicia la fila del ledger a `pendiente`
(limpia `drive_item_id`, `carpeta_url`, error, intentos y bloqueo) y limpia
`link_carpeta_sharepoint` con `service_role` solo si conserva la URL verificada;
si la limpieza del enlace falla restaura el ledger. Luego responde con los IDs
`ausentes` y `cargarPipeline` los presenta con el enlace en `null`, de modo que
la celda `Carpeta SharePoint` muestra el botón `Crear` en lugar de `Abrir
carpeta`. Al pulsar `Crear`, la Edge Function crea una carpeta nueva sin el
`drive_item_id` eliminado. La tabla también descarta el enlace optimista local
cuando el servidor devuelve una fila nueva. Requiere redesplegar la Edge
Function `crear-carpeta-sharepoint` y la aplicación para operar online.

Diagnóstico del caso `26106` (2026-12-22): el registro
`4b559cc4-a307-46cd-876c-142843da6d23` (`ARPRO ARQUITECTOS INGENIEROS S.A`,
borrador del 2026-12-21) se creó a las 19:58 UTC con la Edge Function v7
desplegada y su ledger quedó en `estado='creada'` con `drive_item_id`
`01OVMNJ5MA4BIQ7NHCUNFZ4QQ2XIKVI66T` y enlace directo en
`link_carpeta_sharepoint`; la carpeta se eliminó después en SharePoint. La
Edge Function v7 desplegada (actualizada a las 19:55 UTC) aún no contiene la
acción `verificar`, por lo que la aplicación mantiene el enlace por el criterio
fail-open. El código local reconoce la URL directa como
`26106 - ARPRO ARQUITECTOS INGENIEROS S.A - NOMAD CABRERA`, consulta el
`drive_item_id` y lo marca ausente ante un 404 de Graph; falta desplegar la
Edge Function y la aplicación para corregirlo online.

### Enlace de carpetas existentes (2026-12-22)

`scripts/link_existing_sharepoint_folders.ts` vincula con `service_role` la
columna `link_carpeta_sharepoint` de trece registros históricos con carpetas
que ya existían en SharePoint, sin pasar por Microsoft Graph ni crear filas en
el ledger de operaciones. Solo acepta coincidencia única de `codigo` y de
`nombre_proyecto` normalizado, omite filas con otro enlace y no sobrescribe;
funciona en modo plan por defecto o con `--apply`, y verifica cada escritura
releyendo la fila. Enlaces aplicados y verificados: 26104, 26105, 26102, 26101,
26099, 26098, 26095, 26094, 26092, 26090, 26089, 26088 y 26087. La carpeta se
identificó desde el enlace guardado en `link_documentos` (parámetro `id` o ruta
directa a `Proyectos Exterior`): en 26104 fue
`26104 - Colpatria  - Bambue ET II`; en 26101, `26101 - Related Urban
Construction - Liberty Square Phase VI - BLDG 1-2`; en 26102,
`26102 - Contructora Flormorado S.A.S - PLAYA ESCONDIDA`; y en 26105,
`26105 - WSD - of Brooksville`. Respaldos previos locales en
`.tmp/sharepoint-link-backup-26104-1797966914195.json`,
`.tmp/sharepoint-link-backup-extra-1797967444936.json` y
`.tmp/sharepoint-link-backup-1797965772982.json`.

Queda sin enlazar una fila borrador sin `codigo` (`Corteza Torre 1`, cliente
`ingeurbe`, id `5917b01d-1d18-46ae-9396-11cf98f7c1a2`) cuyo `link_documentos` y
`adjunto_url` apuntan a la carpeta
`26103 - ingeurbe - Corteza Torre 1 y Torre 2`: no cumple la coincidencia única
de `codigo` y requiere revisión antes de asignarle referencia o enlace.

La validación previa intenta `GET /sites/{site-id}/drives`. Si Graph responde
403, la función comprueba `GET /drives/{drive-id}/items/{folder-id}` porque la
creación usa `SHAREPOINT_DRIVE_ID` y `SHAREPOINT_FOLDER_ID`. Un `site-id` en
forma de URL `https://tenant.sharepoint.com/sites/...` se normaliza a
`hostname:/sites/...`. El aviso de Registro, el reintento y el botón Crear
muestran la causa sanitizada (HTTP y código Graph, variables faltantes o
permiso insuficiente) sin secretos. Un 403 `accessDenied` indica que el registro
de aplicación no tiene `Files.ReadWrite.All` o `Sites.ReadWrite.All` de
aplicación con consentimiento de administrador, o `Sites.Selected` con
escritura en el sitio. Tras cambiar la Edge Function hay que redesplegar
`crear-carpeta-sharepoint`. El entrypoint usa imports estáticos
(`npm:@supabase/supabase-js@2` y `../_shared/sharepoint.ts`). El runtime de
Supabase no resuelve `await import(variable)` y el bundler no incluye el módulo
compartido.

## Eliminación de oportunidades

El final de la fila del Pipeline ofrece `Eliminar` al creador del registro y a
administradores. El cliente solicita confirmación; la acción del servidor vuelve
a comprobar la propiedad o rol antes de borrar solo la fila de `cot_pipeline`.
Si la oportunidad tiene una cotización vinculada, la relación de origen en la
cotización queda nula por las reglas FK existentes y la cotización se conserva.
La referencia `26106` se liberó eliminando, con autorización del usuario, tanto
el registro de Pipeline como su cotización vinculada; las referencias 26xxx
restantes llegan hasta `26105`.
