# BOMH-1 con hueco de horno paramétrico

## Fuente y alcance

`BOMH-1` se reconstruyó desde la hoja `BOMH36-1 MBLE INF COC MEDIO HORNO 1
GAVETA`. Usa `BMW-1` solo como guía estructural; no modifica su tipo, piezas,
reglas ni herrajes. El código comercial inserta el largo tras la familia: a 36
pulgadas produce `BOMH36-1`.

El nombre visible único en todos los selectores es `BOMH-1 Mueble inferior
medio horno`; los formularios no anteponen nuevamente el prefijo.

La tipología heredada `BOMH — Base para microondas` fue eliminada del catálogo
después de comprobar que no tenía líneas de cotización asociadas. `BOMH-1` es
la única tipología BOMH disponible.

## Despiece de referencia

La carcasa conserva base de 884,4×585,6 mm, dos laterales de 762×609,6 mm, un
refuerzo delantero y dos traseros de 884,4×80 mm, y un `entrepano_fijo` igual a
la base. La gaveta inferior conserva el diseño de caja y fondo; su frente y el
nivel del entrepaño fijo ya no usan la altura estática de 332,8 mm. El frente
se calcula con `A - 80 mm - espesor de refuerzo - horno_alto` y el entrepaño
fijo con `fijo_inferior_z = A-80/25.4-TR-horno_alto` (en pulgadas), de modo que
el espacio restante queda debajo del horno.

En las variantes `BOMH-1*` sin FE (incluidas SM, SMG y SF), la altura del
`trasero_gaveta` sigue al `frente_gaveta` real: si el frente queda por debajo
de 180 mm el trasero mide 68 mm; desde 180 mm usa 183 mm. En BOMH sin SM la
fórmula es
`(A-80/25.4-TR-horno_alto)<180/25.4 ? 68/25.4 : 183/25.4` y en SM/SMG
`(fijo_inferior_z-30/25.4-3.2/25.4)<180/25.4 ? 68/25.4 : 183/25.4`. Las
variantes FE quedan excluidas porque conservan su caja y sus reglas propias
(`trasero_gaveta_grande`). La migración
`0290_bomh_visualizacion_y_trasero_gaveta.sql` persiste esta regla dinámica.

## Hueco libre del horno

El Simulador y el formulario de cotizaciones muestran, debajo de las medidas
generales, `Largo libre del horno` y `Alto libre del horno`. La explicación
aclara que deben corresponder al espacio libre requerido por el fabricante para
empotrar el equipo. Los valores iniciales derivados de la hoja son 219,2×153,2
mm y se convierten con la unidad seleccionada.

En todas las variantes `BOMH-1*` (base, FE, SM, SMG, SF y sus combinaciones),
`frente_izq` y `frente_der` tienen como largo visible el `Alto libre del horno`
(`horno_alto`) y como ancho visible `(L - largo libre del horno) / 2`. El motor
guarda las fórmulas con los ejes de presentación de frentes:
`formula_largo='(L-horno_largo)/2'`, `formula_ancho='horno_alto'`,
`resta_largo=0`, `resta_ancho=0` e `intercambiar=false`, de modo que el despiece
y la visualización frontal muestran ambos frentes simétricos y con la altura del
horno. Ya no se aplica el antiguo tope `A−(419,2/25,4)` ni el ajuste al vano entre
la gaveta y el refuerzo superior. El refuerzo delantero conserva sus 80 mm. El
entrepaño fijo se coloca en `z = MW > 0 ? A-80-TR-MW : FI` (con
`FI = A-80/25.4-TR-horno_alto` en pulgadas) y `y=0`; los frentes del horno
parten de su cara superior con `z = MW > 0 ? A-80-MW : FI+TR`, de modo que
quedan entre el entrepaño fijo y el refuerzo delantero, y terminan bajo el
refuerzo cuando `MW = 0`. El frente de la gaveta usa la altura que queda debajo
de ese entrepaño; en SM/SMG se conserva además el claro de 30 mm para la gola.
Así el conjunto se distribuye desde el hueco del horno hacia la base, sin una
altura fija para el frente de gaveta.
La migración
`0287_bomh1_frentes_largo_horno_alto.sql` persiste los frentes laterales,
`0289_bomh_gaveta_ajustada_al_horno.sql` persiste las cotas dinámicas de gaveta
y entrepaño, y `0290_bomh_visualizacion_y_trasero_gaveta.sql` fija la
visualización de frentes/entrepaño y la regla dinámica del trasero.
`normalizarPlantillasFabricacion` y `normalizarReglasFabricacion` las
garantizan en tiempo de cálculo. El servidor
rechaza valores no positivos o un largo de horno que no deje espacio para los
frentes laterales.

## Herrajes y montaje

Declara una gaveta, cero puertas, un entrepaño fijo y cuatro patas. Incluye riel
Tandem, una manija, cuatro patas y dieciséis tornillos. La gaveta y el fondo se
montan en la parte inferior; los frentes laterales del horno quedan sobre el
entrepano fijo y separados por el hueco paramétrico.

El `refuerzo_delantero` conserva el corte `L-30 mm` × 80 mm, pero se monta de
canto en el plano frontal `XZ`, entre los laterales y contra la esquina
superior. En todas las variantes el borde inferior de `frente_izq` y
`frente_der` queda en la cara superior del entrepaño fijo
(`z = MW > 0 ? A-80-MW : FI+TR`) y su altura es `horno_alto`; con `MW = 0`
terminan exactamente en la cara inferior del refuerzo delantero
(`z + h = A-80/25.4`). El nivel del entrepaño inferior se desplaza según esa
misma medida (`z = MW > 0 ? A-80-TR-MW : FI`) y el frente de gaveta ocupa el
espacio que resta por debajo, con el claro de gola en SM/SMG.
El alto de ambos frentes sigue siendo `horno_alto` sin recorte automático; si
excede el espacio disponible, la visualización lo conserva para que el usuario
lo revise.

En planta, ambos frentes quedan dentro de la carcasa: `frente_izq` usa `x=TC`,
`frente_der` usa `x=L-TC-W` y los dos usan `y=0`. Así respetan el espesor de
los laterales, alinean su cara exactamente con el borde frontal y permanecen
debajo del refuerzo delantero.

El `refuerzo_delantero` pertenece al rol de tablero `frente`, no a `refuerzo`.
Por ello usa el mismo material seleccionado para los frentes y su espesor
efectivo es 18 mm cuando el tablero frontal configurado es de 18 mm. Su canto
permanece en calibre `22x1`.

## Variante BOMH-1-FE

`BOMH-1-FE` es una tipología independiente y conserva exactamente la carcasa,
el hueco paramétrico del horno, los tres frentes, el refuerzo delantero de
material frontal, el entrepaño y el fondo de `BOMH-1`. Para 36 pulgadas su
código comercial es `BOMH36-1-FE`.

La única sustitución es la caja de la gaveta inferior, que usa las reglas de
gaveta grande con riel Full Extension: dos `lateral_gaveta_grande` de 500×200
mm, `trasero_gaveta_grande` de `L-86 mm` × 180 mm, `contraparche_grande` de
`L-86 mm` × 200 mm y `base_gaveta` de 508 mm × `L-72 mm` en fondo de 6 mm.
El trasero lleva enchape en ambos lados largos y seis tarugos; el contraparche
también lleva seis tarugos. El herraje cambia exclusivamente de `RIELTANDEM` a
`RIELFE500`; conserva la manija, patas y tornillos de BOMH-1.

## Alto MW, entrepaño fijo adelante y fondo inferior

Comparte con `BMW-1` el control paramétrico `Alto MW` para todas sus
variantes (`BOMH-1*`), conservando su `refuerzo_delantero` vertical de 80 mm en
la parte superior. Ver [BMW-1 y `Alto MW`](bmw_1_hoja_real.md#control-paramétrico-alto-mw-todas-las-variantes-bmw-1-y-bomh-1).

En todas las variantes `BOMH-1*`, el `fondo` apoya su cara inferior en la base
(`z = 0`) y termina en la cara superior del `entrepano_fijo`. Su altura sigue
la fórmula en pulgadas
`MW > 0 ? A-80/25.4-MW : A-80/25.4-horno_alto`, de modo que sin `MW` acompaña
al `horno_alto` (`FI + TR = A - 80 - horno_alto`) en lugar de conservar la cota
histórica de 332,8 mm. La migración
`0291_bomh_fondo_hasta_entrepano_fijo.sql` actualiza las seis tipologías BOMH
con fila `fondo` (las variantes SF no tienen esa pieza) y
`normalizarPlantillasFabricacion` mantiene la regla en tiempo de cálculo.
