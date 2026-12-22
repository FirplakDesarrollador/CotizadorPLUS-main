# BMW-1 desde hoja de producción

## Fuente y código comercial

La tipología `BMW-1` se reconstruyó desde la hoja `BMW36-1 MBLE INF COC
MICROONDAS 1 GAVETA`. Es independiente de `BMW`. El largo se inserta después
de la familia y antes del sufijo de cantidad: para 36 pulgadas el código es
`BMW36-1`.

La tipología histórica `BMW` fue eliminada porque conservaba medidas aproximadas
(`582,6`, `803,4`, `193,3`, entre otras) y podía confundirse con la nueva
plantilla validada. No tenía líneas de cotización asociadas al eliminarla;
`BMW-1` es la única tipología BMW del catálogo.

La referencia nominal mide 36×30×24 pulgadas y produce doce piezas físicas:

- base de 884,4×585,6 mm;
- dos laterales de 762×609,6 mm;
- un refuerzo delantero y dos traseros de 884,4×80 mm;
- un `entrepano_fijo` de 884,4×585,6 mm;
- `base_gaveta` de 809,4×492 mm y `trasero_gaveta` de 797,4×68 mm;
- `frente_gaveta` de 184,23×911,2 mm, desde 3,2 mm sobre la base hasta 30 mm
  bajo la cara inferior del fijo;
- frente superior de 541,37×911,2 mm, desde la cara inferior del fijo hasta
  3,2 mm bajo el borde superior del módulo;
- fondo de 241,33×898,4 mm.

Los nombres de producción se normalizan al vocabulario del motor: `BASE` a
`base`, `SIDE R/L` a `lateral`, `RAIL` a `refuerzo_*`, `FONDO GAVETA` a
`base_gaveta`, `TRASERO CAJON` a `trasero_gaveta`, `FRENTE GAVETA` a
`frente_gaveta` y `BACKING` a `fondo`.

## Reglas y herrajes

BMW-1 declara una gaveta, cero puertas, un entrepaño fijo y cuatro patas. Su
plantilla de herrajes incluye un par de riel Tandem (`RIELTANDEM`), una manija
`MANIJA415`, cuatro patas `PATA10AJUST` y dieciséis tornillos `TORNILLO858`.
No incluye bisagras porque el panel inferior se identifica como `FRENTE`, no
como puerta, en la fuente.

## Montaje inferior

La gaveta es inferior. Su frente comienza a 3,2 mm de la base y termina 30 mm
debajo de la cara inferior del `entrepano_fijo`; el frente superior arranca en
esa misma cara inferior y termina 3,2 mm bajo el borde superior del módulo. La
`base_gaveta` y el `trasero_gaveta` se vinculan a esa ranura inferior.

El `entrepano_fijo` tiene exactamente la misma medida que la base: `L-30 mm` por
`P-24 mm` (884,4×585,6 mm en BMW36-1). Su cara inferior es la referencia
vertical de ambos frentes y en visualización se dibuja desde esa cota (`z = FI`).
Con `Alto MW = 0` la cara inferior queda en `224,93 - TR/2` mm (217,43 mm con
`TR = 15`), conservando el centro histórico de 224,93 mm. En profundidad ocupa
el espacio entre frentes y fondo mediante `y = P-D`.

El `refuerzo_delantero` se monta en la esquina frontal superior (`y=0`,
`z=A-H`), con su cara superior al ras del alto nominal. No se monta junto al
`entrepano_fijo`; la vista lateral de referencia marca como destino el extremo
superior azul.

La fuente mezcla tableros de 15 y 18 mm. El cotizador conserva los roles
semánticos habituales (`caja`, `refuerzo`, `frente`, `fondo`); el espesor y el
precio efectivos provienen del perfil de materiales seleccionado, como en el
resto de tipologías.

## Variante BMW-1-FE

`BMW-1-FE` conserva sin cambios la carcasa, el `entrepano_fijo`, el fondo
inferior y los dos frentes de `BMW-1`. Su código comercial coloca el largo tras
la familia: a 36 pulgadas produce `BMW36-1-FE`.

La única sustitución corresponde a la gaveta. En lugar del conjunto Tandem de
`BMW-1`, usa la caja de madera de `B-FE`: dos laterales de 100×500 mm, trasero
`L-86 mm` × 80 mm, contraparche `L-86 mm` × 100 mm y fondo de 6 mm
`L-72 mm` × 492 mm. El herraje cambia exclusivamente de `RIELTANDEM` a
`RIELFE500`; conserva la manija, cuatro patas y dieciséis tornillos de BMW-1.
La gaveta sigue montada en el tramo inferior, debajo del entrepaño fijo.

## Control paramétrico `Alto MW` (todas las variantes BMW-1 y BOMH-1)

- Aplica solo a todas las variantes activas de `BMW-1` (`base`, `-FE`,
  `-SM`, `-SMG`, `-SF`, `-FE-SM`, `-FE-SMG`, `-FE-SF`, `-FE-SM-SF`) mediante
  `usaAltoMicroondas()` y se solicita en `AddLineForm` y en el Simulador
  (`CotizadorForm`) en la unidad activa del mueble (`in`, `cm` o `mm`).
- El parámetro se guarda en `overrides.MW` (pulgadas exactas vía
  `convertirExacto`) y define exactamente el claro vertical entre la cara
  inferior del `refuerzo_delantero` superior y la cara superior del
  `entrepano_fijo`:
  - En `BMW-1*` el `refuerzo_delantero` es horizontal (`plano: 'XY'`, espesor
    `TR`), por lo que la cara superior del `entrepano_fijo` queda en
    `A - TR - MW` y su base visual en `z = A - 1.5*TR - MW - TR/2`
    (equivalente a `A - 2*TR - MW` con `TR` en pulgadas).
- En todas las variantes el `entrepano_fijo` toma las dimensiones exactas de la
  `base` (`ajustarEntrepanos`) y se ubica al frente (`y = 0`), alineado con el
  borde frontal exterior de la carcasa, detrás de los frentes.
- Cuando `MW > 0`, el `fondo` (en variantes con fondo) va desde la cara inferior
  de la base (`z = 0`) hasta la cara superior del `entrepano_fijo`
  (`A - TR - MW` en `BMW-1*`), montado en la
  parte posterior (`y = baseDepth ?? P - d`). Las cotizaciones históricas sin
  `overrides.MW` conservan `MW = 0` por compatibilidad sin `ReferenceError`.

En todas las variantes BMW-1, `frente_gaveta` va de 3,2 mm sobre la base a
30 mm bajo la cara inferior del fijo. El frente superior va de esa cara inferior
a 3,2 mm bajo el borde superior del módulo. Ambos miden `L-3,2 mm` de ancho y
quedan centrados con 1,6 mm por lado; en visualización se dibujan en plano `XZ`,
sin intercambiar ejes y por fuera del casco (`y = -EP`).

Las reglas `fijo_inferior_z` y `fijo_superior_z` usan
`MW > 0 ? A-1.5*TR-MW-TR/2 : 224.93/25.4-TR/2`. `normalizarReglasFabricacion`
reescribe las reglas BMW-1 e inyecta las que falten, de modo que el mecanizado
SMG y el par gola/refuerzo siempre se refieran a la cara inferior real del fijo.

## Revisión de error al probar BMW-1 (2026-12-11)

- Las coordenadas BMW-1 se fijan en visualización para evitar depender del orden
  del arreglo de piezas. El `entrepano_fijo` se dibuja desde su cara inferior
  real (`FI`), que separa 30 mm el frente de gaveta del frente superior.
- `calcularMueble` inicializa `MW` a cero cuando una línea histórica no lo
  incluye, evitando `ReferenceError` en fórmulas legadas. Las cotas
  `fijo_inferior_z`/`fijo_superior_z` se normalizan antes de evaluar las piezas.
- La compilación de producción y TypeScript pasan localmente. La migración 0281
  quedó preparada, pero no aplicada porque la API de Supabase no respondió en
  ese entorno.

## Referencia exterior y profundidad de gaveta (2026-12-11)

- Los dos frentes BMW-1 toman `formula_largo = L-RV` (L−3,2 mm) y se colocan
  desde `x = 1,6 mm`, centrados con 1,6 mm de retiro por lado. Se montan por
  fuera del casco (`y = -EP`) y conservan su plano `XZ` sin intercambiar ejes.
- Tandem: `base_gaveta` usa `(441 + (P - 21) * 17) / 25.4`, por lo que mide
  441 mm a 21 pulgadas y 492 mm a 24; en XY se intercambian los ejes para que
  ese largo ocupe la profundidad y el ancho de la caja ocupe X.
- FE: `fondo_gaveta` sigue tramos de riel DB-FE (350/450/500 mm) y conserva
  8 mm menos que el riel; su plano XY también intercambia ejes.
- `db/migrations/0285_bmw1_frentes_30mm_y_ancho_l_menos_32.sql` persiste las
  fórmulas y la orientación finales. Las migraciones quedan locales hasta que
  se autorice su aplicación.

## Fachada y gaveta por profundidad (2026-12-14)

La fachada de todas las variantes BMW-1 mide `L-3,2 mm` de ancho (`x = 1,6 mm`)
y se monta por fuera del casco (`y = -EP`). El frente de gaveta arranca 3,2 mm
sobre la base y termina 30 mm bajo la cara inferior del entrepaño fijo. El
frente superior arranca en esa cara inferior y termina 3,2 mm bajo el borde
superior del módulo. `Alto MW` desplaza el fijo y ambos frentes manteniendo la
separación real de 30 mm.

En `-SM` el refuerzo vertical y la gola de madera cuelgan de la cara inferior
del fijo. En `-SMG` el mecanizado lateral de 27×73 mm termina exactamente en esa
cara inferior, por lo que nunca invade el entrepaño.

La gaveta Tandem conserva 492 mm de profundidad a 24 pulgadas y 441 mm a 21;
entre esas profundidades se interpola linealmente, manteniendo el ancho interior
correspondiente al casco. En BMW-1-FE, los laterales por tramos siguen la regla
DB-FE: 350 mm bajo 21 pulgadas, 450 mm entre 21 y 24, y 500 mm desde 24; el fondo
queda 8 mm más corto que el riel.

Cuando el espacio inferior de gaveta supera 190 mm, el trasero se corta a
183 mm y el motor agrega un par de barras estabilizadoras. En huecos de 190 mm o
menos, el trasero se mantiene bajo (68 mm Tandem; 80 mm FE) y no agrega barras.

## Líneas guardadas sin `Alto MW`

Al agregar o editar, `Alto MW` es obligatorio. Las líneas anteriores a ese campo se recalculan (cambio de TRM, materiales, HDR) con `altoMwHistorico`, que conserva la cara inferior del fijo en `224,93 - TR/2` mm. `inputDesdeLinea` lo activa; `agregarLinea` y `editarLineaConDetalle` lo descartan. No se inventa el alto: hay que confirmarlo al editar el módulo.
