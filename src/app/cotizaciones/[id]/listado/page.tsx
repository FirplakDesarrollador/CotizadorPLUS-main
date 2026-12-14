import { notFound } from 'next/navigation';
import { getCotizacion } from '@/lib/cotizaciones';
import { getUserAndRole } from '@/lib/auth';
import { descripcionConNotas } from '@/lib/nombres-modulos';
import AppHeader from '@/components/AppHeader';
import PrintButton from '../imprimir/PrintButton';

type Params = { params: Promise<{ id: string }> };
type Linea = { id: string; codigo_modulo: string | null; pref: string | null; descripcion_es: string | null; anotaciones?: string | null; largo: number; alto: number; prof: number; unidad_dim: string; cantidad: number; config?: { material?: unknown; clasificacionPdf?: string } | null };
type Cocina = { id: string; nombre: string; cantidad?: number; lineas: Linea[] };

export const dynamic = 'force-dynamic';

export default async function ListadoPdfPage({ params }: Params) {
  const { id } = await params;
  const [{ user, nombre, rol }, data] = await Promise.all([getUserAndRole(), getCotizacion(id)]);
  if (!user || !data.cabecera) notFound();
  const visible = (linea: Linea) => !linea.config?.material && linea.config?.clasificacionPdf !== 'herrajes_otros';
  const secciones = (data.cocinas as Cocina[]).map(c => ({ ...c, lineas: c.lineas.filter(visible) }));
  const sinCocina = (data.lineasSinCocina as Linea[]).filter(visible);
  return <div className="min-h-screen bg-slate-50"><AppHeader nombre={nombre} email={user.email} rol={rol} active="cotizaciones" helpContext="proyecto"/><main className="mx-auto max-w-5xl bg-white px-8 py-6 print:p-0">
    <PrintButton />
    <h1 className="mb-1 text-2xl font-bold">Listado detallado</h1><p className="mb-5 text-sm text-slate-600">{data.cabecera.nombre ?? 'Cotización'} · Cocinas y módulos en el orden del proyecto.</p>
    <div className="space-y-6">{secciones.map(c => <section key={c.id}><h2 className="mb-2 border-b pb-2 text-base font-semibold">{c.nombre}{Number(c.cantidad ?? 1) > 1 ? ` (×${c.cantidad})` : ''}</h2><Tabla lineas={c.lineas}/></section>)}{sinCocina.length > 0 && <section><h2 className="mb-2 border-b pb-2 text-base font-semibold">Sin cocina</h2><Tabla lineas={sinCocina}/></section>}{secciones.length === 0 && sinCocina.length === 0 && <p>Este proyecto todavía no tiene módulos.</p>}</div>
    <style>{`@page{size:letter;margin:14mm}@media print{.no-print,header{display:none!important}body{background:white!important}h2{break-after:avoid}tr{break-inside:avoid}main{max-width:none!important}}`}</style>
  </main></div>;
}

function Tabla({ lineas }: { lineas: Linea[] }) {
  if (!lineas.length) return <p className="py-3 text-sm text-slate-500">Sin módulos en esta sección.</p>;
  return <table className="w-full border-collapse text-left text-sm"><thead><tr className="bg-slate-100 text-xs uppercase"><th className="p-2">Módulo</th><th className="p-2">Descripción</th><th className="p-2">Medidas (L × A × P)</th><th className="p-2 text-right">Cantidad</th></tr></thead><tbody>{lineas.map(l => {
    const medidas = [l.largo, l.alto, l.prof].some(n => Number(n) > 0) ? `${l.largo} × ${l.alto} × ${l.prof} ${l.unidad_dim}` : '—';
    return <tr key={l.id} className="border-b align-top"><td className="p-2 font-medium">{l.codigo_modulo || l.pref || 'Módulo'}</td><td className="p-2">{descripcionConNotas(l) || '—'}</td><td className="whitespace-nowrap p-2">{medidas}</td><td className="p-2 text-right">{l.cantidad}</td></tr>;
  })}</tbody></table>;
}
