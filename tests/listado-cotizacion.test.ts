import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ListadoCotizacion from '../src/app/cotizaciones/[id]/ListadoCotizacion';

test('ListadoCotizacion renderiza el botón Listado antes de Versiones en CotizacionDetalleClient', () => {
  const closedHtml = renderToStaticMarkup(createElement(ListadoCotizacion, {
    cocinas: [],
    lineasSinCocina: [],
    cotizacionId: 'test',
  }));
  assert.match(closedHtml, />Listado<\/button>/);

  const clientCode = readFileSync('src/app/cotizaciones/[id]/CotizacionDetalleClient.tsx', 'utf8');
  const posListado = clientCode.indexOf('<ListadoCotizacion');
  const posVersiones = clientCode.indexOf('<VersionesCotizacion');
  assert.ok(posListado > -1 && posVersiones > -1 && posListado < posVersiones);
});

test('ListadoCotizacion separa secciones (Closet, Baño, Cocina) en orden con descripción y medidas', () => {
  const html = renderToStaticMarkup(createElement(ListadoCotizacion, {
    inicialAbierto: true,
    cotizacionId: 'test',
    cocinas: [
      {
        id: 'a',
        nombre: 'Closet principal',
        cantidad: 2,
        lineas: [
          {
            id: 'm1',
            codigo_modulo: 'BMW36-1',
            pref: 'BMW-1',
            descripcion_es: 'Mueble microondas',
            anotaciones: 'Alto MW 400 mm',
            largo: 36,
            alto: 30,
            prof: 24,
            unidad_dim: 'in',
            cantidad: 1,
          },
          {
            id: 'm2',
            codigo_modulo: 'PN',
            pref: 'PN',
            descripcion_es: 'Panel',
            anotaciones: 'Lateral nevera',
            largo: 24,
            alto: 84,
            prof: 0.75,
            unidad_dim: 'in',
            cantidad: 2,
          },
          {
            id: 'h1',
            codigo_modulo: null,
            pref: null,
            descripcion_es: 'Herraje BISAGRAPAR · 10 und',
            largo: 0,
            alto: 0,
            prof: 0,
            unidad_dim: 'in',
            cantidad: 1,
            config: { clasificacionPdf: 'herrajes_otros', material: { tipo: 'herraje' } },
          },
        ],
      },
      {
        id: 'b',
        nombre: 'Baño',
        lineas: [
          {
            id: 'm3',
            codigo_modulo: 'SV',
            pref: 'SV',
            descripcion_es: 'Vanity',
            largo: 80,
            alto: 73,
            prof: 50,
            unidad_dim: 'cm',
            cantidad: 1,
          },
        ],
      },
    ],
    lineasSinCocina: [],
  }));

  assert.ok(html.indexOf('Closet principal') < html.indexOf('Baño'));
  assert.ok(html.includes('Closet principal (×2)'));
  assert.ok(html.indexOf('BMW36-1') < html.indexOf('PN - Panel Lateral nevera'));
  assert.ok(html.includes('Mueble microondas · Alto MW 400 mm'));
  assert.ok(html.includes('36 × 30 × 24 in'));
  assert.ok(html.includes('80 × 73 × 50 cm'));
  assert.ok(!html.includes('Herraje BISAGRAPAR'));
});
