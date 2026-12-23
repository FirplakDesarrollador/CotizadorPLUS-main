# Esquema de Base de Datos (Supabase)

El Cotizador PLUS está integrado con **Supabase** como proveedor de base de datos relacional (PostgreSQL). Para integrarse de manera segura en un entorno de producción compartido, el esquema ha sido diseñado de forma aislada.

## 1. Regla de Aislamiento
Todas las tablas creadas para el cotizador utilizan el prefijo `cot_`. Las referencias a entidades preexistentes del sistema (como `colors`, `clients` o `product_references`) se manejan mediante columnas "blandas" o de referencia lógica (`text` o `uuid` sin llave foránea física o `Foreign Key`). Esto garantiza que el cotizador pueda instalarse sin modificar ni arriesgar la estructura existente de producción.

## 2. Tablas Principales
La base de datos se estructura en torno a los siguientes modelos:

### Configuración e Infraestructura
*   **`cot_perfiles`:** Asocia un usuario de la autenticación (`auth.users`) con un rol (`admin` o `vendedor`).
*   **`cot_parametros`:** Almacena variables globales del sistema en formato `JSONB` (TRM por defecto, márgenes por categoría, porcentaje de desperdicio de madera, formatos estándar).

### Catálogos de Insumos
*   **`cot_tableros`:** Catálogo de melaminas y sustratos (RH, estándar, CARB). Registra las dimensiones físicas de la lámina, el precio bruto y el precio por metro cuadrado.
*   **`cot_mapeo_precios_tableros`:** Mapeo de `cot_tableros.codigo` a SKU/lista SAP y caché de precio COP/m². El sync no escribe `cot_tableros`. Detalle en [precios_tableros_sap.md](precios_tableros_sap.md).
*   **`cot_cantos`:** Catálogo de tapacantos por calibre (ej: `22x1`, `19x0,45`), indicando el costo por metro lineal.
*   **`cot_herrajes`:** Catálogo general de herrajes (bisagras, rieles, manijas) e insumos clasificados como `consumibles` (tarugos, cartón, etiquetas, soportes).
*   **`cot_recargos_cliente`:** *(Desactivada)* Catálogo de recargos por cliente. Actualmente se maneja la rentabilidad de forma exclusiva mediante márgenes.

### Definición del Producto (Data-driven Template)
*   **`cot_tipos_mueble`:** Cabecera de los muebles disponibles para cotizar (ej: BFD, SBFD). Vincula cada tipo a su política de margen respectiva (`margen_key`).
*   **`cot_piezas_plantilla`:** Contiene las fórmulas matemáticas (en formato texto) para despiezar cada mueble en base al Largo ($L$), Alto ($A$) y Profundidad ($P$). Define además la orientación del tapacanto (`cantos` en formato JSON).
*   **`cot_reglas_config`:** Reglas condicionales con prioridad para calcular variables dinámicas (como cantidad de puertas, cajones o refuerzos) basadas en las dimensiones provistas por el usuario.

### Transaccionales (Cotizaciones)
*   **`cot_cotizaciones`:** Cabecera del documento de cotización (cliente, moneda, TRM congelada, estado del negocio).
*   **`cot_cocinas`:** Jerarquía de cocinas dentro de un proyecto. Almacena el nombre, orden, cantidad (multiplicador de los muebles internos) y totales acumulados en COP/USD.
*   **`cot_cotizacion_lineas`:** Líneas individuales que componen el presupuesto. Almacena las dimensiones, cantidad solicitada, variables de diseño, la anotación libre exclusiva de esa línea y el objeto `breakdown` final (JSON) generado por el motor para auditoría histórica. `anotaciones` no modifica la tipología ni el cálculo.
*   **`cot_grupos_modulos`:** Bloques físicos ordenados dentro de una cocina. Almacena la letra canónica, el código concatenado, los subtotales y el breakdown estructural del grupo. Cada línea apunta a un grupo y conserva su posición de izquierda a derecha.
*   **`cot_cotizacion_versiones`:** Historial inmutable de snapshots JSONB del agregado completo (cabecera, cocinas, grupos y líneas). Las versiones se generan exclusivamente por solicitud manual del usuario; no existen respaldos automáticos.

### Extensiones para agrupación

La migración `0020_agrupacion_modulos.sql` incorpora:

- `sistema_medida` en la cotización (`imperial` o `metrico`), fijado al crear el proyecto.
- Prefijos `pref_imperial` y `pref_metrico`, más `permite_agrupacion`, en los tipos de mueble. La equivalencia confirmada `BFD -> IP` se precarga; las demás quedan editables desde Diseño.
- `modo_agrupacion`, `clave_fusion` y `formula_largo_grupo` en las plantillas de piezas, también editables por un administrador.
- `grupo_id`, `posicion_grupo` y `codigo_modulo` en las líneas.
- Backfill de cada línea histórica como bloque unitario A, B, C… sin modificar sus importes ni breakdown históricos.

La tabla de grupos tiene RLS vinculada al propietario de la cotización o al rol administrador. La migración debe aplicarse antes de desplegar el código que consulta estas columnas.

`cot_cotizaciones.notas` contiene el historial JSON de comentarios internos del estado actual. Se modifica exclusivamente mediante `cot_agregar_comentario`, que anexa entradas inmutables y valida propiedad o rol administrador. Al formar parte de la cabecera, el historial queda aislado por snapshot de versión y no se muestra en documentos impresos.

La autoría se conserva en `cot_cotizaciones.creado_por`. El nombre visible se
mantiene en `cot_perfiles.nombre`, se elige durante el ingreso y se consulta para
la columna “Cotizado por”; no se sustituye el UUID de autor por texto.

`codigo_modulo` (el código que se ve en la columna "Módulo" de la tabla de la cocina) lo recalcula siempre `recalcularGrupo()` en `src/lib/cotizaciones.ts`, a partir del prefijo base del tipo de mueble (`prefImperial`/`prefMetrico`, ej. `DB`) y el largo — nunca a partir del `pref` guardado en la línea. Para los muebles `DB` (cajonera), la tipología elegida en el formulario (ej. `DB-1S`, campo "Tipología DB") se guarda por separado como `config.dbTipo` en `cot_cotizacion_lineas` y `recalcularGrupo()` la anexa como sufijo al final del código (`DB15-1S`). Antes de este fix, `dbTipo` no se persistía y el sufijo se perdía cada vez que se creaba o editaba el módulo, aunque el formulario lo mostrara seleccionado.

Para los muebles `W` (superior de pared / Wall cabinet) y `PN` (Panel), `recalcularGrupo()` también anexa el alto justo después del largo (`W3614` = 36 de largo, 14 de alto), porque a diferencia de los demás tipos su alto sí es variable y no queda implícito en el resto de la descripción. El orden final del código es `prefijo + largo + alto(solo W/PN) + sufijo DB(solo DB)`.

Cuando el prefijo lleva su propio sufijo separado por guion — hoy solo las tres tipologías FE (`B-FE`, `UB-FE`, `V-FE`) — la medida se inserta **antes** del guion, no al final: `B-FE` + 12" da `B12-FE`. La regla comercial es que la medida va siempre inmediatamente después de la letra base. Lo resuelve `codigoModulo()` en `src/lib/module-groups.ts` partiendo el prefijo en el primer `-`; los prefijos sin guion no cambian, de modo que el alto de `W`/`PN` y el sufijo de tipología de `DB` se siguen concatenando al final como antes. La migración `0041_codigo_modulo_medida_antes_del_sufijo.sql` normalizó las líneas ya guardadas con el formato viejo; excluye a `DB` porque ahí el guion pertenece al sufijo de tipología (`DB25-1S`), no al prefijo.

En el formulario (`AddLineForm.tsx`), al seleccionar un tipo `W` en el combo "Tipo", el campo "Prof" se fuerza a `12` por defecto (`handleTipoChange`), porque el fondo estándar de un mueble superior de pared es 12" y rara vez cambia.

La migración 0020 fue aplicada y verificada en Supabase **I+D** el 2026-07-15. El backfill produjo un grupo por cada una de las ocho líneas históricas existentes, sin líneas huérfanas, y dejó activas las cuatro políticas RLS del nuevo modelo.

### Versionado persistente

La migración `0024_versiones_cotizacion.sql` añade la tabla de versiones y las funciones RPC `cot_guardar_version` y `cot_restaurar_version`. La migración `0123_versiones_manuales_inmutables.sql` actualiza ambas funciones para requerir nombre obligatorio, eliminar los respaldos automáticos en restauraciones y restituir `config_default` y `config` atómicamente. La captura se serializa bajo bloqueo de la cabecera. La restauración repone todo el agregado dentro de una única transacción sin crear versiones espurias.

La migración 0024 fue aplicada en Supabase **I+D** el 2026-07-22. Se verificó la existencia de la tabla, las dos funciones RPC y las dos políticas RLS.

### Materiales globales persistentes del proyecto

La migración `0026_config_default_cotizacion.sql` añade `config_default jsonb` a `cot_cotizaciones`. Guarda el preset de materiales (tableros por rol, perfil, cantos de frente/caja, margen) y la opción estructural `conFondo` capturados en el formulario "Nuevo proyecto / cotización". Antes de esta migración ese preset solo viajaba codificado en el parámetro `?cfg=` de la redirección tras crear el proyecto, así que se perdía al volver a abrir la cotización más tarde (los formularios de módulo y el panel "Materiales del proyecto" volvían a los valores por defecto del sistema). Ahora:

- `crearCotizacion` guarda el preset elegido en `config_default` al crear el proyecto.
- Cada cambio en el panel "Materiales del proyecto" (`ProjectConfigPanel` dentro de `CotizacionDetalleClient`) se persiste vía `actualizarCotizacionAction` con `configDefault`.
- Al abrir `/cotizaciones/[id]`, el servidor prioriza `cabecera.config_default`; el parámetro `?cfg=` queda solo como respaldo del primer render justo después de crear el proyecto.
- Cada vez que se agrega un mueble (no al editar), `AddLineForm` reporta sus tableros y cantos usados vía `onMaterialesUsados`; `CotizacionDetalleClient` los mezcla en `config_default` y los persiste. Así el próximo mueble que se agregue (misma pestaña, otra pestaña o al día siguiente) arranca con los materiales del último mueble agregado, no con los del momento de creación del proyecto.

La migración `0174_cotizaciones_comprador.sql` agrega `comprador_nombre` a la
cabecera. `cliente_nombre` permanece como nombre técnico para la constructora,
evitando una migración destructiva de datos históricos. Comprador y
constructora se guardan, editan y exportan por separado.

La migración `0175_cotizaciones_cotizador_por.sql` agrega `cotizador_por` a la
cabecera. La migración incremental `0176_cotizaciones_firplak_mayusculas.sql`
normaliza el catálogo a los únicos valores permitidos `FIRPLAK` y `CEMA`,
actualiza registros previos y fija `FIRPLAK` como valor por defecto. El selector
“Cotizado” se muestra en “Nuevo proyecto / cotización” y el listado presenta el
valor entre el nombre del proyecto y su fecha de creación.

Las migraciones `0175` y `0176` fueron aplicadas al Supabase conectado el
2026-10-04. Se verificaron 11 cotizaciones con `cotizador_por = 'FIRPLAK'`,
ningún valor vacío, columna `NOT NULL` y valor predeterminado `FIRPLAK`.
En el encabezado del detalle de una cotización, el primer dato bajo el nombre
del proyecto muestra `cotizador_por` (`FIRPLAK` o `CEMA`) en vez de la
constructora; esta última continúa disponible como dato comercial editable.
- `conFondo` se define inicialmente al crear el proyecto y se copia a `cot_cotizacion_lineas.config`. `AddLineForm` expone además un desplegable **Fondo** por módulo durante creación y edición; su valor se persiste para que duplicado, agrupación y recálculo conserven la decisión estructural. Los módulos superiores fuerzan **Con fondo**.
- La migración `0186_tipologias_sin_fondo_bajo_demanda.sql` añade la función autenticada `cot_asegurar_tipologia_sin_fondo(uuid)`. Para una fuente activa crea solo si no existe el tipo `<pref>-SF`, bajo bloqueo transaccional por prefijo; clona metadatos, reglas, herrajes y todas las piezas excepto el respaldo `fondo`, y recalcula la base a `P-TC`. Si el tipo ya existe —o la fuente ya termina en `-SF`— devuelve el UUID existente sin modificarlo.
- La migración `0187_resolver_tipologia_con_sin_fondo.sql` añade `cot_resolver_tipologia_fondo(uuid, boolean)`. Con `false` delega en la creación/reutilización SF; con `true`, si el tipo actual termina en `-SF`, exige y devuelve su tipo base activo. Esta función es el punto de entrada usado al agregar y editar líneas, de modo que `tipo_mueble_id`, código comercial y descripción regresan a la tipología con fondo.
- `familiasMaterialesActivas` identifica cuáles de las cuatro familias forman parte del proyecto: inferiores, superiores, clósets y baños. Cada bloque activo guarda directamente su preset de tableros y cantos, sin selector de perfil predefinido. Esto permite cotizaciones que solo contienen clósets o baños; `AddLineForm` limita las tipologías nuevas a esas familias. Las claves planas antiguas se conservan como alias compatible para abrir proyectos previos.
- `F`, `PN` y `TK` permanecen disponibles incluso en proyectos sin inferiores. En ese caso toman el bloque de la primera familia activa (por ejemplo clóset en una cotización solo de clósets).
- La migración `0209_frente_compartido_elementos_planos.sql` establece que Filler, Panel y Zócalo consumen el rol `frente`. La interfaz lo comunica en un único campo: **Tablero frente (también Filler, Panel y Zócalo)**. No existen selectores ni materiales independientes para estos tres elementos.
  Fue aplicada y verificada en Supabase el 2026-10-20 para `F`, `PN` y `TK`.

La migración 0026 fue aplicada y verificada en Supabase **I+D** el 2026-08-10 (columna `config_default` de tipo `jsonb` confirmada en `information_schema.columns`). Nota: el número 0025 ya estaba tomado por `0025_pcfd_gavetas_parametricas.sql` (rama paralela); esta migración se renombró a 0026 al integrar ambas ramas en DEV.

La migración `0178_cotizaciones_plantilla_firplak.sql` añade `plantilla_firplak jsonb not null default '{}'`. Guarda los campos editables de la propuesta FIRPLAK; proyecto, comprador, constructora, precios, cantidades y programación se regeneran desde la cotización vigente.

## 3. Seguridad y Triggers
- Todos los registros cuentan con auditoría automática de fecha de modificación conectada al trigger `cot_touch_updated_at`.
- Cuenta con funciones auxiliares para validar permisos en las políticas de seguridad (RLS): `cot_is_admin()` y `cot_is_authenticated()`.
