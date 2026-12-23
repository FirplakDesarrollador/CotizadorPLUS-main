import { redirect } from 'next/navigation';
import { getUserAndRole } from '@/lib/auth';
import { listarCatalogo, getParametros, listarPerfiles } from '@/lib/admin';
import { overlayAdminTableros } from '@/lib/precios-tableros-sap';
import { cargarMapeosPreciosTableros } from '@/lib/sync-precios-tableros';
import AppHeader from '@/components/AppHeader';
import AdminCatalogos from './AdminCatalogos';

export default async function AdminPage() {
  const { user, rol, nombre } = await getUserAndRole();
  if (rol !== 'admin') redirect('/cotizador');

  const [tableros, cantos, herrajes, recargos, parametros, perfiles, mapeosSap] = await Promise.all([
    listarCatalogo('cot_tableros'),
    listarCatalogo('cot_cantos'),
    listarCatalogo('cot_herrajes'),
    Promise.resolve([]), // listarCatalogo('cot_recargos_cliente'),
    getParametros(),
    listarPerfiles(),
    cargarMapeosPreciosTableros(),
  ]);
  const tablerosVista = overlayAdminTableros(
    tableros as Array<Record<string, unknown> & { codigo: string; precio_m2: number; area_m2?: number | null; formato?: string | null; precio_real?: number | null }>,
    mapeosSap,
  );

  return (
    <div className="min-h-screen bg-slate-50">
      <AppHeader nombre={nombre} email={user?.email} rol={rol} active="admin" />
      <main className="mx-auto max-w-6xl px-4 py-6">
        <h1 className="text-2xl font-bold text-slate-900 mb-4">Materiales-Parámetros</h1>
        <AdminCatalogos tableros={tablerosVista} cantos={cantos} herrajes={herrajes} recargos={recargos} parametros={parametros} perfiles={perfiles} />
      </main>
    </div>
  );
}
