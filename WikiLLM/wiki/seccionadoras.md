# Seccionadoras del optimizador de corte

El optimizador trabaja con una de las tres seccionadoras de la planta, elegida en
**Parámetros de planta → Seccionadora y lámina → Máquina**. Cada máquina tiene una ficha
fija (límites físicos) y un perfil editable propio. Código: `src/lib/corte/maquinas.ts`.
Contexto general en [optimizador_corte.md](optimizador_corte.md).

## Fijo vs. editable

| Tipo | Campos | Dónde vive |
| --- | --- | --- |
| Ficha fija | Altura máxima de paquete (salida de sierra), altura recomendada, niveles de corte máximos, lámina máxima que entra, rango usual del disco, datos de catálogo (sierras, motores, velocidades, pinzas, ranurado, carga) y lista de "por verificar" | `MAQUINAS` en `maquinas.ts`; se cambia en código si cambia la máquina |
| Perfil editable | Disco, fases de corte, primer corte, refilado general y su máximo, refilado por lado, refilado de 2.ª y 3.ª fase, refilar solo la zona usada, giro de lámina, láminas por pila según espesor | `ConfigOptimizador.perfiles[maquinaId]` en `cot_parametros.optimizador` |

Los campos sueltos de la configuración (`discoMm`, `pilas`, `nivelesCorte`…) son los de la
máquina activa y los que lee el motor. `perfiles[maquinaId]` es su espejo. Sobrantes,
desperdicio, formatos, texturas y criterio son de planta y no cambian con la máquina.

## Fichas

| Máquina | Placa | Paquete máx. / recomendado | Niveles máx. | Lámina validada | Pila por defecto (15 / 18 mm) |
| --- | --- | --- | --- | --- | --- |
| Huahua HP280 | 2025 · J00793 | 120 / 100 mm | 3 | 2800 × sin publicar | 6 / 5 |
| Holz-Her TECTRA 6120P | 2018 · 294/1-802 | 95 / 75 mm | 3 | 3100 × 3100 (versión menor) | 4 / 3 (confirmado 2026-10-07) |
| SCM Sigma Prima 67P | 2016 · AE/034723 | 67 / 45 mm | 4 (cabeza solo con Cutty Plus) | 3300 × 1850 (versión menor) | 3 / 2 |

Los valores de la Huahua y la SCM son de arranque (2026-12-01) y deben confirmarse con
producción y un corte de prueba. La altura recomendada deja 20–25 mm de sierra sobre el
paquete para que el canto de la melamina salga limpio (recomendación Leuco).

## Reglas que aplica el código
- `normalizarConfig` limita las láminas por pila a `floor(altura máx. / espesor)` y los
  niveles a `nivelesCorteMax`. Configuraciones antiguas sin `maquinaId` se reconocen por el
  nombre libre (`inferirMaquinaId`); sin marca reconocible se toma la Holz-Her.
- `cambiarMaquina` guarda el perfil de la máquina que se deja y carga el de la nueva.
- `construirListaCorte` agrega alertas por material: lámina que no entra en la máquina (en
  cualquiera de sus dos orientaciones) y pila sobre la altura recomendada.
- `compararParametros` omite los perfiles de las máquinas activas para no duplicar cambios.
- El Excel exportado incluye la ficha fija de la máquina del guardado.

## Fases y refilados por máquina (2026-12-01)
Parámetros del perfil editable, al estilo de un optimizador de seccionadora (Lepton). El
manual de Lepton no se pudo consultar: los nombres deben cotejarse con su pantalla.

| Campo | Qué hace en el motor |
| --- | --- |
| `nivelesCorte` (Fases de corte, 2 a `nivelesCorteMax`) | 2 = cada tira lleva piezas del mismo alto, sin recorte; 3 = permite apilar y recortar. Con 4 (SCM, corte de cabeza) el acomodo se comporta como 3. |
| `primerCorte` (`libre`/`largo`/`ancho`) | Dirección de las tiras de la 1.ª fase. `libre` prueba las dos si la lámina gira; las otras fijan la orientación (`transpuesta`). |
| `refiladoMm` + `refiladoLados` | Refilado general por lado y excepciones por lado (`null` = general). `refilosLamina(cfg)` da el efectivo: superior/inferior a lo ancho, izquierdo/derecho a lo largo. Limitados por `refiladoMaxMm`. |
| `refiladoFase2Mm` | Se pierde al inicio de cada tira (eje de la tira) y suma un corte de 2.º nivel por tira. |
| `refiladoFase3Mm` | Se pierde al inicio de cada columna (alto de la tira) y suma un corte de 3.er nivel por columna. Solo con 3 o más fases (`refilosFases`). |

`medidaParaCorte` y `areaConSierra` aceptan los refilos por lado: una pieza igual al lado
bruto pierde los dos refilos de su eje. La secuencia cuenta 2 cortes de refilado si se refila
solo la zona usada; si no, uno por lado con refilado. El Excel lista el refilado efectivo por lado.
Pruebas: `tests/fases-refilado.test.ts`.

## Pendiente de verificar en planta
Kerf real con incisor en las tres; ancho de empuje y pinzas de la Huahua; versión (Ø de
sierra), largo/ancho instalados y rpm de la Holz-Her; frecuencia real (placa marca 43 Hz),
rpm, largo/profundidad instalados, Cutty Plus y ranurado de la SCM.
