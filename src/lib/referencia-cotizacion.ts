type CotizacionConReferencia = { id:string;codigo?:string|null;cotizador_por?:string;plantilla_cema?:{quoteReference?:string}|null };
/** Referencia persistida de forma inmutable al crear la cotización. */
export function referenciaCotizacion(cotizacion:CotizacionConReferencia) {
 return cotizacion.codigo?.trim()||cotizacion.id.slice(0,8).toUpperCase();
}
