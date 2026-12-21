import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import type { CalcInput, Pieza, Regla } from '../src/lib/engine';
import { toInches } from '../src/lib/engine';
import { calcularGrupoFisico, type PreparedGroupMember } from '../src/lib/group-engine';
import { construirVisualizacion } from '../src/lib/visualizacion';
import { normalizarPlantillasFabricacion, normalizarReglasFabricacion, ajustarEntrepanos } from '../src/lib/reglas-fabricacion';
import { usaTkTorre, usaMoTorre, usaPuertaSupTorre, usaHuecoHornoParametrico, usaAltoMicroondas, usaPuertaParametrica, altoPorDefectoIn, orientarPieza } from '../src/lib/muebles';
import { codigoComercial } from '../src/lib/module-groups';
import { validarMontaje } from '../src/lib/visualizacion-config';
import { ajustarGavetasFe } from '../src/lib/gavetas';
import { LARGO_FONDO_TANDEM_BMW, LARGO_LATERAL_FE } from '../src/lib/gavetas';
import { contornoLateral } from '../src/lib/visualizacion-contorno';
import catalogo from './fixtures/catalogo-pc-bmw-bomh.json';
import { ajustarPiezasSinFondo } from '../src/lib/muebles';

const bases=['PC','PC-MO','BMW-1','BMW-1-FE','BOMH-1','BOMH-1-FE'];
const cerca=(a:number,b:number)=>assert.ok(Math.abs(a-b)<0.001,`${a} ≠ ${b}`);
function calcular(pref:string, espesor=15, puerta=36, unidad:'in'|'mm'|'cm'='in', prof=24, extraOverrides: Record<string, number> = {}) {
  const tipo=catalogo.tipos.find(t=>t.pref===pref)!;
  assert.ok(tipo,pref);
  const originales=catalogo.piezas.filter(p=>p.tipo_mueble_id===tipo.id) as unknown as Pieza[];
  const piezas=ajustarEntrepanos(normalizarPlantillasFabricacion(originales,pref),pref);
  const factor=unidad==='mm'?25.4:unidad==='cm'?2.54:1;
  const torre=pref.startsWith('PC');
  const calc:CalcInput={
    dims:{L:toInches(30*factor,unidad),A:toInches((torre?96:30)*factor,unidad),P:toInches(prof*factor,unidad)}, piezas,
    reglas:normalizarReglasFabricacion(catalogo.reglas.filter(r=>r.tipo_mueble_id==null||r.tipo_mueble_id===tipo.id) as Regla[], pref),
    overrides:{zocalo:4,PUERTA_SUP:toInches(puerta*factor,unidad),MO:18,horno_largo:24,horno_alto:15,...extraOverrides},
    preset:{caja:'C',refuerzo:'R',frente:'F',fondo:'B',gaveta:'C'},
    tablerosByCode:{C:{codigo:'C',espesor_mm:espesor,precio_m2:10},R:{codigo:'R',espesor_mm:espesor,precio_m2:10},F:{codigo:'F',espesor_mm:18,precio_m2:20},B:{codigo:'B',espesor_mm:6,precio_m2:5}},
    cantosByCalibre:new Proxy({}, {get:(_,key)=>({calibre:String(key),precio:1})}),herrajesByCode:{},consumiblesBySelector:{},etiquetasUnd:0,usaCarton:false,margen:0,trm:1,desperdicio:0,
  };
  calc.piezas=ajustarGavetasFe(calc.piezas,pref,calc.preset);
  const members:PreparedGroupMember[]=[{pref,permiteAgrupacion:false,calc}];
  const grupo=calcularGrupoFisico(members);
  return {calc,result:grupo.lineas[0],scene:construirVisualizacion(members,grupo)};
}

test('doce copias conservan las piezas fuera de las correcciones solicitadas',()=>{
  for(const base of bases) for(const suf of ['SM','SMG']) {
    const before=calcular(base),after=calcular(`${base}-${suf}`);
    // Los fijos y las cajas FE ahora tienen medidas nuevas por petición expresa.
    const permitidas=['puerta_inferior','frente_gaveta','entrepano_fijo',
      ...(base.startsWith('BOMH')?['frente_izq','frente_der','trasero_gaveta']:[]),
      ...(base.endsWith('-FE')?['lateral_gaveta_izq','lateral_gaveta_der','trasero_gaveta','contraparche']:[])];
    for(const p of before.result.piezas) {
      if(permitidas.includes(p.pieza) || (base.endsWith('-FE') && /^(lateral_gaveta|trasero_gaveta|contraparche)(_|$)/.test(p.pieza))) continue;
      const q=after.result.piezas.find(q=>q.pieza===p.pieza)!;
      assert.ok(q,`${base}-${suf}: ${p.pieza}`);
      assert.deepEqual([q.cant,q.largoIn,q.anchoIn,q.rol],[p.cant,p.largoIn,p.anchoIn,p.rol],`${base}-${suf}: ${p.pieza}`);
    }
    for(const p of before.scene.paneles.filter(p=>base.startsWith('BOMH')&&p.nombre==='refuerzo_delantero')) {
      const q=after.scene.paneles.find(q=>q.nombre===p.nombre)!;
      assert.deepEqual([q.x,q.y,q.z,q.w,q.d,q.h],[p.x,p.y,p.z,p.w,p.d,p.h],`${base}: parte superior intacta`);
    }
  }
});

test('fijos cortan exactamente las medidas de la base y refuerzos su largo por 80 mm',()=>{
  for(const pref of ['PC-MO','PC-MO-SM','PC-MO-SMG',...bases.filter(b=>b.startsWith('B')).flatMap(b=>[b+'-SM',b+'-SMG'])]) {
    for(const espesor of [15,18]) for(const prof of [18,21,24,27]) {
      const {result}=calcular(pref,espesor,36,'in',prof);
      const base=result.piezas.find(p=>p.pieza==='base'||p.pieza==='base_tapa')!;
      const fijo=result.piezas.find(p=>p.pieza==='entrepano_fijo')!;
      cerca(fijo.largoIn*25.4,base.largoIn*25.4);cerca(fijo.anchoIn*25.4,base.anchoIn*25.4);
      for(const r of result.piezas.filter(p=>/^refuerzo_delantero(?:_|$)/.test(p.pieza))) {
        cerca(r.largoIn*25.4,base.largoIn*25.4);cerca(r.anchoIn*25.4,80);
      }
    }
  }
});

test('SMG conserva aristas rectas y esquina superior completa con recorte 27 x 73',()=>{
  for(const base of bases) {
    const {scene}=calcular(base+'-SMG');
    for(const lateral of scene.paneles.filter(p=>p.funcion==='lateral')) {
      const outline=contornoLateral(lateral);
      assert.ok(outline.some(p=>p[1]===lateral.y&&p[2]===lateral.z+lateral.h),'esquina frontal superior');
      assert.ok(outline.some(p=>p[1]===lateral.y+lateral.d&&p[2]===lateral.z+lateral.h),'esquina trasera superior');
      let area=0;
      outline.forEach((p,i)=>{
        const q=outline[(i+1)%outline.length];
        assert.ok(p[1]===q[1]||p[2]===q[2],base+': arista diagonal');
        area+=p[1]*q[2]-q[1]*p[2];
      });
      cerca(Math.abs(area/2),lateral.d*lateral.h-27*73);
    }
  }
});

test('el recorte superior existente sigue quitando la esquina; sin fondo el fijo sigue la base',()=>{
  const lateral=calcular('PC-SMG').scene.paneles.find(p=>p.funcion==='lateral')!;
  const superior={...lateral,recortes:[{borde:'frontal_superior' as const,profundidad:27,alto:73}]};
  const outline=contornoLateral(superior);
  assert.ok(!outline.some(p=>p[1]===lateral.y&&p[2]===lateral.z+lateral.h));
  for(const pref of ['BMW-1-SM','BOMH-1-FE-SMG']) {
    const tipo=catalogo.tipos.find(t=>t.pref===pref)!;
    const originales=catalogo.piezas.filter(p=>p.tipo_mueble_id===tipo.id) as unknown as Pieza[];
    const ajustadas=ajustarEntrepanos(ajustarPiezasSinFondo(normalizarPlantillasFabricacion(originales,pref),pref,false),pref+'-SF');
    const base=ajustadas.find(p=>p.nombre==='base')!,fijo=ajustadas.find(p=>p.nombre==='entrepano_fijo')!;
    assert.equal(base.formula_ancho,'P-TC');assert.equal(fijo.formula_ancho,base.formula_ancho);
    assert.equal(fijo.formula_largo,base.formula_largo);
  }
});

test('BOMH: frentes laterales del horno usan horno_alto de largo y (L-horno_largo)/2 de ancho',()=>{
  const variantes=['BOMH-1','BOMH-1-FE','BOMH-1-SM','BOMH-1-SMG','BOMH-1-FE-SM','BOMH-1-FE-SMG'];
  for(const pref of variantes) for(const espesor of [15,18]) {
    const {calc,result,scene}=calcular(pref,espesor);
    const L=calc.dims.L*25.4;
    const hornoLargo=Number(result.vars.horno_largo)*25.4;
    const hornoAlto=Number(result.vars.horno_alto)*25.4;
    const anchoEsperado=(L-hornoLargo)/2;
    for(const nombre of ['frente_izq','frente_der']) {
      const pieza=result.piezas.find(p=>p.pieza===nombre)!;
      assert.ok(pieza,`${pref}: ${nombre}`);
      cerca(pieza.largoIn*25.4,anchoEsperado);
      cerca(pieza.anchoIn*25.4,hornoAlto);
      const visible=orientarPieza(pieza);
      cerca(visible.largoIn*25.4,hornoAlto);
      cerca(visible.anchoIn*25.4,anchoEsperado);
      const panel=scene.paneles.find(p=>p.nombre===nombre)!;
      assert.ok(panel,`${pref}: ${nombre} en escena`);
      cerca(panel.w,anchoEsperado);
      cerca(panel.h,hornoAlto);
      cerca(panel.largo,anchoEsperado);
      cerca(panel.ancho,hornoAlto);
    }
    const fijo=scene.paneles.find(p=>p.nombre==='entrepano_fijo')!;
    const ref=scene.paneles.find(p=>p.nombre==='refuerzo_delantero')!;
    const frentes=scene.paneles.filter(p=>['frente_izq','frente_der'].includes(p.nombre));
    cerca(fijo.y,0);
    cerca(fijo.z,Number(result.vars.fijo_inferior_z)*25.4);
    for(const frente of frentes) {
      cerca(frente.y,0);
      cerca(frente.x,frente.nombre==='frente_izq'?espesor:L-espesor-frente.w);
      cerca(frente.z,fijo.z+fijo.h);
      cerca(frente.z+frente.h,ref.z);
      cerca(frente.z+frente.h,fijo.z+fijo.h+hornoAlto);
    }
  }
});

test('BOMH: trasero_gaveta sigue la altura de frente_gaveta y FE conserva su regla',()=>{
  for(const [pref,hornoAltoMm,esperado] of [
    ['BOMH-1',450,183],['BOMH-1',500,68],
    ['BOMH-1-SM',450,183],['BOMH-1-SM',460,68],
    ['BOMH-1-SMG',450,183],['BOMH-1-SMG',460,68],
  ] as const) {
    const {scene,result}=calcular(pref,15,36,'in',24,{horno_alto:toInches(hornoAltoMm,'mm')});
    const frente=scene.paneles.find(p=>p.nombre==='frente_gaveta')!;
    const trasero=scene.paneles.find(p=>p.funcion==='trasero_gaveta')!;
    const formulaAncho=(result.piezas.find(p=>p.pieza==='trasero_gaveta')!.anchoIn);
    cerca(trasero.h,esperado);
    assert.equal(esperado,frente.h<180?68:183,`${pref} con horno_alto ${hornoAltoMm} mm`);
    assert.ok(Math.abs(formulaAncho*25.4-esperado)<0.001,`${pref}: trasero en despiece`);
    assert.equal(scene.avisos.filter(a=>/inválid|no finita/.test(a)).length,0,scene.avisos.join('\n'));
  }
  for(const pref of ['BOMH-1-FE','BOMH-1-FE-SM','BOMH-1-FE-SMG']) for(const hornoAltoMm of [450,500]) {
    const {scene}=calcular(pref,15,36,'in',24,{horno_alto:toInches(hornoAltoMm,'mm')});
    const trasero=scene.paneles.find(p=>p.funcion==='trasero_gaveta')!;
    cerca(trasero.h,80);
    assert.ok(!scene.paneles.some(p=>p.nombre==='trasero_gaveta'),`${pref}: FE no usa trasero_gaveta`);
  }
});

test('BMW/BOMH FE: cajas pequeñas 100/80 mm, profundidad DB-FE y fondo 8 mm menor',()=>{
  for(const base of ['BMW-1-FE','BOMH-1-FE']) for(const suf of ['SM','SMG']) {
    for(const [prof,largo] of [[24,500],[23.999,450],[21,450],[20.999,350],[18,350],[27,500]]) {
      const {scene,result}=calcular(base+'-'+suf,15,36,'in',prof);
      const laterales=scene.paneles.filter(p=>p.funcion==='lateral_gaveta');
      assert.equal(laterales.length,2);
      for(const lateral of laterales){cerca(lateral.h,100);cerca(lateral.d,largo);}
      for(const p of result.piezas.filter(p=>p.pieza.startsWith('lateral_gaveta'))){cerca(p.largoIn*25.4,largo);cerca(p.anchoIn*25.4,100);}
      cerca(scene.paneles.find(p=>p.funcion==='base_gaveta')!.d,largo-8);
      cerca(scene.paneles.find(p=>p.funcion==='trasero_gaveta')!.h,80);
      cerca(scene.paneles.find(p=>p.funcion==='frente_interior')!.h,100);
    }
  }
});

test('BMW-1 Tandem conserva el fondo por profundidad y BMW-1 FE sigue los tramos de riel DB-FE',()=>{
  const piezas=catalogo.piezas.filter(p=>p.tipo_mueble_id===catalogo.tipos.find(t=>t.pref==='BMW-1')!.id) as unknown as Pieza[];
  const tandem=ajustarGavetasFe(piezas,'BMW-1',{caja:'C'}).find(p=>p.nombre==='base_gaveta')!;
  assert.equal(tandem.formula_largo,LARGO_FONDO_TANDEM_BMW);
  assert.equal(tandem.visualizacion?.intercambiar,true);
  const fePiezas=catalogo.piezas.filter(p=>p.tipo_mueble_id===catalogo.tipos.find(t=>t.pref==='BMW-1-FE')!.id) as unknown as Pieza[];
  const fe=ajustarGavetasFe(fePiezas,'BMW-1-FE',{caja:'C'});
  assert.ok(fe.filter(p=>p.nombre.startsWith('lateral_gaveta')).every(p=>p.formula_largo===LARGO_LATERAL_FE));
  assert.ok(fe.find(p=>p.nombre==='fondo_gaveta')!.formula_largo!.includes('500'));
});

test('frentes BMW-1 usan el largo exterior menos 3,2 mm en todas las variantes',()=>{
  for(const pref of ['BMW-1','BMW-1-FE','BMW-1-FE-SF','BMW-1-FE-SM','BMW-1-FE-SM-SF','BMW-1-FE-SMG','BMW-1-SM','BMW-1-SMG']) {
    const tipo=catalogo.tipos.find(t=>t.pref===pref);
    if(!tipo) continue;
    const originales=catalogo.piezas.filter(p=>p.tipo_mueble_id===tipo.id) as unknown as Pieza[];
    const ajustadas=normalizarPlantillasFabricacion(originales,pref);
    assert.equal(ajustadas.find(p=>p.nombre==='frente')?.formula_largo,'L-RV',pref);
    assert.equal(ajustadas.find(p=>p.nombre==='frente_gaveta')?.formula_largo,'L-RV',pref);
  }
});

test('BMW-1 separa los frentes 30 mm y el superior arranca en la cara inferior del fijo',()=>{
  for(const pref of ['BMW-1','BMW-1-FE','BMW-1-FE-SF','BMW-1-FE-SM','BMW-1-FE-SM-SF','BMW-1-FE-SMG','BMW-1-SM','BMW-1-SMG']) {
    const tipo=catalogo.tipos.find(t=>t.pref===pref);
    if(!tipo) continue;
    const {scene,result}=calcular(pref,18,36,'in',24,{MW:18});
    const gaveta=scene.paneles.find(p=>p.nombre==='frente_gaveta')!;
    const superior=scene.paneles.find(p=>p.nombre==='frente')!;
    const fijo=scene.paneles.find(p=>p.nombre==='entrepano_fijo')!;
    assert.ok(gaveta && superior && fijo,`${pref}: faltan piezas de fachada`);
    cerca(gaveta.x,1.6); cerca(superior.x,1.6);
    cerca(gaveta.w,scene.modulos[0].largo-3.2);
    cerca(superior.w,scene.modulos[0].largo-3.2);
    assert.ok(gaveta.y<0 && superior.y<0,`${pref}: los frentes deben quedar por fuera del casco`);
    cerca(gaveta.z,3.2);
    cerca(fijo.z,gaveta.z+gaveta.h+30);
    cerca(superior.z,fijo.z);
    cerca(superior.z+superior.h,scene.modulos[0].alto-3.2);
    cerca(result.vars.fijo_inferior_z*25.4,fijo.z);
  }
});

test('PC SM/SMG: 30 mm entre puertas, fijo a 25/21 mm y regla superior a 36 pulgadas',()=>{
  for(const espesor of [15,18]) for(const suf of ['SM','SMG']) {
    const {scene}=calcular(`PC-${suf}`,espesor);
    const sup=scene.paneles.find(p=>p.nombre==='puerta_superior')!;
    const inf=scene.paneles.find(p=>p.nombre==='puerta_inferior')!;
    const fijo=scene.paneles.filter(p=>p.nombre==='base_tapa').sort((a,b)=>a.z-b.z)[1];
    cerca(sup.z-inf.z-inf.h,30);
    cerca(fijo.z-sup.z,suf==='SM'?25:21);
    const moviles=scene.paneles.filter(p=>p.nombre==='entrepano');
    assert.equal(moviles.filter(p=>p.z>=fijo.z+fijo.h).length,1);
    assert.equal(moviles.filter(p=>p.z+p.h<=fijo.z).length,3);
  }
});

test('SM: refuerzos verticales a 20 mm y golas horizontales pegadas sin retraso',()=>{
  for(const base of bases) for(const espesor of [15,18]) {
    const {scene}=calcular(`${base}-SM`,espesor);
    const refs=scene.paneles.filter(p=>p.nombre==='refuerzo_delantero_gola');
    const golas=scene.paneles.filter(p=>p.nombre==='gola_madera');
    assert.equal(refs.length,base==='PC-MO'?2:1);
    refs.forEach((r,i)=>{
      const g=golas[i]; cerca(r.y,20); cerca(r.h,80); cerca(r.d,espesor);
      cerca(g.y,0); cerca(g.d,80); cerca(g.h,espesor); cerca(g.z+g.h,r.z);
    });
    assert.equal(scene.avisos.filter(a=>/inválid|no finita/.test(a)).length,0,scene.avisos.join('\n'));
  }
});

test('PC-MO: vano medido desde debajo de la gola SM o puerta +10 SMG',()=>{
  for(const suf of ['SM','SMG']) for(const espesor of [15,18]) {
    const {scene}=calcular(`PC-MO-${suf}`,espesor);
    const fijos=scene.paneles.filter(p=>p.nombre==='entrepano_fijo').sort((a,b)=>a.z-b.z);
    const sup=scene.paneles.find(p=>p.nombre==='puerta_superior')!;
    const inf=scene.paneles.find(p=>p.nombre==='puerta_inferior')!;
    cerca(fijos[1].z-sup.z,25);
    const inicio=suf==='SM'?Math.max(...scene.paneles.filter(p=>p.nombre==='gola_madera').map(p=>p.z)):sup.z-10;
    cerca(inicio-fijos[0].z-fijos[0].h,18*25.4);
    cerca(fijos[0].z-inf.z-inf.h,30);
  }
});

test('BMW/BOMH: frente 30 mm debajo del fijo; SMG mecanizado exacto bajo el fijo',()=>{
  for(const base of bases) for(const suf of ['SM','SMG']) {
    const {scene,result}=calcular(`${base}-${suf}`);
    const fijoZ=result.vars.fijo_inferior_z*25.4;
    if(base.startsWith('B')) {
      const frente=scene.paneles.find(p=>p.nombre==='frente_gaveta')!;
      cerca(fijoZ-frente.z-frente.h,30);
    }
    const laterales=scene.paneles.filter(p=>p.funcion==='lateral');
    for(const p of laterales) {
      if(suf==='SM') { assert.equal(p.recortes,undefined); continue; }
      assert.equal(p.recortes?.length,1);
      const r=p.recortes![0]; cerca(r.profundidad,27); cerca(r.alto,73);
      cerca(p.z+r.z!+r.alto,fijoZ);
    }
  }
});

test('BMW-1 gola SM y mecanizado SMG siguen la cara inferior real del fijo',()=>{
  for (const pref of ['BMW-1-SM','BMW-1-FE-SM','BMW-1-FE-SM-SF']) {
    if (!catalogo.tipos.some(t=>t.pref===pref)) continue;
    const {scene,result}=calcular(pref,15,36,'in',24,{MW:18});
    const fijo=scene.paneles.find(p=>p.nombre==='entrepano_fijo')!;
    const fi=fijo.z;
    cerca(fi,result.vars.fijo_inferior_z*25.4);
    const ref=scene.paneles.find(p=>p.nombre==='refuerzo_delantero_gola')!;
    const gola=scene.paneles.find(p=>p.nombre==='gola_madera')!;
    cerca(ref.z+ref.h,fi);
    cerca(gola.z+gola.h,ref.z);
  }
  for (const pref of ['BMW-1-SMG','BMW-1-FE-SMG']) {
    const {scene,result}=calcular(pref,15,36,'in',24,{MW:18});
    const fijo=scene.paneles.find(p=>p.nombre==='entrepano_fijo')!;
    const fi=fijo.z;
    cerca(fi,result.vars.fijo_inferior_z*25.4);
    const frente=scene.paneles.find(p=>p.nombre==='frente_gaveta')!;
    cerca(fi-frente.z-frente.h,30);
    const laterales=scene.paneles.filter(p=>p.funcion==='lateral');
    assert.ok(laterales.length>=2);
    for (const lateral of laterales) {
      const r=lateral.recortes?.[0];
      assert.ok(r,pref+': falta mecanizado');
      cerca(r.profundidad,27); cerca(r.alto,73);
      cerca(lateral.z+r.z!+r.alto,fi);
      assert.ok(lateral.z+r.z!+r.alto<=fi+0.001,`${pref}: el mecanizado no puede quedar sobre el fijo`);
    }
  }
});

test('formularios y códigos reconocen torres nuevas, SF y huecos BOMH',()=>{
  for(const base of ['PC','PC-MO']) for(const suf of ['SM','SMG']) for(const sf of ['','-SF']) {
    const pref=`${base}-${suf}${sf}`;
    assert.equal(usaTkTorre(pref),true); assert.equal(usaPuertaSupTorre(pref),true);
    assert.equal(usaMoTorre(pref),base==='PC-MO'); assert.equal(altoPorDefectoIn(pref,'inferior'),null);
    const codigo=codigoComercial({pref,largo:30,alto:96,prof:24,unidad:'in',sistema:'imperial',zocaloIn:4});
    assert.ok(codigo.includes('309624'),codigo); assert.ok(codigo.endsWith('TK4'),codigo);
  }
  for(const suf of ['SM','SMG']) assert.equal(usaHuecoHornoParametrico(`BOMH-1-FE-${suf}`),true);
});

test('recorte frontal exige Z válida y BBL/SF se retiran del selector compartido',()=>{
  assert.throws(()=>validarMontaje({recorte:{borde:'frontal',profundidad:'27',alto:'73'}}));
  assert.throws(()=>validarMontaje({recorte:{borde:'frontal',profundidad:'27',alto:'73',z:'process.exit()'}}));
  assert.ok(validarMontaje({recorte:{borde:'frontal',profundidad:'27',alto:'73',z:'FI-73-Z'}}));
  const codigo=readFileSync('src/lib/cotizar.ts','utf8');
  assert.match(codigo,/TIPOLOGIAS_NO_COTIZABLES[\s\S]*?'BBL'[\s\S]*?'BBLFD-D-L\/R-SM-SF'/);
  const migration=readFileSync('db/migrations/0261_pc_bmw_bomh_sm_smg.sql','utf8');
  assert.match(migration,/replace\(pref,'PCFD-MO','PC-MO'\)/);
  assert.doesNotMatch(migration,/delete from public\.cot_tipos_mueble/);
});

test('gavetas BMW/BOMH SM quedan bajo la gola sin colisiones y sobre la base',()=>{
  for(const base of bases.filter(b=>b.startsWith('B'))) for(const espesor of [15,18]) {
    const {scene}=calcular(`${base}-SM`,espesor);
    const gola=scene.paneles.find(p=>p.nombre==='gola_madera')!;
    const piso=scene.paneles.find(p=>p.nombre==='base')!;
    const noCabe=base==='BMW-1-FE'&&espesor===18;
    assert.equal(scene.avisos.some(a=>a.includes('no cabe entre la base y la gola')),noCabe);
    const solapa=(a:{x:number;y:number;z:number;w:number;d:number;h:number},b:typeof gola,ejes:('x'|'y'|'z')[])=>ejes.every(e=>{
      const tam=e==='x'?'w':e==='y'?'d':'h';
      return a[e]<b[e]+b[tam]-0.001&&a[e]+a[tam]>b[e]+0.001;
    });
    for(const p of scene.paneles.filter(p=>p.cajon && p.funcion!=='frente_gaveta')) {
      // La gola ocupa solo la franja frontal (0..80 mm); un trasero más alto
      // en la parte posterior no colisiona aunque supere su cota z.
      if(!noCabe&&solapa(p,gola,['x','y'])) assert.ok(p.z+p.h<=gola.z+0.001,`${base}: ${p.nombre} llega a ${p.z+p.h}; gola en ${gola.z}`);
      if(!noCabe) assert.ok(!solapa(p,gola,['x','y','z']),`${base}: ${p.nombre} choca con la gola`);
      assert.ok(p.z>=piso.z+piso.h-0.001,`${base}: ${p.nombre} atraviesa la base`);
    }
  }
});

test('PC conserva cotas al usar alturas equivalentes en pulgadas, cm y mm',()=>{
  for(const pref of ['PC','PC-SM','PC-SMG','PC-MO-SM','PC-MO-SMG']) {
    const esperado=calcular(pref).scene;
    for(const unidad of ['mm','cm'] as const) {
      const actual=calcular(pref,15,36,unidad).scene;
      assert.equal(actual.paneles.length,esperado.paneles.length);
      actual.paneles.forEach((p,i)=>{
        const q=esperado.paneles[i];
        assert.equal(p.nombre,q.nombre);
        for(const eje of ['x','y','z','w','d','h'] as const) {
          assert.ok(Math.abs(p[eje]-q[eje])<1e-6,`${pref} ${unidad}: ${p.nombre} ${eje}`);
        }
      });
    }
  }
});

test('BBLFD sin fondo conserva Door y mano, añadiendo solo SF al código',()=>{
  for(const base of ['BBLFD','BBLFD-D-L/R-SM']) for(const doorHand of ['L','R'] as const) {
    const input={largo:42,alto:30,prof:24,unidad:'in' as const,sistema:'imperial' as const,door:17.875,doorHand};
    const con=codigoComercial({...input,pref:base});
    assert.equal(codigoComercial({...input,pref:base,conFondo:false}),con+'-SF');
    assert.equal(codigoComercial({...input,pref:base+'-SF',conFondo:false}),con+'-SF');
    assert.equal(usaPuertaParametrica(base+'-SF'),true);
  }
});

test('BMW-1 ajusta el fondo hasta la cara superior variable del entrepaño fijo',()=>{
  const variantes = bases.filter(b=>b.startsWith('B')).flatMap(b=>[b, `${b}-SM`, `${b}-SMG`]);
  for (const pref of variantes) {
    const esBmw = pref.startsWith('BMW-1');
    assert.equal(usaAltoMicroondas(pref), esBmw);
    assert.equal(usaAltoMicroondas(`${pref}-SF`), esBmw);
    for (const [valor, unidad] of [[15, 'in'], [40, 'cm'], [400, 'mm']] as const) {
      const mwIn = toInches(valor, unidad);
      const mwMm = mwIn * 25.4;
      const { result, scene } = calcular(pref, 15, 36, unidad, 24, { MW: mwIn });
      assert.equal(scene.avisos.filter(a=>/inválid|no finita/.test(a)).length, 0, `${pref}: ${scene.avisos.join('; ')}`);

      const basePieza = result.piezas.find(p=>p.pieza==='base')!;
      const fijoPieza = result.piezas.find(p=>p.pieza==='entrepano_fijo')!;
      cerca(fijoPieza.largoIn * 25.4, basePieza.largoIn * 25.4);
      cerca(fijoPieza.anchoIn * 25.4, basePieza.anchoIn * 25.4);

      const ref = scene.paneles.find(p=>p.nombre==='refuerzo_delantero')!;
      const fijo = scene.paneles.find(p=>p.nombre==='entrepano_fijo')!;
      const base = scene.paneles.find(p=>p.nombre==='base')!;
      const fondo = scene.paneles.find(p=>p.nombre==='fondo')!;
      cerca(fijo.y, 0);
      if (esBmw) cerca(ref.z - (fijo.z + fijo.h), mwMm);

      const fondoPieza = result.piezas.find(p=>p.pieza==='fondo')!;
      if (esBmw) cerca(fondoPieza.largoIn * 25.4, fijo.z + fijo.h - base.z);
      cerca(fondo.z, base.z);
      cerca(fondo.z + fondo.h, fijo.z + fijo.h);
      assert.ok(fondo.y > 0, `${pref}: el fondo debe ir atrás (y=${fondo.y})`);
    }
  }
  assert.equal(usaAltoMicroondas('W'), false);
  assert.equal(usaAltoMicroondas('B'), false);
  for (const pref of variantes.filter(p => p.startsWith('BOMH-1'))) assert.equal(usaAltoMicroondas(pref), false);
});

test('BOMH: el fondo termina alineado con la cara superior del entrepaño fijo sin MW',()=>{
  const variantes = ['BOMH-1','BOMH-1-FE','BOMH-1-SM','BOMH-1-SMG','BOMH-1-FE-SM','BOMH-1-FE-SMG'];
  for (const pref of variantes) for (const espesor of [15, 18]) for (const hornoAltoMm of [381, 450, 500]) {
    const { result, scene } = calcular(pref, espesor, 36, 'in', 24, { horno_alto: toInches(hornoAltoMm, 'mm') });
    assert.equal(scene.avisos.filter(a=>/inválid|no finita/.test(a)).length, 0, `${pref}: ${scene.avisos.join('; ')}`);

    const base = scene.paneles.find(p=>p.nombre==='base')!;
    const fijo = scene.paneles.find(p=>p.nombre==='entrepano_fijo')!;
    const fondo = scene.paneles.find(p=>p.nombre==='fondo')!;
    const fondoPieza = result.piezas.find(p=>p.pieza==='fondo')!;
    assert.ok(base && fijo && fondo && fondoPieza, `${pref}: piezas del fondo`);
    cerca(fondo.z, base.z);
    cerca(fondo.z, 0);
    cerca(fondo.z + fondo.h, fijo.z + fijo.h);
    cerca(fijo.z + fijo.h, 30 * 25.4 - 80 - hornoAltoMm);
    cerca(fondoPieza.largoIn * 25.4, fijo.z + fijo.h - base.z);
    assert.ok(fondo.y > 0, `${pref}: el fondo debe ir atrás (y=${fondo.y})`);
  }
});
