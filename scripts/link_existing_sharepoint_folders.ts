import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createClient } from '@supabase/supabase-js';

/** One-off, allowlisted attachment of already existing SharePoint folders. */
const approvedMatches = [
  { reference: '26104', project: 'Bambue ET II', folder: '26104 - Colpatria  - Bambue ET II' },
  { reference: '26105', project: 'of Brooksville', folder: '26105 - WSD - of Brooksville' },
  { reference: '26102', project: 'PLAYA ESCONDIDA', folder: '26102 - Contructora Flormorado S.A.S - PLAYA ESCONDIDA' },
  { reference: '26101', project: 'Liberty Square Phase VI - BLDG 1-2', folder: '26101 - Related Urban Construction - Liberty Square Phase VI - BLDG 1-2' },
  { reference: '26099', project: 'CONSTRUCTORA KOVOK S.A.S - KUNDARA CAMPESTRE', folder: '26099 - CONSTRUCTORA KOVOK S.A.S - KUNDARA CAMPESTRE' },
  { reference: '26098', project: 'Ramstack CR - Casa Poro (Casa Modelo)', folder: '26098 - Ramstack CR - Casa Poro - Casa Modelo' },
  { reference: '26095', project: 'YDN - Malecón 72', folder: '26095 - YDN - Malecón 72' },
  { reference: '26094', project: 'Lisso - Proyecto 2', folder: '26094 - Lisso - Proyecto 2' },
  { reference: '26092', project: 'Constructora LEGF - Reserva 103 - Torre 3', folder: '26092 - Constructora LEGF - Reserva 103 - Torre 3  - Cotización' },
  { reference: '26090', project: 'Grupo Torreón - Ocobo', folder: '26090 - Torreón - Ocobo' },
  { reference: '26089', project: 'Constructora Camu - Milán', folder: '26089 - Constructora CAMU - Milán' },
  { reference: '26088', project: 'Constructora Jimenez - Carolina Sunset', folder: '26088 - Constructora Jimenez - Carolina Sunset' },
  { reference: '26087', project: 'Grupo Torreon - Cattleya No VIS cocina modelo', folder: '26087 - Grupo Torreon - Cattleya No VIS cocina modelo' },
] as const;

function loadEnv(): void {
  for (const file of ['.env.local', '.env']) {
    const path = resolve(process.cwd(), file);
    if (!existsSync(path)) continue;
    for (const raw of readFileSync(path, 'utf8').split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line.startsWith('#')) continue;
      const separator = line.indexOf('=');
      if (separator <= 0) continue;
      const key = line.slice(0, separator).trim();
      if (process.env[key] != null) continue;
      let value = line.slice(separator + 1).trim();
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1);
      }
      process.env[key] = value;
    }
  }
}

function normalize(value: string): string {
  return value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLocaleLowerCase('es');
}

function folderUrl(folder: string): string {
  const path = `/sites/CEMAHOME/Documentos compartidos/CEFI/Proyectos Exterior/${folder}`;
  return `https://firplaksa.sharepoint.com/sites/CEMAHOME/Documentos%20compartidos/Forms/AllItems.aspx?id=${encodeURIComponent(path)}`;
}

async function main(): Promise<void> {
  loadEnv();
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceRoleKey) throw new Error('Faltan variables de Supabase del servidor.');
  if (!supabaseUrl.includes('nbifmxggfusipomspoly.supabase.co')) throw new Error('El proyecto Supabase activo no coincide con el proyecto autorizado.');

  const supabase = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const apply = process.argv.includes('--apply');
  let failed = false;
  let updated = 0;
  let alreadyLinked = 0;

  for (const match of approvedMatches) {
    const { data: rows, error } = await supabase.from('cot_pipeline')
      .select('id,codigo,nombre_proyecto,link_carpeta_sharepoint')
      .eq('codigo', match.reference);
    const record = rows?.length === 1 ? rows[0] : null;
    if (error || !record || normalize(record.nombre_proyecto ?? '') !== normalize(match.project)) {
      console.log(`${match.reference}: OMITIDO; el registro no es único o el nombre no coincide.`);
      failed = true;
      continue;
    }

    const desiredUrl = folderUrl(match.folder);
    if (record.link_carpeta_sharepoint) {
      if (record.link_carpeta_sharepoint === desiredUrl) {
        console.log(`${match.reference}: ya vinculado correctamente.`);
        alreadyLinked += 1;
      } else {
        console.log(`${match.reference}: OMITIDO; ya tiene otro enlace.`);
        failed = true;
      }
      continue;
    }

    if (!apply) {
      console.log(`${match.reference}: listo para vincular; referencia y proyecto coinciden.`);
      continue;
    }

    const { error: updateError } = await supabase.from('cot_pipeline')
      .update({ link_carpeta_sharepoint: desiredUrl })
      .eq('id', record.id)
      .is('link_carpeta_sharepoint', null);
    if (updateError) {
      console.log(`${match.reference}: error al guardar el enlace.`);
      failed = true;
      continue;
    }

    const { data: verified, error: verifyError } = await supabase.from('cot_pipeline')
      .select('link_carpeta_sharepoint').eq('id', record.id).maybeSingle();
    if (verifyError || verified?.link_carpeta_sharepoint !== desiredUrl) {
      console.log(`${match.reference}: no se pudo verificar el enlace guardado.`);
      failed = true;
      continue;
    }
    console.log(`${match.reference}: enlace guardado y verificado.`);
    updated += 1;
  }

  console.log(JSON.stringify({ mode: apply ? 'apply' : 'plan', candidates: approvedMatches.length, updated, alreadyLinked, failed }));
  if (failed) process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Error inesperado.');
  process.exitCode = 1;
});
