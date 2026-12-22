# SVFDH y SVFDH-SMG

Clones activos de SVFD mediante migración idempotente 0251: mismas piezas, reglas, herrajes y agrupación; sin convertir los SVFD existentes. Familia de materiales Baños y alto inicial 28,75 pulgadas conservados.

SVFDH siempre incluye altura y profundidad en el código comercial. SVFDH-SMG también y cambia el alto del frente a A − 30 mm (sin restar además RV). Además, el refuerzo delantero de SMG y SMG-SF mide 80 mm. Mantiene el ancho del frente y las cantidades de SVFD. La normalización compartida protege catálogos precargados.

Simulador, cotizaciones, HDR, programación y exportaciones usan codigoComercial. Caché del simulador versión 15 para recalcular geometría y códigos sin borrar selecciones.

Regresiones: tests/gavetas-fe-medidas.test.ts. Relacionados: [nombres comerciales](nombres_comerciales_modulos.md), [DB FE](db_fe.md).

## Refuerzo delantero SMG: 2026-11-07

SVFDH-SMG y SVFDH-SMG-SF usan refuerzo_delantero con ancho de 80 mm (80/25.4 en el motor); se conservan largo, cantidad, material y cantos. Migración idempotente 0253 y normalización en prepararCotizacion para catálogos precargados. SVFD y SVFDH sin SMG conservan su regla. Caché del simulador v17 invalida los resultados anteriores.

Verificación 0253: siete módulos de Condominio V recalculados con respaldo y control de concurrencia; dimensiones exteriores, notas, cantidades, materiales y herrajes conservados. HDR y Excel de ambas variantes muestran 80 mm. Dos PDF independientes de Condominio V: diez páginas cada uno, texto idéntico y páginas renderizadas revisadas. Auditoría estricta de doce cotizaciones sin diferencias ni errores. quality:gate exit 0 (766 pruebas), quality:learn estricto sin HIGH.

## Herrajes: 2026-12-21

La migración idempotente `0289_svfdh_sin_patas_tornillos_manijas.sql` retira `PATA10AJUST` (patas) y `TORNILLO858` (tornillos 5/8) de `SVFDH`, `SVFDH-SF`, `SVFDH-SMG` y `SVFDH-SMG-SF`, y retira además `MANIJA415` de `SVFDH-SMG` y `SVFDH-SMG-SF` (gola metálica). Las cuatro tipologías conservan su bisagra `BISAGRAPAR`; `SVFDH` y `SVFDH-SF` conservan la manija `MANIJA415`.

Las cotizaciones existentes se actualizaron con `scripts/reparar-svfdh-herrajes.ts` (`--apply` con respaldo local y control de concurrencia por `updated_at`; retiro quirúrgico de los herrajes del `breakdown` y ajuste proporcional de costos y precios con `margenHerraje`, más recálculo de totales de grupo, cocina y cotización). Se actualizaron 27 líneas en 5 cotizaciones (Missoni, Condominio V, PLAYA ESCONDIDA, Bosketo y Casa Poro - Casa modelo C) y 24 grupos, sin tocar líneas de otras tipologías ni los snapshots históricos de `cot_cotizacion_versiones`. Verificación: 0 herrajes objetivo en las 27 líneas, totales alineados y `tests/svfdh-herrajes.test.ts` en verde. Las líneas históricas conservan su configuración `herrajesExcluidos` previa.
