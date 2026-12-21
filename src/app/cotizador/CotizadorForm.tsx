'use client';
import { puertasSegunReglas, requiereManoPuerta, type ManoPuerta } from '@/lib/mano-puerta';
import type { Regla } from '@/lib/engine';
import { usaTableroGaveta, tableroGaveta15, herrajesFijosDbFe, esVarianteBmw1 } from '@/lib/gavetas';
import HerrajesGaveta from '@/components/HerrajesGaveta';
import { usaHoodSm, validarHoodSm } from '@/lib/hood-sm';
import { convertirExacto } from '@/lib/module-groups';
import { useMemo, useState, useSyncExternalStore } from 'react';
import { cotizarGrupoAction } from './actions';
import {
  getModuloValues,
  moduloFromValues,
  useSimuladorStore,
  type SimuladorModulo,
  type SimuladorModuloValues,
} from '@/store/simuladorStore';
import type { CotizarGrupoResult, CotizarInput } from '@/lib/cotizar';
import UndoRedoButtons from '@/components/UndoRedoButtons';
import Campo from '@/components/Campo';
import Combobox from '@/components/Combobox';
import MuebleVisualizer from '@/components/MuebleVisualizer';
import { TIPS_COTIZADOR } from '@/lib/tooltips';
import { altoPorDefectoIn, altoRefuerzoSuperiorMwMm, etiquetaTipologiaDb, esTipologiaDbFe, tipologiasDbParaPrefijo, DB_SM_TIPOLOGIAS, DB_SM_FE_TIPOLOGIAS, DB_SMG_TIPOLOGIAS, DB_SMG_FE_TIPOLOGIAS, PCFD_CONFIGURACIONES, SISTEMAS_FRENTE, esTipologiaDbSm, esTipologiaDbSmFe, esTipologiaDbSmFeSf, esTipologiaDbSmSf, esTipologiaDbSmG, esTipologiaDbSmGFe, esTipologiaDbSmGSf, obtenerTipologiasDbSmFeSf, obtenerTipologiasDbSmSf, obtenerTipologiasDbSmGSf, permiteRemovible, permiteTipologiaDb, tkPredeterminadoTorre, usaHuecoHornoParametrico, usaAltoMicroondas, usaMedidasMoHood, esTwMo, usaMoTorre, usaPuertaParametrica, usaPuertaSupTorre, usaTkTorre, orientarPieza, nombrePieza, ordenarPiezasDespiece, type SistemaFrente } from '@/lib/muebles';
import { codigoComercial, codigoGrupo, parseMedida, type SistemaMedida } from '@/lib/module-groups';
import { presetMaterialesTipologia, usaCajaMaterialFrente, usaFondoMaterialFrente } from '@/lib/materiales-proyecto';
import { esPanel, nombrePanel, etiquetaTipoModulo } from '@/lib/nombres-modulos';

// Conversión exacta entre unidades vía milímetros.
const TO_MM: Record<'in' | 'cm' | 'mm', number> = { in: 25.4, cm: 10, mm: 1 };
const convertir = (v: number, de: 'in' | 'cm' | 'mm', a: 'in' | 'cm' | 'mm') =>
  Math.round((v * TO_MM[de]) / TO_MM[a] * 1e6) / 1e6;

type Tipo = { id: string; pref: string; reglasPuertas?: Regla[]; pref_imperial?: string | null; pref_metrico?: string | null; nombre_es: string | null; categoria: string | null; margen_key: string | null };
type Tablero = { codigo: string; proveedor: string | null; sustrato: string | null; espesor_mm: number | null; color_nombre: string | null; precio_m2: number | null };
type Perfil = { id: string; nombre: string; descripcion: string | null; valores: Record<string, string> };
type HerrajeTipo = { rol: string; codigo: string | null };

const fmtCOP = (n: number) => n.toLocaleString('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 });
const fmtUSD = (n: number) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 });

const ROL_LABEL: Record<string, string> = { caja: 'caja', refuerzo: 'refuerzos', frente: 'frente', gaveta: 'Tablero Gaveta (15 mm)', fondo: 'fondo' }
const DB_SM_GROUP_VALUE = '__DB_SM__';
const DB_SM_FE_GROUP_VALUE = '__DB_SM_FE__';
const DB_SM_FE_SF_GROUP_VALUE = '__DB_SM_FE_SF__';
const DB_SM_SF_GROUP_VALUE = '__DB_SM_SF__';
const DB_SMG_GROUP_VALUE = '__DB_SMG__';
const DB_SMG_FE_GROUP_VALUE = '__DB_SMG_FE__';
const DB_SMG_SF_GROUP_VALUE = '__DB_SMG_SF__';

const getCantoMatch = (cantos: string[], target: string) =>
  cantos.find((c) => c.toLowerCase() === target.toLowerCase()) ??
  cantos.find((c) => c.replace(',', '.').toLowerCase() === target.replace(',', '.').toLowerCase()) ??
  target;

const subscribeHydration = () => () => {};
const clientHydrationSnapshot = () => true;
const serverHydrationSnapshot = () => false;

export default function CotizadorForm({ tipos, tableros, trmDefault, presetDefault, rolesByTipo, perfiles, perfilDefaultId, herrajesByTipo, cantos }:
  { tipos: Tipo[]; tableros: Tablero[]; trmDefault: number; presetDefault: Record<string, string>; rolesByTipo: Record<string, string[]>; perfiles: Perfil[]; perfilDefaultId: string; herrajesByTipo: Record<string, HerrajeTipo[]>; cantos: string[] }) {

  const sbfd = tipos.find((t) => t.pref === 'SBFD');
  
  const store = useSimuladorStore();
  const rawSetStore = store.setSimuladorState;
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const isMounted = useSyncExternalStore(subscribeHydration, clientHydrationSnapshot, serverHydrationSnapshot);
  const setStore: typeof rawSetStore = (nextState) => {
    setError(null);
    rawSetStore(nextState);
  };

  const tipoId = store.tipoId || (sbfd?.id ?? tipos[0]?.id ?? '');
  const setTipoId = (v: string) => setStore({ tipoId: v });
  
  const unidad = store.unidad;
  const setUnidad = (v: 'in' | 'cm' | 'mm') => setStore({ unidad: v });
  
  const largo = store.largo;
  const setLargo = (v: string | ((prev: string) => string)) => setStore({ largo: typeof v === 'function' ? v(largo) : v });
  
  const alto = store.alto;
  const setAlto = (v: string | ((prev: string) => string)) => setStore({ alto: typeof v === 'function' ? v(alto) : v });
  
  const prof = store.prof;
  const setProf = (v: string | ((prev: string) => string)) => setStore({ prof: typeof v === 'function' ? v(prof) : v });
  
  const perfilId = store.perfilId || perfilDefaultId;
  const setPerfilId = (v: string) => setStore({ perfilId: v });
  // Validar que los códigos del store persisten contra los tableros disponibles.
  // Si un código fue eliminado del catálogo, usar el preset por defecto.
  const validCodes = new Set(tableros.map((t) => t.codigo));
  const presetSeleccionado = (() => {
    const stored = store.preset;
    if (!Object.keys(stored).length) return presetDefault;
    return Object.fromEntries(
      Object.entries(stored).map(([rol, cod]) => [rol, validCodes.has(cod) ? cod : (presetDefault[rol] ?? '')])
    );
  })();
  const prefMaterial = tipos.find((t) => t.id === tipoId)?.pref;
  const preset = presetMaterialesTipologia({ ...presetSeleccionado, gaveta: presetSeleccionado.gaveta || tableroGaveta15(presetSeleccionado.caja, tableros) }, prefMaterial);
  const setPreset = (v: Record<string, string> | ((prev: Record<string, string>) => Record<string, string>)) => setStore({ preset: typeof v === 'function' ? v(preset) : v });

  const frenteBoardDefault = tableros.find((t) => t.codigo === preset.frente);
  const cajaBoardDefault = tableros.find((t) => t.codigo === preset.caja);
  const cantoFrentes = store.cantoFrentes || (frenteBoardDefault?.espesor_mm === 18
    ? getCantoMatch(cantos, '22x1')
    : frenteBoardDefault?.espesor_mm === 15 ? getCantoMatch(cantos, '19x0,45') : '');
  const cantoCaja = store.cantoCaja || (cajaBoardDefault?.espesor_mm === 18
    ? getCantoMatch(cantos, '22x1')
    : cajaBoardDefault?.espesor_mm === 15 ? getCantoMatch(cantos, '19x0,45') : '');
  const setCantoFrentes = (v: string) => setStore({ cantoFrentes: v });
  const setCantoCaja = (v: string) => setStore({ cantoCaja: v });

  function aplicarPerfil(id: string) {
    setPerfilId(id);
    const p = perfiles.find((x) => x.id === id);
    if (p) setStore({ preset: { ...p.valores } });
  }

  // const recargoId = store.recargoId;
  // const setRecargoId = (v: string) => setStore({ recargoId: v });
  const conHerrajes = store.conHerrajes;
  const setConHerrajes = (v: boolean) => setStore({ conHerrajes: v });
  
  const herrajesExcl = store.herrajesExcl;
  
  const moneda = store.moneda;
  const setMoneda = (v: 'COP' | 'USD') => setStore({ moneda: v });
  
  const trm = store.trm ?? trmDefault;
  const setTrm = (v: number) => setStore({ trm: v });
  
  const npuertas = store.npuertas;
  const manoPuerta = store.manoPuerta ?? '';
  const setNpuertas = (v: string) => setStore({ npuertas: v });
  
  const ncajones = store.ncajones;
  const setNcajones = (v: string) => setStore({ ncajones: v });
  
  const nentrepanos = store.nentrepanos;
  const setNentrepanos = (v: string) => setStore({ nentrepanos: v });

  const zocalo = store.zocalo ?? '';
  const setZocalo = (v: string) => setStore({ zocalo: v });
  const puertaSup = store.puertaSup ?? '';
  const setPuertaSup = (v: string) => setStore({ puertaSup: v });
  
  const nbarras = store.nbarras;
  const setNbarras = (v: string) => setStore({ nbarras: v });
  
  const dbTipo = store.dbTipo;
  const setDbTipo = (v: string) => setStore({ dbTipo: v });

  const pcfdConfig = store.pcfdConfig ?? '';
  const setPcfdConfig = (v: string) => setStore({ pcfdConfig: v });

  const rielCodigo = herrajesFijosDbFe(tipos.find(t => t.id === tipoId)?.pref) ? 'RIELFE500' : store.rielCodigo ?? '';
  const setRielCodigo = (v: string) => setStore({ rielCodigo: v });
  const barraCodigo = store.barraCodigo ?? "";
  const setBarraCodigo = (v: string) => setStore({ barraCodigo: v });
  
  const modoFrentes = store.modoFrentes;
  const setModoFrentes = (v: 'normal' | 'sin_frentes' | 'solo_frentes') => setStore({ modoFrentes: v });
  const sistemaFrente = store.sistemaFrente;
  const setSistemaFrente = (v: SistemaFrente) => setStore({ sistemaFrente: v });
  const removible = store.removible;
  const setRemovible = (v: boolean) => setStore({ removible: v });
  const door = store.door ?? '';
  const setDoor = (v: string) => setStore({ door: v });
  const doorHand = store.doorHand ?? 'R';
  const setDoorHand = (v: 'L' | 'R') => setStore({ doorHand: v });
  const hornoLargo = store.hornoLargo ?? '';
  const setHornoLargo = (v: string) => setStore({ hornoLargo: v });
  const hornoAlto = store.hornoAlto ?? '';
  const setHornoAlto = (v: string) => setStore({ hornoAlto: v });
  const altoMw = store.altoMw ?? '';
  const setAltoMw = (v: string) => setStore({ altoMw: v });
  const mo = store.mo ?? '';
  const setMo = (v: string) => setStore({ mo: v });
  const hood = store.hood ?? '';
  const setHood = (v: string) => setStore({ hood: v });
  const free = store.free ?? '';
  const setFree = (v: string) => setStore({ free: v });

  const result = store.result;

  const tableroLabel = (t: Tablero) => `${t.codigo} · ${[t.proveedor, t.sustrato, t.espesor_mm && t.espesor_mm + 'mm', t.color_nombre].filter(Boolean).join(' ')}`;

  const sortedTableros = useMemo(() => [...tableros].sort((a, b) => a.codigo.localeCompare(b.codigo)), [tableros]);
  const tipoOptions = useMemo(() => {
    const options: { value: string; label: string }[] = [];
    let dbSmAgregado = false;
    let dbSmFeAgregado = false;
    let dbSmFeSfAgregado = false;
    let dbSmSfAgregado = false;
    let dbSmgAgregado = false;
    let dbSmgFeAgregado = false;
    let dbSmgSfAgregado = false;
    for (const tipo of tipos) {
      if (esTipologiaDbSmFeSf(tipo.pref)) {
        if (!dbSmFeSfAgregado) {
          options.push({ value: DB_SM_FE_SF_GROUP_VALUE, label: 'DB-SM-FE-SF — Cajoneras con Gola, riel Full Extension y sin fondo' });
          dbSmFeSfAgregado = true;
        }
        continue;
      }
      if (esTipologiaDbSmGSf(tipo.pref)) {
        if (!dbSmgSfAgregado) {
          options.push({ value: DB_SMG_SF_GROUP_VALUE, label: 'DB-SMG-SF — Cajoneras con Gola metálica sin fondo' });
          dbSmgSfAgregado = true;
        }
        continue;
      }
      if (esTipologiaDbSmGFe(tipo.pref)) {
        if (!dbSmgFeAgregado) {
          options.push({ value: DB_SMG_FE_GROUP_VALUE, label: 'DB-SMG-FE — Cajoneras con Gola metálica y riel Full Extension' });
          dbSmgFeAgregado = true;
        }
        continue;
      }
      if (esTipologiaDbSmG(tipo.pref)) {
        if (!dbSmgAgregado) {
          options.push({ value: DB_SMG_GROUP_VALUE, label: 'DB-SMG — Cajoneras con Gola metálica' });
          dbSmgAgregado = true;
        }
        continue;
      }
      if (esTipologiaDbSmSf(tipo.pref)) {
        if (!dbSmSfAgregado) {
          options.push({ value: DB_SM_SF_GROUP_VALUE, label: 'DB-SM-SF — Cajoneras con Gola sin fondo' });
          dbSmSfAgregado = true;
        }
        continue;
      }
      if (esTipologiaDbSmFe(tipo.pref)) {
        if (!dbSmFeAgregado) {
          options.push({ value: DB_SM_FE_GROUP_VALUE, label: 'DB-SM-FE — Cajoneras con Gola y riel Full Extension' });
          dbSmFeAgregado = true;
        }
        continue;
      }
      if (esTipologiaDbSm(tipo.pref)) {
        if (!dbSmAgregado) {
          options.push({ value: DB_SM_GROUP_VALUE, label: 'DB-SM — Cajoneras con Gola de madera' });
          dbSmAgregado = true;
        }
        continue;
      }
      options.push({ value: tipo.id, label: etiquetaTipoModulo(tipo.pref, tipo.nombre_es) });
    }
    return options;
  }, [tipos]);
  const tableroOptions = useMemo(() => sortedTableros.map((t) => ({
    value: t.codigo,
    label: tableroLabel(t),
    searchText: t.color_nombre ?? '',
  })), [sortedTableros]);

  if (!isMounted) return null;

  const rolesBase = Array.from(new Set([...(rolesByTipo[tipoId] ?? ['caja', 'frente', 'fondo']).filter(rol => !rol.endsWith('_mo') && (!esTipologiaDbFe(prefMaterial) || rol !== 'gaveta')), ...(usaTableroGaveta(prefMaterial) ? ['gaveta'] : [])]));
  const roles = usaCajaMaterialFrente(prefMaterial) ? Array.from(new Set([...rolesBase, 'frente'])) : rolesBase;
  const tipoActual = tipos.find((t) => t.id === tipoId);
  const tipoPref = tipoActual?.pref ?? '';
  const usaTipologiaDb = permiteTipologiaDb(tipoPref);
  const usaTipologiaDbSm = esTipologiaDbSm(tipoPref);
  const usaTipologiaDbSmFe = esTipologiaDbSmFe(tipoPref);
  const usaTipologiaDbSmFeSf = esTipologiaDbSmFeSf(tipoPref);
  const usaTipologiaDbSmSf = esTipologiaDbSmSf(tipoPref);
  const usaTipologiaDbSmg = esTipologiaDbSmG(tipoPref);
  const usaTipologiaDbSmgFe = esTipologiaDbSmGFe(tipoPref);
  const usaTipologiaDbSmgSf = esTipologiaDbSmGSf(tipoPref);
  const tipologiasDbSmSf = obtenerTipologiasDbSmSf(tipos);
  const tipologiasDbSmFeSf = obtenerTipologiasDbSmFeSf(tipos);
  const tipologiasDbSmgSf = obtenerTipologiasDbSmGSf(tipos);
  const tipoSelectorValue = usaTipologiaDbSmgSf
    ? DB_SMG_SF_GROUP_VALUE
    : usaTipologiaDbSmgFe
      ? DB_SMG_FE_GROUP_VALUE
      : usaTipologiaDbSmg
        ? DB_SMG_GROUP_VALUE
    : usaTipologiaDbSmFeSf
    ? DB_SM_FE_SF_GROUP_VALUE
    : usaTipologiaDbSm
    ? DB_SM_GROUP_VALUE
    : usaTipologiaDbSmFe
      ? DB_SM_FE_GROUP_VALUE
      : usaTipologiaDbSmSf ? DB_SM_SF_GROUP_VALUE : tipoId;
  const esPCFD = tipoPref === 'PCFD';
  const usaTk = usaTkTorre(tipoPref);
  const usaPuertaSup = usaPuertaSupTorre(tipoPref);
  const usaTwMo = esTwMo(tipoPref);
  const usaMoPcfd = usaMoTorre(tipoPref);
  const usaDoor = usaPuertaParametrica(tipoPref);
  const puertasActuales = puertasSegunReglas(tipoActual?.reglasPuertas, { largo: parseMedida(largo), alto: parseMedida(alto), prof: parseMedida(prof), unidad }, npuertas === '' ? undefined : Number(npuertas));
  const pideMano = requiereManoPuerta(tipoPref, puertasActuales);
  const usaHuecoHorno = usaHuecoHornoParametrico(tipoPref);
  const usaMw = usaAltoMicroondas(tipoPref);
  const usaMoHood = [tipoActual?.pref, tipoActual?.pref_imperial, tipoActual?.pref_metrico].some(usaMedidasMoHood);
  const usaHood = usaHoodSm(tipoActual?.pref);
  const usaRiel = usaTableroGaveta(tipoPref) || esVarianteBmw1(tipoPref) || (usaTipologiaDb && conHerrajes) || usaTipologiaDbSmFeSf || usaTipologiaDbSmg || usaTipologiaDbSmgFe || usaTipologiaDbSmgSf || esPCFD;
  function handleTipoChange(v: string) {
    const tipoSeleccionado = v === DB_SM_FE_SF_GROUP_VALUE
      ? tipologiasDbSmFeSf[0]
      : v === DB_SMG_SF_GROUP_VALUE
      ? tipologiasDbSmgSf[0]
      : v === DB_SMG_FE_GROUP_VALUE
        ? tipos.find((tipo) => tipo.pref === DB_SMG_FE_TIPOLOGIAS[0].pref)
        : v === DB_SMG_GROUP_VALUE
      ? tipos.find((tipo) => tipo.pref === DB_SMG_TIPOLOGIAS[0].pref)
      : v === DB_SM_GROUP_VALUE
      ? tipos.find((tipo) => tipo.pref === DB_SM_TIPOLOGIAS[0].pref)
      : v === DB_SM_FE_GROUP_VALUE
        ? tipos.find((tipo) => tipo.pref === DB_SM_FE_TIPOLOGIAS[0].pref)
        : v === DB_SM_SF_GROUP_VALUE
          ? tipologiasDbSmSf[0]
        : tipos.find((tipo) => tipo.id === v);
    if (!tipoSeleccionado) return;
    setTipoId(tipoSeleccionado.id);
    // El simulador hereda la configuración del módulo anterior a propósito
    // (ver arquitectura_frontend.md §3), pero un override numérico de un tipo
    // distinto (ej. n_cajones=3 de un DB-1S) no debe sobrevivir a un cambio de
    // Tipo — terminaba cobrando herraje de cajón en un módulo sin gavetas.
    setNpuertas('');
    setNcajones('');
    setNentrepanos('');
    setZocalo('');
    setPuertaSup('');
    setNbarras('');
    setDbTipo('');
    setRielCodigo('');
    setBarraCodigo('');
    setPcfdConfig('');
    setDoor('');
    setAltoMw('');
    setFree('');
    setDoorHand('R');
    if (usaMedidasMoHood(tipoSeleccionado.pref)) {
      setMo(String(convertir(200, 'mm', unidad)));
      setHood('0');
    } else {
      setMo('');
      setHood('');
    }
    const tkPredeterminado = tkPredeterminadoTorre(tipoSeleccionado.pref);
    if (tkPredeterminado != null) setZocalo(String(convertir(tkPredeterminado, 'in', unidad)));
    if (usaPuertaSupTorre(tipoSeleccionado.pref)) setPuertaSup(String(convertir(30, 'in', unidad)));
    if (usaMoTorre(tipoSeleccionado.pref)) setMo(String(convertir(20, 'in', unidad)));
    if (usaHuecoHornoParametrico(tipoSeleccionado.pref)) {
      setHornoLargo(String(convertir(219.2, 'mm', unidad)));
      setHornoAlto(String(convertir(153.2, 'mm', unidad)));
    } else {
      setHornoLargo('');
      setHornoAlto('');
    }
    // Alto por defecto segun la tipologia: 28,75" la linea U y Sink Vanity, 30"
    // el resto de los inferiores. Se carga al elegir el tipo y queda editable,
    // igual que la profundidad de W.
    const altoDefecto = altoPorDefectoIn(tipoSeleccionado.pref, tipoSeleccionado.categoria);
    if (altoDefecto != null) setAlto(String(convertir(altoDefecto, 'in', unidad)));
    if (tipoSeleccionado.pref === 'W') setProf(String(convertir(12, 'in', unidad)));
    if (tipoSeleccionado.pref === 'WSM') setProf(String(convertir(14, 'in', unidad)));
    if (tipoSeleccionado.pref === 'F' || (tipoSeleccionado.pref === 'DB' || esTipologiaDbFe(tipoSeleccionado.pref))) setSistemaFrente('manija');
    if (esTipologiaDbSmFeSf(tipoSeleccionado.pref) || esTipologiaDbSmG(tipoSeleccionado.pref) || esTipologiaDbSmGFe(tipoSeleccionado.pref) || esTipologiaDbSmGSf(tipoSeleccionado.pref)) {
      setSistemaFrente('gola');
      setRielCodigo(herrajesFijosDbFe(tipoSeleccionado.pref) ? 'RIELFE500' : '');
      setBarraCodigo('');
    }
  }
  function aplicarDbSmTipo(pref: string) {
    const tipo = tipos.find((item) => item.pref === pref);
    if (tipo) handleTipoChange(tipo.id);
  }
  function aplicarDbTipo(k: string) {
    setDbTipo(k);
    const t = tipologiasDbParaPrefijo(tipoPref).find((x) => x.key === k);
    if (t) { setNcajones(String(t.nc)); setNbarras(String(t.nb)); }
  }
  function aplicarPcfdConfig(k: string) {
    setPcfdConfig(k);
    const config = PCFD_CONFIGURACIONES.find((x) => x.key === k);
    if (!config) return;
    setNcajones(String(config.nc));
    setNentrepanos(String(config.ne));
    setZocalo(String(convertir(config.zocalo, 'in', unidad)));
  }
  const herrajesTipo = herrajesByTipo[tipoId] ?? [];
  const toggleHerraje = (rol: string) => setStore({ herrajesExcl: herrajesExcl.includes(rol) ? herrajesExcl.filter((x) => x !== rol) : [...herrajesExcl, rol] });

  function changeUnidad(nu: 'in' | 'cm' | 'mm') {
    if (nu === unidad) return;
    setLargo((v) => v === '' ? '' : String(convertir(parseMedida(v), unidad, nu)));
    setAlto((v) => v === '' ? '' : String(convertir(parseMedida(v), unidad, nu)));
    setProf((v) => v === '' ? '' : String(convertir(parseMedida(v), unidad, nu)));
    if (door !== '' && Number.isFinite(parseMedida(door))) setDoor(String(convertir(parseMedida(door), unidad, nu)));
    if (hornoLargo !== '' && Number.isFinite(parseMedida(hornoLargo))) setHornoLargo(String(convertir(parseMedida(hornoLargo), unidad, nu)));
    if (hornoAlto !== '' && Number.isFinite(parseMedida(hornoAlto))) setHornoAlto(String(convertir(parseMedida(hornoAlto), unidad, nu)));
    if (altoMw !== '' && Number.isFinite(parseMedida(altoMw))) setAltoMw(String(convertir(parseMedida(altoMw), unidad, nu)));
    if (mo !== '' && Number.isFinite(parseMedida(mo))) setMo(String(convertir(parseMedida(mo), unidad, nu)));
    if (hood !== '' && Number.isFinite(parseMedida(hood))) setHood(String(usaHood ? convertirExacto(parseMedida(hood), unidad, nu) : convertir(parseMedida(hood), unidad, nu)));
    if (free !== '' && Number.isFinite(parseMedida(free))) setFree(String(convertirExacto(parseMedida(free), unidad, nu)));
    if (zocalo !== '' && Number.isFinite(parseMedida(zocalo))) setZocalo(String(convertir(parseMedida(zocalo), unidad, nu)));
    if (puertaSup !== '' && Number.isFinite(parseMedida(puertaSup))) setPuertaSup(String(convertir(parseMedida(puertaSup), unidad, nu)));
    setUnidad(nu);
  }

  const activeValues = (): SimuladorModuloValues => getModuloValues({
    ...store,
    tipoId,
    perfilId,
    preset,
    cantoFrentes,
    cantoCaja,
  });

  const modulePatch = (values: SimuladorModuloValues) => ({ ...values });

  const dimensionesValidas = (values: Pick<SimuladorModuloValues, 'largo' | 'alto' | 'prof'>) =>
    [values.largo, values.alto, values.prof].every((value) => {
      const parsed = parseMedida(value);
      return typeof value === 'string' && value.trim() !== '' && Number.isFinite(parsed) && parsed > 0;
    });

  function validarDimensionesActivas() {
    if (pideMano && !manoPuerta) { setError('Selecciona L o R para la apertura del mueble de una puerta.'); return false; }
    if ((usaTableroGaveta(prefMaterial ?? '') || esVarianteBmw1(prefMaterial ?? '')) && conHerrajes && !herrajesFijosDbFe(prefMaterial) && (!herrajesExcl.includes("riel") && !rielCodigo || usaTableroGaveta(prefMaterial ?? '') && !herrajesExcl.includes("barra") && Number(nbarras) > 0 && !barraCodigo)) { setError("Selecciona el tipo de riel y de barra que deseas incluir."); return false; }
    if (usaHood) {
      try { validarHoodSm(parseMedida(alto), hood.trim() === '' ? undefined : parseMedida(hood), free.trim() === '' ? undefined : parseMedida(free)); }
      catch (error) { setError((error as Error).message); return false; }
    }
    if (!dimensionesValidas({ largo, alto, prof })) {
      setError('Completa Largo, Alto y Prof con valores mayores que cero.');
      return false;
    }
    if (usaTwMo && (!(parseMedida(mo) > 0) || !(parseMedida(mo) < parseMedida(alto)))) {
      setError('Ingresa un alto libre para el microondas menor que el alto del mueble.');
      return false;
    }
    if (usaMw) {
      const valor = parseMedida(altoMw);
      const tcMm = Number(tableros.find(t => t.codigo === preset.caja)?.espesor_mm ?? 15);
      const trMm = Number(tableros.find(t => t.codigo === (preset.refuerzo || preset.caja))?.espesor_mm ?? 15);
      const topRefMm = altoRefuerzoSuperiorMwMm(tipoPref, trMm);
      const altoLibreInferior = parseMedida(alto) - convertirExacto(topRefMm + trMm + tcMm, 'mm', unidad) - valor;
      if (!(valor > 0) || !(altoLibreInferior > convertirExacto(10, 'mm', unidad))) {
        setError('Alto MW debe ser mayor que cero y dejar espacio suficiente para la gaveta y la base.');
        return false;
      }
    }
    if (usaMoHood) {
      const moValue = parseMedida(mo);
      const hoodValue = parseMedida(hood);
      if (!(moValue > 0) || !(hoodValue >= 0) || moValue + hoodValue >= parseMedida(alto)) {
        setError('MO debe ser mayor que cero, HOOD no puede ser negativo y su suma debe ser menor que el alto del mueble.');
        return false;
      }
    }
    const altoUtil = parseMedida(alto) - parseMedida(zocalo);
    if (usaTk && (zocalo.trim() === '' || !(parseMedida(zocalo) >= 0) || !(altoUtil > 0))) {
      setError('TK es obligatorio, debe ser mayor o igual a cero y menor que el alto.');
      return false;
    }
    if (usaPuertaSup && (puertaSup.trim() === '' || !(parseMedida(puertaSup) > 0) || !(parseMedida(puertaSup) < altoUtil))) {
      setError('PUERTA SUP es obligatoria y debe estar entre 0 y la altura útil del mueble.');
      return false;
    }
    if (usaMoPcfd && (mo.trim() === '' || !(parseMedida(mo) > 0) || !(parseMedida(mo) < altoUtil))) {
      setError('MO es obligatorio y debe ser menor que la altura útil del mueble.');
      return false;
    }
    return true;
  }

  function inputFromModule(modulo: SimuladorModulo): CotizarInput {
    const overrides: Record<string, number> = {};
    if (modulo.npuertas !== '') overrides.n_puertas = Number(modulo.npuertas);
    if (modulo.ncajones !== '') overrides.n_cajones = Number(modulo.ncajones);
    if (modulo.nentrepanos !== '') overrides.n_entrepanos = Number(modulo.nentrepanos);
    if (modulo.zocalo !== '') overrides.zocalo = convertir(parseMedida(modulo.zocalo), unidad, 'in');
    if (modulo.puertaSup !== '') overrides.PUERTA_SUP = convertir(parseMedida(modulo.puertaSup), unidad, 'in');
    if (modulo.nbarras !== '') overrides.n_barras = Number(modulo.nbarras);
    const pref = tipos.find((tipo) => tipo.id === modulo.tipoId)?.pref ?? '';
    if (usaHuecoHornoParametrico(pref)) {
      overrides.horno_largo = convertir(parseMedida(modulo.hornoLargo), unidad, 'in');
      overrides.horno_alto = convertir(parseMedida(modulo.hornoAlto), unidad, 'in');
    }
    if (usaAltoMicroondas(pref)) overrides.MW = convertirExacto(parseMedida(modulo.altoMw), unidad, 'in');
    if (usaMoTorre(pref)) overrides.MO = convertir(parseMedida(modulo.mo), unidad, 'in');
    if (esTwMo(pref)) overrides.MO = convertirExacto(parseMedida(modulo.mo), unidad, 'in');
    if (usaMedidasMoHood(pref)) {
      overrides.MO = convertir(parseMedida(modulo.mo), unidad, 'in');
      overrides.HOOD = convertir(parseMedida(modulo.hood), unidad, 'in');
    }
    if (usaHoodSm(pref)) {
      overrides.HOOD = convertirExacto(parseMedida(modulo.hood), unidad, 'in');
      overrides.FREE = convertirExacto(parseMedida(modulo.free), unidad, 'in');
    }
    if (permiteTipologiaDb(pref) && modulo.dbTipo) {
      const dbT = tipologiasDbParaPrefijo(pref).find((x) => x.key === modulo.dbTipo);
      overrides.n_cajones_pequenos = dbT?.npeq ?? 0;
      overrides.n_cajones_ocultos = dbT?.noculto ?? 0;
    }
    // Variantes transversales: viajan como override numérico 0/1 para que las
    // fórmulas de pieza y las reglas puedan reaccionar (ver migración 0028).
    // Las variantes DB-SM tienen Gola integrada: un selector heredado en
    // "manija" no puede desactivar sus dos golas ni alterar sus frentes.
    const esDbSm = esTipologiaDbSm(pref) || esTipologiaDbSmFe(pref) || esTipologiaDbSmFeSf(pref) || esTipologiaDbSmSf(pref)
      || esTipologiaDbSmG(pref) || esTipologiaDbSmGFe(pref) || esTipologiaDbSmGSf(pref);
    overrides.gola = esDbSm ? 1 : (pref === 'DB' || esTipologiaDbFe(pref)) ? 0 : modulo.sistemaFrente === 'gola' ? 1 : 0;
    if (permiteRemovible(pref)) overrides.removible = modulo.removible ? 1 : 0;
    return {
      tipoId: modulo.tipoId,
      largo: parseMedida(modulo.largo),
      alto: parseMedida(modulo.alto),
      prof: parseMedida(modulo.prof),
      unidad,
      preset: modulo.preset,
      dbTipo: permiteTipologiaDb(pref) ? modulo.dbTipo : undefined,
      conHerrajes: modulo.conHerrajes,
      trm,
      modoFrentes: modulo.modoFrentes,
      overrides: Object.keys(overrides).length ? overrides : undefined,
      herrajesExcluidos: modulo.conHerrajes && modulo.herrajesExcl.length ? modulo.herrajesExcl : undefined,
      cantoFrentes: modulo.cantoFrentes || undefined,
      cantoCaja: modulo.cantoCaja || undefined,
      barraCodigo: (usaTableroGaveta(pref) || esVarianteBmw1(pref)) && !herrajesFijosDbFe(pref) ? (modulo.barraCodigo ?? '') : undefined,
      rielCodigo: (usaTableroGaveta(pref) || esVarianteBmw1(pref) || permiteTipologiaDb(pref) || esTipologiaDbSmFeSf(pref) || esTipologiaDbSmG(pref) || esTipologiaDbSmGFe(pref) || esTipologiaDbSmGSf(pref) || pref === 'PCFD') && modulo.rielCodigo ? (esTipologiaDbFe(pref) ? 'RIELFE500' : modulo.rielCodigo) : undefined,
      door: usaPuertaParametrica(pref) && modulo.door !== '' ? parseMedida(modulo.door) : undefined,
      doorHand: usaPuertaParametrica(pref) ? modulo.doorHand : undefined,
      manoPuerta: modulo.manoPuerta || undefined,
    };
  }

  async function validateAndCommit(
    nextModules: SimuladorModulo[],
    extra: Partial<ReturnType<typeof useSimuladorStore.getState>> = {},
  ) {
    setLoading(true);
    setError(null);
    const res = await cotizarGrupoAction(nextModules.map(inputFromModule));
    setLoading(false);
    if (!res.ok) {
      setError(res.error);
      return false;
    }
    setStore({ ...extra, modulos: nextModules, result: res.result });
    return true;
  }

  function currentCandidate() {
    const id = store.editingId ?? globalThis.crypto.randomUUID();
    const current = moduloFromValues(activeValues(), id);
    const nextModules = store.editingId
      ? store.modulos.map((modulo) => modulo.id === id ? current : modulo)
      : [...store.modulos, current];
    return { id, current, nextModules };
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!validarDimensionesActivas()) return;
    if (store.modulos.length === 0) {
      // Modo individual: cotizar únicamente el módulo actual sin agregarlo a una lista de combinación
      setLoading(true);
      setError(null);
      const singleInput = inputFromModule(moduloFromValues(activeValues(), 'single'));
      const res = await cotizarGrupoAction([singleInput]);
      setLoading(false);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setStore({ result: res.result });
      return;
    }

    const { id, nextModules } = currentCandidate();
    await validateAndCommit(nextModules, {
      editingId: id,
      pendingDraft: store.pendingDraft ?? activeValues(),
    });
  }

  async function onAddModule() {
    if (!validarDimensionesActivas()) return;
    if (store.modulos.length === 0) {
      // Iniciar modo combinado: el módulo actual pasa a ser Módulo 1 y preparamos Módulo 2
      const mod1Id = globalThis.crypto.randomUUID();
      const mod1 = moduloFromValues(activeValues(), mod1Id);
      const mod2Draft = getModuloValues(mod1);

      setLoading(true);
      setError(null);
      const res = await cotizarGrupoAction([inputFromModule(mod1)]);
      setLoading(false);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setStore({
        ...modulePatch(mod2Draft),
        modulos: [mod1],
        editingId: null,
        pendingDraft: null,
        result: res.result,
      });
      return;
    }

    const { current, nextModules } = currentCandidate();
    const nextDraft = getModuloValues(current);
    await validateAndCommit(nextModules, {
      ...modulePatch(nextDraft),
      editingId: null,
      pendingDraft: null,
    });
  }

  async function onClearCombined() {
    setLoading(true);
    setError(null);
    const singleInput = inputFromModule(moduloFromValues(activeValues(), 'single'));
    const res = await cotizarGrupoAction([singleInput]);
    setLoading(false);
    setStore({
      modulos: [],
      editingId: null,
      pendingDraft: null,
      result: res.ok ? res.result : null,
    });
    if (!res.ok) {
      setError(res.error);
    }
  }

  function onEditModule(modulo: SimuladorModulo) {
    if (store.editingId && store.editingId !== modulo.id) return;
    setStore({
      ...modulePatch(getModuloValues(modulo)),
      editingId: modulo.id,
      pendingDraft: store.editingId ? store.pendingDraft : activeValues(),
    });
  }

  function onCancelEdit() {
    const restore = store.pendingDraft ?? activeValues();
    setStore({ ...modulePatch(restore), editingId: null, pendingDraft: null });
  }

  async function onDeleteModule(id: string) {
    const nextModules = store.modulos.filter((modulo) => modulo.id !== id);
    const deletingActive = store.editingId === id;
    const restore = deletingActive ? (store.pendingDraft ?? activeValues()) : null;

    // Si queda 1 o 0 módulos, revertir automáticamente al modo individual
    if (nextModules.length <= 1) {
      const remaining = nextModules[0];
      const draft = remaining ? getModuloValues(remaining) : (restore ?? activeValues());

      setLoading(true);
      setError(null);
      const singleInput = inputFromModule(moduloFromValues(draft, 'single'));
      const res = await cotizarGrupoAction([singleInput]);
      setLoading(false);

      setStore({
        ...modulePatch(draft),
        modulos: [],
        editingId: null,
        pendingDraft: null,
        result: res.ok ? res.result : null,
      });
      if (!res.ok) setError(res.error);
      return;
    }

    await validateAndCommit(nextModules, deletingActive ? {
      ...modulePatch(restore!),
      editingId: null,
      pendingDraft: null,
    } : {});
  }

  async function reorderModules(nextModules: SimuladorModulo[]) {
    if (nextModules.every((modulo, index) => modulo.id === store.modulos[index]?.id)) return;
    await validateAndCommit(nextModules);
  }

  function moveModule(id: string, delta: number) {
    const from = store.modulos.findIndex((modulo) => modulo.id === id);
    const to = from + delta;
    if (from < 0 || to < 0 || to >= store.modulos.length) return;
    const next = [...store.modulos];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    void reorderModules(next);
  }

  function dropModule(targetId: string) {
    if (!draggedId || draggedId === targetId) {
      setDraggedId(null);
      return;
    }
    const next = [...store.modulos];
    const from = next.findIndex((modulo) => modulo.id === draggedId);
    const to = next.findIndex((modulo) => modulo.id === targetId);
    if (from >= 0 && to >= 0) {
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      void reorderModules(next);
    }
    setDraggedId(null);
  }

  // El Simulador no tiene sistema de medida de proyecto como las cotizaciones:
  // el código sigue la unidad con la que se está simulando.
  const sistemaCodigo: SistemaMedida = unidad === 'in' ? 'imperial' : 'metrico';

  const codigoDeValores = (valores: Pick<SimuladorModuloValues, 'tipoId' | 'largo' | 'alto' | 'prof' | 'zocalo' | 'sistemaFrente' | 'dbTipo' | 'ncajones' | 'door' | 'doorHand' | 'manoPuerta' | 'npuertas'> & { preset?: Record<string, string> }) => {
    const pref = tipos.find((item) => item.id === valores.tipoId)?.pref ?? '';
    if (!pref) return '';
    const materiales = presetMaterialesTipologia(valores.preset ?? preset, pref);
    return codigoComercial({
      manoPuerta: valores.manoPuerta || undefined,
      nPuertas: puertasSegunReglas(tipos.find(t => t.id === valores.tipoId)?.reglasPuertas, { largo: parseMedida(valores.largo), alto: parseMedida(valores.alto), prof: parseMedida(valores.prof), unidad }, valores.npuertas === '' ? undefined : Number(valores.npuertas)),
      pref,
      largo: parseMedida(valores.largo),
      alto: parseMedida(valores.alto),
      prof: parseMedida(valores.prof),
      zocaloIn: valores.zocalo === '' ? null : convertir(parseMedida(valores.zocalo), unidad, 'in'),
      unidad,
      sistema: sistemaCodigo,
      sistemaFrente: valores.sistemaFrente,
      dbTipo: permiteTipologiaDb(pref) ? valores.dbTipo : null,
      pcfdCajones: pref === 'PCFD' ? Number(valores.ncajones) : null,
      door: usaPuertaParametrica(pref) && valores.door !== '' ? parseMedida(valores.door) : null,
      doorHand: usaPuertaParametrica(pref) ? valores.doorHand : null,
      espesorCajaMm: tableros.find((tablero) => tablero.codigo === materiales.caja)?.espesor_mm,
      espesorFrenteMm: tableros.find((tablero) => tablero.codigo === materiales.frente)?.espesor_mm,
    });
  };

  const moduleTitle = (modulo: SimuladorModulo) => codigoDeValores(modulo) || 'M';

  const codigoResultado = store.modulos.length > 0
    ? codigoGrupo(store.modulos.map(codigoDeValores).filter(Boolean))
    : codigoDeValores({ tipoId, largo, alto, prof, zocalo, sistemaFrente, dbTipo, ncajones, door, doorHand, manoPuerta, npuertas });

  const editingPosition = store.editingId
    ? store.modulos.findIndex((modulo) => modulo.id === store.editingId) + 1
    : 0;

  return (
    <div className="space-y-4">
      {store.modulos.length > 0 && (
        <section className="rounded-2xl border border-slate-200 bg-white p-4" aria-label="Módulos del mueble combinado">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="font-semibold text-slate-900">Mueble combinado</h2>
                <span className="rounded-full bg-blue-100 px-2.5 py-0.5 text-xs font-semibold text-blue-700">
                  {store.modulos.length} módulo{store.modulos.length === 1 ? '' : 's'}
                </span>
              </div>
              <p className="text-xs text-slate-500">Orden físico de izquierda a derecha</p>
            </div>
            <button
              type="button"
              onClick={() => void onClearCombined()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-100 hover:border-red-300 transition disabled:opacity-50"
              title="Eliminar la combinación y volver a simular un módulo individual"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" className="h-3.5 w-3.5"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" /></svg>
              Eliminar combinación
            </button>
          </div>
          <div className="flex gap-2 overflow-x-auto pb-1">
            {store.modulos.map((modulo, index) => {
              const isEditing = store.editingId === modulo.id;
              return (
                <article
                  key={modulo.id}
                  draggable={!loading && !store.editingId}
                  onDragStart={() => setDraggedId(modulo.id)}
                  onDragEnd={() => setDraggedId(null)}
                  onDragOver={(event) => event.preventDefault()}
                  onDrop={() => dropModule(modulo.id)}
                  className={`min-w-52 rounded-xl border p-3 transition ${isEditing ? 'border-blue-400 bg-blue-50 ring-2 ring-blue-100' : 'border-slate-200 bg-slate-50'} ${draggedId === modulo.id ? 'opacity-50' : ''}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Módulo {index + 1}</div>
                      <div className="font-semibold text-slate-900">{moduleTitle(modulo)}</div>
                      {esPanel(tipos.find(t => t.id === modulo.tipoId)?.pref) && <div className="text-xs text-slate-600">{nombrePanel(modulo.anotaciones)}</div>}
                      <div className="text-xs text-slate-500">{modulo.largo} × {modulo.alto} × {modulo.prof} {unidad}</div>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={loading || (!!store.editingId && !isEditing)}
                        onClick={() => onEditModule(modulo)}
                        className="rounded-md p-1 text-slate-500 hover:bg-white hover:text-blue-700 disabled:opacity-30"
                        title={`Editar módulo ${index + 1}`}
                        aria-label={`Editar módulo ${index + 1}`}
                      >
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" className="h-4 w-4"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L10.582 16.07a4.5 4.5 0 01-1.897 1.13l-2.685.8.8-2.685a4.5 4.5 0 011.13-1.897l8.932-8.931z" /><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19.5 7.125L16.862 4.487M18 14.25V19.5A1.5 1.5 0 0116.5 21h-12A1.5 1.5 0 013 19.5v-12A1.5 1.5 0 014.5 6H9.75" /></svg>
                      </button>
                      <button
                        type="button"
                        disabled={loading}
                        onClick={() => void onDeleteModule(modulo.id)}
                        className="rounded-md p-1 text-slate-400 hover:bg-white hover:text-red-600 disabled:opacity-30"
                        title={`Eliminar módulo ${index + 1}`}
                        aria-label={`Eliminar módulo ${index + 1}`}
                      >
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" className="h-4 w-4"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 7h12m-10 0l.7 12.1A2 2 0 0010.7 21h2.6a2 2 0 002-1.9L16 7m-6 0V4.5A1.5 1.5 0 0111.5 3h1A1.5 1.5 0 0114 4.5V7" /></svg>
                      </button>
                    </div>
                  </div>
                  <div className="mt-2 flex items-center justify-between border-t border-slate-200 pt-2">
                    <span className="cursor-grab text-xs text-slate-400" title="Arrastra para reordenar">⠿ Arrastrar</span>
                    <div className="flex gap-1">
                      <button type="button" disabled={loading || index === 0 || !!store.editingId} onClick={() => moveModule(modulo.id, -1)} className="rounded border border-slate-200 px-1.5 text-xs text-slate-500 disabled:opacity-30" aria-label="Mover a la izquierda">←</button>
                      <button type="button" disabled={loading || index === store.modulos.length - 1 || !!store.editingId} onClick={() => moveModule(modulo.id, 1)} className="rounded border border-slate-200 px-1.5 text-xs text-slate-500 disabled:opacity-30" aria-label="Mover a la derecha">→</button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      <div className="simulador-main-grid">
      {/* ---- Formulario ---- */}
      <form onSubmit={onSubmit} className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4 h-fit">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold text-slate-900">
            {editingPosition > 0
              ? `Editar módulo ${editingPosition}`
              : store.modulos.length > 0
              ? `Configurar módulo ${store.modulos.length + 1}`
              : 'Configurar módulo'}
          </h2>
          <div className="flex items-center gap-1.5 sm:gap-2">
            <UndoRedoButtons compact />
          </div>
        </div>

        <div data-tour="tipo">
          <Field label="Tipo de mueble">
            <Combobox value={tipoSelectorValue} options={tipoOptions} onChange={handleTipoChange} placeholder="Buscar tipo…" />
          </Field>
        </div>

        <div data-tour="dims" className="grid grid-cols-4 gap-2 items-end">
          <Field label="Largo"><input type="number" required min="0" step="any" value={largo} onFocus={(e) => e.currentTarget.select()} onClick={(e) => e.currentTarget.select()} onChange={(e) => setLargo(e.target.value)} className="inp" /></Field>
          <Field label="Alto"><input type="number" required min="0" step="any" value={alto} onFocus={(e) => e.currentTarget.select()} onClick={(e) => e.currentTarget.select()} onChange={(e) => setAlto(e.target.value)} className="inp" /></Field>
          <Field label="Prof"><input type="number" required min="0" step="any" value={prof} onFocus={(e) => e.currentTarget.select()} onClick={(e) => e.currentTarget.select()} onChange={(e) => setProf(e.target.value)} className="inp" /></Field>
          <Field label="Unidad">
            <select value={unidad} disabled={store.modulos.length > 0} onChange={(e) => changeUnidad(e.target.value as 'in' | 'cm' | 'mm')} className="inp disabled:bg-slate-100" title={store.modulos.length > 0 ? 'La unidad se hereda del primer módulo' : undefined}>
              <option value="in">in</option><option value="cm">cm</option><option value="mm">mm</option>
            </select>
          </Field>
        </div>

        {usaTk && (
          <div className={`grid gap-2 items-end ${usaPuertaSup || usaMoPcfd ? 'grid-cols-2' : 'grid-cols-1'}`}>
            <Field label="TK"><input type="text" required value={zocalo} onChange={(e) => setZocalo(e.target.value)} placeholder="0" className="inp" /></Field>
            {usaPuertaSup && <Field label="PUERTA SUP"><input type="text" required value={puertaSup} onChange={(e) => setPuertaSup(e.target.value)} className="inp" /></Field>}
            {usaMoPcfd && <Field label="MO"><input type="text" required value={mo} onChange={(e) => setMo(e.target.value)} className="inp" /></Field>}
          </div>
        )}

        {usaHood && <div className="grid grid-cols-2 gap-2">
          <Field label="HOOD">
            <input type="text" required value={hood} onChange={(e) => setHood(e.target.value)} title="Medida total por debajo de la carcasa" className="inp" />
            <p className="mt-1 text-xs text-slate-500">Medida total por debajo de la carcasa</p>
          </Field>
          <Field label="FREE">
            <input type="text" required value={free} onChange={(e) => setFree(e.target.value)} title="Parte visible del extractor" className="inp" />
            <p className="mt-1 text-xs text-slate-500">Parte visible del extractor</p>
          </Field>
        </div>}
        {usaTwMo && (
          <Field label={`Alto libre del microondas (${unidad})`}>
            <input type="text" required value={mo} onChange={(e) => setMo(e.target.value)} className="inp" />
          </Field>
        )}
        {usaMw && (
          <Field label={`Alto MW (${unidad})`}>
            <input type="text" required value={altoMw} onChange={(e) => setAltoMw(e.target.value)} className="inp" />
            <p className="mt-1 text-xs text-slate-500">Claro libre desde debajo del refuerzo delantero hasta encima del entrepaño fijo.</p>
          </Field>
        )}
        {usaMoHood && (
          <div className="grid grid-cols-2 gap-2 items-end">
            <Field label="MO">
              <input type="text" required value={mo} onChange={(e) => setMo(e.target.value)} placeholder={String(convertir(200, 'mm', unidad))} title="Distancia entre la base y el entrepaño fijo" className="inp" />
            </Field>
            <Field label="HOOD">
              <input type="text" required value={hood} onChange={(e) => setHood(e.target.value)} placeholder="0" title="Distancia entre el final inferior del lateral y la base" className="inp" />
            </Field>
          </div>
        )}

        {usaHuecoHorno && (
          <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 space-y-2">
            <div className="grid grid-cols-2 gap-2 items-end">
              <Field label="Largo libre del horno">
                <input type="text" required value={hornoLargo} onChange={(e) => setHornoLargo(e.target.value)} placeholder="219.2" className="inp" />
              </Field>
              <Field label="Alto libre del horno">
                <input type="text" required value={hornoAlto} onChange={(e) => setHornoAlto(e.target.value)} placeholder="153.2" className="inp" />
              </Field>
            </div>
            <p className="text-xs text-amber-900">Ingresa las medidas libres que necesita el horno para quedar empotrado. Los frentes laterales usan el alto libre del horno como largo y (largo total - largo del horno) / 2 como ancho.</p>
          </div>
        )}

        {usaDoor && (
          <div className="grid grid-cols-2 gap-2 items-end">
            <Field label={tipoPref === 'BBLFD' ? 'Door' : 'Puerta'}><input type="text" required value={door} onChange={(e) => setDoor(e.target.value)} placeholder="22 7/8" className="inp" /></Field>
            <Field label="Apertura">
              <select value={doorHand} onChange={(e) => setDoorHand(e.target.value as 'L' | 'R')} className="inp">
                <option value="L">L · Bisagras izquierda</option>
                <option value="R">R · Bisagras derecha</option>
              </select>
            </Field>
          </div>
        )}

        <div data-tour="tableros" className="space-y-2">
          <p className="text-xs font-medium text-slate-500 uppercase">Tableros</p>
          {perfiles.length > 0 && (
            <Field label="Perfil de material">
              <Combobox value={perfilId} options={perfiles.map((p) => ({ value: p.id, label: p.nombre }))} onChange={aplicarPerfil} placeholder="Elegir perfil…" />
            </Field>
          )}
          {(() => {
            const rendered: React.ReactNode[] = [];
            let cajaRendered = false;
            for (const rol of roles) {
              if (rol === 'caja' || rol === 'refuerzo') {
                if (cajaRendered) continue;
                cajaRendered = true;
                rendered.push(
                  <Field key="caja-refuerzo" label="caja / refuerzos">
                    <Combobox value={preset.caja ?? ''} options={tableroOptions}
                      disabled={usaCajaMaterialFrente(prefMaterial)}
                      onChange={(v) => {
                        setPreset((p) => ({ ...p, caja: v, refuerzo: v }));
                        const b = tableros.find((t) => t.codigo === v);
                        if (b?.espesor_mm === 18) setCantoCaja(getCantoMatch(cantos, '22x1'));
                        else if (b?.espesor_mm === 15) setCantoCaja(getCantoMatch(cantos, '19x0,45'));
                      }}
                      placeholder="Buscar tablero…" allowEmpty emptyLabel="— seleccionar —" />
                  </Field>
                );
              } else {
                rendered.push(
                  <Field key={rol} label={ROL_LABEL[rol] ?? rol}>
                    <Combobox value={preset[rol] ?? ''} options={tableroOptions}
                      disabled={rol === 'fondo' && usaFondoMaterialFrente(prefMaterial)}
                      onChange={(v) => {
                        setPreset((p) => ({ ...p, [rol]: v }));
                        if (rol === 'frente') {
                          const b = tableros.find((t) => t.codigo === v);
                          if (b?.espesor_mm === 18) setCantoFrentes(getCantoMatch(cantos, '22x1'));
                          else if (b?.espesor_mm === 15) setCantoFrentes(getCantoMatch(cantos, '19x0,45'));
                        }
                      }}
                      placeholder="Buscar tablero…" allowEmpty emptyLabel="— seleccionar —" />
                  </Field>
                );
              }
            }
            return rendered;
          })()}
        </div>

        <div data-tour="opciones" className="grid grid-cols-2 gap-2 items-end">
          <Field label="Nº puertas (override)"><input type="number" placeholder="auto" disabled={usaHood || usaTwMo} value={usaTwMo ? '1' : usaHood ? (tipoActual?.pref === 'TW-SM-HOOD' ? '1' : '2') : npuertas} onChange={(e) => setNpuertas(e.target.value)} className="inp" /></Field>
          {pideMano && <Field label="Apertura de la puerta (obligatoria)"><select required value={manoPuerta} onChange={e => setStore({ manoPuerta: e.target.value as ManoPuerta | '' })} className="inp"><option value="">Elige L o R</option><option value="L">L</option><option value="R">R</option></select></Field>}
          <Field label="Nº cajones (override)"><input type="number" min={0} step={1} placeholder="auto" value={ncajones} onChange={(e) => { setNcajones(e.target.value); if (esPCFD) setPcfdConfig(''); }} className="inp" /></Field>
          <Field label="Nº entrepaños (override)"><input type="number" min={0} step={1} placeholder="auto" value={nentrepanos} onChange={(e) => { setNentrepanos(e.target.value); if (esPCFD) setPcfdConfig(''); }} className="inp" /></Field>
          {esPCFD && (
            <Field label="Configuración PCFD">
              <select value={pcfdConfig} onChange={(e) => aplicarPcfdConfig(e.target.value)} className="inp">
                <option value="">— manual —</option>
                {PCFD_CONFIGURACIONES.map((config) => <option key={config.key} value={config.key}>{config.key} · {config.desc}</option>)}
              </select>
            </Field>
          )}
          {/* El rótulo sigue al tipo elegido: un UDV ofrece `UDV-1S`, no `DB-1S`.
              El `value` conserva la clave original, que es la que se persiste y
              de la que sale el sufijo del código comercial. */}
          {usaTipologiaDb && (
            <Field label={`Tipología ${tipoPref || 'DB'}`}>
              <select value={dbTipo} onChange={(e) => aplicarDbTipo(e.target.value)} className="inp">
                <option value="">— manual —</option>
                {tipologiasDbParaPrefijo(tipoPref).map((t) => (
                  <option key={t.key} value={t.key} title={t.desc}>{etiquetaTipologiaDb(t.key, tipoPref)} · {t.desc}</option>
                ))}
              </select>
            </Field>
          )}
          {usaTipologiaDbSm && (
            <Field label="Tipología DB-SM">
              <select value={tipoPref} onChange={(e) => aplicarDbSmTipo(e.target.value)} className="inp">
                {DB_SM_TIPOLOGIAS.map((tipologia) => (
                  <option key={tipologia.pref} value={tipologia.pref}>
                    {tipologia.pref} · {tipologia.desc}
                  </option>
                ))}
              </select>
            </Field>
          )}
          {usaTipologiaDbSmFe && (
            <Field label="Tipología DB-SM-FE">
              <select value={tipoPref} onChange={(e) => aplicarDbSmTipo(e.target.value)} className="inp">
                {DB_SM_FE_TIPOLOGIAS.map((tipologia) => (
                  <option key={tipologia.pref} value={tipologia.pref}>
                    {tipologia.pref} · {tipologia.desc}
                  </option>
                ))}
              </select>
            </Field>
          )}
          {usaTipologiaDbSmFeSf && (
            <Field label="Tipología DB-SM-FE-SF">
              <select value={tipoPref} onChange={(e) => aplicarDbSmTipo(e.target.value)} className="inp">
                {tipologiasDbSmFeSf.map((tipologia) => (
                  <option key={tipologia.pref} value={tipologia.pref}>
                    {tipologia.pref} · {tipologia.nombre_es ?? 'Cajonera con Gola, Full Extension y sin fondo'}
                  </option>
                ))}
              </select>
            </Field>
          )}
          {usaTipologiaDbSmSf && (
            <Field label="Tipología DB-SM-SF">
              <select value={tipoPref} onChange={(e) => aplicarDbSmTipo(e.target.value)} className="inp">
                {tipologiasDbSmSf.map((tipologia) => (
                  <option key={tipologia.pref} value={tipologia.pref}>
                    {tipologia.pref} · {tipologia.nombre_es ?? 'Cajonera con Gola sin fondo'}
                  </option>
                ))}
              </select>
            </Field>
          )}
          {usaTipologiaDbSmg && (
            <Field label="Tipología DB-SMG">
              <select value={tipoPref} onChange={(e) => aplicarDbSmTipo(e.target.value)} className="inp">
                {DB_SMG_TIPOLOGIAS.map((tipologia) => (
                  <option key={tipologia.pref} value={tipologia.pref}>
                    {tipologia.pref} · {tipologia.desc}
                  </option>
                ))}
              </select>
            </Field>
          )}
          {usaTipologiaDbSmgFe && (
            <Field label="Tipología DB-SMG-FE">
              <select value={tipoPref} onChange={(e) => aplicarDbSmTipo(e.target.value)} className="inp">
                {DB_SMG_FE_TIPOLOGIAS.map((tipologia) => (
                  <option key={tipologia.pref} value={tipologia.pref}>
                    {tipologia.pref} · {tipologia.desc}
                  </option>
                ))}
              </select>
            </Field>
          )}
          {usaTipologiaDbSmgSf && (
            <Field label="Tipología DB-SMG-SF">
              <select value={tipoPref} onChange={(e) => aplicarDbSmTipo(e.target.value)} className="inp">
                {tipologiasDbSmgSf.map((tipologia) => (
                  <option key={tipologia.pref} value={tipologia.pref}>
                    {tipologia.pref} · {tipologia.nombre_es ?? 'Cajonera con Gola metálica sin fondo'}
                  </option>
                ))}
              </select>
            </Field>
          )}
          {usaTipologiaDb && !esTipologiaDbFe(tipoPref) && <Field label="Nº barras (pares)"><input type="number" placeholder="0" value={nbarras} onChange={(e) => setNbarras(e.target.value)} className="inp" /></Field>}
          {usaRiel && <HerrajesGaveta riel={rielCodigo} barra={barraCodigo} onRiel={setRielCodigo} onBarra={setBarraCodigo} fe={herrajesFijosDbFe(tipoPref)} />}
          <Field label="Frentes">
            <select value={modoFrentes} onChange={(e) => setModoFrentes(e.target.value as 'normal' | 'sin_frentes' | 'solo_frentes')} className="inp">
              <option value="normal">Completo</option><option value="sin_frentes">Sin frentes (open)</option><option value="solo_frentes">Solo kit de frentes</option>
            </select>
          </Field>
          {tipoPref !== 'DB' && !esTipologiaDbFe(tipoPref) && (
            <Field label="Sistema de frente">
              <select value={sistemaFrente} onChange={(e) => setSistemaFrente(e.target.value as SistemaFrente)} className="inp">
                {SISTEMAS_FRENTE.map((s) => <option key={s.key} value={s.key} title={s.desc}>{s.label}</option>)}
              </select>
            </Field>
          )}
          {permiteRemovible(tipoPref) && (
            <Field label="Removible">
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={removible} onChange={(e) => setRemovible(e.target.checked)} />
                <span>Panel removible</span>
              </label>
            </Field>
          )}
          <Field label="TRM"><input type="number" step="any" value={trm} onChange={(e) => setTrm(+e.target.value)} className="inp" /></Field>
          <Field label="Canto frentes">
            <select value={cantoFrentes} onChange={(e) => setCantoFrentes(e.target.value)} className="inp">
              <option value="">Por defecto</option>
              {cantos.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </Field>
          <Field label="Canto caja">
            <select value={usaCajaMaterialFrente(prefMaterial) ? cantoFrentes : cantoCaja} disabled={usaCajaMaterialFrente(prefMaterial)} title={usaCajaMaterialFrente(prefMaterial) ? 'Todas las piezas usan el canto de frente' : undefined} onChange={(e) => setCantoCaja(e.target.value)} className="inp">
              <option value="">Por defecto</option>
              {cantos.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </Field>
        </div>

        {esPanel(prefMaterial) && <Field label="Notas del panel"><input value={store.anotaciones ?? ''} onChange={e => setStore({ anotaciones: e.target.value })} placeholder="Ej. lateral" className="inp" /></Field>}
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input
            type="checkbox"
            checked={conHerrajes}
            onChange={(e) => setConHerrajes(e.target.checked)}
          /> Incluir herrajes
        </label>
        {conHerrajes && herrajesTipo.length > 0 && (
          <div className="rounded-lg border border-slate-200 p-2.5">
            <p className="text-[11px] font-medium text-slate-500 uppercase mb-1.5">Herrajes incluidos (destilda para excluir)</p>
            <div className="flex flex-wrap gap-x-4 gap-y-1.5">
              {herrajesTipo.filter(h => !herrajesFijosDbFe(tipoPref) || h.rol !== 'barra').map((h) => (
                <label key={h.rol} className="flex items-center gap-1.5 text-sm text-slate-700 capitalize">
                  <input type="checkbox" checked={!herrajesExcl.includes(h.rol)} onChange={() => toggleHerraje(h.rol)} />
                  {h.rol}{h.codigo ? <span className="text-slate-400 normal-case">· {h.rol === 'riel' ? (rielCodigo || 'Seleccionar riel') : h.rol === 'barra' ? (barraCodigo || 'Seleccionar barra') : h.codigo}</span> : null}
                </label>
              ))}
            </div>
          </div>
        )}

        {error && <p className="rounded-lg border border-red-200 bg-red-50 p-2.5 text-sm text-red-700" role="alert" aria-live="polite">{error}</p>}
        <div className="grid gap-2">
          <button data-tour="calcular" disabled={loading || !!error} className="w-full rounded-lg bg-slate-900 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50">
            {loading
              ? 'Calculando…'
              : store.editingId
              ? 'Guardar y recalcular'
              : store.modulos.length > 0
              ? `Guardar módulo ${store.modulos.length + 1} y recalcular`
              : 'Calcular precio'}
          </button>
          <button type="button" onClick={() => void onAddModule()} disabled={loading || !!error} className="w-full rounded-lg border border-slate-300 bg-white py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50">
            {store.modulos.length === 0 ? '+ Agregar módulo (Combinar)' : '+ Agregar otro módulo'}
          </button>
          {store.editingId && (
            <button type="button" onClick={onCancelEdit} disabled={loading} className="w-full py-1 text-xs font-medium text-slate-500 hover:text-slate-900 disabled:opacity-50">
              Cancelar edición
            </button>
          )}
        </div>
      </form>

      {/* ---- Resultado ---- */}
      <div data-tour="resultado" className="space-y-4">
        {!result && <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-slate-400">Ingresa los datos y calcula para ver el precio y el desglose.</div>}
        {result && <ResultadoView result={result} codigo={codigoResultado} descripcion={esPanel(prefMaterial) && !store.modulos.length ? nombrePanel(store.anotaciones) : undefined} moneda={moneda} setMoneda={setMoneda} />}
      </div>

      <style>{`.inp{width:100%;border:1px solid #cbd5e1;border-radius:.5rem;padding:.4rem .6rem;font-size:.875rem}.inp:focus{outline:2px solid #94a3b8;outline-offset:0}`}</style>
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <Campo label={label} info={TIPS_COTIZADOR[label]}>{children}</Campo>;
}

function ResultadoView({ result, codigo, descripcion, moneda, setMoneda }:
  { result: CotizarGrupoResult; codigo: string; descripcion?: string; moneda: 'COP' | 'USD'; setMoneda: (m: 'COP' | 'USD') => void }) {
  const precioSin = result.precioCop;
  const precioHerr = result.precioHerrajesCop;
  const precioCon = result.precioConHerrajesCop;
  const precioPrincipal = precioCon;
  const money = (cop: number) => (moneda === 'COP' ? fmtCOP(cop) : fmtUSD(cop / result.trm));
  // El despiece se calcula en pulgadas (el catálogo es imperial), pero producción
  // trabaja en milímetros: el toggle solo cambia la presentación, no el cálculo.
  const [unidadPiezas, setUnidadPiezas] = useState<'in' | 'mm'>('in');
  const tienePuertas = Number(result.vars?.n_puertas ?? 0) > 0;
  const piezasDespiece = ordenarPiezasDespiece(result.piezas.filter((p) => p.cant > 0));
  // Producción compra tablero por m² y canto por metro lineal: el consumo se muestra
  // en esas unidades y ya con la merma, así que cantidad x precio = costo.
  const superficie = (m2: number) => m2.toLocaleString('es-CO', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
  const longitud = (m: number) => m.toLocaleString('es-CO', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  // Un resultado calculado antes de que el motor expusiera `m2`/`metros`/`desperdicio`
  // puede seguir vivo en el store persistido. Se deriva de la medida neta en vez de
  // romper el render.
  const desperdicio = result.desperdicio ?? 0;
  const m2De = (m: { m2?: number; cm2: number }) => m.m2 ?? (m.cm2 * (1 + desperdicio)) / 10000;
  const metrosDe = (c: { metros?: number; longCm: number }) => c.metros ?? c.longCm / 100;
  const dim = (valorIn: number) => (unidadPiezas === 'in'
    ? valorIn.toLocaleString('es-CO', { maximumFractionDigits: 1 })
    : (valorIn * 25.4).toLocaleString('es-CO', { maximumFractionDigits: 1 }));
  return (
    <>
      <div className="bg-white rounded-2xl border border-slate-200 p-5">
        <div className="flex items-center justify-between mb-3">
          <h2 className="font-semibold text-slate-900">Precio estimado</h2>
          <div className="flex rounded-lg border border-slate-300 overflow-hidden text-sm">
            {(['USD', 'COP'] as const).map((m) => (
              <button key={m} onClick={() => setMoneda(m)} className={`px-3 py-1 ${moneda === m ? 'bg-slate-900 text-white' : 'bg-white text-slate-600'}`}>{m}</button>
            ))}
          </div>
        </div>
        <div className="text-4xl font-bold text-slate-900">{money(precioPrincipal)}</div>
        {codigo && (
          <div className="mt-2">
            <span className="inline-block rounded-md border border-slate-300 bg-slate-50 px-2 py-0.5 font-mono text-sm font-semibold tracking-wide text-slate-700" title="Código comercial del módulo">
              {codigo}
            </span>
            {descripcion && <span className="ml-2 text-sm text-slate-700">{descripcion}</span>}
          </div>
        )}
        <p className="text-sm text-slate-500 mt-1">
          {result.modulos > 1 ? `Conjunto de ${result.modulos} módulos` : 'Módulo individual'} · Margen mueble {(result.margen * 100).toFixed(0)}% · Margen herraje {(result.margenHerraje * 100).toFixed(0)}% · TRM {result.trm.toLocaleString('es-CO')}
          {moneda === 'COP' ? '' : ` · ${fmtCOP(precioPrincipal)}`}
        </p>
        <div className="grid grid-cols-3 gap-3 mt-4 text-sm">
          <Stat label="Precio sin herrajes" value={money(precioSin)} />
          <Stat label="Precio herrajes" value={money(precioHerr)} />
          <Stat label="Total configurado" value={money(precioCon)} highlight />
        </div>
        <div className="grid grid-cols-3 gap-3 mt-3 text-sm">
          <Stat label="Costo sin herrajes" value={money(result.costoSinHerrajes)} />
          <Stat label="Costo herrajes" value={money(result.costoHerrajes)} />
          <Stat label="Costo total" value={money(result.costoConHerrajes)} />
        </div>
      </div>

      <div className="grid sm:grid-cols-2 gap-4">
        <Card title="Desglose de costo">
          <Row k="Tablero (madera)" v={money(result.costoMadera)} />
          <Row k="Canto" v={money(result.costoCanto)} />
          <Row k="Consumibles" v={money(result.costoConsumibles)} />
          {result.costoHerrajes > 0 && <Row k="Herrajes" v={money(result.costoHerrajes)} />}
        </Card>
        <Card title={result.modulos > 1 ? 'Resumen físico del conjunto' : 'Resumen físico del mueble'}>
          <Row k="Módulos" v={String(result.modulos)} />
          <Row k="Largo exterior" v={`${result.largoTotalIn.toLocaleString('es-CO')} in`} />
          <Row k="Laterales / divisiones" v={String(result.laterales)} />
          <Row k="Uniones" v={String(result.uniones)} />
          <Row k="Piezas continuas" v={result.piezasContinuas.length ? result.piezasContinuas.join(', ') : '—'} />
        </Card>
      </div>

      <Card title="Materiales">
        <table className="w-full text-sm">
          <thead><tr className="text-left text-slate-400"><th className="py-1">Material</th><th>Detalle</th><th className="text-right">Cantidad</th><th className="text-right">Costo</th></tr></thead>
          <tbody>
            {result.maderaPorRol.map((m, i) => (
              <tr key={`m${i}`} className="border-t border-slate-100">
                <td className="py-1">Tablero · <span className="capitalize">{m.rol}</span></td>
                <td className="text-slate-500">{m.codigo}</td>
                <td className="text-right" title={`${superficie(m.cm2 / 10000)} m² de piezas + ${(desperdicio * 100).toFixed(0)}% de desperdicio`}>
                  {superficie(m2De(m))} m²
                </td>
                <td className="text-right font-medium">{money(m.costo)}</td>
              </tr>
            ))}
            {result.cantoPorCalibre.map((c, i) => (
              <tr key={`c${i}`} className="border-t border-slate-100">
                <td className="py-1">Canto</td>
                <td className="text-slate-500">calibre {c.calibre}</td>
                <td className="text-right" title="Incluye 5 cm de desperdicio por arista">
                  {longitud(metrosDe(c))} m
                </td>
                <td className="text-right font-medium">{money(c.costo)}</td>
              </tr>
            ))}
            {Object.entries(result.consumibles).filter(([, v]) => v > 0).map(([k, v]) => (
              <tr key={`x${k}`} className="border-t border-slate-100">
                <td className="py-1 capitalize">{k}</td><td className="text-slate-500">consumible</td>
                <td className="text-right">{Number(result.cantidadesConsumibles?.[k] ?? 0).toLocaleString('es-CO', { maximumFractionDigits: 1 })}</td>
                <td className="text-right font-medium">{money(v)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <MuebleVisualizer scene={result.visualizacion} />

      <Card
        title="Piezas (despiece)"
        action={(
          <div className="flex rounded-lg border border-slate-300 overflow-hidden text-sm">
            {([['in', 'Pulgadas'], ['mm', 'Milímetros']] as const).map(([u, etiqueta]) => (
              <button
                key={u}
                type="button"
                onClick={() => setUnidadPiezas(u)}
                aria-pressed={unidadPiezas === u}
                title={`Mostrar el despiece en ${etiqueta.toLowerCase()}`}
                className={`px-3 py-1 ${unidadPiezas === u ? 'bg-slate-900 text-white' : 'bg-white text-slate-600'}`}
              >
                {u === 'in' ? 'in' : 'mm'}
              </button>
            ))}
          </div>
        )}
      >
        <table className="w-full text-sm">
          <thead><tr className="text-left text-slate-400"><th className="py-1">Pieza</th><th>Rol</th><th className="text-right">Cant</th><th className="text-right">Largo {unidadPiezas === 'in' ? '″' : 'mm'}</th><th className="text-right">Ancho {unidadPiezas === 'in' ? '″' : 'mm'}</th><th className="text-right">m²</th></tr></thead>
          <tbody>
            {/* Piezas con cantidad 0 no se producen (ej. "frente" uniforme queda en 0 cuando
                la tipología DB es mixta y usa frente_gaveta_pequena/grande en su lugar). */}
            {piezasDespiece.map((p, i) => {
              const { largoIn, anchoIn } = orientarPieza(p);
              return (
              <tr key={i} className="border-t border-slate-100">
                <td className="py-1">{nombrePieza(p.pieza, tienePuertas)}{p.origen ? ` — ${p.origen}` : ''}</td><td className="text-slate-500">{p.rol}</td>
                <td className="text-right">{p.cant}</td><td className="text-right">{dim(largoIn)}</td>
                <td className="text-right">{dim(anchoIn)}</td><td className="text-right">{(p.areaCm2 / 10000).toLocaleString('es-CO', { minimumFractionDigits: 3, maximumFractionDigits: 3 })}</td>
              </tr>
              );
            })}
            <tr className="border-t-2 border-slate-300 font-semibold text-slate-900">
              <td className="py-1">TOTAL</td><td></td>
              <td className="text-right">{piezasDespiece.reduce((sum, p) => sum + p.cant, 0)}</td>
              <td></td><td></td>
              <td className="text-right">{(piezasDespiece.reduce((sum, p) => sum + p.areaCm2, 0) / 10000).toLocaleString('es-CO', { minimumFractionDigits: 3, maximumFractionDigits: 3 })}</td>
            </tr>
          </tbody>
        </table>
      </Card>

      {result.herrajes.length > 0 && (
        <Card title="Herrajes">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-slate-400"><th className="py-1">Herraje</th><th>Código</th><th className="text-right">Cant</th><th className="text-right">Unit</th><th className="text-right">Costo</th></tr></thead>
            <tbody>
              {result.herrajes.map((h, i) => (
                <tr key={i} className="border-t border-slate-100">
                  <td className="py-1 capitalize">{h.rol}</td><td className="text-slate-500">{h.codigo}</td>
                  <td className="text-right">{h.cant}</td><td className="text-right">{money(h.precio)}</td>
                  <td className="text-right font-medium">{money(h.costo)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </>
  );
}

function Card({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-5">
      <div className="flex items-center justify-between gap-3 mb-2">
        <h3 className="font-medium text-slate-900">{title}</h3>
        {action}
      </div>
      <div className="space-y-1">{children}</div>
    </div>
  );
}
function Row({ k, v }: { k: string; v: string }) {
  return <div className="flex justify-between text-sm"><span className="text-slate-500">{k}</span><span className="text-slate-900 font-medium">{v}</span></div>;
}
function Stat({ label, value, highlight }: { label: string; value: string; highlight?: boolean }) {
  return (
    <div className={`rounded-xl p-3 ${highlight ? 'bg-slate-900 text-white' : 'bg-slate-50 text-slate-900'}`}>
      <div className={`text-xs ${highlight ? 'text-slate-300' : 'text-slate-500'}`}>{label}</div>
      <div className="font-semibold mt-0.5">{value}</div>
    </div>
  );
}
