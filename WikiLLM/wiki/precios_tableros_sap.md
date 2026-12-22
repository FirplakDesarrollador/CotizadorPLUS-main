# Caché y sincronización de precios SAP de tableros

Los precios de lista SAP de algunos tableros se guardan en
`public.cot_mapeo_precios_tableros` y se superponen **en memoria** sobre
`cot_tableros`. El catálogo de producción no se escribe.

## Aislamiento de producción

Supabase es compartido. Por eso:

- La tabla usa prefijo `cot_` y `codigo_cotizador` es referencia lógica a
  `cot_tableros.codigo`, sin FK física.
- El sync solo actualiza `precio_cache` y `precio_actualizado_en`.
- Las equivalencias SKU viven únicamente como filas de esa tabla. El código
  no duplica el mapa `PRIST15CONSTRUCTOR` → SKU.

Si la tabla todavía no existe o no tiene filas activas con `precio_cache > 0`,
Admin, cotizador y motor siguen usando `cot_tableros.precio_m2`.

## Tabla

Migración: `db/migrations/0271_mapeo_precios_tableros.sql`.

| Columna | Uso |
| --- | --- |
| `codigo_cotizador` | Código del cotizador (`cot_tableros.codigo`), único |
| `sku_sap_base` | `itemCode` exacto en SAP |
| `lista_sap` | Número de lista (`priceListNo`) |
| `proveedor` | Proveedor comercial |
| `activo` | Si es falso, no hay overlay |
| `precio_cache` | COP/m² sin IVA |
| `precio_actualizado_en` | Marca de la última sync exitosa de esa fila |

Semilla inicial (`ON CONFLICT (codigo_cotizador) DO NOTHING`):

- `PRIST15CONSTRUCTOR` → `CMPD06-0001-000-0437`, lista 29, Primadera
- `PRIST18CONSTRUCTOR` → `CMPD06-0018-000-1333`, lista 29, Primadera

RLS: lectura autenticada; escritura admin. `service_role` ignora RLS.

## Cómo aplicar la migración en Supabase

1. Abrir el SQL Editor del proyecto Supabase que usa Cotizador PLUS.
2. Pegar el contenido completo de `db/migrations/0271_mapeo_precios_tableros.sql`.
3. Ejecutar. Es idempotente: se puede repetir.
4. Verificar:

```sql
select codigo_cotizador, sku_sap_base, lista_sap, proveedor, activo, precio_cache
from public.cot_mapeo_precios_tableros
order by codigo_cotizador;
```

Deben aparecer las dos filas Primadera. `cot_tableros` no cambia.

Variable opcional de entorno (Vercel / `.env` local, nunca commitear secretos):

- `CONSULTA_SAP_URL` — por defecto `https://consulta-sap.vercel.app`
- `TABLEROS_SYNC_TOKEN` — secreto para el cron futuro
- `SUPABASE_SERVICE_ROLE_KEY` — obligatoria para el sync por token

## Sync

`POST /api/admin/sync-precios-tableros`

1. Lee mapeos `activo = true`.
2. Consulta
   `{CONSULTA_SAP_URL}/api/sap/price-lists?priceListNo=<lista_sap>&search=<sku_sap_base>&limit=10`.
3. Toma el ítem con `itemCode === sku_sap_base` y `price` finito `> 0`.
4. Actualiza solo `precio_cache` y `precio_actualizado_en`.
5. Devuelve `{ ok, timestamp, updated, skipped, failed }`.

### Autorización

- Sesión admin (`cot_perfiles.rol = 'admin'`), igual que `/admin`. El cliente
  usa cookies y RLS.
- Token en `Authorization: Bearer <TABLEROS_SYNC_TOKEN>` o
  `x-sync-token`, comparado con `timingSafeEqual`. El proxy deja pasar ese
  POST sin redirigir a `/login`. Como no hay sesión, el handler usa
  `createElevatedClient()` (`service_role`). Ver
  [Clientes de Supabase y la frontera de RLS](clientes_supabase_rls.md).
- Sin credencial: 401. Usuario autenticado no admin: 403. Token presente e
  inválido: 401.

### Manual desde Admin

En **Materiales-Parámetros → Tableros**, el botón **Sincronizar** llama al
endpoint con la sesión del admin, muestra carga/éxito/error y refresca la
tabla.

### Manual con curl (cron futuro)

```bash
curl -X POST "$APP_URL/api/admin/sync-precios-tableros" \
  -H "Authorization: Bearer $TABLEROS_SYNC_TOKEN"
```

o:

```bash
curl -X POST "$APP_URL/api/admin/sync-precios-tableros" \
  -H "x-sync-token: $TABLEROS_SYNC_TOKEN"
```

## Overlay en UI y motor

Condición: mapeo `activo = true`, `precio_cache > 0` y
`cot_tableros.codigo === codigo_cotizador`.

- **Precio/m²** de cálculo = `precio_cache`. Lo aplican
  `cargarCatalogoPrecompilado`, `prepararCotizacion`, `getCotizadorData` y
  `getMaterialesDisponibles`.
- El override manual por cotización de `precios-tableros.ts`
  (`aplicarPreciosTableros`) se aplica **después** del overlay, así que un
  valor editado en Características del proyecto sigue ganando.
- En Admin Tableros, **Precio/m²** muestra `precio_cache` y **Precio real**
  muestra `calcPrecio(precio_cache, area_m2)` más `precio_actualizado_en`.
  Editar sigue partiendo de los valores persistidos en `cot_tableros`, para
  no grabar el caché SAP en el catálogo de producción.
- Tableros sin mapeo activo conservan el comportamiento anterior.

## Cómo probar

1. Aplicar la migración y entrar a `/admin` como admin.
2. Pulsar **Sincronizar**. `PRIST15CONSTRUCTOR` y `PRIST18CONSTRUCTOR` deben
   mostrar Precio/m² SAP y Precio real = m² × área, con fecha.
3. En el simulador o en una cotización, elegir esos tableros: el costo de
   madera usa el COP/m² cacheado, salvo override manual del proyecto.
4. Un tablero no mapeado debe conservar su `precio_m2` de catálogo.

Pruebas: `tests/precios-tableros-sap.test.ts`,
`tests/sync-precios-tableros.test.ts`,
`tests/sync-precios-tableros-proxy.test.ts`.
