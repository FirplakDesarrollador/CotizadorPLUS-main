import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

test('la edicion de catalogos se muestra debajo de la fila seleccionada', () => {
  const source = readFileSync('src/app/admin/AdminCatalogos.tsx', 'utf8');
  assert.match(source, /editing && !editing\.id[\s\S]*title="Nuevo registro"/);
  assert.match(source, /editing\?\.id === r\.id[\s\S]*<tr className="border-b border-slate-200">/);
  assert.match(source, /<CatalogEditForm title="Editar registro"/);
  assert.match(source, /colSpan=\{fields\.length\}/);
});

test('la pestaña Tableros expone Sincronizar y muestra el overlay SAP en Precio real', () => {
  const source = readFileSync('src/app/admin/AdminCatalogos.tsx', 'utf8');
  assert.match(source, /Sincronizar/);
  assert.match(source, /\/api\/admin\/sync-precios-tableros/);
  assert.match(source, /sap_precio_m2/);
  assert.match(source, /sap_precio_real/);
  assert.match(source, /sap_precio_actualizado_en/);
});
