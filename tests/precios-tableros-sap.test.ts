import assert from 'node:assert/strict';
import test from 'node:test';
import { calcPrecio } from '../src/lib/catalogo-tableros-calculos';
import { aplicarPreciosTableros } from '../src/lib/precios-tableros';
import {
  extraerPrecioSapExacto,
  overlayAdminTableros,
  overlayPrecioM2ByCode,
  overlayPrecioM2Tableros,
  urlConsultaSapPrecio,
  type MapeoPrecioTablero,
} from '../src/lib/precios-tableros-sap';

const mapeoActivo: MapeoPrecioTablero = {
  codigo_cotizador: 'PRIST15CONSTRUCTOR',
  sku_sap_base: 'CMPD06-0001-000-0437',
  lista_sap: 29,
  proveedor: 'Primadera',
  activo: true,
  precio_cache: 32931,
  precio_actualizado_en: '2026-12-22T16:00:00.000Z',
};

test('el overlay usa precio_cache como precio_m2 y precio_real = cache * area', () => {
  const tableros = [
    { codigo: 'PRIST15CONSTRUCTOR', precio_m2: 1000, area_m2: 4.4652, precio_real: 4465.2, formato: '183X244' },
    { codigo: 'OTRO', precio_m2: 2000, area_m2: 4, precio_real: 8000 },
  ];
  const overlay = overlayPrecioM2Tableros(tableros, [mapeoActivo]);
  assert.equal(overlay[0].precio_m2, 32931);
  assert.equal(overlay[1].precio_m2, 2000);
  assert.equal(tableros[0].precio_m2, 1000);

  const admin = overlayAdminTableros(tableros, [mapeoActivo]);
  assert.equal(admin[0].sap_overlay, true);
  assert.equal(admin[0].sap_precio_m2, 32931);
  assert.equal(admin[0].sap_precio_real, calcPrecio(32931, 4.4652));
  assert.equal(admin[0].precio_m2, 1000);
  assert.equal(admin[0].precio_real, 4465.2);
  assert.equal(admin[1].sap_overlay, undefined);
});

test('sin mapeo activo, inactivo o cache inválido se conserva el precio de catálogo', () => {
  const tableros = { PRIST15CONSTRUCTOR: { codigo: 'PRIST15CONSTRUCTOR', precio_m2: 15000 } };
  assert.equal(overlayPrecioM2ByCode(tableros, []).PRIST15CONSTRUCTOR.precio_m2, 15000);
  assert.equal(overlayPrecioM2ByCode(tableros, [{ ...mapeoActivo, activo: false }]).PRIST15CONSTRUCTOR.precio_m2, 15000);
  assert.equal(overlayPrecioM2ByCode(tableros, [{ ...mapeoActivo, precio_cache: 0 }]).PRIST15CONSTRUCTOR.precio_m2, 15000);
  assert.equal(overlayPrecioM2ByCode(tableros, [{ ...mapeoActivo, precio_cache: null }]).PRIST15CONSTRUCTOR.precio_m2, 15000);
});

test('el override manual de la cotización gana sobre el caché SAP', () => {
  const catalogo = overlayPrecioM2ByCode(
    { PRIST15CONSTRUCTOR: { codigo: 'PRIST15CONSTRUCTOR', precio_m2: 15000 } },
    [mapeoActivo],
  );
  assert.equal(catalogo.PRIST15CONSTRUCTOR.precio_m2, 32931);
  const conOverride = aplicarPreciosTableros(catalogo, { PRIST15CONSTRUCTOR: 41000 });
  assert.equal(conOverride.PRIST15CONSTRUCTOR.precio_m2, 41000);
  assert.equal(catalogo.PRIST15CONSTRUCTOR.precio_m2, 32931);
});

test('extrae solo el itemCode exacto y valida precio finito positivo', () => {
  const payload = {
    items: [
      { itemCode: 'CMPD06-0001-000-0437-EXTRA', price: 1 },
      { itemCode: 'CMPD06-0001-000-0437', price: 32931 },
    ],
  };
  assert.deepEqual(extraerPrecioSapExacto(payload, 'CMPD06-0001-000-0437'), { ok: true, price: 32931 });
  assert.equal(extraerPrecioSapExacto({ items: [{ itemCode: 'OTRO', price: 10 }] }, 'CMPD06-0001-000-0437').ok, false);
  assert.equal(extraerPrecioSapExacto({ items: [{ itemCode: 'CMPD06-0001-000-0437', price: 0 }] }, 'CMPD06-0001-000-0437').ok, false);
  assert.equal(extraerPrecioSapExacto({ items: [{ itemCode: 'CMPD06-0001-000-0437', price: 'x' }] }, 'CMPD06-0001-000-0437').ok, false);
});

test('la URL de consulta-sap usa lista, SKU y limit 10', () => {
  const url = urlConsultaSapPrecio(29, 'CMPD06-0001-000-0437', 'https://consulta-sap.vercel.app');
  assert.equal(url, 'https://consulta-sap.vercel.app/api/sap/price-lists?priceListNo=29&search=CMPD06-0001-000-0437&limit=10');
});
