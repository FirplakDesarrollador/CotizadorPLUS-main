'use client';
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import Combobox from '@/components/Combobox';
import Campo from '@/components/Campo';
import type { CotizacionHeader } from '@/lib/cotizaciones';
import {
  CONFIG_OPTIMIZADOR_DEFAULT, CRITERIOS, cambiarMaquina, dimsDesdeCodigoFormato, normalizarConfig, normalizarFormato,
  type ConfigOptimizador, type CriterioOptimizacion,
} from '@/lib/corte/config';
import {
  LADOS_REFILADO, MAQUINAS, MAQUINA_IDS, PRIMER_CORTE, esMaquinaId, laminasMaxPorPila, laminasRecomendadasPorPila,
  type LadoRefilado, type MaquinaId, type PrimerCorte,
} from '@/lib/corte/maquinas';
import { construirListaCorte, type TableroInfo } from '@/lib/corte/lista';
import { ETIQUETA_GRUPO, GRUPOS_OPTIMIZADOR, resumenPorGrupo, type GrupoOptimizador } from '@/lib/corte/clasificacion';
import { planDiarioDeCorte, type PlanDiario } from '@/lib/corte/plan-diario';
import { opcionesDePlan, planDeCorte, planDiarioDesdePlan, type PlanCorte } from '@/lib/corte/plan-corte';
import type { PedidoPlan, RespuestaPlan } from './plan.worker';
import EsquemasCorte from './EsquemasCorte';
import ProgramasCorte from './ProgramasCorte';
import { guardarConfigOptimizadorAction, proyectoDesdeCotizacionAction, guardarOptimizacionAction, listarOptimizacionesAction, obtenerOptimizacionAction, eliminarOptimizacionAction, contextoGuardadosAction, type ProyectoOptimizador } from './actions';
import { normalizarSnapshot, prepararGuardado, compararParametros, fechaExacta, nombreArchivo, type SnapshotOptimizador, type ResumenGuardado } from './guardados';
import { imagenesSnapshot } from './imagenes';
import ConsumosAproximados from './ConsumosAproximados';

const fmt = (n: number | null | undefined, d = 0) =>
  n == null || !Number.isFinite(n) ? '—' : n.toLocaleString('es-CO', { minimumFractionDigits: d, maximumFractionDigits: d });

function Seccion({ titulo, nota, children, accion }: { titulo: string; nota?: string; children: ReactNode; accion?: ReactNode }) {
  return (
    <section className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold text-slate-900">{titulo}</h2>
          {nota && <p className="text-xs text-slate-500 mt-0.5">{nota}</p>}
        </div>
        {accion}
      </div>
      {children}
    </section>
  );
}

function Kpi({ label, valor, detalle, oscuro }: { label: string; valor: string; detalle?: string; oscuro?: boolean }) {
  return (
    <div className={`rounded-xl p-3 ${oscuro ? 'bg-slate-900 text-white' : 'bg-slate-50 text-slate-900'}`}>
      <p className={`text-xs ${oscuro ? 'text-slate-300' : 'text-slate-500'}`}>{label}</p>
      <p className="text-xl font-semibold">{valor}</p>
      {detalle && <p className={`text-[11px] mt-0.5 ${oscuro ? 'text-slate-300' : 'text-slate-500'}`}>{detalle}</p>}
    </div>
  );
}

const th = 'px-2 py-1.5 text-left text-xs font-medium text-slate-500 border-b border-slate-200 whitespace-nowrap';
const td = 'px-2 py-1.5 text-sm text-slate-800 border-b border-slate-100';
const tdNum = `${td} text-right tabular-nums`;

type ModuloProyectoFila = {
  lineaId: string; codigo: string; cocina: string; cantidad: number; piezasPorModulo: number;
  grupo?: GrupoOptimizador; medidas?: string; cantidadLinea?: number; repeticionesArea?: number; firma?: string;
};
type FiltroGrupo = GrupoOptimizador | 'todos';

/**
 * Los módulos de la cotización, separados en Muebles, Paneles y Fillers y
 * agrupados por área (cocina) y por referencia.
 *
 * Una cotización repite la misma referencia en varias líneas —dos W3642, dos
 * PN— y la lista plana obligaba a sumarlas a ojo. Se juntan solo las que tienen
 * el mismo código **y el mismo despiece** (mismas medidas y piezas): un PN de
 * otra medida es otra fila. La cantidad ya incluye las repeticiones del área.
 */
function ModulosProyecto({ modulos }: { modulos: ModuloProyectoFila[] }) {
  const [abierto, setAbierto] = useState(false);
  const [filtro, setFiltro] = useState<FiltroGrupo>('todos');
  const [cocinasAbiertas, setCocinasAbiertas] = useState<Set<string>>(new Set());

  const visibles = useMemo(() => (filtro === 'todos' ? modulos : modulos.filter((m) => (m.grupo ?? 'mueble') === filtro)), [modulos, filtro]);

  const porCocina = useMemo(() => {
    type Fila = { codigo: string; grupo: GrupoOptimizador; medidas: string[]; piezasPorModulo: number; cantidad: number; lineas: number; repeticiones: Set<number> };
    const cocinas = new Map<string, Map<string, Fila>>();
    for (const m of visibles) {
      const refs = cocinas.get(m.cocina) ?? new Map<string, Fila>();
      const grupo = m.grupo ?? 'mueble';
      const clave = `${grupo}|${m.codigo}|${m.firma ?? m.piezasPorModulo}`;
      const ya = refs.get(clave);
      if (ya) {
        ya.cantidad += m.cantidad; ya.lineas += 1; ya.repeticiones.add(m.repeticionesArea ?? 1);
        if (m.medidas && !ya.medidas.includes(m.medidas)) ya.medidas.push(m.medidas);
      } else {
        refs.set(clave, { codigo: m.codigo, grupo, medidas: m.medidas ? [m.medidas] : [], piezasPorModulo: m.piezasPorModulo, cantidad: m.cantidad, lineas: 1, repeticiones: new Set([m.repeticionesArea ?? 1]) });
      }
      cocinas.set(m.cocina, refs);
    }
    return [...cocinas.entries()]
      .map(([cocina, refs]) => {
        const filas = [...refs.values()].sort((a, b) =>
          GRUPOS_OPTIMIZADOR.indexOf(a.grupo) - GRUPOS_OPTIMIZADOR.indexOf(b.grupo)
          || b.cantidad * b.piezasPorModulo - a.cantidad * a.piezasPorModulo || a.codigo.localeCompare(b.codigo));
        return {
          cocina,
          filas,
          unidades: filas.reduce((n, f) => n + f.cantidad, 0),
          piezas: filas.reduce((n, f) => n + f.cantidad * f.piezasPorModulo, 0),
        };
      })
      .sort((a, b) => b.piezas - a.piezas || a.cocina.localeCompare(b.cocina));
  }, [visibles]);

  const resumen = useMemo(() => resumenPorGrupo(modulos), [modulos]);
  const unidades = porCocina.reduce((n, c) => n + c.unidades, 0);
  const piezas = porCocina.reduce((n, c) => n + c.piezas, 0);
  const referencias = porCocina.reduce((n, c) => n + c.filas.length, 0);
  const alternarCocina = (cocina: string) => setCocinasAbiertas((s) => {
    const n = new Set(s);
    if (!n.delete(cocina)) n.add(cocina);
    return n;
  });
  const chip = (valor: FiltroGrupo, texto: string) => (
    <button key={valor} type="button" onClick={() => setFiltro(valor)} aria-pressed={filtro === valor}
      className={`rounded-full px-2.5 py-0.5 text-xs ${filtro === valor ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}>
      {texto}
    </button>
  );

  return (
    <div className="rounded-xl border border-slate-200">
      <button type="button" onClick={() => setAbierto((v) => !v)} aria-expanded={abierto}
        className="flex w-full flex-wrap items-baseline gap-x-3 px-3 py-2 text-left hover:bg-slate-50">
        <span className="w-4 text-slate-400">{abierto ? '▾' : '▸'}</span>
        <h3 className="text-sm font-semibold text-slate-800">Módulos del proyecto</h3>
        <span className="text-xs text-slate-500">
          {fmt(porCocina.length)} área(s) · {fmt(referencias)} referencia(s) · {fmt(visibles.length)} línea(s) ·{' '}
          {fmt(unidades)} unidades · {fmt(piezas)} piezas
        </span>
      </button>

      {abierto && (
        <div className="divide-y divide-slate-100 border-t border-slate-200">
          <div className="flex flex-wrap items-center gap-2 px-3 py-2">
            {chip('todos', `Todos (${fmt(resumen.reduce((n, r) => n + r.unidades, 0))})`)}
            {resumen.map((r) => chip(r.grupo, `${ETIQUETA_GRUPO[r.grupo]} (${fmt(r.unidades)})`))}
          </div>
          {porCocina.length === 0 && <p className="px-3 py-2 text-sm text-slate-400">No hay módulos en este grupo.</p>}
          {porCocina.map((c) => {
            const abiertaCocina = cocinasAbiertas.has(c.cocina);
            return (
              <div key={c.cocina}>
                <button type="button" onClick={() => alternarCocina(c.cocina)} aria-expanded={abiertaCocina}
                  className="flex w-full flex-wrap items-baseline gap-x-3 px-3 py-1.5 text-left hover:bg-slate-50">
                  <span className="w-4 text-slate-400">{abiertaCocina ? '▾' : '▸'}</span>
                  <span className="font-medium text-slate-800">{c.cocina}</span>
                  <span className="text-xs text-slate-500">
                    {fmt(c.filas.length)} referencia(s) · {fmt(c.unidades)} unidades · {fmt(c.piezas)} piezas
                  </span>
                </button>

                {abiertaCocina && (
                  <div className="overflow-x-auto px-3 pb-3">
                    <table className="w-full border-collapse">
                      <thead><tr>
                        <th className={th}>Grupo</th><th className={th}>Código</th><th className={th}>Medidas</th>
                        <th className={`${th} text-right`}>Cantidad</th>
                        <th className={`${th} text-right`}>Piezas por módulo</th><th className={`${th} text-right`}>Piezas totales</th>
                      </tr></thead>
                      <tbody>
                        {c.filas.map((f) => (
                          <tr key={`${f.grupo}-${f.codigo}-${f.medidas.join('/')}-${f.piezasPorModulo}`}>
                            <td className={`${td} text-xs text-slate-500`}>{ETIQUETA_GRUPO[f.grupo]}</td>
                            <td className={`${td} font-medium`}>
                              {f.codigo}
                              {f.lineas > 1 && <span className="ml-1 text-xs font-normal text-slate-400">{f.lineas} líneas</span>}
                            </td>
                            <td className={`${td} text-xs text-slate-500`}>{f.medidas.join(' · ') || '—'}</td>
                            <td className={tdNum}>
                              {fmt(f.cantidad)}
                              {[...f.repeticiones].some((r) => r > 1) && (
                                <span className="ml-1 text-xs text-slate-400">(área ×{[...f.repeticiones].join('/')})</span>
                              )}
                            </td>
                            <td className={tdNum}>{fmt(f.piezasPorModulo, Number.isInteger(f.piezasPorModulo) ? 0 : 2)}</td>
                            <td className={tdNum}>{fmt(Math.round(f.piezasPorModulo * f.cantidad))}</td>
                          </tr>
                        ))}
                        <tr className="bg-slate-50 font-semibold">
                          <td className={td} colSpan={3}>{c.cocina}</td>
                          <td className={tdNum}>{fmt(c.unidades)}</td>
                          <td className={td} />
                          <td className={tdNum}>{fmt(Math.round(c.piezas))}</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// Qué se corta cada día: módulos y unidades. Antes de optimizar es una estimación rápida
// por tablero; después son exactamente los días de los esquemas y de los programas.
function PlanDias({ plan, totalLista, definitivo }: { plan: PlanDiario; totalLista: number; definitivo: boolean }) {
  // Con diez dias y varios modulos cada uno la tabla plana no se podia leer: cada
  // dia se pliega y solo se abre el que se quiere mirar.
  const [abiertos, setAbiertos] = useState<Set<number>>(new Set());
  const alternar = (dia: number) => setAbiertos((s) => {
    const n = new Set(s);
    if (!n.delete(dia)) n.add(dia);
    return n;
  });

  const alertas = [...new Set(plan.dias.flatMap((d) => d.alertas))];
  // El plan suma el despiece por modulo; la lista de corte redondea una sola vez por
  // medida, asi que en proyectos con modulos agrupados los totales pueden diferir.
  const difiere = Math.round(plan.totalPiezas) !== totalLista;
  const todosAbiertos = abiertos.size === plan.dias.length;

  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 mb-1">
        <h3 className="text-sm font-semibold text-slate-800">{definitivo ? 'Plan de corte por día' : 'Estimación de días (antes de optimizar)'}</h3>
        <p className="text-xs text-slate-500">
          {fmt(plan.dias.length)} día(s) a {fmt(plan.ritmo)} piezas/día.{' '}
          {definitivo
            ? 'Son los mismos días de los esquemas y de los programas de corte. Una línea se puede repartir por unidades completas entre jornadas.'
            : 'Reparto rápido agrupado por tablero. Al optimizar se reemplaza por el reparto que menos tableros gasta.'}
        </p>
      </div>

      {alertas.length > 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 mb-2">
          {alertas.join(' ')}
        </div>
      )}

      <div className="mb-1 flex justify-end">
        <button type="button"
          onClick={() => setAbiertos(todosAbiertos ? new Set() : new Set(plan.dias.map((d) => d.dia)))}
          className="text-xs text-slate-500 hover:text-slate-800 hover:underline">
          {todosAbiertos ? 'Plegar todos los días' : 'Desplegar todos los días'}
        </button>
      </div>

      <div className="divide-y divide-slate-200 rounded-xl border border-slate-200">
        {plan.dias.map((d) => {
          const abierto = abiertos.has(d.dia);
          const materiales = [...new Set(d.items.map((i) => i.material))];
          return (
            <div key={d.dia}>
              <button type="button" onClick={() => alternar(d.dia)}
                aria-expanded={abierto}
                className="flex w-full flex-wrap items-baseline gap-x-3 gap-y-0.5 px-3 py-2 text-left hover:bg-slate-50">
                <span className="w-5 text-slate-400">{abierto ? '▾' : '▸'}</span>
                <span className="font-semibold text-slate-900">Día {d.dia}</span>
                <span className="text-sm text-slate-600">
                  {fmt(d.piezas)} piezas
                  {d.libre > 0 && <span className="text-slate-400"> · libre {fmt(d.libre)}</span>}
                </span>
                <span className="text-sm text-slate-600">
                  {fmt(d.items.length)} módulo(s) · {fmt(d.items.reduce((n, i) => n + i.unidades, 0))} unidades
                </span>
                <span className="text-xs text-slate-400">{materiales.join(' + ')}</span>
                {d.items.some((i) => i.partido) && <span className="text-xs text-amber-700">tiene módulos partidos</span>}
              </button>

              {abierto && (
                <div className="overflow-x-auto px-3 pb-3">
                  <table className="w-full border-collapse">
                    <thead><tr>
                      <th className={th}>Tablero principal</th><th className={th}>Cocina</th><th className={th}>Módulo</th>
                      <th className={`${th} text-right`}>Unidades</th><th className={`${th} text-right`}>Piezas</th>
                    </tr></thead>
                    <tbody>
                      {d.items.map((it, i) => (
                        <tr key={`${d.dia}-${it.lineaId}-${i}`}>
                          <td className={`${td} text-xs`}>{it.material}</td>
                          <td className={`${td} text-xs text-slate-500`}>{it.cocina}</td>
                          <td className={`${td} font-medium`}>
                            {it.codigo}
                            {it.partido && <span className="ml-1 text-xs font-normal text-amber-700">(parte)</span>}
                          </td>
                          <td className={tdNum}>{fmt(it.unidades)}</td>
                          <td className={tdNum}>{fmt(it.piezas, Number.isInteger(it.piezas) ? 0 : 2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <p className="text-xs text-slate-500 mt-1">
        {'(parte)'} = las unidades de la línea se distribuyen entre jornadas.
        {difiere && ` El plan suma ${fmt(plan.totalPiezas)} piezas del despiece por módulo; la lista de corte cuenta ${fmt(totalLista)} porque las piezas compartidas de los módulos agrupados se redondean una sola vez por medida.`}
      </p>
    </div>
  );
}


export default function OptimizadorView({ configInicial, configGuardada, tableros, cotizaciones }:
  { configInicial: ConfigOptimizador; configGuardada: boolean; tableros: TableroInfo[]; cotizaciones: CotizacionHeader[] }) {
  const [cfg, setCfg] = useState<ConfigOptimizador>(configInicial);
  const [guardado, setGuardado] = useState<ConfigOptimizador>(configInicial);
  const [guardando, setGuardando] = useState(false);
  const [msg, setMsg] = useState<{ tipo: 'ok' | 'error'; texto: string } | null>(
    configGuardada ? null : { tipo: 'error', texto: 'Los parámetros aún no existen en la base (migración 0180). Se muestran los valores por defecto.' },
  );

  const [cotizacionId, setCotizacionId] = useState('');
  const [proyecto, setProyecto] = useState<ProyectoOptimizador | null>(null);
  const [cargando, setCargando] = useState(false);
  const [errorProyecto, setErrorProyecto] = useState<string | null>(null);
  const [texturaPorMaterial, setTexturaPorMaterial] = useState<Record<string, string>>({});
  const [texturasConfirmadas, setTexturasConfirmadas] = useState<ReadonlySet<string>>(new Set());
  const [guardados, setGuardados] = useState<ResumenGuardado[]>([]);
  const [identidad, setIdentidad] = useState<{autorId:string;rol:string}|null>(null);
  const [nombreGuardado, setNombreGuardado] = useState('');
  const [ocupadoGuardado, setOcupadoGuardado] = useState(false);
  const [mensajeGuardado, setMensajeGuardado] = useState('');
  const [errorGuardado, setErrorGuardado] = useState('');
  const [cargado, setCargado] = useState<SnapshotOptimizador|null>(null);
  const [avisoParametros, setAvisoParametros] = useState<ReturnType<typeof compararParametros>>([]);
  useEffect(()=>{let vivo=true;Promise.all([listarOptimizacionesAction(),contextoGuardadosAction()]).then(([lista,ctx])=>{if(vivo){setGuardados(lista);setIdentidad(ctx);}}).catch(e=>{if(vivo)setErrorGuardado(e instanceof Error?e.message:'No se pudieron consultar los guardados.');});return()=>{vivo=false;};},[]);
  const [esquemas, setEsquemas] = useState<{ plan: PlanCorte; clave: string } | null>(null);
  const [optimizando, setOptimizando] = useState(false);
  const [segundos, setSegundos] = useState(0);
  const [avance, setAvance] = useState('');
  useEffect(() => {
    if (!optimizando) return;
    const reloj = setInterval(() => setSegundos((n) => n + 1), 1000);
    return () => clearInterval(reloj);
  }, [optimizando]);
  const [errorPlan, setErrorPlan] = useState<string | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const solicitudProyecto = useRef(0);
  useEffect(() => () => workerRef.current?.terminate(), []);

  const sucio = JSON.stringify(cfg) !== JSON.stringify(guardado);
  const set = <K extends keyof ConfigOptimizador>(k: K, v: ConfigOptimizador[K]) => setCfg((c) => ({ ...c, [k]: v }));
  const num = (v: string) => (v === '' ? 0 : Number(v.replace(',', '.')));

  const cotizacionOptions = useMemo(
    () => cotizaciones.map((c) => ({
      value: c.id,
      label: `${c.codigo ?? '—'} · ${c.nombre ?? 'sin nombre'}${c.cliente_nombre ? ` (${c.cliente_nombre})` : ''}`,
    })),
    [cotizaciones],
  );

  // El cálculo se rehace en el cliente con la configuración en edición: cambiar el
  // disco, el refilado o las piezas por día actualiza los indicadores sin guardar.
  const lista = useMemo(
    () => (cargado&&JSON.stringify([cotizacionId,cfg,texturaPorMaterial])===JSON.stringify([cargado.cotizacionId,cargado.cfg,cargado.texturaPorMaterial])?cargado.lista:proyecto ? construirListaCorte(proyecto.modulos, cargado?.tableros??tableros, normalizarConfig(cfg)) : null),
    [proyecto, tableros, cfg,cargado,cotizacionId,texturaPorMaterial],
  );
  // Dias de corte y reparto de modulos: solo depende del ritmo, no de toda la config.
  const plan = useMemo(
    () => (cargado&&JSON.stringify([cotizacionId,cfg,texturaPorMaterial])===JSON.stringify([cargado.cotizacionId,cargado.cfg,cargado.texturaPorMaterial])?cargado.planDiario:proyecto ? planDiarioDeCorte(proyecto.modulos, cfg.piezasPorDia) : null),
    [proyecto, cfg,cargado,cotizacionId,texturaPorMaterial],
  );
  const formatosCatalogo = useMemo(
    () => [...new Set(tableros.map((t) => normalizarFormato(t.formato)).filter(Boolean))].sort(),
    [tableros],
  );

  async function cargarCotizacion(id: string) {
    const solicitud = ++solicitudProyecto.current;
    setCargado(null);setAvisoParametros([]);setMensajeGuardado('');setNombreGuardado(cotizaciones.find(c=>c.id===id)?.nombre??'');workerRef.current?.terminate();setOptimizando(false);
    setCotizacionId(id);
    setProyecto(null);
    setErrorProyecto(null);
    setEsquemas(null);
    setCargando(Boolean(id));
    if (!id) return;
    try {
      const resultado = await proyectoDesdeCotizacionAction(id, true);
      if (solicitud === solicitudProyecto.current) setProyecto(resultado);
    } catch (e) {
      if (solicitud === solicitudProyecto.current) setErrorProyecto(e instanceof Error ? e.message : 'No se pudo cargar la cotización.');
    } finally {
      if (solicitud === solicitudProyecto.current) setCargando(false);
    }
  }

  const claveDeEsquemas = (c: ConfigOptimizador) => JSON.stringify([cotizacionId, normalizarConfig(c), texturaPorMaterial]);
  const claveEsquemas = claveDeEsquemas(cfg);
  const esquemasAlDia = esquemas?.clave === claveEsquemas;
  // Con esquemas al día manda su reparto: la tabla, el guardado y los programas muestran los mismos días.
  const planDefinitivo = useMemo(
    () => (esquemas && esquemasAlDia && esquemas.plan.dias.length ? planDiarioDesdePlan(esquemas.plan) : null), [esquemas, esquemasAlDia],
  );
  const planVisible = planDefinitivo ?? plan;
  const cfgProgramas = useMemo(() => normalizarConfig(cfg), [cfg]);
  const proyectoProgramas = useMemo(() => {
    const cot = cotizaciones.find((c) => c.id === cotizacionId);
    return { codigo: cargado?.cotizacionCodigo ?? cot?.codigo ?? '', nombre: cargado?.proyectoNombre ?? cot?.nombre ?? 'Sin nombre' };
  }, [cargado, cotizaciones, cotizacionId]);

  async function refrescarGuardados(){setGuardados(await listarOptimizacionesAction());}
  async function guardarCorrida(){
    if(!esquemas||!esquemasAlDia||!proyecto||!lista||!plan)return;
    setOcupadoGuardado(true);setErrorGuardado('');setMensajeGuardado('');
    try{const cot=cotizaciones.find(c=>c.id===cotizacionId);const snapshot=normalizarSnapshot({version:1,cotizacionId:cotizacionId||null,cotizacionCodigo:cot?.codigo??null,proyectoNombre:cargado?.proyectoNombre??cot?.nombre??'Sin nombre',cfg,texturaPorMaterial,tableros:cargado?.tableros??tableros,proyecto,lista,planDiario:planVisible??plan,planCorte:esquemas.plan});const datos={nombre:nombreGuardado,snapshot,esquemasAlDia:true,clave:esquemas.clave};const envio=await prepararGuardado(datos);const r=await guardarOptimizacionAction(envio);await refrescarGuardados();setMensajeGuardado(`Optimización guardada el ${fechaExacta(r.created_at)} (America/Bogota) por ${r.autor_email}.`);}catch(e){setErrorGuardado(e instanceof Error?e.message:'No se pudo guardar.');}finally{setOcupadoGuardado(false);}
  }
  async function cargarGuardado(id:string){
    const solicitud = ++solicitudProyecto.current;
    setCargando(false);
    setOcupadoGuardado(true);setErrorGuardado('');setAvisoParametros([]);setMensajeGuardado('');
    try{const [g,ctx]=await Promise.all([obtenerOptimizacionAction(id),contextoGuardadosAction()]);if(solicitud!==solicitudProyecto.current)return;const s=g.resultado;workerRef.current?.terminate();setOptimizando(false);setCotizacionId(s.cotizacionId??'');setCfg(s.cfg);setGuardado(ctx.configActual);setTexturaPorMaterial(s.texturaPorMaterial);setProyecto(s.proyecto);setCargado(s);setEsquemas({plan:s.planCorte,clave:JSON.stringify([s.cotizacionId??'',s.cfg,s.texturaPorMaterial])});setNombreGuardado(g.nombre);setAvisoParametros(compararParametros(g.config,ctx.configActual));setErrorProyecto(null);setErrorPlan(null);setMensajeGuardado(`Cargada: ${g.nombre} · ${fechaExacta(g.created_at)} · ${g.autor_email}.`);}catch(e){if(solicitud===solicitudProyecto.current)setErrorGuardado(e instanceof Error?e.message:'No se pudo cargar.');}finally{setOcupadoGuardado(false);}
  }
  async function exportarGuardado(id:string){
    setOcupadoGuardado(true);setErrorGuardado('');
    try{const g=await obtenerOptimizacionAction(id);const imagenes=await imagenesSnapshot(g.resultado);const response=await fetch('/optimizador/export',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id,imagenes})});if(!response.ok)throw new Error(await response.text());const url=URL.createObjectURL(await response.blob());const a=document.createElement('a');a.href=url;a.download=nombreArchivo(g);document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(e){setErrorGuardado(e instanceof Error?e.message:'No se pudo exportar.');}finally{setOcupadoGuardado(false);}
  }
  async function eliminarGuardado(id:string){if(!confirm('¿Eliminar esta optimización guardada? Esta acción no se puede deshacer.'))return;setOcupadoGuardado(true);setErrorGuardado('');try{await eliminarOptimizacionAction(id);await refrescarGuardados();setMensajeGuardado('Optimización eliminada.');}catch(e){setErrorGuardado(e instanceof Error?e.message:'No se pudo eliminar.');}finally{setOcupadoGuardado(false);}}

  // El plan corre en un Web Worker: la búsqueda del reparto por días usa todo el
  // presupuesto `repartoTiempoMs` y en el hilo de la pantalla la congelaba.
  function optimizarCorte(maquina?: MaquinaId) {
    if (!proyecto) return;
    const config = maquina ? cambiarMaquina(cfg, maquina) : normalizarConfig(cfg);
    if (maquina) setCfg(config);
    const clave = claveDeEsquemas(config);
    setErrorPlan(null);
    setOptimizando(true);
    setSegundos(0);
    setAvance('');
    const terminar = () => { setOptimizando(false); workerRef.current?.terminate(); workerRef.current = null; };

    if (typeof Worker === 'undefined') {
      const plan = planDeCorte(proyecto.modulos, cargado?.tableros??tableros, config, (m) => texturaPorMaterial[m] ?? texturaDefault,
        opcionesDePlan(config));
      setEsquemas({ plan, clave });
      terminar();
      return;
    }
    workerRef.current?.terminate();
    const worker = new Worker(new URL('./plan.worker.ts', import.meta.url), { type: 'module' });
    workerRef.current = worker;
    worker.onmessage = (e: MessageEvent<RespuestaPlan>) => {
      if ('avance' in e.data) { setAvance(e.data.avance); return; }
      if (e.data.ok) setEsquemas({ plan: e.data.plan, clave });
      else setErrorPlan(e.data.error);
      terminar();
    };
    worker.onerror = (e) => { setErrorPlan(e.message || 'Error al calcular el plan'); terminar(); };
    worker.postMessage({
      modulos: proyecto.modulos, tableros:cargado?.tableros??tableros, cfg: config, texturas: texturaPorMaterial, texturaDefault,
    } satisfies PedidoPlan);
  }

  function cancelarOptimizacion() {
    workerRef.current?.terminate();
    workerRef.current = null;
    setOptimizando(false);
  }

  async function guardar() {
    setGuardando(true);
    setMsg(null);
    const r = await guardarConfigOptimizadorAction(cfg);
    setGuardando(false);
    if (!r.ok) { setMsg({ tipo: 'error', texto: r.error }); return; }
    setCfg(r.config);
    setGuardado(r.config);
    setMsg({ tipo: 'ok', texto: 'Parámetros guardados.' });
  }

  const moverCriterio = (i: number, d: -1 | 1) => {
    const arr = [...cfg.criterio];
    const j = i + d;
    if (j < 0 || j >= arr.length) return;
    [arr[i], arr[j]] = [arr[j], arr[i]];
    set('criterio', arr);
  };
  const labelCriterio = (k: CriterioOptimizacion) => CRITERIOS.find((c) => c.key === k)?.label ?? k;
  // Ficha fija de la seccionadora elegida: limita la pila y los niveles de corte.
  const ficha = MAQUINAS[cfg.maquinaId] ?? MAQUINAS[normalizarConfig(cfg).maquinaId];
  const setLado = (lado: LadoRefilado, v: string) => setCfg((c) => ({
    ...c, refiladoLados: { ...c.refiladoLados, [lado]: v.trim() === '' ? null : num(v) },
  }));
  const discoFueraDeRango = cfg.discoMm < ficha.discoRangoMm[0] || cfg.discoMm > ficha.discoRangoMm[1];
  const texturaDefault = cfg.texturas[0]?.nombre ?? '';
  const sinTextura = cfg.giraLamina && cfg.texturas[0]?.rotaVeta
    ? (lista?.materiales ?? []).filter((m) => texturaPorMaterial[m.material] == null && !texturasConfirmadas.has(m.material)).map((m) => m.material) : [];
  const pendientesProgramas = [
    ...(proyecto?.errores.length
      ? [`${proyecto.errores.length} módulo(s) no se pudieron calcular y sus piezas NO están en los programas: ${proyecto.errores.map((e) => `${e.codigo}${e.unidades ? ` ×${e.unidades}` : ''}`).join(', ')}.`] : []),
    ...(sinTextura.length
      ? [`Textura sin confirmar: se tomó "${texturaDefault}" y las piezas pueden salir giradas. Si alguno tiene veta, elígela en Resumen por material; si no, confírmala allí: ${sinTextura.join(', ')}.`] : []),
  ];
  const sinMinimoSobrante = !(cfg.sobranteMinLargoMm > 0) && !(cfg.sobranteMinAnchoMm > 0);

  return (
    <div className="space-y-5">
      <ConsumosAproximados cotizacionId={cotizacionId} opciones={cotizacionOptions} seleccionar={cargarCotizacion}
        resumen={proyecto?.consumos} tableros={cargado?.tableros ?? tableros} cargando={cargando} error={errorProyecto} errores={proyecto?.errores.length ?? 0} />
      <Seccion titulo="Optimizaciones guardadas" nota="Fecha y hora en America/Bogota. Los guardados son compartidos con el equipo autenticado.">
        {mensajeGuardado&&<p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{mensajeGuardado}</p>}
        {errorGuardado&&<p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{errorGuardado}</p>}
        {ocupadoGuardado&&<p role="status" className="text-sm text-slate-600">Procesando optimización…</p>}
        {avisoParametros.length>0&&<div role="alert" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900"><p className="font-semibold">Los parámetros actuales de planta cambiaron. El resultado guardado corresponde a los parámetros originales.</p><ul className="mt-2 list-disc pl-5">{avisoParametros.map(c=><li key={c.campo}>{c.campo}: {typeof c.antes==='object'?JSON.stringify(c.antes):String(c.antes)} → {typeof c.ahora==='object'?JSON.stringify(c.ahora):String(c.ahora)}</li>)}</ul></div>}
        {esquemas&&esquemasAlDia&&<div className="flex flex-wrap items-end gap-3"><label className="text-sm">Nombre del guardado<input aria-label="Nombre del guardado" maxLength={160} value={nombreGuardado} onChange={e=>setNombreGuardado(e.target.value)} className="inp mt-1"/></label><button type="button" disabled={ocupadoGuardado||!nombreGuardado.trim()} onClick={guardarCorrida} className="rounded-lg bg-slate-900 px-4 py-2 text-sm text-white disabled:opacity-40">Guardar optimización</button></div>}
        <div className="overflow-x-auto"><table className="w-full"><thead><tr>{['Fecha/hora exacta','Proyecto','Nombre','Autor','Láminas','Desperdicio %','Piezas','Acciones'].map(t=><th key={t} className={th}>{t}</th>)}</tr></thead><tbody>{guardados.map(g=>{const puedeBorrar=identidad?.autorId===g.autor_id||identidad?.rol==='admin';return <tr key={g.id}><td className={td}><time dateTime={g.created_at} title={g.created_at}>{fechaExacta(g.created_at)}</time></td><td className={td}>{g.proyecto_nombre}</td><td className={td}>{g.nombre}</td><td className={td}>{g.autor_email}</td><td className={tdNum}>{fmt(g.laminas)}</td><td className={tdNum}>{fmt(g.desperdicioPct,3)}</td><td className={tdNum}>{fmt(g.piezas)}</td><td className={`${td} whitespace-nowrap`}><button type="button" disabled={ocupadoGuardado} onClick={()=>cargarGuardado(g.id)} className="mr-3 underline disabled:opacity-40">Cargar</button><button type="button" disabled={ocupadoGuardado} onClick={()=>exportarGuardado(g.id)} className="mr-3 underline disabled:opacity-40">Exportar</button><button type="button" disabled={ocupadoGuardado||!puedeBorrar} title={puedeBorrar?'Eliminar guardado':'Solo el autor o un administrador puede eliminarlo'} onClick={()=>eliminarGuardado(g.id)} className="text-red-700 underline disabled:opacity-40">Eliminar</button></td></tr>;})}</tbody></table>{!guardados.length&&<p className="py-3 text-sm text-slate-500">No hay optimizaciones guardadas.</p>}</div>
      </Seccion>
      <style>{`.inp{width:100%;border:1px solid #cbd5e1;border-radius:.5rem;padding:.35rem .5rem;font-size:.8rem;background:white}.inp:focus{outline:2px solid #94a3b8;outline-offset:0}.inp-sm{width:6rem}`}</style>

      {/* ---------------- 1. Proyecto ---------------- */}
      <Seccion titulo="Proyecto a optimizar" nota="Las piezas salen del despiece actual del motor para cada módulo de la cotización (con su cantidad y agrupación).">
        <Campo label="Cotización">
          <Combobox value={cotizacionId} options={cotizacionOptions} onChange={cargarCotizacion} placeholder="Buscar cotización por código, nombre o cliente…" />
        </Campo>
        {cargando && <p className="text-slate-400 text-sm">Calculando despiece…</p>}
        {errorProyecto && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{errorProyecto}</div>}
        {proyecto && proyecto.errores.length > 0 && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
            {proyecto.errores.length} módulo(s) no se pudieron calcular y quedan fuera: {proyecto.errores.map((e) => `${e.codigo}${e.grupo ? ` [${ETIQUETA_GRUPO[e.grupo]}]` : ''}${e.unidades ? ` ×${e.unidades}` : ''} (${e.error})`).join('; ')}
          </div>
        )}
        {proyecto && proyecto.modulos.length === 0 && proyecto.errores.length === 0 && (
          <p className="text-slate-400 text-sm">Esta cotización no tiene módulos.</p>
        )}

        {lista && proyecto && proyecto.modulos.length > 0 && (
          <>
            {(() => {
              // Piezas por grupo (unidades × piezas por módulo) y su sumatoria.
              const grupos = resumenPorGrupo(proyecto.modulos, proyecto.errores);
              const totalPiezas = grupos.reduce((n, r) => n + r.piezas, 0);
              const totalUnidades = grupos.reduce((n, r) => n + r.unidades, 0);
              return (
                <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                  {grupos.map((r) => (
                    <Kpi key={r.grupo} label={`${ETIQUETA_GRUPO[r.grupo]} · piezas`} valor={fmt(r.piezas)}
                      detalle={`${fmt(r.unidades)} unidades · ${fmt(r.lineas)} línea(s)${r.errores ? ` · ${fmt(r.errores)} sin calcular` : ''}`} />
                  ))}
                  <Kpi oscuro label="Total piezas" valor={fmt(totalPiezas)} detalle={`${fmt(totalUnidades)} unidades en total`} />
                </div>
              );
            })()}
            <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
              <Kpi label="Unidades" valor={fmt(resumenPorGrupo(proyecto.modulos).reduce((s, r) => s + r.unidades, 0))} detalle={`${proyecto.modulos.length} líneas · con repeticiones de área`} />
              <Kpi label="Materiales" valor={fmt(lista.materiales.length)} />
              <Kpi label="Piezas a cortar" valor={fmt(lista.totalPiezas)} />
              <div className="rounded-xl p-3 bg-slate-50">
                <Campo label="Piezas por día">
                  <input type="number" min={0} step={1} value={cfg.piezasPorDia || ''} placeholder="definir"
                    onChange={(e) => set('piezasPorDia', Math.max(0, Math.round(num(e.target.value))))} className="inp" />
                </Campo>
              </div>
              <Kpi oscuro label="Días de corte"
                valor={planVisible?.dias.length ? fmt(planVisible.dias.length) : '—'}
                detalle={planVisible?.dias.length
                  ? `${planDefinitivo ? '' : 'estimado · '}${fmt(planVisible.ritmo)} piezas/día${planVisible.dias.length > planVisible.diasMinimos ? ` · mínimo teórico ${fmt(planVisible.diasMinimos)}` : ''}`
                  : 'Define las piezas por día'} />
            </div>

            {planVisible && planVisible.dias.length > 0 && <PlanDias plan={planVisible} totalLista={lista.totalPiezas} definitivo={Boolean(planDefinitivo)} />}

            <ModulosProyecto modulos={proyecto.modulos} />

            <div>
              <h3 className="text-sm font-semibold text-slate-800 mb-1">Resumen por material</h3>
              <p className="text-xs text-slate-500 mb-2">
                Láminas mínimas = área de piezas (con {fmt(cfg.discoMm, 1)} mm de sierra) ÷ área útil de la lámina (descontando el refilado de cada lado).
                Máx. láminas = cuántas se pueden usar sin pasar del {fmt(cfg.desperdicioMaxPct)} % de desperdicio.
              </p>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse">
                  <thead><tr>
                    <th className={th}>Material</th><th className={th}>Proveedor</th><th className={`${th} text-right`}>Espesor</th>
                    <th className={th}>Lámina</th><th className={`${th} text-right`}>Pila</th><th className={th}>Textura / veta</th>
                    <th className={`${th} text-right`}>Piezas</th><th className={`${th} text-right`}>m² netos</th>
                    <th className={`${th} text-right`}>Láminas mín.</th><th className={`${th} text-right`}>Máx. ≤ {fmt(cfg.desperdicioMaxPct)} %</th>
                    <th className={`${th} text-right`}>Desperdicio mín.</th><th className={th}>Alertas</th>
                  </tr></thead>
                  <tbody>
                    {lista.materiales.map((m) => {
                      const textura = texturaPorMaterial[m.material] ?? texturaDefault;
                      const rota = cfg.texturas.find((t) => t.nombre === textura)?.rotaVeta;
                      return (
                        <tr key={m.material}>
                          <td className={`${td} font-medium`}>{m.material}<div className="text-[11px] text-slate-400">{m.roles.join(', ')}</div></td>
                          <td className={td}>{m.proveedor || '—'}</td>
                          <td className={tdNum}>{m.espesorMm != null ? `${fmt(m.espesorMm, m.espesorMm % 1 ? 1 : 0)} mm` : '—'}</td>
                          <td className={td}>{m.formato ? `${fmt(m.formato.largoMm)} × ${fmt(m.formato.anchoMm)}` : (m.formatoCodigo || '—')}</td>
                          <td className={tdNum}>{m.laminasPorPila ?? '—'}</td>
                          <td className={td}>
                            <select value={textura} onChange={(e) => setTexturaPorMaterial((s) => ({ ...s, [m.material]: e.target.value }))} className="inp">
                              {cfg.texturas.map((t) => <option key={t.nombre} value={t.nombre}>{t.nombre}</option>)}
                            </select>
                            <div className="text-[11px] text-slate-400 mt-0.5">
                              {rota == null ? '' : rota ? 'Rota veta' : 'No rota veta'}
                              {sinTextura.includes(m.material) && (
                                <button type="button" onClick={() => setTexturasConfirmadas((s) => new Set(s).add(m.material))}
                                  aria-label={`Confirmar textura de ${m.material}`} className="ml-2 text-amber-700 underline">Confirmar</button>
                              )}
                            </div>
                          </td>
                          <td className={tdNum}>{fmt(m.piezas)}</td>
                          <td className={tdNum}>{fmt(m.areaNetaM2, 2)}</td>
                          <td className={tdNum}>{fmt(m.laminasMinimas)}</td>
                          <td className={tdNum}>{fmt(m.laminasMaxDesperdicio)}</td>
                          <td className={tdNum}>{m.desperdicioMinimoPct == null ? '—' : `${fmt(m.desperdicioMinimoPct, 1)} %`}</td>
                          <td className={`${td} text-xs`}>
                            {m.alertas.length === 0
                              ? <span className="text-emerald-700">OK</span>
                              : <ul className="text-amber-700 space-y-0.5">{m.alertas.map((a) => <li key={a}>• {a}</li>)}</ul>}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className="text-[11px] text-slate-400 mt-1">Las texturas elegidas se conservan en cada optimización guardada.</p>
            </div>

            <details className="rounded-xl border border-slate-200">
              <summary className="cursor-pointer px-3 py-2 text-sm font-semibold text-slate-800">Lista de corte ({fmt(lista.filas.length)} medidas distintas, {fmt(lista.totalPiezas)} piezas)</summary>
              <div className="overflow-x-auto px-3 pb-3">
                <table className="w-full border-collapse">
                  <thead><tr>
                    <th className={th}>Material</th><th className={th}>Pieza</th>
                    <th className={`${th} text-right`}>Largo (mm)</th><th className={`${th} text-right`}>Ancho (mm)</th><th className={`${th} text-right`}>Cantidad</th>
                    <th className={th}>Enchape (L + C)</th><th className={th}>Canto</th><th className={th}>Módulos</th>
                  </tr></thead>
                  <tbody>
                    {lista.filas.map((f, i) => (
                      <tr key={i}>
                        <td className={td}>{f.material}</td><td className={td}>{f.pieza}</td>
                        <td className={tdNum}>{fmt(f.largoMm, 1)}</td><td className={tdNum}>{fmt(f.anchoMm, 1)}</td><td className={tdNum}>{fmt(f.cantidad)}</td>
                        <td className={td}>{f.cantoLargos} + {f.cantoAnchos}</td><td className={td}>{f.calibre || '—'}</td>
                        <td className={`${td} text-xs text-slate-500`}>{f.modulos.join(', ')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>

            <div className="flex flex-wrap items-center justify-end gap-3">
              <span className="text-xs text-slate-400">
                {esquemas && !esquemasAlDia
                  ? 'Cambiaron los parámetros: vuelve a optimizar para ver el acomodo actualizado.'
                  : optimizando ? avance : 'Acomodo por día con disco, refilado, veta y conteo de cortes.'}
              </span>
              {optimizando && (
                <button type="button" onClick={cancelarOptimizacion}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50">
                  Cancelar
                </button>
              )}
              <button type="button" onClick={() => optimizarCorte()} disabled={optimizando}
                className="rounded-lg bg-slate-900 text-white px-4 py-2 text-sm font-medium hover:bg-slate-700 disabled:opacity-40">
                {optimizando
                  ? `Optimizando… ${segundos} s`
                  : esquemas ? 'Volver a optimizar' : 'Optimizar corte'}
              </button>
            </div>

            {errorPlan && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{errorPlan}</div>}
            {esquemas && (
              <div className={esquemasAlDia ? undefined : 'opacity-60'}>
                <h3 className="text-sm font-semibold text-slate-800 mb-2">Esquemas de corte por día</h3>
                <ProgramasCorte plan={esquemas.plan} cfg={cfgProgramas} proyecto={proyectoProgramas} alDia={esquemasAlDia}
                  optimizando={optimizando} onOptimizar={optimizarCorte} pendientes={pendientesProgramas} />
                <EsquemasCorte plan={esquemas.plan} meta={cfg.desperdicioMaxPct} />
              </div>
            )}
          </>
        )}
      </Seccion>

      <details className="group rounded-2xl border border-slate-200 bg-white p-4">
        <summary className="cursor-pointer font-semibold text-slate-900">
          Parámetros de planta
          {sucio && <span className="ml-2 text-sm font-normal text-amber-800">Cambios sin guardar</span>}
        </summary>
      <div className="mt-4 space-y-4">
      <div className="sticky top-[52px] z-30 flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white/95 backdrop-blur px-4 py-2">
        <p className="text-sm text-slate-600">
          {sucio ? 'Hay cambios sin guardar en los parámetros de planta.' : 'Parámetros de planta (se aplican a todos los proyectos).'}
          {msg && <span className={`ml-2 ${msg.tipo === 'ok' ? 'text-emerald-700' : 'text-red-700'}`}>{msg.texto}</span>}
        </p>
        <div className="flex gap-2">
          <button type="button" onClick={() => setCfg(guardado)} disabled={!sucio || guardando} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-700 disabled:opacity-40">Descartar</button>
          <button type="button" onClick={guardar} disabled={!sucio || guardando} className="rounded-lg bg-slate-900 text-white px-4 py-1.5 text-sm font-medium disabled:opacity-40">{guardando ? 'Guardando…' : 'Guardar parámetros'}</button>
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        {/* ---------------- 2. Seccionadora ---------------- */}
        <Seccion titulo="Seccionadora y lámina" nota={ficha.estadoParametros}>
          <div className="grid grid-cols-2 gap-3">
            <Campo label="Máquina" className="col-span-2">
              <select aria-label="Máquina" value={cfg.maquinaId}
                onChange={(e) => { if (esMaquinaId(e.target.value)) { const id = e.target.value; setCfg((c) => cambiarMaquina(c, id)); } }}
                className="inp">
                {MAQUINA_IDS.map((id) => <option key={id} value={id}>{MAQUINAS[id].nombre}</option>)}
              </select>
              <p className="mt-0.5 text-[11px] text-slate-400">{ficha.placa}. Cada máquina guarda sus propios parámetros editables.</p>
            </Campo>
            <Campo label="Espesor del disco (mm)">
              <input type="number" step="0.1" min={0} value={cfg.discoMm} onChange={(e) => set('discoMm', num(e.target.value))} className="inp" />
              {discoFueraDeRango && <p className="mt-0.5 text-[11px] text-amber-700">Fuera de lo usual para esta sierra ({fmt(ficha.discoRangoMm[0], 1)}–{fmt(ficha.discoRangoMm[1], 1)} mm). Usa el ancho medido con incisor.</p>}
            </Campo>
            <Campo label={`Fases de corte (máx. ${ficha.nivelesCorteMax})`}>
              <select aria-label="Fases de corte" value={cfg.nivelesCorte} onChange={(e) => set('nivelesCorte', Number(e.target.value))} className="inp">
                {Array.from({ length: Math.max(1, ficha.nivelesCorteMax - 1) }, (_, i) => i + 2).map((n) => (
                  <option key={n} value={n}>{n === 2 ? '2 fases: tiras y piezas del mismo alto' : n === 3 ? '3 fases: con recorte de piezas' : `${n} fases: con corte de cabeza`}</option>
                ))}
              </select>
              {cfg.nivelesCorte > 3 && <p className="mt-0.5 text-[11px] text-amber-700">Permite apilar piezas más angostas que su columna. Úsalo solo si la máquina tiene cortes de cabeza.</p>}
            </Campo>
            <Campo label="Primer corte">
              <select aria-label="Primer corte" value={cfg.primerCorte ?? 'libre'} onChange={(e) => set('primerCorte', e.target.value as PrimerCorte)} className="inp">
                {PRIMER_CORTE.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
              </select>
            </Campo>
            <label className="flex items-center gap-2 text-sm text-slate-700 col-span-2">
              <input type="checkbox" checked={cfg.giraLamina} onChange={(e) => set('giraLamina', e.target.checked)} /> La lámina gira entre cortes (permite girar piezas que la veta deja rotar)
            </label>

            <p className="col-span-2 mt-1 text-xs font-semibold text-slate-700">Refilados de la lámina (1.ª fase)</p>
            <Campo label="Refilado general por lado (mm)"><input type="number" step="0.5" min={0} max={cfg.refiladoMaxMm} value={cfg.refiladoMm} onChange={(e) => set('refiladoMm', num(e.target.value))} className="inp" /></Campo>
            <Campo label="Refilado máximo (mm)"><input type="number" step="0.5" min={0} value={cfg.refiladoMaxMm} onChange={(e) => set('refiladoMaxMm', num(e.target.value))} className="inp" /></Campo>
            {LADOS_REFILADO.map((lado) => (
              <Campo key={lado} label={`Refilado ${lado} (mm)`}>
                <input type="number" step="0.5" min={0} max={cfg.refiladoMaxMm} aria-label={`Refilado ${lado}`}
                  value={cfg.refiladoLados?.[lado] ?? ''} placeholder={`general: ${fmt(cfg.refiladoMm, 1)}`}
                  onChange={(e) => setLado(lado, e.target.value)} className="inp" />
              </Campo>
            ))}
            <p className="col-span-2 -mt-1 text-[11px] text-slate-400">Vacío = usa el refilado general. Superior e inferior van a lo ancho de la lámina; izquierdo y derecho, a lo largo.</p>

            <p className="col-span-2 mt-1 text-xs font-semibold text-slate-700">Refilados de las fases internas</p>
            <Campo label="Refilado de tiras, 2.ª fase (mm)">
              <input type="number" step="0.5" min={0} aria-label="Refilado 2.ª fase" value={cfg.refiladoFase2Mm ?? 0} onChange={(e) => set('refiladoFase2Mm', num(e.target.value))} className="inp" />
            </Campo>
            <Campo label="Refilado de columnas, 3.ª fase (mm)">
              <input type="number" step="0.5" min={0} aria-label="Refilado 3.ª fase" value={cfg.refiladoFase3Mm ?? 0} disabled={cfg.nivelesCorte < 3} onChange={(e) => set('refiladoFase3Mm', num(e.target.value))} className="inp disabled:opacity-50" />
            </Campo>
            <p className="col-span-2 -mt-1 text-[11px] text-slate-400">Se recorta al inicio de cada tira (2.ª fase) y de cada columna (3.ª fase) para escuadrar el paquete antes de separar piezas. 0 = sin recorte.</p>
            <label className="flex items-center gap-2 text-sm text-slate-700 col-span-2">
              <input type="checkbox" checked={cfg.refilarSoloZonaUsada} onChange={(e) => set('refilarSoloZonaUsada', e.target.checked)} /> Refilar solo los bordes de la zona usada (la zona libre no se refila; solo cambia el conteo de cortes)
            </label>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
            <p className="text-xs font-semibold text-slate-700">Ficha fija de la {ficha.nombre} <span className="font-normal text-slate-400">(no editable: la usa el optimizador como límite)</span></p>
            <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
              <dt className="text-slate-500">Altura máx. de paquete</dt><dd className="text-slate-800">{fmt(ficha.alturaPaqueteMaxMm)} mm (recomendado {fmt(ficha.alturaPaqueteRecomendadaMm)} mm)</dd>
              <dt className="text-slate-500">Lámina máx. que se valida</dt><dd className="text-slate-800">{fmt(ficha.largoCorteMaxMm)} × {fmt(ficha.anchoCorteMaxMm)} mm{ficha.anchoCorteMaxMm == null ? ' (ancho sin publicar: no se valida)' : ''}</dd>
              <dt className="text-slate-500">Niveles de corte máx.</dt><dd className="text-slate-800">{ficha.nivelesCorteMax}</dd>
              {ficha.ficha.map((d) => (
                <Fragment key={d.etiqueta}><dt className="text-slate-500">{d.etiqueta}</dt><dd className="text-slate-800">{d.valor}</dd></Fragment>
              ))}
            </dl>
            {ficha.porVerificar.length > 0 && (
              <p className="mt-2 text-[11px] text-amber-800">Por verificar en planta: {ficha.porVerificar.join(' · ')}.</p>
            )}
          </div>
        </Seccion>

        {/* ---------------- 3. Sobrantes y criterio ---------------- */}
        <Seccion titulo="Sobrantes y criterio de optimización" nota="El orden de la lista define la prioridad: el primero manda.">
          <div className="grid grid-cols-2 gap-3">
            <Campo label="Sobrante útil mínimo: largo (mm)"><input type="number" min={0} value={cfg.sobranteMinLargoMm} onChange={(e) => set('sobranteMinLargoMm', num(e.target.value))} className="inp" /></Campo>
            <Campo label="Sobrante útil mínimo: ancho (mm)"><input type="number" min={0} value={cfg.sobranteMinAnchoMm} onChange={(e) => set('sobranteMinAnchoMm', num(e.target.value))} className="inp" /></Campo>
            <Campo label="Desperdicio máximo por material (%)"><input type="number" min={0} max={100} step="0.5" value={cfg.desperdicioMaxPct} onChange={(e) => set('desperdicioMaxPct', num(e.target.value))} className="inp" /></Campo>
            <Campo label="Piezas por día"><input type="number" min={0} step={1} value={cfg.piezasPorDia || ''} placeholder="definir" onChange={(e) => set('piezasPorDia', Math.max(0, Math.round(num(e.target.value))))} className="inp" /></Campo>
            <Campo label="Combinaciones a probar"><input type="number" min={0} step={100} value={cfg.iteraciones} onChange={(e) => set('iteraciones', Math.max(0, Math.round(num(e.target.value))))} className="inp" /></Campo>
            <Campo label="Tope por material (ms)"><input type="number" min={0} step={50} value={cfg.tiempoMaxMs} onChange={(e) => set('tiempoMaxMs', Math.max(0, Math.round(num(e.target.value))))} className="inp" /></Campo>
            <Campo label="Búsqueda del reparto por días (s)"><input type="number" min={0} max={900} step={5} value={Math.round(cfg.repartoTiempoMs / 1000)} onChange={(e) => set('repartoTiempoMs', Math.max(0, Math.round(num(e.target.value) * 1000)))} className="inp" /></Campo>
            <Campo label="Tolerancia sobre el ritmo (%)"><input type="number" min={0} max={100} step={1} value={cfg.toleranciaRitmoPct} onChange={(e) => set('toleranciaRitmoPct', num(e.target.value))} className="inp" /></Campo>
            <Campo label="Días extra permitidos"><input type="number" min={0} max={365} step={1} value={cfg.diasExtraPermitidos} onChange={(e) => set('diasExtraPermitidos', Math.max(0, Math.round(num(e.target.value))))} className="inp" /></Campo>
            {sinMinimoSobrante && <p className="col-span-2 text-[11px] text-amber-700">Sin tamaño mínimo de sobrante: se usa {fmt(CONFIG_OPTIMIZADOR_DEFAULT.sobranteMinLargoMm)} × {fmt(CONFIG_OPTIMIZADOR_DEFAULT.sobranteMinAnchoMm)} mm para no contar tiras delgadas como retazos.</p>}
            <label className="flex items-center gap-2 text-sm text-slate-700 col-span-2">
              <input type="checkbox" checked={cfg.sobranteEnUltimaLamina} onChange={(e) => set('sobranteEnUltimaLamina', e.target.checked)} /> Si queda sobrante, dejarlo en la última lámina de cada material
            </label>
          </div>
          <ol className="space-y-1.5">
            {cfg.criterio.map((c, i) => (
              <li key={c} className="flex items-center gap-2 rounded-lg border border-slate-200 px-2 py-1.5 text-sm">
                <span className="w-5 text-center font-semibold text-slate-500">{i + 1}</span>
                <span className="flex-1 text-slate-800">{labelCriterio(c)}</span>
                <button type="button" onClick={() => moverCriterio(i, -1)} disabled={i === 0} className="rounded border border-slate-200 px-1.5 text-xs disabled:opacity-30" aria-label="Subir">↑</button>
                <button type="button" onClick={() => moverCriterio(i, 1)} disabled={i === cfg.criterio.length - 1} className="rounded border border-slate-200 px-1.5 text-xs disabled:opacity-30" aria-label="Bajar">↓</button>
              </li>
            ))}
          </ol>
        </Seccion>

        {/* ---------------- 4. Pila por espesor ---------------- */}
        <Seccion titulo="Láminas por pila según espesor"
          nota={`Cuántas láminas corta la ${ficha.nombre} a la vez. La pila no puede pasar de ${fmt(ficha.alturaPaqueteMaxMm)} mm (salida de sierra); para buen canto, hasta ${fmt(ficha.alturaPaqueteRecomendadaMm)} mm.`}
          accion={<button type="button" onClick={() => set('pilas', [...cfg.pilas, { espesorMm: 0, laminas: 1 }])} className="rounded-lg border border-slate-300 px-2 py-1 text-xs">+ Agregar</button>}>
          <table className="w-full border-collapse">
            <thead><tr><th className={th}>Espesor (mm)</th><th className={th}>Láminas por pila</th><th className={th}>Límite de la máquina</th><th className={th}></th></tr></thead>
            <tbody>
              {cfg.pilas.map((p, i) => {
                const max = laminasMaxPorPila(ficha, p.espesorMm);
                const rec = laminasRecomendadasPorPila(ficha, p.espesorMm);
                const altura = p.espesorMm * p.laminas;
                return (
                  <tr key={i}>
                    <td className={td}><input type="number" step="0.5" min={0} value={p.espesorMm} onChange={(e) => set('pilas', cfg.pilas.map((x, j) => j === i ? { ...x, espesorMm: num(e.target.value) } : x))} className="inp inp-sm" /></td>
                    <td className={td}><input type="number" step={1} min={1} max={p.espesorMm > 0 ? max : undefined} value={p.laminas} onChange={(e) => set('pilas', cfg.pilas.map((x, j) => j === i ? { ...x, laminas: Math.round(num(e.target.value)) } : x))} className="inp inp-sm" /></td>
                    <td className={`${td} text-xs`}>
                      {p.espesorMm > 0 ? (
                        <>
                          <span className="text-slate-500">máx. {max} · recomendado {rec}</span>
                          {p.laminas > max
                            ? <div className="text-red-700">{fmt(altura, 1)} mm supera la salida de sierra: se usarán {max}.</div>
                            : p.laminas > rec
                              ? <div className="text-amber-700">{fmt(altura, 1)} mm: sobre lo recomendado.</div>
                              : null}
                        </>
                      ) : '—'}
                    </td>
                    <td className={`${td} text-right`}><button type="button" onClick={() => set('pilas', cfg.pilas.filter((_, j) => j !== i))} className="text-xs text-red-600">Quitar</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Seccion>

        {/* ---------------- 5. Texturas ---------------- */}
        <Seccion titulo="Texturas y veta" nota="Si la textura no rota veta, las piezas no se pueden girar al acomodarlas. Rustick y Amazonas: pendiente de confirmar."
          accion={<button type="button" onClick={() => set('texturas', [...cfg.texturas, { nombre: '', rotaVeta: true }])} className="rounded-lg border border-slate-300 px-2 py-1 text-xs">+ Agregar</button>}>
          <table className="w-full border-collapse">
            <thead><tr><th className={th}>Textura</th><th className={th}>¿Rota veta?</th><th className={th}></th></tr></thead>
            <tbody>
              {cfg.texturas.map((t, i) => (
                <tr key={i}>
                  <td className={td}><input value={t.nombre} onChange={(e) => set('texturas', cfg.texturas.map((x, j) => j === i ? { ...x, nombre: e.target.value } : x))} className="inp" /></td>
                  <td className={td}>
                    <select value={t.rotaVeta ? 'si' : 'no'} onChange={(e) => set('texturas', cfg.texturas.map((x, j) => j === i ? { ...x, rotaVeta: e.target.value === 'si' } : x))} className="inp">
                      <option value="si">Sí, se puede girar</option><option value="no">No, respetar veta</option>
                    </select>
                  </td>
                  <td className={`${td} text-right`}><button type="button" onClick={() => set('texturas', cfg.texturas.filter((_, j) => j !== i))} className="text-xs text-red-600">Quitar</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Seccion>

        {/* ---------------- 6. Formatos ---------------- */}
        <Seccion titulo="Formatos de lámina" nota={`Se cruzan con el formato de cada tablero del catálogo. Formatos en el catálogo: ${formatosCatalogo.join(', ') || '—'}.`}
          accion={<button type="button" onClick={() => set('formatos', [...cfg.formatos, { codigo: '', largoMm: 0, anchoMm: 0, activo: true }])} className="rounded-lg border border-slate-300 px-2 py-1 text-xs">+ Agregar</button>}>
          <table className="w-full border-collapse">
            <thead><tr>
              <th className={th}>Código (catálogo)</th><th className={th}>Largo (mm)</th><th className={th}>Ancho (mm)</th>
              <th className={th}>Confirmado por planta</th><th className={th}>Tableros que lo usan</th><th className={th}></th>
            </tr></thead>
            <tbody>
              {cfg.formatos.map((f, i) => {
                const usados = tableros.filter((t) => normalizarFormato(t.formato) === normalizarFormato(f.codigo)).length;
                return (
                  <tr key={i}>
                    <td className={td}>
                      <input value={f.codigo} onChange={(e) => {
                        const codigo = normalizarFormato(e.target.value);
                        const dims = dimsDesdeCodigoFormato(codigo);
                        set('formatos', cfg.formatos.map((x, j) => j === i ? { ...x, codigo, ...(x.largoMm || x.anchoMm ? {} : dims ?? {}) } : x));
                      }} className="inp inp-sm" placeholder="183X244" />
                    </td>
                    <td className={td}><input type="number" min={0} value={f.largoMm} onChange={(e) => set('formatos', cfg.formatos.map((x, j) => j === i ? { ...x, largoMm: num(e.target.value) } : x))} className="inp inp-sm" /></td>
                    <td className={td}><input type="number" min={0} value={f.anchoMm} onChange={(e) => set('formatos', cfg.formatos.map((x, j) => j === i ? { ...x, anchoMm: num(e.target.value) } : x))} className="inp inp-sm" /></td>
                    <td className={td}><input type="checkbox" checked={f.activo} onChange={(e) => set('formatos', cfg.formatos.map((x, j) => j === i ? { ...x, activo: e.target.checked } : x))} /></td>
                    <td className={tdNum}>{usados}</td>
                    <td className={`${td} text-right`}><button type="button" onClick={() => set('formatos', cfg.formatos.filter((_, j) => j !== i))} className="text-xs text-red-600">Quitar</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {formatosCatalogo.filter((c) => !cfg.formatos.some((f) => normalizarFormato(f.codigo) === c)).length > 0 && (
            <p className="text-xs text-amber-700">
              Formatos del catálogo sin configurar: {formatosCatalogo.filter((c) => !cfg.formatos.some((f) => normalizarFormato(f.codigo) === c)).join(', ')}.
            </p>
          )}
        </Seccion>
      </div>
      </div>
      </details>
    </div>
  );
}
