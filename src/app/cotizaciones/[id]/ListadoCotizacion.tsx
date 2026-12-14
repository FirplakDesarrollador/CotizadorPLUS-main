'use client';
import { useEffect, useState } from 'react';
import { descripcionConNotas } from '@/lib/nombres-modulos';

type LineaListado = {
  id: string;
  codigo_modulo: string | null;
  pref: string | null;
  descripcion_es: string | null;
  anotaciones?: string | null;
  largo: number;
  alto: number;
  prof: number;
  unidad_dim: string;
  cantidad: number;
  config?: object | null;
};
type CocinaListado = { id: string; nombre: string; cantidad?: number; lineas: LineaListado[] };

function esLineaListadoModulo(linea: LineaListado): boolean {
  const cfg = linea.config as { material?: unknown; clasificacionPdf?: string } | null | undefined;
  if (cfg?.material || cfg?.clasificacionPdf === 'herrajes_otros') return false;
  return true;
}

export default function ListadoCotizacion({ cocinas, lineasSinCocina, cotizacionId = '', inicialAbierto = false }: { cocinas: CocinaListado[]; lineasSinCocina: LineaListado[]; cotizacionId?: string; inicialAbierto?: boolean }) {
  const [abierto, setAbierto] = useState(inicialAbierto);

  useEffect(() => {
    if (!abierto) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setAbierto(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [abierto]);

  const modulosSinCocina = lineasSinCocina.filter(esLineaListadoModulo);
  const pdfHref = cotizacionId ? `/cotizaciones/${cotizacionId}/listado` : '#';

  return <>
    <button type="button" onClick={() => setAbierto(true)} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100">Listado</button>
    {abierto && <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-950/50 p-3 sm:p-8" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setAbierto(false); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="listado-cotizacion-titulo" className="mx-auto max-w-6xl rounded-2xl bg-white p-5 shadow-2xl sm:p-8">
        <div className="mb-5 flex items-center justify-between gap-3">
          <div>
            <h2 id="listado-cotizacion-titulo" className="text-xl font-bold text-slate-900">Listado detallado</h2>
            <p className="text-sm text-slate-500">Cocinas y módulos en el orden del proyecto.</p>
          </div>
          <div className="flex gap-2"><a href={pdfHref} target="_blank" rel="noreferrer" className="rounded-lg bg-slate-900 px-3 py-2 text-sm text-white hover:bg-slate-800">Abrir para guardar como PDF</a><button type="button" autoFocus onClick={() => setAbierto(false)} className="rounded-lg border px-3 py-2 text-sm hover:bg-slate-50">Cerrar</button></div>
        </div>
        <div className="space-y-6">
          {cocinas.map(cocina => {
            const modulos = cocina.lineas.filter(esLineaListadoModulo);
            return <section key={cocina.id}>
              <h3 className="mb-2 border-b pb-2 text-base font-semibold text-slate-800">
                {cocina.nombre}{(cocina.cantidad ?? 1) > 1 ? ` (×${cocina.cantidad})` : ''}
              </h3>
              {modulos.length > 0
                ? <Tabla lineas={modulos} />
                : <p className="py-3 text-sm text-slate-500">Sin módulos en esta sección.</p>}
            </section>;
          })}
          {modulosSinCocina.length > 0 && <section>
            <h3 className="mb-2 border-b pb-2 text-base font-semibold text-slate-800">Sin cocina</h3>
            <Tabla lineas={modulosSinCocina} />
          </section>}
          {cocinas.length === 0 && modulosSinCocina.length === 0 && <p className="py-8 text-center text-sm text-slate-500">Este proyecto todavía no tiene módulos.</p>}
        </div>
      </section>
    </div>}
  </>;
}

function Tabla({ lineas }: { lineas: LineaListado[] }) {
  return <div className="overflow-x-auto">
    <table className="w-full min-w-[680px] border-collapse text-left text-sm">
      <thead>
        <tr className="bg-slate-100 text-xs uppercase tracking-wide text-slate-600">
          <th className="p-2">Módulo</th>
          <th className="p-2">Descripción</th>
          <th className="p-2">Medidas (L × A × P)</th>
          <th className="p-2 text-right">Cantidad</th>
        </tr>
      </thead>
      <tbody>
        {lineas.map(linea => {
          const descripcion = descripcionConNotas(linea) || '—';
          const tieneMedidas = Number(linea.largo) > 0 || Number(linea.alto) > 0 || Number(linea.prof) > 0;
          return <tr key={linea.id} className="border-b border-slate-100 align-top">
            <td className="p-2 font-medium text-slate-800">{linea.codigo_modulo || linea.pref || 'Módulo'}</td>
            <td className="p-2 text-slate-600">{descripcion}</td>
            <td className="whitespace-nowrap p-2 tabular-nums text-slate-700">
              {tieneMedidas ? `${linea.largo} × ${linea.alto} × ${linea.prof} ${linea.unidad_dim}` : '—'}
            </td>
            <td className="p-2 text-right tabular-nums">{linea.cantidad}</td>
          </tr>;
        })}
      </tbody>
    </table>
  </div>;
}
