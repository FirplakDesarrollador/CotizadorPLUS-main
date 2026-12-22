import assert from 'node:assert/strict';
import Module from 'node:module';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { FIRPLAK_TEMPLATE_DEFAULTS } from '../src/lib/firplak-template';

// `server-only` solo avisa a Next; aquí se dibuja la plantilla sin servidor.
type Cargador = { _load: (nombre: string, ...resto: unknown[]) => unknown };
const cargador = Module as unknown as Cargador;
const original = cargador._load;
cargador._load = function cargar(nombre, ...resto) { return nombre === 'server-only' ? {} : original.call(this, nombre, ...resto); };

const datos = (moneda: 'COP' | 'USD', idioma: 'es' | 'en') => ({
  id: '1', projectName: 'P', builder: '', buyer: '', reference: 'R', totalCop: 117609720, totalUsd: 28000, moneda, idioma,
  template: { ...FIRPLAK_TEMPLATE_DEFAULTS },
  kitchens: [{ name: 'Cocina', quantity: 72, unitUsd: 388, totalUsd: 27964, unitCop: 1631373, totalCop: 117458852 }],
  schedule: [], materiales: [], adicionales: [], herrajes: [], logistica: null, incluyeDdp: false,
});

test('el resumen va de las áreas a los totales, sin subtotal de muebles', async () => {
  const { Proposal } = await import('../src/app/cotizaciones/[id]/imprimir/FirplakPrintEditor');
  const pie = (moneda: 'COP' | 'USD', idioma: 'es' | 'en') => {
    const html = renderToStaticMarkup(createElement(Proposal, { data: datos(moneda, idioma), onScheduleChange: () => {} }));
    assert.doesNotMatch(html, /Subtotal muebles|Cabinet subtotal/i);
    return html.match(/<tfoot>.*?<\/tfoot>/)![0];
  };
  const es = pie('COP', 'es');
  assert.equal(es.match(/<tr/g)!.length, 3);
  for (const texto of ['TOTAL ANTES DE IVA', '117.609.720', 'IVA 19%', '22.345.847', 'TOTAL CON IVA INCLUIDO', '139.955.567']) assert.ok(es.includes(texto), texto);
  assert.equal(pie('COP', 'en').match(/<tr/g)!.length, 3);
  assert.equal(pie('USD', 'es').match(/<tr/g)!.length, 1);
  assert.equal(pie('USD', 'en').match(/<tr/g)!.length, 1);
});

test('el área con herrajes/otros muestra el mismo valor que el total antes de IVA', async () => {
  const { Proposal } = await import('../src/app/cotizaciones/[id]/imprimir/FirplakPrintEditor');
  const fila = { name: 'Cocina 180x60 cm + Horno.', quantity: 1, conAdicionales: true, unitUsd: 359.74, totalUsd: 359.74, unitCop: 1438952.01, totalCop: 1438952.01 };
  for (const [idioma, rotulo] of [['es', 'Muebles y herrajes / otros'], ['en', 'Cabinets and hardware / other items']] as const) {
    const html = renderToStaticMarkup(createElement(Proposal, { data: { ...datos('COP', idioma), totalCop: 1438952.01, kitchens: [fila] }, onScheduleChange: () => {} }));
    const cuerpo = html.match(/<tbody>.*?<\/tbody>/)![0];
    assert.ok(cuerpo.includes(rotulo), rotulo);
    assert.equal(cuerpo.match(/1[.,]438[.,]952/g)!.length, 2, 'valor por unidad y total del área');
    assert.ok(html.match(/<tfoot>.*?<\/tfoot>/)![0].match(/1[.,]438[.,]952/), 'igual al total antes de IVA');
  }
});
