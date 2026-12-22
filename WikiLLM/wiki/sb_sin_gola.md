# SB: copia de SB-SM sin gola ni refuerzo horizontal

## Origen y alcance

La migración `0286_sb_sin_gola.sql` crea la tipología independiente `SB`
(`pref_imperial = pref_metrico = SB`, activa) como copia curada del estado
vigente de `SB-SM` en Supabase. No reutiliza la definición original de `0089`:
parte de `SB-SM` tal como quedó tras `0090`–`0092` (montaje visual), `0113`
(agrupación) y `0248` (fórmulas normalizadas de frente y frente falso).

`SB-SM` permanece intacta y conserva gola de madera, refuerzo horizontal y
puerta directa bajo el frente falso.

## Cambios aplicados sobre la copia

| Elemento | SB-SM | SB |
|---|---|---|
| `gola_madera` | 1 pieza | Sin pieza |
| `refuerzo_horizontal` | 1 pieza | Sin pieza |
| Puerta (`frente`) | `(L-n_puertas*RV)/n_puertas` × `A-4.8189` | Mismo ancho; alto **`A-4.8189-RV`** |
| Frente falso | `L-RV` × `4.8189` | Igual |
| Refuerzo delantero | 152,4 mm, `y = 0` | Igual |
| Piezas | 9 filas | 7 filas |
| Manijas | Sin manija | Sin manija |
| Reglas y herrajes | — | Copia exacta de SB-SM |

Las reglas copiadas mantienen `n_puertas` (1 si `L < 24`, 2 si `L >= 24`),
`n_entrepanos = 0`, `n_cajones = 0`, `n_patas = 4` y `gola = 0`. También se
copian `permite_agrupacion`, `etiquetas_und`, `usa_carton` y
`grupo_optimizador`.

## Fórmula de puerta y montaje

El frente falso mide 122,4 mm (`4.8189 in`) y remata en el borde superior `A`.
La puerta conserva los ejes normalizados (`formula_largo` = ancho real,
`formula_ancho` = alto) con `intercambiar: false`; su alto es:

```
A - 4.8189 - RV     (RV = 3,2 mm)
```

En `visualizacion.ts` la puerta arranca en `z = 0` y el frente falso en
`z = A - 122,4`, de modo que el hueco entre la cara superior de la puerta y la
cara inferior del frente falso es de 3,2 mm. El refuerzo delantero arranca en
`y = 0`, en contacto con la cara posterior de la puerta.

`FRENTES_HEREDADOS` en `src/lib/reglas-fabricacion.ts` incluye `SB` como red de
seguridad en runtime para plantillas que lleguen con los ejes antiguos sin
invertir.

## Despiece de referencia

Para `SB 30 × 30 × 24 in` con caja/refuerzo de 15 mm, frente de 18 mm y fondo de
6 mm:

| Pieza | Cantidad | Resultado (mm) |
|---|---:|---:|
| Base | 1 | 732,0 × 585,6 |
| Laterales | 2 | 762,0 × 609,6 |
| Refuerzo delantero | 1 | 732,0 × 152,4 |
| Refuerzos traseros | 2 | 732,0 × 80,0 |
| Puertas | 2 | 377,8 × 636,4 |
| Frente falso | 1 | 758,8 × 122,4 |
| Fondo | 1 | 760,0 × 746,0 |

## Verificación

- `tests/sb-sin-gola.test.ts` (5 pruebas): despiece sin `gola_madera` ni
  `refuerzo_horizontal`, puerta `A-4.8189-RV` con reveal de 3,2 mm, montaje
  visual, normalización runtime y guardas estáticas de la migración.
- Regresiones enfocadas `tests/sbfd.test.ts` y `tests/module-groups.test.ts`
  sin fallos.
- La migración incluye guardas transaccionales: 7 piezas, ausencia de ambas
  piezas retiradas, fórmulas de puerta y frente falso, paridad de reglas y
  herrajes con `SB-SM`, y ausencia de manijas.
- Migración aplicada en Supabase y verificada en vivo: tipo `SB` activo, 7
  piezas, 8 reglas y 3 herrajes; `SB-SM` se mantiene con 9 piezas, 8 reglas y
  3 herrajes.
