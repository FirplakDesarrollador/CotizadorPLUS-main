type PiezaMedida = { pieza: string; cant: number; largoIn: number; anchoIn: number };

/**
 * El motor recorta a 0 las medidas negativas. Una pieza con cantidad y sin medida
 * significa que el módulo se escribió mal (p. ej. 0,35 cm de profundidad por 35 cm):
 * se cotizaría casi gratis y no se podría cortar.
 */
export function validarMedidasPiezas(piezas: readonly PiezaMedida[]): void {
  const malas = piezas.filter(p => p.cant > 0 && !(p.largoIn > 0 && p.anchoIn > 0));
  if (!malas.length) return;
  const nombres = [...new Set(malas.map(p => p.pieza.replaceAll('_', ' ')))].join(', ');
  throw new Error(`Con estas medidas quedan piezas sin tamaño (${nombres}). Revisa largo, alto, profundidad y la unidad elegida.`);
}
