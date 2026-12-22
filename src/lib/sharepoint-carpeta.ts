const MENSAJE_GENERICO = 'No se pudo crear la carpeta SharePoint.';

export function sanitizarMensajeSharePoint(value: string): string {
  return value
    .replace(/(?:bearer\s+)[a-z0-9._\-]+/gi, 'Bearer [oculto]')
    .replace(/\b(client_secret|access_token|refresh_token)=([^&\s]+)/gi, '$1=[oculto]')
    .replace(/[^\p{L}\p{N} .,():_/\[\]-]/gu, '')
    .trim()
    .slice(0, 300);
}

function textoError(value: unknown): string {
  if (!value || typeof value !== 'object') return '';
  const error = (value as { error?: unknown }).error;
  return typeof error === 'string' ? sanitizarMensajeSharePoint(error) : '';
}

export async function mensajeFalloCarpetaSharePoint(data: unknown, error: unknown): Promise<string> {
  const fromData = textoError(data);
  if (fromData) return fromData;
  if (error && typeof error === 'object' && 'context' in error) {
    const context = (error as { context?: unknown }).context;
    if (context && typeof context === 'object' && 'json' in context && typeof (context as { json?: unknown }).json === 'function') {
      try {
        const body = await (context as { json: () => Promise<unknown> }).json();
        const fromBody = textoError(body);
        if (fromBody) return fromBody;
      } catch {
        // El cuerpo de la Edge Function no era JSON; se usa el mensaje de invoke.
      }
    }
  }
  if (error instanceof Error && error.message && error.message !== 'Edge Function returned a non-2xx status code') {
    const sanitized = sanitizarMensajeSharePoint(error.message);
    if (sanitized) return sanitized;
  }
  if (error && typeof error === 'object' && 'message' in error && typeof (error as { message?: unknown }).message === 'string') {
    const message = (error as { message: string }).message;
    if (message && message !== 'Edge Function returned a non-2xx status code') {
      const sanitized = sanitizarMensajeSharePoint(message);
      if (sanitized) return sanitized;
    }
  }
  return MENSAJE_GENERICO;
}

export function avisoCarpetaSharePointPendiente(causa: string): string {
  const detalle = sanitizarMensajeSharePoint(causa) || MENSAJE_GENERICO;
  return `El registro se guardó, pero no se creó la carpeta SharePoint: ${detalle} Puedes reintentar aquí.`;
}

export function esUrlCarpetaSharePointValida(value: unknown): value is string {
  if (typeof value !== 'string' || !value) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' && /sharepoint\.com$/i.test(parsed.hostname);
  } catch {
    return false;
  }
}
