import { useMemo, useState } from 'react';
import Campo from '@/components/Campo';
import Combobox from '@/components/Combobox';
import type { TableroInfo } from '@/lib/corte/lista';
import { m2Estimados, tablerosEstimados, type ResumenConsumos } from './consumos';

const formatoCantidad = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 4 });

export default function ConsumosAproximados({ cotizacionId, opciones, seleccionar, resumen, tableros, cargando, error, errores }: {
  cotizacionId: string;
  opciones: { value: string; label: string }[];
  seleccionar: (id: string) => void;
  resumen?: ResumenConsumos;
  tableros: readonly TableroInfo[];
  cargando: boolean;
  error: string | null;
  errores: number;
}) {
  const [desperdicio, setDesperdicio] = useState('');
  const porcentaje = Number(desperdicio.replace(',', '.'));
  const formatos = useMemo(() => new Map(tableros.map(tablero => [tablero.codigo, tablero.formato])), [tableros]);
  const grupos = resumen ? [
    ['Cantos', 'm', resumen.cantos],
    ['Herrajes', 'und', resumen.herrajes],
    ['Consumibles', 'und', resumen.consumibles ?? []],
  ] as const : [];
  return <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4">
    <h2 className="font-semibold text-slate-900">Consumos aproximados</h2>
    <div className="grid items-start gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <Campo label="Cotización para consumos">
        <Combobox value={cotizacionId} options={opciones} onChange={seleccionar} placeholder="Buscar cotización para consumos…" />
      </Campo>
      <Campo label="Desperdicio de tablero (%)">
        <input className="inp" type="number" min="0" max="100" step="any" placeholder="0" value={desperdicio} onChange={e => setDesperdicio(e.target.value)} />
      </Campo>
    </div>
    {cargando && <p role="status" className="text-sm text-slate-600">Calculando consumos…</p>}
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {!cargando && !error && !resumen && cotizacionId && <p className="text-sm text-slate-600">Selecciona la cotización para calcular sus consumos actuales.</p>}
    {resumen && errores > 0 && <p role="status" className="text-sm text-amber-800">Resultado parcial. {errores} módulo(s) sin despiece quedaron fuera del cálculo.</p>}
    {resumen && <>
      <div className="overflow-x-auto rounded-lg border border-slate-200">
        <table className="w-full text-sm">
          <caption className="px-3 py-2 text-left font-semibold">Tableros</caption>
          <thead className="bg-slate-100 text-slate-700">
            <tr>
              <th scope="col" className="px-2 py-2 text-left sm:px-3">Referencia</th>
              <th scope="col" className="px-2 py-2 text-left sm:px-3">Formato (cm)</th>
              <th scope="col" className="px-2 py-2 text-right sm:px-3">Consumo (m²)</th>
              <th scope="col" className="px-2 py-2 text-right sm:px-3">Tableros estimados</th>
            </tr>
          </thead>
          <tbody>
            {resumen.tableros.length ? resumen.tableros.map(fila => {
              const m2 = m2Estimados(fila, porcentaje);
              const formato = formatos.get(fila.codigo);
              const cantidad = tablerosEstimados(m2, formato);
              return <tr key={fila.codigo} className="border-t border-slate-200">
                <th scope="row" className="px-2 py-2 text-left font-normal [overflow-wrap:anywhere] sm:px-3">{fila.codigo}</th>
                <td className="px-2 py-2 text-slate-600 sm:px-3">{formato || 'Sin formato'}</td>
                <td className="px-2 py-2 text-right tabular-nums sm:px-3">{formatoCantidad.format(m2)}</td>
                <td className="px-2 py-2 text-right font-medium tabular-nums sm:px-3">{cantidad == null ? '—' : formatoCantidad.format(cantidad)}</td>
              </tr>;
            }) : <tr><td colSpan={4} className="px-3 py-2 text-slate-600">Sin consumo registrado.</td></tr>}
          </tbody>
        </table>
      </div>
      {resumen.tableros.length > 0 && <p className="text-xs text-slate-600">La cantidad se redondea hacia arriba por referencia y puede variar con el plan de corte.</p>}
      <div className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
      {grupos.map(([nombre, unidad, filas]) => <div key={nombre} className="overflow-x-auto rounded-lg border border-slate-200">
        <table className="w-full text-sm">
          <caption className="px-3 py-2 text-left font-semibold">{nombre}</caption>
          <thead className="bg-slate-100 text-slate-700"><tr><th scope="col" className="px-3 py-2 text-left">Referencia</th><th scope="col" className="whitespace-nowrap px-3 py-2 text-right">Cantidad ({unidad})</th></tr></thead>
          <tbody>{filas.length ? filas.map(fila => <tr key={fila.codigo} className="border-t border-slate-200">
            <th scope="row" className="break-words px-3 py-2 text-left font-normal">
              {nombre === 'Consumibles' && 'nombre' in fila ? fila.nombre : fila.codigo}
              {nombre === 'Herrajes' && 'nombre' in fila && fila.nombre && <span className="block text-xs text-slate-600">{fila.nombre}</span>}
            </th>
            <td className="px-3 py-2 text-right tabular-nums">{formatoCantidad.format(fila.cantidad)}</td>
          </tr>) : <tr><td colSpan={2} className="px-3 py-2 text-slate-600">Sin consumo registrado.</td></tr>}</tbody>
        </table>
      </div>)}
      </div>
    </>}
  </section>;
}
