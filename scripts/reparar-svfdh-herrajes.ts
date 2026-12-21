/** Preflight por defecto; --apply respalda y retira patas/tornillos (y manijas en SMG) de las líneas SVFDH existentes. */
import fs from 'node:fs/promises';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';
import type { Breakdown } from '../src/lib/engine';
import { redondearMoneda } from '../src/lib/module-groups';

const PREFS = ['SVFDH', 'SVFDH-SF', 'SVFDH-SMG', 'SVFDH-SMG-SF'] as const;
type PrefSvfdh = typeof PREFS[number];

type Linea = {
  id: string;
  cotizacion_id: string;
  cocina_id: string | null;
  grupo_id: string | null;
  tipo_mueble_id: string | null;
  codigo_modulo: string | null;
  updated_at: string;
  cantidad: number;
  pref: string | null;
  config: { conHerrajes?: boolean; trm?: number; descuento?: number; herrajesExcluidos?: string[] } | null;
  breakdown: (Breakdown & { trm?: number }) | null;
  costo_herrajes_cop: number;
  costo_total_cop: number;
  precio_unit_cop: number;
  precio_unit_usd: number;
  precio_total_cop: number;
  precio_total_usd: number;
};

const CODIGO_POR_ROL: Record<string, string> = {
  pata: 'PATA10AJUST',
  tornillo: 'TORNILLO858',
  manija: 'MANIJA415',
};

function rolesARetirar(pref: PrefSvfdh): string[] {
  return pref.startsWith('SVFDH-SMG') ? ['pata', 'tornillo', 'manija'] : ['pata', 'tornillo'];
}

function prepararCambio(linea: Linea, pref: PrefSvfdh) {
  const b = linea.breakdown;
  if (!b?.herrajes?.length) return null;
  const roles = new Set(rolesARetirar(pref));
  const retirados = b.herrajes.filter(h => roles.has(h.rol.toLowerCase()));
  if (!retirados.length) return null;
  for (const h of retirados) {
    const rol = h.rol.toLowerCase();
    if (String(h.codigo ?? '').toUpperCase() !== CODIGO_POR_ROL[rol]) {
      throw new Error(`Herraje inesperado en ${linea.id}: ${rol}/${h.codigo}`);
    }
  }
  const herrajes = b.herrajes.filter(h => !roles.has(h.rol.toLowerCase()));
  const deltaCosto = -retirados.reduce((total, h) => total + Number(h.cant) * Number(h.precio), 0);
  const cantidad = Number(linea.cantidad);
  const trm = Number(b.trm ?? linea.config?.trm);
  const descuento = Number(linea.config?.descuento ?? 0);
  const margen = Number(b.margenHerraje);
  const importes = [
    linea.costo_herrajes_cop, linea.costo_total_cop, linea.precio_total_cop, linea.precio_total_usd,
    b.costoHerrajes, b.costoConHerrajes, b.precioCop, b.precioHerrajesCop, b.precioHerrajesUsd,
    b.precioConHerrajesCop, b.precioConHerrajesUsd,
  ];
  if (![cantidad, trm, descuento, margen, deltaCosto, ...importes.map(Number)].every(Number.isFinite)
    || cantidad <= 0 || trm <= 0 || margen < 0 || margen >= 1) {
    throw new Error('Datos de precio incompletos en ' + linea.id);
  }
  const costoHerrajes = Number(b.costoHerrajes) + deltaCosto;
  const costoConHerrajes = Number(b.costoConHerrajes) + deltaCosto;
  const precioHerrajesCop = Math.abs(costoHerrajes) < 1e-9 ? 0 : costoHerrajes / (1 - margen);
  const descF = 1 - descuento;
  const precioHerrajesUsd = (precioHerrajesCop * descF) / trm;
  const precioConHerrajesCop = Number(b.precioCop) + precioHerrajesCop;
  const precioConHerrajesUsd = ((Number(b.precioCop) * descF) + (precioHerrajesCop * descF)) / trm;

  const conHerrajes = linea.config?.conHerrajes !== false;
  const deltaCop = deltaCosto / (1 - margen);
  const deltaUsd = (deltaCop * descF) / trm;
  const precioTotalCop = conHerrajes
    ? redondearMoneda(Number(linea.precio_total_cop) + deltaCop * cantidad)
    : Number(linea.precio_total_cop);
  const precioTotalUsd = conHerrajes
    ? redondearMoneda(Number(linea.precio_total_usd) + deltaUsd * cantidad)
    : Number(linea.precio_total_usd);
  const precioUnitCop = conHerrajes ? redondearMoneda(precioTotalCop / cantidad) : Number(linea.precio_unit_cop);
  const precioUnitUsd = conHerrajes ? redondearMoneda(precioTotalUsd / cantidad) : Number(linea.precio_unit_usd);

  return {
    pref,
    retirados,
    herrajes,
    deltaCosto,
    cambio: {
      id: linea.id,
      updated_at: linea.updated_at,
      costo_herrajes_cop: Number(linea.costo_herrajes_cop) + deltaCosto,
      costo_total_cop: Number(linea.costo_total_cop) + deltaCosto,
      precio_unit_cop: precioUnitCop,
      precio_unit_usd: precioUnitUsd,
      precio_total_cop: precioTotalCop,
      precio_total_usd: precioTotalUsd,
      breakdown: {
        herrajes,
        costoHerrajes,
        costoConHerrajes,
        precioHerrajesCop,
        precioHerrajesUsd,
        precioConHerrajesCop,
        precioConHerrajesUsd,
      },
    },
  };
}

async function main() {
  const ref = process.env.SUPABASE_PROJECT_REF;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!ref || !url || !serviceKey || new URL(url).hostname !== ref + '.supabase.co') {
    throw new Error('Configuración de Supabase inválida.');
  }
  const sb = createClient(url, serviceKey);

  async function leer<T>(tabla: string): Promise<T[]> {
    const rows: T[] = [];
    for (let desde = 0; ; desde += 500) {
      const { data, error } = await sb.from(tabla).select('*').order('id').range(desde, desde + 499);
      if (error) throw error;
      rows.push(...(data as T[]));
      if (data.length < 500) return rows;
    }
  }

  const [tipos, plantillas] = await Promise.all([
    leer<{ id: string; pref: string }>('cot_tipos_mueble'),
    leer<{ tipo_mueble_id: string; rol: string; herraje_codigo: string | null }>('cot_herrajes_plantilla'),
  ]);
  const tiposById = new Map(tipos.map(t => [t.id, t]));
  const tiposSvfdh = tipos.filter(t => (PREFS as readonly string[]).includes(t.pref));
  if (tiposSvfdh.length !== PREFS.length) throw new Error('No se encontraron las cuatro tipologías SVFDH.');

  for (const tipo of tiposSvfdh) {
    const roles = plantillas.filter(p => p.tipo_mueble_id === tipo.id).map(p => p.rol).sort();
    const esperado = tipo.pref.startsWith('SVFDH-SMG') ? ['bisagra'] : ['bisagra', 'manija'];
    if (JSON.stringify(roles) !== JSON.stringify(esperado)) {
      throw new Error(`La plantilla de ${tipo.pref} no coincide con la migración 0289: ${roles.join(', ')}`);
    }
  }

  const ids = tiposSvfdh.map(t => t.id);
  const lineas: Linea[] = [];
  for (let desde = 0; ; desde += 500) {
    const { data, error } = await sb.from('cot_cotizacion_lineas')
      .select('id,cotizacion_id,cocina_id,grupo_id,tipo_mueble_id,codigo_modulo,updated_at,cantidad,pref,config,breakdown,costo_herrajes_cop,costo_total_cop,precio_unit_cop,precio_unit_usd,precio_total_cop,precio_total_usd')
      .in('tipo_mueble_id', ids).order('id').range(desde, desde + 499);
    if (error) throw error;
    lineas.push(...(data as Linea[]));
    if (data.length < 500) break;
  }

  const cambios: NonNullable<ReturnType<typeof prepararCambio>>['cambio'][] = [];
  const respaldo: Linea[] = [];
  let sinHerrajes = 0;
  for (const linea of lineas) {
    const tipo = tiposById.get(linea.tipo_mueble_id!)!;
    const pref = tipo.pref as PrefSvfdh;
    const ajuste = prepararCambio(linea, pref);
    if (!ajuste) { sinHerrajes += 1; continue; }
    cambios.push(ajuste.cambio);
    respaldo.push(linea);
    console.log(JSON.stringify({
      id: linea.id,
      pref,
      modulo: linea.codigo_modulo,
      retirados: ajuste.retirados.map(h => `${h.rol}:${h.codigo}x${h.cant}`),
      restantes: ajuste.herrajes.map(h => `${h.rol}:${h.codigo}x${h.cant}`),
      deltaCosto: +ajuste.deltaCosto.toFixed(2),
      precioAntes: Number(linea.precio_total_cop),
      precioDespues: ajuste.cambio.precio_total_cop,
    }));
  }
  const resumen = {
    tipologias: tiposSvfdh.map(t => t.pref).sort(),
    lineasSvfdh: lineas.length,
    lineasConCambio: cambios.length,
    lineasSinHerrajesARetirar: sinHerrajes,
    cotizaciones: [...new Set(respaldo.map(l => l.cotizacion_id))],
    grupos: [...new Set(respaldo.map(l => l.grupo_id).filter(Boolean))].length,
  };
  console.log(JSON.stringify(resumen, null, 2));

  if (!process.argv.includes('--apply') || !cambios.length) return;
  const ruta = path.join('.tmp', 'respaldo-svfdh-herrajes-' + Date.now() + '.json');
  await fs.mkdir('.tmp', { recursive: true });
  await fs.writeFile(ruta, JSON.stringify({ tipos: tiposSvfdh, plantillas, lineas: respaldo }, null, 2), { flag: 'wx' });
  console.log('Respaldo local:', ruta);

  const token = process.env.SUPABASE_ACCESS_TOKEN;
  if (!token) throw new Error('Falta el token de administración de Supabase.');
  const payload = JSON.stringify(cambios).replaceAll("'", "''");
  const query = SQL_ACTUALIZAR.replace('__CAMBIOS__', () => payload);
  const result = await fetch('https://api.supabase.com/v1/projects/' + ref + '/database/query', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query }),
  });
  if (!result.ok) throw new Error('Actualización revertida o sin confirmar: HTTP ' + result.status + '; ' + (await result.text()).slice(0, 280));
  console.log('Actualización confirmada:', await result.text());
}

const SQL_ACTUALIZAR = [
  'begin;',
  "set local lock_timeout = '5s';",
  'create temp table svfdh_cambios on commit drop as',
  "select * from jsonb_to_recordset('__CAMBIOS__'::jsonb) as c(",
  ' id uuid, updated_at timestamptz, costo_herrajes_cop numeric, costo_total_cop numeric,',
  ' precio_unit_cop numeric, precio_unit_usd numeric, precio_total_cop numeric, precio_total_usd numeric, breakdown jsonb',
  ');',
  'create temp table svfdh_afectadas on commit drop as',
  'with actualizadas as (',
  ' update public.cot_cotizacion_lineas l set',
  ' costo_herrajes_cop=c.costo_herrajes_cop, costo_total_cop=c.costo_total_cop,',
  ' precio_unit_cop=c.precio_unit_cop, precio_unit_usd=c.precio_unit_usd,',
  ' precio_total_cop=c.precio_total_cop, precio_total_usd=c.precio_total_usd, breakdown=l.breakdown || c.breakdown',
  ' from svfdh_cambios c where l.id=c.id and l.updated_at=c.updated_at',
  ' returning l.id,l.grupo_id,l.cocina_id,l.cotizacion_id',
  ') select * from actualizadas;',
  'do $$ begin',
  ' if (select count(*) from svfdh_afectadas) <> (select count(*) from svfdh_cambios) then',
  "   raise exception 'Una linea cambio desde la lectura. Repite el calculo.';",
  ' end if;',
  'end $$;',
  'update public.cot_grupos_modulos g set (total_cop,total_usd)=(',
  ' select round(sum(l.precio_total_cop),2),round(sum(l.precio_total_usd),2)',
  ' from public.cot_cotizacion_lineas l where l.grupo_id=g.id',
  ') where g.id in (select grupo_id from svfdh_afectadas);',
  'update public.cot_cocinas a set (total_cop,total_usd)=(',
  ' select sum(l.precio_total_cop)*greatest(1,a.cantidad),sum(l.precio_total_usd)*greatest(1,a.cantidad)',
  ' from public.cot_cotizacion_lineas l where l.cocina_id=a.id',
  ') where a.id in (select cocina_id from svfdh_afectadas);',
  'update public.cot_cotizaciones q set (total_cop,total_usd)=(',
  ' select sum(a.total_cop),sum(a.total_usd) from public.cot_cocinas a where a.cotizacion_id=q.id',
  ') where q.id in (select cotizacion_id from svfdh_afectadas);',
  'select count(*) as lineas_actualizadas, count(distinct cotizacion_id) as cotizaciones_actualizadas from svfdh_afectadas;',
  'commit;',
].join('\n');

main().catch(error => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
