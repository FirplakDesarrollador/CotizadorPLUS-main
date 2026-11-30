# TW-MO · Superior basculante con vano para microondas

TW-MO combina TW arriba y OW-MO abajo en una única tipología superior. La base
de TW sustituye la tapa de OW-MO y se fabrica una sola vez como **Entrepaño fijo**.
El tramo inferior conserva la base extendida 130 mm hacia el frente, sus
laterales y el espaldar. El tramo superior conserva la tapa, los laterales,
el espaldar y los herrajes del TW. Los dos **Refuerzos traseros** se muestran
en los extremos del mueble: uno justo debajo de la tapa superior y el otro
justo encima de la base inferior.

**Alto libre del microondas** se captura en la unidad del mueble en el Simulador
y en el editor de cotizaciones. Es la distancia desde la cara superior de la
base inferior hasta la cara inferior del fijo. El largo y la profundidad
nominales son comunes a los dos tramos. El motor guarda el alto libre en
pulgadas en `overrides.MO` y rechaza medidas que dejen el tramo superior sin
espacio interior. Los entrepaños móviles se calculan sobre la altura del TW.

La altura del tramo superior es el alto total menos MO y el espesor de la base
inferior. La puerta conserva la holgura superior del TW de 3,2 mm y su borde
inferior se alinea con la cara inferior del fijo para liberar todo el vano.
El vano se muestra debajo del fijo en la escena 3D.

La caja superior y el fijo usan el tablero de caja del proyecto. El vano sigue
la regla de OW-MO: el tablero y el canto de frente se aplican a la base,
laterales. El espaldar inferior usa el mismo color en 6 mm.
`0271_tw_mo.sql` crea el tipo y `0272_tw_mo_dos_refuerzos_traseros.sql`
elimina los refuerzos inferiores.
`0273_tw_mo_refuerzos_en_extremos.sql` ajusta la altura de montaje del par
conservado sin alterar sus cortes.

La prueba local verifica vanos de 280 y 330 mm con el mismo alto total, un solo
fijo y una diferencia de 50 mm entre las puertas. Dos impresiones independientes
del bloque de materiales con datos de prueba producen el mismo texto y render.
La migración 0271 se aplicó en Supabase. Se verificaron los dos vanos contra el
catálogo publicado, con un fijo, cuatro laterales y la puerta en su posición.
