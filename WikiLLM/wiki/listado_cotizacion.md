# Listado detallado en cotizaciones

## Ubicación y comportamiento

En el detalle de cada cotización (`src/app/cotizaciones/[id]/CotizacionDetalleClient.tsx`), inmediatamente antes del botón **Versiones** (`<VersionesCotizacion />`), se ubica el botón **Listado** (`ListadoCotizacion.tsx`).

Al abrirse muestra un diálogo con tablas separadas por sección/área del proyecto (incluyendo cocinas, closets, baños u otras áreas, más `Sin cocina` si existen líneas sueltas), manteniendo exactamente el orden del proyecto (`seccionesOrdenadas` y el orden persistido de los módulos dentro de cada sección). Si la sección tiene multiplicador mayor a 1, muestra `Nombre (×N)`.

## Columnas y alcance

Cada tabla presenta:
- **Módulo**: `codigo_modulo || pref || 'Módulo'`.
- **Descripción**: `descripcionConNotas(linea)` (incluye formato `PN - Panel ...` y anotaciones).
- **Medidas (L × A × P)**: medidas con unidad (`L × A × P un`) o `—` si no aplica.
- **Cantidad**: cantidad de líneas en la sección.

Excluye los artículos de material suelto/herrajes agregados desde `+ Agregar herrajes/otros` (`config.material` o `config.clasificacionPdf === 'herrajes_otros'`).

## Referencia y pruebas

- Componente: `src/app/cotizaciones/[id]/ListadoCotizacion.tsx`
- Integración: `src/app/cotizaciones/[id]/CotizacionDetalleClient.tsx`
- Pruebas: `tests/listado-cotizacion.test.ts`


El bot?n del di?logo abre `/cotizaciones/[id]/listado`, una p?gina imprimible que conserva estas columnas y el orden del modal. El handler `window.print()` vive en `imprimir/PrintButton.tsx` (`use client`); el Server Component no pasa funciones como props, evitando el error de Next.js al abrir la p?gina. Desde all? el navegador permite guardar o descargar el documento como PDF.
