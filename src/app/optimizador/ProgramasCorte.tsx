'use client';
import { useMemo, useState } from 'react';
import type { ConfigOptimizador } from '@/lib/corte/config';
import { MAQUINAS, MAQUINA_IDS, esMaquinaId, type MaquinaId } from '@/lib/corte/maquinas';
import type { PlanCorte } from '@/lib/corte/plan-corte';
import {
  FORMATOS_MAQUINA, leemeProgramas, nombreZipProgramas, programasParaMaquina,
  type ArchivoPrograma, type ProgramaMaterial, type ProyectoPrograma,
} from '@/lib/corte/programas';

function descargar(blob: Blob, nombre: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nombre;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Descarga de los programas de corte: un archivo por material y por día, para la seccionadora elegida. */
export default function ProgramasCorte({ plan, cfg: cfgPlan, proyecto, alDia, optimizando, onOptimizar, pendientes }: {
  plan: PlanCorte; cfg: ConfigOptimizador; proyecto: ProyectoPrograma; alDia: boolean;
  optimizando: boolean; onOptimizar: (maquina: MaquinaId) => void;
  /** Avisos del proyecto entero; van también en el LEEME. */
  pendientes: readonly string[];
}) {
  // null = la misma máquina de los parámetros de planta.
  const [elegida, setElegida] = useState<MaquinaId | null>(null);
  const maquinaId = elegida ?? cfgPlan.maquinaId;
  const ficha = MAQUINAS[maquinaId];
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');
  const { cfg, diferencias, programas: generados } = useMemo(
    () => programasParaMaquina(plan, cfgPlan, maquinaId, proyecto), [plan, cfgPlan, maquinaId, proyecto],
  );
  // Con parámetros cambiados el plan ya no corresponde a la máquina: no se exporta.
  const exportable = alDia && !optimizando && diferencias.length === 0;
  const programas = exportable ? generados : [];
  const listos = programas.filter((p) => !p.error);

  async function zip(archivos: ArchivoPrograma[], nombre: string) {
    setOcupado(true);
    setError('');
    try {
      const { default: JSZip } = await import('jszip');
      const z = new JSZip();
      for (const a of archivos) z.file(a.ruta, a.contenido);
      descargar(await z.generateAsync({ type: 'blob', compression: 'DEFLATE' }), nombre);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudieron generar los programas.');
    } finally {
      setOcupado(false);
    }
  }
  const todo = () => zip([
    // El BOM hace que el Bloc de notas muestre bien las tildes.
    { ruta: 'LEEME.txt', contenido: `﻿${leemeProgramas(programas, cfg, proyecto, pendientes)}` },
    ...listos.flatMap((p) => p.archivos),
  ], nombreZipProgramas(cfg, proyecto));
  function uno(p: ProgramaMaterial) {
    const nombre = p.archivos[0].ruta.split('/').pop()!;
    if (p.archivos.length === 1) descargar(new Blob([p.archivos[0].contenido], { type: 'application/octet-stream' }), nombre);
    else void zip(p.archivos, nombre.replace(/\.ptx$/, '.zip'));
  }

  return (
    <section className="mb-4 rounded-xl border border-slate-200 p-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-800">Programas de corte</h3>
          <label className="mt-2 block text-xs text-slate-600">
            Seccionadora
            <select value={maquinaId} disabled={ocupado || optimizando}
              onChange={(e) => { if (esMaquinaId(e.target.value)) setElegida(e.target.value); }}
              className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 disabled:opacity-40">
              {MAQUINA_IDS.map((id) => (
                <option key={id} value={id}>{MAQUINAS[id].nombre} · {FORMATOS_MAQUINA[id].etiqueta}</option>
              ))}
            </select>
          </label>
        </div>
        {exportable ? <button type="button" onClick={todo} disabled={!listos.length || ocupado}
          className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-700 disabled:opacity-40">
          {ocupado ? 'Generando…' : 'Descargar todos (ZIP)'}
        </button> : (
          <button type="button" disabled={optimizando} onClick={() => { setElegida(null); onOptimizar(maquinaId); }}
            className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-700 disabled:opacity-40">
            {optimizando ? 'Optimizando…' : `Optimizar para ${ficha.nombre}`}
          </button>
        )}
      </div>
      <p className="mt-2 text-xs text-slate-500">
        {exportable
          ? `Un programa por material y por día. Disco ${cfg.discoMm} mm · pila ${cfg.pilas.map((p) => `${p.laminas} de ${p.espesorMm} mm`).join(', ') || 'sin definir'}.`
          : !alDia
            ? 'Cambiaron los parámetros: vuelve a optimizar para descargar los programas.'
            : diferencias.length > 0
              ? `Los esquemas en pantalla no sirven para esta seccionadora porque cambia su acomodo (${diferencias.join('; ')}). Al optimizar, pasa a ser la máquina activa.`
              : 'Calculando los esquemas…'}
      </p>
      {pendientes.map((p) => <p key={p} role="status" className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">{p}</p>)}
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
      {programas.length > 0 && (
        <details className="mt-2">
          <summary className="cursor-pointer text-sm text-slate-700">
            {listos.length} programa(s)
            {listos.length < programas.length && <span className="text-red-700"> · {programas.length - listos.length} sin generar</span>}
            {programas.some((p) => p.avisos.length) && <span className="text-amber-700"> · con avisos por revisar</span>}
          </summary>
          <ul className="mt-2 divide-y divide-slate-100">
            {programas.map((p) => (
              <li key={`${p.dia}|${p.material}`} className="flex items-start justify-between gap-3 py-2 text-sm">
                <div>
                  <p className="text-slate-800">
                    {p.dia > 0 && <span className="text-slate-400">Día {p.dia} · </span>}{p.material}
                    {!p.error && <span className="text-xs text-slate-500"> · {p.laminas} tablero(s)</span>}
                  </p>
                  {p.error && <p className="text-xs text-red-700">{p.error}</p>}
                  {p.avisos.map((a) => <p key={a} className="text-xs text-amber-700">{a}</p>)}
                </div>
                {!p.error && (
                  <button type="button" onClick={() => uno(p)} disabled={ocupado} aria-label={`Descargar programa de ${p.material}${p.dia > 0 ? `, día ${p.dia}` : ''}`}
                    className="shrink-0 rounded-lg border border-slate-300 px-3 py-1 text-xs text-slate-700 hover:bg-slate-50 disabled:opacity-40">
                    Descargar
                  </button>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
