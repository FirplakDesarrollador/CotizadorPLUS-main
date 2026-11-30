import { familiaMaterialDelArea } from './materiales-proyecto';
import { familiaMaterialPorPrefijo } from './muebles';

export const FAMILIAS_HERRAJES = ['inferior', 'superior', 'banos'] as const;
export type FamiliaHerrajes = (typeof FAMILIAS_HERRAJES)[number];
export type HerrajesProyecto = Partial<Record<FamiliaHerrajes, Record<string, boolean>>>;
export type HerrajeOpcion = { rol: string; codigo: string | null };

export function agruparHerrajesProyecto(
  tipos: readonly { id: string; pref: string }[],
  herrajesByTipo: Record<string, HerrajeOpcion[]>,
) {
  return Object.fromEntries(FAMILIAS_HERRAJES.map(familia => {
    const porRol = new Map<string, Set<string>>();
    for (const tipo of tipos) {
      if (familiaMaterialPorPrefijo(tipo.pref) !== familia) continue;
      for (const { rol, codigo } of herrajesByTipo[tipo.id] ?? []) {
        const clave = rol.toLowerCase();
        const codigos = porRol.get(clave) ?? new Set<string>();
        if (codigo) codigos.add(codigo);
        porRol.set(clave, codigos);
      }
    }
    const opciones = [...porRol].sort(([a], [b]) => a.localeCompare(b))
      .map(([rol, codigos]) => ({ rol, codigo: [...codigos].sort().join(', ') || null }));
    return [familia, opciones] as const;
  })) as Record<FamiliaHerrajes, HerrajeOpcion[]>;
}

export function exclusionesHerrajesProyecto(
  individuales: readonly string[] | undefined, proyecto: HerrajesProyecto | undefined,
  pref: string | null | undefined, area: string,
): string[] | undefined {
  const familia = familiaMaterialDelArea(pref, area);
  const cambios = familia === 'closet' ? undefined : proyecto?.[familia];
  if (!cambios || !Object.keys(cambios).length) return undefined;
  const excluidos = new Set(individuales?.map(rol => rol.toLowerCase()));
  for (const [rol, activo] of Object.entries(cambios)) {
    if (activo === true) excluidos.delete(rol);
    if (activo === false) excluidos.add(rol);
  }
  return [...excluidos].sort();
}
