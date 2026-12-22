import { NextResponse, type NextRequest } from 'next/server';
import {
  autorizarSyncPreciosTableros,
  clienteParaSync,
  sincronizarPreciosTableros,
} from '@/lib/sync-precios-tableros';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  const autorizacion = await autorizarSyncPreciosTableros(request.headers);
  if (!autorizacion.ok) {
    return NextResponse.json({ ok: false, error: autorizacion.error }, { status: autorizacion.status });
  }

  try {
    const sb = await clienteParaSync(autorizacion.modo);
    const resumen = await sincronizarPreciosTableros(sb);
    return NextResponse.json(resumen, { status: resumen.ok ? 200 : 502 });
  } catch (error) {
    return NextResponse.json({
      ok: false,
      error: error instanceof Error ? error.message : 'No se pudo sincronizar precios de tableros',
      timestamp: new Date().toISOString(),
      updated: [],
      skipped: [],
      failed: [],
    }, { status: 500 });
  }
}
