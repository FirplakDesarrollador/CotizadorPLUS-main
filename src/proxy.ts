import { NextResponse, type NextRequest } from 'next/server';
import { updateSession } from '@/lib/supabase/middleware';

export async function proxy(request: NextRequest) {
  // El handler autentica este POST y responde 403 sin redirigir a una página HTML.
  if (request.method === 'POST' && request.nextUrl.pathname === '/optimizador/export') return NextResponse.next();
  // El cron futuro llama este POST con token; el handler responde 401/403 en JSON.
  if (request.method === 'POST' && request.nextUrl.pathname === '/api/admin/sync-precios-tableros') return NextResponse.next();
  return updateSession(request);
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)'],
};
