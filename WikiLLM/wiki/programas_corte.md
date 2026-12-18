# Programas de corte para las seccionadoras

Después de optimizar, el panel **Programas de corte** permite elegir cualquiera de las tres
seccionadoras y descargar sus archivos: **un programa por material y por día** (sin días definidos, uno por material del proyecto completo).
Código: `src/lib/corte/programas.ts` (puro) y `src/app/optimizador/ProgramasCorte.tsx`. Ver también
[optimizador_corte.md](optimizador_corte.md) y [seccionadoras.md](seccionadoras.md).

## Formatos por máquina

| Máquina | Archivos | Estado |
| --- | --- | --- |
| Huahua HP280 | PTX | El fabricante no publica qué importa. Por confirmar. |
| Holz-Her TECTRA 6120P | PTX | No se encontró documentación de PTX para su control (CutControl 2 / OPTI-BASE). Por confirmar. |
| SCM Sigma Prima 67P | PTX (origen 2) y WinCut (`lst` + `prg`) | SCM documenta PTX por medio de Maestro converter cut. WinCut deducido de muestras. Por confirmar. |

Ninguno se ha probado en máquina. Antes de producir: importar, comparar el dibujo con el
esquema y cortar una lámina de prueba.

## Reglas
- `programasParaMaquina` toma el perfil guardado de la máquina elegida. Con el mismo disco y
  refilados, y sin ser más restrictiva en fases, primer corte o giro (2 fases sí se cortan en una
  de 3; 3 en una de 2 no), el acomodo sirve y solo se ajustan pila y formato.
- Si no sirve (`diferenciasDeAcomodo`), no exporta: muestra qué cambia y ofrece
  **Optimizar para…**, que deja esa máquina activa y recalcula los esquemas.
- Si cambian los parámetros, la descarga se bloquea hasta volver a optimizar.
- Los cortes salen de `arbolDeCortes` (franja, columna, pieza), no de una segunda optimización.
- Cada medida conserva el número del esquema: `02_LATERAL`.
- No se genera archivo si falta el espesor o el formato, si el refilado es menor que el disco o si
  las piezas cortadas no coinciden con la lista.
- **4.ª fase**: el optimizador solo la genera con 4 fases configuradas. Un guardado antiguo que la traiga
  en una máquina de 3 sale con aviso.
- Antes de escribir, cada esquema pasa por `validarPatron`: con piezas encimadas o fuera de la lámina no hay archivo.
- El panel y el `LEEME.txt` avisan módulos sin calcular y texturas sin confirmar; cada programa avisa pila
  estimada, piezas que no caben o sin medida, y piezas del tamaño de la lámina que pierden el refilado.

## PTX (Pattern Exchange)
Fuente: Magi-Cut Interface Guide V11, cap. 3
(`https://www.magi-cut.co.uk/files/V11%20Interface%20Guide.pdf`). Registros emitidos: HEADER, JOBS,
PARTS_REQ, BOARDS, MATERIALS, OFFCUTS, PATTERNS, CUTS. No se emite VECTORS (opcional).

- `DIMENSION` es relativa y no incluye la sierra. En `MATERIALS` los refilados sí la incluyen:
  refilado 5 con disco 4,4 da un corte de 0,6.
- `FUNCTION`: 1 tira, 2 transversal, 3 recorte, 4 cuarta fase; 91 a 94 refilado de cada fase.
  `QTY_RPT = 0` es material que queda sin corte. Un retazo útil se referencia como `Xn`.
- `PATTERNS.TYPE`: 0 tiras a lo largo; 1 lámina girada (`transpuesta`).
- `QTY_PARTS` = repeticiones × láminas del esquema. `QTY_CYCLES` = láminas / pila, hacia arriba.
- Solo ASCII, sin comas dentro de los campos, códigos en mayúscula sin espacios, TITLE de 25.

## WinCut
INI con `Y` tira, `X` transversal, `U` recorte, `V` 4.ª fase, y `RY`/`RX`/`RU` refilado con sierra
incluida. `U*`/`V*` separan cortes simples de los que llevan recorte; `Y*` es una tira que ocupa
todo lo que queda. La lista indica cuántas láminas lleva cada programa. Se deja `[Dati]` vacío
(datos de etiqueta).

Pruebas: `tests/programas-corte.test.ts` lee el PTX con un lector independiente y reconstruye la
posición de cada pieza en 250 casos.
