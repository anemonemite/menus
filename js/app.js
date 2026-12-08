// =====================================================================
// Menus de la semaine : logique de l'appli
// Reprend le comportement de menus-reference.html ; les recettes viennent de Supabase (js/store.js),
// l'état de la semaine (sélection, liste, fiches, filtres) reste sur le téléphone (localStorage).
// =====================================================================
import { initAuth, showAuth, hideAuth, signOut, cachedUser, forgetUser } from "./auth.js";
import { RAYONS, UNITES, merged, fmtQ, listText, scaleQ, devineRayon } from "./courses.js";
import * as liste from "./liste.js";
import * as envois from "./envois.js";
import { fichePng, saveFile, slugify, photoCarree } from "./fichier.js";
import * as store from "./store.js";

const $=s=>document.querySelector(s);
const $$=s=>[...document.querySelectorAll(s)];
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const norm=s=>String(s||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase();
const cap=v=>v?v.charAt(0).toUpperCase()+v.slice(1):'';
// « Ottolenghi Simple, p. 112 »
const livreTxt=r=>r&&r.livre?r.livre+(r.page?`, p. ${r.page}`:''):'';

// libellés
const DL={facile:'Facile',moyen:'Moyen',debr:'Je me débrouille'};
const CZ={francaise:'Française',mediterraneenne:'Méditerranéenne',italienne:'Italienne',espagnole:'Espagnole',orientale:'Orientale',asiatique:'Asiatique',indienne:'Indienne',mexicaine:'Mexicaine',antillaise:'Antillaise',autre:'Autre'};

// ---------- état ----------
let U=null;            // compte connecté {id, email}
let B=[];              // ma base de recettes
let baseLoaded=false;  // la base a été lue sur le serveur (et pas seulement dans la copie locale)
let S;                 // état de la semaine, enregistré sur le téléphone
let Q=[],passed=[],hist2=[];  // pile de cartes, recettes passées, historique pour ↶
let uid=Date.now();
let pingState=null;    // dernier résultat du ping : ok / pause / hors-ligne

const defaultS=()=>({p:4,fd:['facile','moyen','debr'],tmax:0,light:false,noBeef:false,seasonal:false,cuisines:[],livres:[],props:[],fiches:[],checked:{},extras:[]});
const KEY=()=>'menus-semaine:'+U.id;       // une sauvegarde par compte
const HKEY=()=>'menus-historique:'+U.id;
function loadS(){
  S=defaultS();
  try{const o=JSON.parse(localStorage.getItem(KEY())||'null');if(o&&typeof o==='object')S=Object.assign(S,o)}catch(e){}
  for(const k of ['fd','cuisines','livres','props','fiches','extras'])if(!Array.isArray(S[k]))S[k]=defaultS()[k];
  if(!S.checked||typeof S.checked!=='object')S.checked={};
  S.p=Math.min(12,Math.max(1,Number(S.p)||4));
}
// enregistre l'état sur le téléphone. Avec une liste commune, chaque changement de recette est envoyé à part
// (recAjout / recRetrait) : on n'envoie jamais la semaine entière, pour ne pas écraser ce que l'autre a fait.
let lastSem='';
const semSig=()=>JSON.stringify([S.props,S.fiches]);
const save=()=>{
  try{localStorage.setItem(KEY(),JSON.stringify(S))}catch(e){}
  if(liste.liste())renderShare();
};
const recAjout=(prop,fiche=null)=>liste.envoyer({t:'rec+',prop,fiche});
const recRetrait=(baseId,fiche=true)=>liste.envoyer({t:'rec-',baseId,fiche});
// id de fiche stable et identique sur tous les téléphones (évite deux « f0 » dans une liste commune)
const ficheId=baseId=>'f-'+baseId;

// Historique des titres proposés (variété : on évite les 15 derniers)
const hist=()=>{try{return JSON.parse(localStorage.getItem(HKEY())||'[]')}catch(e){return[]}};
const remember=list=>{try{const h=[...list.map(r=>r.titre).filter(Boolean),...hist()];localStorage.setItem(HKEY(),JSON.stringify([...new Set(h)].slice(0,80)))}catch(e){}};
function saison(){return ['hiver','hiver','printemps','printemps','printemps','ete','ete','ete','automne','automne','automne','hiver'][new Date().getMonth()]}

// ---------- onglets ----------
const PANELS=['propositions','courses','fiches','base'];
// sélection multiple : null hors mode sélection, sinon l'ensemble des id cochés ; bShown = recettes affichées
let sel=null,bShown=[];
function show(name,noHash){
  if(!PANELS.includes(name))name='propositions';
  if(name!=='base'&&sel)quitSel();
  $$('.panel').forEach(p=>p.hidden=p.dataset.panel!==name);
  $$('[data-tab]').forEach(a=>a.dataset.tab===name?a.setAttribute('aria-current','page'):a.removeAttribute('aria-current'));
  if(!noHash&&location.hash!=='#'+name){try{history.replaceState(null,'','#'+name)}catch(e){location.hash=name}}
  const cur=document.querySelector(`[data-tab="${name}"]`);if(cur)cur.scrollIntoView({block:'nearest',inline:'nearest'});
  if(window.scrollY>200)window.scrollTo({top:0});
}
$$('[data-tab]').forEach(a=>a.addEventListener('click',e=>{e.preventDefault();show(a.dataset.tab)}));
addEventListener('hashchange',()=>{const h=location.hash.slice(1);if(PANELS.includes(h))show(h,true)});
const bmsg=t=>$$('.st-build').forEach(x=>x.textContent=t);

// ---------- bandeau (hors ligne / base en pause) ----------
const PAUSE_MSG='La base est en pause : relance-la depuis le tableau de bord Supabase (bouton Restore).';
function banner(){
  const b=$('#banner');
  const t=!navigator.onLine?'Hors ligne : ta sélection, ta liste et tes fiches restent consultables.'
    :pingState==='pause'?PAUSE_MSG:'';
  b.textContent=t;b.hidden=!t;
}
addEventListener('online',()=>{banner();if(U)refresh()});
addEventListener('offline',banner);

// ---------- panneaux (Filtres, Réglages, Formulaire) ----------
let sheetFocus=null;
function openSheet(id,focusSel){sheetFocus=document.activeElement;$(id).hidden=false;document.body.style.overflow='hidden';const f=$(focusSel);if(f)f.focus()}
function closeSheet(id){if($(id).hidden)return;$(id).hidden=true;if($$('.sheetbg:not([hidden])').length===0)document.body.style.overflow='';if(sheetFocus&&sheetFocus.focus)sheetFocus.focus()}
const anySheet=()=>$$('.sheetbg:not([hidden])').length>0||!$('#ov').hidden;
addEventListener('keydown',e=>{
  if(e.key!=='Escape')return;
  if(!$('#ov').hidden){closeOv();return}
  if(!$('#esheet').hidden){closeSheet('#esheet');return}
  if(!$('#ssheet').hidden){closeSheet('#ssheet');return}
  if(!$('#nsheet').hidden){closeSheet('#nsheet');return}
  if(sel){quitSel();return}
  closeF();
});

// =====================================================================
// Filtres
// =====================================================================
function stepper(){
  $('#pers').textContent=S.p;
  $$('.stepper [data-d]').forEach(b=>{const d=+b.dataset.d;b.disabled=d>0?S.p>=12:S.p<=1});
}
$$('.stepper [data-d]').forEach(b=>b.addEventListener('click',()=>{S.p=Math.min(12,Math.max(1,S.p+(+b.dataset.d)));stepper();save();render()}));
// lit le panneau -> S
function readF(){
  S.fd=$$('#fdiff input:checked').map(i=>i.value);
  const t=document.querySelector('#ftime input:checked');S.tmax=t?+t.value:0;
  S.light=$('#onlyLight').checked;S.noBeef=$('#noBeef').checked;S.seasonal=$('#seasonal').checked;
  S.cuisines=$$('#cuis input:checked').map(i=>i.value);
  S.livres=$$('#fliv input:checked').map(i=>i.value);
}
// S -> panneau
function writeF(){
  $$('#fdiff input').forEach(i=>i.checked=S.fd.includes(i.value));
  $$('#ftime input').forEach(i=>i.checked=+i.value===(S.tmax||0));
  $('#onlyLight').checked=!!S.light;$('#noBeef').checked=!!S.noBeef;$('#seasonal').checked=!!S.seasonal;
  $$('#cuis input').forEach(i=>i.checked=S.cuisines.includes(i.value));
  livreChips();
}
// Puces « Livres de cuisine » du panneau Filtres : une par livre présent dans la base
function livreChips(){
  const livres=[...new Set(B.map(r=>r.livre).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'fr'));
  if(B.length)S.livres=S.livres.filter(l=>livres.includes(l));   // oublie un livre qui n a plus de recette
  $('#flivw').hidden=!livres.length;
  $('#fliv').innerHTML=livres.map(l=>`<label class="chip"><input type="checkbox" value="${esc(l)}"${S.livres.includes(l)?' checked':''}>${esc(l)}</label>`).join('');
}
let fDirty=false;
$('#cfg').addEventListener('change',()=>{readF();save();fDirty=true;$('#fsum').textContent=fsum()});
// résumé en une ligne sous le bouton « Filtres »
function fsum(){
  const cz=S.cuisines.length,parts=[`${S.p} pers.`];
  if(S.fd.length&&S.fd.length<3)parts.push(S.fd.map(k=>DL[k].toLowerCase()).join('/'));
  if(S.tmax)parts.push(`≤ ${S.tmax} min`);if(S.light)parts.push('léger');
  if(S.noBeef)parts.push('sans bœuf');if(S.seasonal)parts.push('de saison');if(cz)parts.push(`${cz} cuisine${cz>1?'s':''}`);
  const nl=S.livres.length;if(nl)parts.push(nl===1?'📖 '+S.livres[0]:`${nl} livres`);
  return parts.join(' · ');
}
function openF(){fDirty=false;openSheet('#fsheet','#fclose')}
// fermer le panneau applique aussi les filtres modifiés
function closeF(){if($('#fsheet').hidden)return;closeSheet('#fsheet');$('#fsum').textContent=fsum();if(fDirty)restartDeck()}
$('#fopen').addEventListener('click',openF);
$('#fclose').addEventListener('click',closeF);
$('#fsheet').addEventListener('click',e=>{if(e.target.id==='fsheet')closeF()});
$('#cfg').addEventListener('submit',e=>{e.preventDefault();fDirty=true;closeF();show('propositions')});
function restartDeck(){fDirty=false;Q=[];passed=[];hist2=[];$('#st2').textContent='';render();fillQ()}

// « Tout réinitialiser » (double appui) : filtres et sélection
let resetArm=null;
$('#reset').addEventListener('click',()=>{
  const b=$('#reset');
  if(!resetArm){b.textContent='Confirmer : tout effacer ?';resetArm=setTimeout(()=>{resetArm=null;b.textContent='Tout réinitialiser'},4000);return}
  clearTimeout(resetArm);resetArm=null;b.textContent='Tout réinitialiser';
  S=defaultS();save();writeF();stepper();bmsg('');renderOut();fDirty=true;closeF();show('propositions');
});

// =====================================================================
// 1. Choisir : pioche et cartes
// =====================================================================
// recettes qui passent les filtres
function basePool(){
  const fd=S.fd.length?S.fd:['facile','moyen','debr'],sea=saison();
  // les desserts ne sont jamais proposés en cartes à swiper (on les ajoute aux courses depuis Ma base)
  return B.filter(r=>r.categorie!=='dessert'&&fd.includes(r.difficulte)&&(!S.tmax||Number(r.temps_min)<=S.tmax)&&(!S.light||r.leger)
    &&(!S.noBeef||!r.boeuf)&&(!S.seasonal||(r.saisons||[]).includes(sea))&&(!S.cuisines.length||S.cuisines.includes(r.cuisine))&&(!S.livres.length||S.livres.includes(r.livre)));
}
// tire une recette au hasard, en évitant celles déjà présentes, les variantes d'un même plat (groupe) et les 15 dernières vues
function pickFromBase(current){
  const ids=new Set(current.map(x=>x.baseId)),titles=new Set(current.map(x=>x.titre));
  const groups=new Set(current.map(x=>(B.find(b=>b.id===x.baseId)||{}).groupe).filter(Boolean));
  let c=basePool().filter(r=>!ids.has(r.id)&&!titles.has(r.titre));if(!c.length)return null;
  const g=c.filter(r=>!r.groupe||!groups.has(r.groupe));if(g.length)c=g;
  const recent=new Set(hist().slice(0,15));const f=c.filter(r=>!recent.has(r.titre));if(f.length)c=f;
  const r=c[Math.floor(Math.random()*c.length)];
  return {id:'r'+(uid++),baseId:r.id,titre:r.titre,temps_min:r.temps_min};
}
function cardHTML(r,cls){
  const d=B.find(x=>x.id===r.baseId)||{};
  const ings=(d.ingredients||[]).filter(g=>!g.placard).map(g=>g.nom);
  const tags=[`<span>${esc(d.temps_min)} min</span>`,`<span>${esc(DL[d.difficulte]||d.difficulte)}</span>`];
  if(d.categorie)tags.push(`<span>${esc(cap(d.categorie))}</span>`);
  if(d.leger)tags.push('<span class="k">Léger</span>');
  return `<article class="card ${cls}" data-id="${esc(r.id)}">
    <div class="cband"><div><h3>${esc(d.titre||r.titre)}</h3>${d.livre?`<p class="clivre">📖 ${esc(livreTxt(d))}</p>`:''}</div></div>
    <div class="cbody"><div class="chipsm">${tags.join('')}</div>${d.description?`<p>${esc(d.description)}</p>`:''}
    ${ings.length?`<div><h4 style="margin:0 0 4px;font-size:13px;color:var(--tom)">Ingrédients</h4><p class="ingr">${ings.map(esc).join(' · ')}</p></div>`:''}
    <p class="ingr">Préparation ${esc(d.preparation_min)} min · cuisson ${esc(d.cuisson_min)} min · ${(d.etapes||[]).length} étape${(d.etapes||[]).length>1?'s':''}</p>
    ${d.astuce?`<div class="tip" style="margin:0">${esc(d.astuce)}</div>`:''}</div>
    <div class="stamp y">GARDÉE</div><div class="stamp n">PASSÉE</div></article>`;
}
function renderDeck(){
  const d=$('#deck');
  if(!Q.length){
    let msg;
    if(!B.length&&!baseLoaded)msg='<p style="margin:0">Chargement de ta base…</p>';
    else if(!B.length)msg='<div><p style="margin:0">Ta base de recettes est vide.</p><button class="btn lem" type="button" data-seed>Charger les recettes de départ</button></div>';
    else msg='<p style="margin:0">Aucune recette ne correspond à tes filtres.</p>';
    d.innerHTML=`<div class="dempty">${msg}</div>`;
  }else d.innerHTML=(Q[1]?cardHTML(Q[1],'under'):'')+cardHTML(Q[0],'front');
  $('#bNo').disabled=$('#bYes').disabled=!Q.length;$('#bUndo').disabled=!hist2.length;
  bindDrag();
}
function render(){
  const k=S.props.length;
  $('#count').textContent=k?`${k} gardée${k>1?'s':''}`:'Garde ou passe';
  $('#b-prop').textContent=k||'';
  $('#keptw').hidden=!k;$('#restart').hidden=!k&&!S.fiches.length;
  $('#kept').innerHTML=S.props.map(r=>`<div class="kp" data-id="${esc(r.id)}"><b>${esc(r.titre)}</b><span>${esc(r.temps_min)} min</span><button type="button" aria-label="Retirer ${esc(r.titre)}">✕</button></div>`).join('');
  $('#build').disabled=!k;$('#build').textContent=k?`Courses (${k}) →`:'Courses';
  $('#fsum').textContent=fsum();renderDeck();save();
}
// remplit la pile (2 cartes : celle du dessus et celle d'en dessous)
function fillQ(){
  while(Q.length<2){
    let p=pickFromBase([...S.props,...Q,...passed]);
    if(!p&&passed.length&&!Q.length){passed=[];$('#st2').textContent='Tu as vu toutes les recettes : je te repropose celles passées.';p=pickFromBase([...S.props,...Q])}
    if(!p)break;remember([p]);Q.push(p);
  }
  if(!Q.length&&B.length)$('#st2').textContent='Plus aucune recette de ta base avec ces filtres. Assouplis-les.';
  render();
}
function decide(keep){
  const r=Q.shift();if(!r)return;
  hist2.push({keep,r});
  if(keep){S.props.push(r);recAjout(r);Q=[]}else passed.push(r);   // après « garder », on repioche (groupes à éviter)
  $('#st2').textContent='';
  render();fillQ();
}
function swipeOut(keep){
  const c=document.querySelector('.card.front');if(!c){decide(keep);return}
  c.classList.add('anim');c.style.transform=`translateX(${keep?'':'-'}140%) rotate(${keep?18:-18}deg)`;c.style.opacity='0';
  c.querySelector(keep?'.stamp.y':'.stamp.n').style.opacity=1;
  setTimeout(()=>decide(keep),matchMedia('(prefers-reduced-motion:reduce)').matches?0:280);
}
// glisser la carte au doigt ou à la souris
// - le geste n'est pris en compte que s'il part à l'horizontale : un geste vertical fait défiler la page ou la carte ;
// - la carte part si elle a été glissée de SWIPE.distance (part de la largeur de la carte),
//   ou si le geste est rapide (« flick ») et fait au moins SWIPE.flickMin pixels ;
// - sur iPhone, une fois le geste horizontal reconnu, on empêche Safari de le transformer en défilement.
// Réglages du swipe : augmenter ces valeurs rend le geste plus long / moins sensible.
const SWIPE={distance:0.4,flickVitesse:0.6,flickMin:80};  // 40 % de la carte ; 0,6 px/ms ; 80 px
function bindDrag(){
  const c=document.querySelector('.card.front');if(!c)return;
  let x0=null,y0=0,dx=0,id=null,horiz=false,vert=false,lastX=0,lastT=0,vx=0;
  const sy=c.querySelector('.stamp.y'),sn=c.querySelector('.stamp.n');
  const seuil=()=>c.offsetWidth*SWIPE.distance;
  c.addEventListener('pointerdown',e=>{if(e.button>0)return;x0=lastX=e.clientX;y0=e.clientY;lastT=e.timeStamp;dx=0;vx=0;horiz=vert=false;id=e.pointerId;c.classList.remove('anim')});
  c.addEventListener('pointermove',e=>{
    if(x0===null||e.pointerId!==id||vert)return;dx=e.clientX-x0;const dy=e.clientY-y0;
    if(!horiz){
      if(Math.abs(dx)<6&&Math.abs(dy)<6)return;                 // on attend de connaître la direction
      if(Math.abs(dx)>Math.abs(dy)){horiz=true;try{c.setPointerCapture(id)}catch(_){}}
      else{vert=true;return}                                    // geste vertical : on laisse défiler
    }
    const dt=e.timeStamp-lastT;if(dt>0)vx=0.8*((e.clientX-lastX)/dt)+0.2*vx;lastX=e.clientX;lastT=e.timeStamp;
    c.style.transform=`translateX(${dx}px) rotate(${dx/18}deg)`;
    const k=seuil();sy.style.opacity=Math.max(0,Math.min(1,dx/k));sn.style.opacity=Math.max(0,Math.min(1,-dx/k));
  });
  // iPhone : bloque le défilement pendant un glissement horizontal
  c.addEventListener('touchmove',e=>{if(horiz&&e.cancelable)e.preventDefault()},{passive:false});
  const end=()=>{if(x0===null)return;x0=null;
    const flick=Math.abs(vx)>SWIPE.flickVitesse&&Math.abs(dx)>SWIPE.flickMin&&Math.sign(vx)===Math.sign(dx);
    if(horiz&&(Math.abs(dx)>seuil()||flick))swipeOut(dx>0);
    else{c.classList.add('anim');c.style.transform='';sy.style.opacity=0;sn.style.opacity=0}};
  c.addEventListener('pointerup',end);c.addEventListener('pointercancel',end);
}
$('#bYes').addEventListener('click',()=>swipeOut(true));
$('#bNo').addEventListener('click',()=>swipeOut(false));
$('#bUndo').addEventListener('click',()=>{
  const last=hist2.pop();if(!last)return;
  if(last.keep){S.props=S.props.filter(x=>x.id!==last.r.id);recRetrait(last.r.baseId,false)}else passed=passed.filter(x=>x.id!==last.r.id);
  Q.unshift(last.r);Q=Q.slice(0,2);render();
});
$('#kept').addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b)return;const id=b.closest('.kp').dataset.id;
  const p=S.props.find(x=>x.id===id);
  if(p&&S.fiches.some(f=>f.baseId===p.baseId)){retirerRecette(p.baseId);Q=[];fillQ();return}
  S.props=S.props.filter(x=>x.id!==id);if(p)recRetrait(p.baseId,false);hist2=hist2.filter(h=>h.r.id!==id);Q=[];render();fillQ();
});
// flèches du clavier sur ordinateur
addEventListener('keydown',e=>{
  if(!U||$('[data-panel=propositions]').hidden||anySheet()||/INPUT|TEXTAREA|SELECT/.test(e.target.tagName))return;
  if(e.key==='ArrowRight'&&!$('#bYes').disabled){e.preventDefault();swipeOut(true)}
  if(e.key==='ArrowLeft'&&!$('#bNo').disabled){e.preventDefault();swipeOut(false)}
});
// « ↺ Recommencer » (double appui) : vide la sélection, la liste et les fiches ; garde les filtres
let rsArm=null;
$('#restart').addEventListener('click',()=>{
  const b=$('#restart');
  if(!rsArm){b.textContent='Sûr ?';rsArm=setTimeout(()=>{rsArm=null;b.textContent='↺ Recommencer'},4000);return}
  clearTimeout(rsArm);rsArm=null;b.textContent='↺ Recommencer';
  S.props=[];S.fiches=[];S.checked={};S.extras=[];liste.envoyer({t:'reset'});bmsg('');renderOut();show('propositions');restartDeck();
});

// =====================================================================
// 2. Courses et 3. Fiches
// =====================================================================
// fiche d'une recette, quantités recalculées pour S.p personnes
function ficheFromBase(baseId,id){
  const d=B.find(x=>x.id===baseId);if(!d)return null;const k=S.p/(Number(d.portions)||4);
  return {id,baseId,titre:d.titre,description:d.description,portions:S.p,preparation_min:d.preparation_min,cuisson_min:d.cuisson_min,
    ingredients:(d.ingredients||[]).map(g=>({...g,quantite:scaleQ(g.quantite,g.unite,k)})),etapes:d.etapes||[],astuce:d.astuce||'',livre:d.livre||null,page:d.page||null};
}
$('#build').addEventListener('click',()=>{
  if(!S.props.length)return;
  // une recette absente de MA base (gardée par l'autre, ou supprimée) garde la fiche déjà dans la liste
  S.fiches=S.props.map(r=>{const f=ficheFromBase(r.baseId,ficheId(r.baseId));if(f)recAjout(r,f);
    return f||S.fiches.find(x=>x.baseId===r.baseId)}).filter(Boolean);
  if(!liste.liste())S.checked={};   // liste commune : on garde ce que l'autre a déjà coché
  bmsg(S.fiches.length===S.props.length?'':`${S.fiches.length} fiche(s) sur ${S.props.length} prêtes : une recette a peut-être été supprimée de ta base.`);
  save();renderOut();show('courses');
});
// depuis Ma base : ajoute une recette aux « Gardées » (ou l'en retire) et met la liste de courses et les fiches à jour
// tout de suite, sans repasser par « Courses → ». Les cases déjà cochées sont gardées.
function toggleCourses(baseId){
  const r=B.find(x=>x.id===baseId);if(!r)return;
  if(S.props.some(p=>p.baseId===baseId)){
    const gone=new Set(S.props.filter(p=>p.baseId===baseId).map(p=>p.id));
    S.props=S.props.filter(p=>!gone.has(p.id));hist2=hist2.filter(h=>!gone.has(h.r.id));
    S.fiches=S.fiches.filter(f=>f.baseId!==baseId);recRetrait(baseId);
  }else S.props.push({id:'r'+(uid++),baseId,titre:r.titre,temps_min:r.temps_min});
  coursesChanged([baseId]);
}
// sélection multiple : ajoute aux courses les recettes qui n'y sont pas encore ; renvoie le nombre ajouté
function addCourses(ids){
  const add=ids.map(id=>B.find(x=>x.id===id)).filter(r=>r&&!S.props.some(p=>p.baseId===r.id));
  add.forEach(r=>S.props.push({id:'r'+(uid++),baseId:r.id,titre:r.titre,temps_min:r.temps_min}));
  if(add.length)coursesChanged(add.map(r=>r.id));
  return add.length;
}
function coursesChanged(ids){
  // une fiche par recette gardée : on réutilise celles déjà prêtes, on crée les autres
  // les autres fiches ne bougent pas (même si l'autre a choisi un autre nombre de personnes) ; une recette
  // qui n'est pas dans ma base garde la fiche reçue
  S.fiches=S.props.map(p=>{const old=S.fiches.find(f=>f.baseId===p.baseId);
    if(old&&!ids.includes(p.baseId))return old;
    const f=ficheFromBase(p.baseId,ficheId(p.baseId));if(f)recAjout(p,f);return f||old}).filter(Boolean);
  save();
  Q=Q.filter(q=>!ids.includes(q.baseId));   // pas de carte à swiper pour une recette déjà gardée
  bmsg('');renderOut();renderBase();fillQ();
}
function renderOut(){
  const tous=merged(S.fiches),items=tous.filter(i=>!S.checked[cleRetire(i)]);
  const shop=items.filter(i=>!i.placard),pl=items.filter(i=>i.placard);
  const line=i=>{const k=i.nom+'|'+i.u;return `<label class="it" title="${esc([...i.src].join(', '))}"><input type="checkbox" data-k="${esc(k)}" ${S.checked[k]?'checked':''}><span>${esc(i.nom)}</span><em>${esc(i.disp||fmtQ(i.q,i.u))}</em></label>`};
  const xline=x=>{const k='x:'+x.id;return `<label class="it x"><input type="checkbox" data-k="${esc(k)}" ${S.checked[k]?'checked':''}><span>${esc(x.nom)}</span><button type="button" class="xdel" data-xdel="${esc(x.id)}" aria-label="Retirer ${esc(x.nom)}">✕</button></label>`};
  const grpx=RAYONS.map(r=>[r,shop.filter(i=>i.rayon===r).sort((a,b)=>a.nom.localeCompare(b.nom,'fr')),S.extras.filter(x=>x.rayon===r)]).filter(x=>x[1].length||x[2].length);
  const vide='<div class="empty" style="margin-top:12px">Garde des recettes dans « Choisir » puis appuie sur « Courses », ou ajoute un article ci-dessus.</div>';
  $('#list').innerHTML=S.fiches.length||S.extras.length?(grpx.map(([r,l,x])=>`<div class="aisle">${esc(r)}</div>${l.map(line).join('')}${x.map(xline).join('')}`).join('')+
    (pl.length?`<div class="aisle">À vérifier dans le placard</div>${pl.map(line).join('')}`:'')+
    (S.fiches.length?`<p class="small" style="margin-top:12px">Quantités pour ${S.fiches[0].portions} personne${S.fiches[0].portions>1?'s':''}, additionnées entre recettes. Coche au fil des rayons.</p>`:'')):vide;
  $('#copyList').hidden=!S.fiches.length&&!S.extras.length;
  $('#lrecs').hidden=!S.fiches.length;
  // bouton « Vider les cochés » et lien « Réafficher »
  const nCoche=items.filter(i=>S.checked[i.nom+'|'+i.u]).length+S.extras.filter(x=>S.checked['x:'+x.id]).length;
  const nRet=tous.length-items.length;
  $('#lclean').hidden=!nCoche&&!nRet;$('#vider').hidden=!nCoche;$('#reaff').hidden=!nRet;
  $('#vider').textContent=viderArm?`Confirmer : retirer ${nCoche} article${nCoche>1?'s':''} ?`:`🧹 Vider les cochés (${nCoche})`;
  $('#reaff').textContent=`Réafficher ${nRet} article${nRet>1?'s':''} retiré${nRet>1?'s':''}`;
  $('#lrecs').innerHTML=S.fiches.length?'<span>Pour :</span>'+S.fiches.map(f=>{const a=unArm===f.baseId;
    return `<span class="lrec${a?' arm':''}"><b>${esc(f.titre)}</b><button type="button" data-unfiche="${esc(f.baseId||'')}" aria-label="Retirer ${esc(f.titre)} de la liste">${a?'Retirer ?':'✕'}</button></span>`}).join(''):'';
  $('#toc').innerHTML=S.fiches.map(f=>`<a href="#${esc(f.id)}" data-toc="${esc(f.id)}">${esc(f.titre)}</a>`).join('');
  $('#b-cour').textContent=(shop.length+S.extras.length)||'';$('#b-fich').textContent=S.fiches.length||'';
  $('#fiches').innerHTML=S.fiches.length?S.fiches.map(f=>ficheHTML(f,f.id,'data-png')).join(''):'<div class="empty">Les fiches apparaîtront ici.</div>';
  $('#restart').hidden=!S.props.length&&!S.fiches.length&&!S.extras.length;
  renderShare();
}
// ---------- « Vider les cochés » ----------
// Les articles ajoutés à la main et cochés sont supprimés. Les ingrédients des recettes cochés sont masqués :
// la fiche garde l'ingrédient, mais il ne figure plus dans la liste. Le masquage est rangé avec les cases cochées,
// sous la clé « r:nom|unité|quantité » : il est donc partagé avec la liste commune, comme les coches.
// La quantité fait partie de la clé : si une recette ajoutée plus tard en demande davantage, l'article réapparaît.
function cleRetire(i){return 'r:'+i.nom+'|'+i.u+'|'+Math.round((Number(i.q)||0)*100)/100}
let viderArm=null;
function cocher(k,v){if(v)S.checked[k]=true;else delete S.checked[k];liste.envoyer({t:'coche',k,v})}
$('#vider').addEventListener('click',()=>{
  if(!viderArm){viderArm=setTimeout(()=>{viderArm=null;renderOut()},4000);renderOut();return}
  clearTimeout(viderArm);viderArm=null;
  let n=0;
  for(const i of merged(S.fiches)){const k=i.nom+'|'+i.u;if(S.checked[k]&&!S.checked[cleRetire(i)]){cocher(cleRetire(i),true);cocher(k,false);n++}}
  for(const x of S.extras.filter(x=>S.checked['x:'+x.id])){S.extras=S.extras.filter(y=>y.id!==x.id);delete S.checked['x:'+x.id];liste.envoyer({t:'extra-',id:x.id});n++}
  save();renderOut();bmsg(`${n} article${n>1?'s':''} retiré${n>1?'s':''} de la liste.`);
});
$('#reaff').addEventListener('click',()=>{
  for(const k of Object.keys(S.checked))if(k.startsWith('r:'))cocher(k,false);
  save();renderOut();bmsg('');
});
// ---------- Retirer une recette de la liste ----------
// Retire la recette des « Gardées », sa fiche, et ses ingrédients de la liste de courses : un ingrédient partagé
// avec une autre recette reste, avec la quantité recalculée. Avec une liste commune, les autres membres
// reçoivent la mise à jour (recRetrait).
function retirerRecette(baseId){
  const f=S.fiches.find(x=>x.baseId===baseId),titre=f?f.titre:((S.props.find(p=>p.baseId===baseId)||{}).titre||'');
  const avant=new Set(merged(S.fiches).map(i=>i.nom+'|'+i.u));
  const gone=new Set(S.props.filter(p=>p.baseId===baseId).map(p=>p.id));
  S.props=S.props.filter(p=>!gone.has(p.id));hist2=hist2.filter(h=>!gone.has(h.r.id));
  S.fiches=S.fiches.filter(x=>x.baseId!==baseId);recRetrait(baseId);
  // cases cochées des articles qui ont disparu de la liste : on les oublie (sinon ils reviendraient déjà cochés)
  const apres=new Set(merged(S.fiches).map(i=>i.nom+'|'+i.u));
  for(const k of avant)if(!apres.has(k)&&S.checked[k]){delete S.checked[k];liste.envoyer({t:'coche',k,v:false})}
  save();renderOut();renderBase();render();
  bmsg(titre?`« ${titre} » retirée : sa fiche et ses ingrédients ne sont plus dans la liste.`:'');
}
// double appui : 1er appui « Retirer ? », 2e appui (dans les 4 s) retire
let unArm=null,unArmT=null;
function unficheClick(e){
  const b=e.target.closest('[data-unfiche]');if(!b)return false;e.preventDefault();
  const id=b.dataset.unfiche;if(!id)return true;
  if(unArm!==id){
    unArm=id;clearTimeout(unArmT);unArmT=setTimeout(()=>{unArm=null;renderOut()},4000);
    renderOut();
    // l'onglet Fiches : le bouton de la fiche change de texte
    const fb=document.querySelector(`#fiches [data-unfiche="${CSS.escape(id)}"]`);if(fb)fb.textContent='Confirmer : retirer ?';
    return true;
  }
  clearTimeout(unArmT);unArm=null;retirerRecette(id);return true;
}
$('#lrecs').addEventListener('click',unficheClick);
// HTML d'une fiche (onglet Fiches, et « Voir » dans Ma base)
function ficheHTML(f,id,pngAttr,inBase){
  const body=`${inBase&&f.description?`<p style="margin:0 0 8px">${esc(f.description)}</p>`:''}
    <div class="meta" style="margin-top:8px"><span><b>${esc(f.portions||4)}</b> pers.</span><span>Préparation <b>${esc(f.preparation_min)}</b> min</span><span>Cuisson <b>${esc(f.cuisson_min)}</b> min</span>${f.livre?`<span>📖 ${esc(livreTxt(f))}</span>`:''}</div>
    <div class="cols">
      <div><h4>Ingrédients</h4><ul>${(f.ingredients||[]).map(g=>`<li>${esc(fmtQ(Number(g.quantite)||0,g.unite))} ${esc(g.nom)}</li>`).join('')}</ul></div>
      <div><h4>Étapes</h4><ol>${(f.etapes||[]).map(s=>`<li>${esc(s)}</li>`).join('')}</ol></div>
    </div>
    ${f.astuce?`<div class="tip"><b>Astuce :</b> ${esc(f.astuce)}</div>`:''}
    <div class="row" style="margin-top:14px"><button class="btn ghost" ${pngAttr}="${esc(id)}" type="button" style="min-height:44px;padding:8px 14px;font-size:14px">Télécharger en image (PNG)</button>${inBase?'':`<button class="btn ghost" data-unfiche="${esc(f.baseId||'')}" type="button" style="min-height:44px;padding:8px 14px;font-size:14px;color:var(--tom)">Retirer de la liste</button>`}<span class="small" data-out="${esc(id)}"></span></div>`;
  return inBase?`<div class="fiche">${body}</div>`:`<article class="fiche" id="${esc(id)}"><h3 style="font-size:26px">${esc(f.titre)}</h3>${body}</article>`;
}
$('#toc').addEventListener('click',e=>{const a=e.target.closest('[data-toc]');if(!a)return;e.preventDefault();
  const el=document.getElementById(a.dataset.toc);if(el)el.scrollIntoView({behavior:'smooth',block:'start'})});
$('#list').addEventListener('change',e=>{const k=e.target.dataset.k;if(!k)return;
  if(e.target.checked)S.checked[k]=true;else delete S.checked[k];
  save();liste.envoyer({t:'coche',k,v:e.target.checked});renderShare()});
// ✕ d'un article ajouté à la main
$('#list').addEventListener('click',e=>{const b=e.target.closest('[data-xdel]');if(!b)return;e.preventDefault();
  const id=b.dataset.xdel;S.extras=S.extras.filter(x=>x.id!==id);delete S.checked['x:'+id];
  save();liste.envoyer({t:'extra-',id});renderOut()});

// ---------- Ajouter un article à la main (papier toilette, lessive…) ----------
// Le rayon est deviné pendant la frappe (dictionnaire de courses.js) ; on peut le changer avant d'ajouter.
$('#xray').innerHTML=RAYONS.map(r=>`<option>${esc(r)}</option>`).join('');$('#xray').value='Autre';
let xrayManuel=false;
$('#xnom').addEventListener('input',()=>{if(!xrayManuel)$('#xray').value=devineRayon($('#xnom').value)});
$('#xray').addEventListener('change',()=>{xrayManuel=true});
$('#xadd').addEventListener('submit',e=>{
  e.preventDefault();const nom=$('#xnom').value.trim().slice(0,60);if(!nom)return;
  const item={id:Date.now().toString(36)+Math.random().toString(36).slice(2,6),nom,rayon:$('#xray').value};
  S.extras.push(item);save();liste.envoyer({t:'extra+',item});renderOut();
  $('#xnom').value='';$('#xray').value='Autre';xrayManuel=false;$('#xnom').focus();
  $('#xst').textContent=`« ${nom} » ajouté au rayon ${item.rayon}.`;
});
$('#copyList').addEventListener('click',async()=>{
  const out=$('#cpl');
  try{await navigator.clipboard.writeText(listText(S.fiches,S.fiches[0]?S.fiches[0].portions:S.p,S.extras,i=>!!S.checked[cleRetire(i)]));out.textContent='Copié ✓'}
  catch(e){out.textContent='Copie refusée par le navigateur.'}
  setTimeout(()=>out.textContent='',2500);
});

// ---------- image PNG d'une fiche ----------
async function pngFor(f,b,out){
  b.disabled=true;out.textContent='Création de l\'image…';
  try{
    const blob=await fichePng(f);if(!blob)throw new Error("L'image n'a pas pu être créée.");
    const r=await saveFile(blob,slugify(f.titre)+'.png');
    out.textContent=r==='annule'?'':r==='partage'?'':'Image téléchargée ✓';
  }catch(err){
    // dernier recours : afficher l'image pour un appui long « Enregistrer »
    try{showOv(await fichePng(f),f.titre);out.textContent=''}catch(_){out.textContent='Erreur pendant la création de l\'image.'}
  }
  b.disabled=false;setTimeout(()=>{if(out.textContent.endsWith('✓'))out.textContent=''},3000);
}
function showOv(blob,title){const o=$('#ov'),img=o.querySelector('img');img.src=URL.createObjectURL(blob);img.alt=title;o.hidden=false;o.querySelector('button').focus()}
function closeOv(){const o=$('#ov');o.hidden=true;URL.revokeObjectURL(o.querySelector('img').src)}
$('#ov').addEventListener('click',e=>{if(e.target.id==='ov'||e.target.closest('button'))closeOv()});
$('#fiches').addEventListener('click',async e=>{
  if(unficheClick(e))return;
  const b=e.target.closest('[data-png]');if(!b)return;const f=S.fiches.find(x=>x.id===b.dataset.png);if(!f)return;
  await pngFor(f,b,document.querySelector(`[data-out="${CSS.escape(f.id)}"]`));
});

// =====================================================================
// ★ Ma base
// =====================================================================
let bOpen=null,bDel=null,bDelT=null;
// filtres de Ma base : une valeur par famille ('' = pas de filtre)
const BF={liv:'',tp:'',cat:'',cu:''};
const CATICO={plat:'🍲',salade:'🥗',soupe:'🥣',quiche:'🥧',bowl:'🥙',brunch:'🍳',dessert:'🍰'};
const CATPL={plat:'Plats',salade:'Salades',soupe:'Soupes',quiche:'Quiches',bowl:'Bowls',brunch:'Brunchs',dessert:'Desserts'};
const TPL={'30':'≤ 30 min','45':'≤ 45 min','60':'+ de 45 min'};
// rangée de puces : livres, temps, catégories, cuisines
function renderPills(){
  const uniq=k=>[...new Set(B.map(r=>r[k]).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'fr'));
  const fam={liv:uniq('livre'),tp:['30','45','60'],cat:uniq('categorie'),cu:uniq('cuisine')};
  for(const k in BF)if(BF[k]&&!fam[k].includes(BF[k]))BF[k]='';   // valeur disparue de la base : on l'oublie
  const lab={tp:v=>TPL[v],liv:v=>'📖 '+v,cat:v=>(CATICO[v]||'')+' '+cap(v),cu:v=>CZ[v]||v};
  const box=$('#bpills'),x=box.scrollLeft;
  box.innerHTML=Object.keys(fam).filter(k=>fam[k].length).map(k=>`<span class="bgrp">${fam[k].map(v=>
    `<button type="button" class="pill" data-f="${k}" data-v="${esc(v)}" aria-pressed="${BF[k]===v}">${esc(lab[k](v))}</button>`).join('')}</span>`).join('');
  box.scrollLeft=x;
}
$('#bpills').addEventListener('click',e=>{const p=e.target.closest('.pill');if(!p)return;
  const k=p.dataset.f;BF[k]=BF[k]===p.dataset.v?'':p.dataset.v;renderBase()});
function renderBase(){
  livreChips();renderPills();renderRecus();
  const q=norm($('#bq').value),{tp,liv,cat,cu}=BF;
  const list=B.filter(r=>(!cat||r.categorie===cat)&&(!cu||r.cuisine===cu)&&
    (!tp||(tp==='60'?Number(r.temps_min)>45:Number(r.temps_min)<=Number(tp)))&&
    (!liv||r.livre===liv)&&
    (!q||norm(r.titre+' '+(r.livre||'')+' '+(r.ingredients||[]).map(g=>g.nom).join(' ')).includes(q)))
    .sort((a,b)=>(a.groupe||'').localeCompare(b.groupe||'','fr')||a.titre.localeCompare(b.titre,'fr'));
  $('#bcount').textContent=!B.length?(baseLoaded?'La base est vide.':'Chargement…'):
    `${B.length} recette${B.length>1?'s':''}${list.length!==B.length?` · ${list.length} affichée${list.length>1?'s':''}`:''}`;
  // barre de progression de la validation
  // (pas de compteur sur l'onglet « Mes recettes » : le nombre est sous le titre, et l'onglet doit tenir sur un petit iPhone)
  $('#bseed').hidden=!(baseLoaded&&!B.length);
  $('#bsel').hidden=!B.length&&!sel;
  // une section par catégorie, dans l'ordre de store.CATEGORIES (les catégories inconnues à la fin)
  bShown=list;
  if(sel)for(const id of sel)if(!B.find(r=>r.id===id))sel.delete(id);   // recette supprimée entre-temps
  $('#blist').classList.toggle('picking',!!sel);renderSelBar();
  const ord=c=>{const i=store.CATEGORIES.indexOf(c);return i<0?99:i};
  const secs=[...new Set(list.map(r=>r.categorie||''))].sort((a,b)=>ord(a)-ord(b)||a.localeCompare(b,'fr'));
  $('#blist').innerHTML=list.length?secs.map(c=>{const rs=list.filter(r=>(r.categorie||'')===c);
    return `<section class="bsec"><h3 class="bsech"><span aria-hidden="true">${CATICO[c]||'🍽️'}</span> ${esc(CATPL[c]||cap(c)||'Autres')} <small>${rs.length}</small></h3>
    ${rs.map(rowHTML).join('')}</section>`}).join(''):(B.length?'<div class="empty">Aucune recette ne correspond à ces filtres.</div>':'');
}
// une ligne de recette (et sa fiche si elle est ouverte)
function rowHTML(r){const inc=S.props.some(p=>p.baseId===r.id),picked=!!sel&&sel.has(r.id),open=!sel&&bOpen===r.id;
    const meta=[`${esc(r.temps_min)} min`,esc(DL[r.difficulte]||r.difficulte),esc(CZ[r.cuisine]||r.cuisine)].join(' · ');
    const tags=(r.livre?`<span class="tag l">📖 ${esc(livreTxt(r))}</span>`:'')+(r.leger?'<span class="tag v">Léger</span>':'')+
      (r.vegetarien?'<span class="tag v">Végétarien</span>':'')+(r.groupe?`<span class="tag">${esc(r.groupe)}</span>`:'');
    return `
  <article class="brow${open?' open':''}${inc?' inc':''}${picked?' sel':''}" data-bid="${esc(r.id)}">
    <div class="bhead">
    ${sel?`<button type="button" class="bline" data-b="pick" aria-pressed="${picked}"><span class="bchk" aria-hidden="true">✓</span>`
    :`<button type="button" class="bline" data-b="see" aria-expanded="${open}">`}
      ${r.photo?`<img class="bph" src="${esc(r.photo)}" alt="" loading="lazy" decoding="async" crossorigin="anonymous">`:''}
      <span class="bmain"><span class="btit">${esc(r.titre)}</span><span class="bmeta">${meta}</span>${tags?`<span class="btags">${tags}</span>`:''}</span>
    </button>
    ${sel?'':`<button type="button" class="bcart" data-b="cart" aria-pressed="${inc}" aria-label="${inc?'Retirer des courses':'Ajouter aux courses'} : ${esc(r.titre)}">${inc?'✓':'＋'}<span aria-hidden="true">🛒</span></button>`}
    </div>
    ${open?`${ficheHTML(r,r.id,'data-bpng',true)}
    <div class="bacts">
      <button type="button" data-b="cart" aria-pressed="${inc}">${inc?'✓ Dans les courses':'🛒 Ajouter aux courses'}</button>
      <button type="button" data-b="edit">Modifier</button>
      <button type="button" data-b="send">📤 Envoyer</button>
      <button type="button" data-b="photo">📷 ${r.photo?'Changer la photo':'Ajouter une photo'}</button>
      ${r.photo?'<button type="button" data-b="nophoto">Retirer la photo</button>':''}
      <button type="button" data-b="del" class="danger">${bDel===r.id?'Confirmer la suppression ?':'Supprimer'}</button></div>`:''}
  </article>`;
}
$('#bq').addEventListener('input',renderBase);
// après une modification de la base : tout redessiner, et repiocher si une carte affichée n'existe plus
function baseChanged(){
  renderBase();
  if(Q.some(q=>!B.find(b=>b.id===q.baseId))){Q=[];fillQ()}else render();
}
$('#blist').addEventListener('click',async e=>{
  const pb=e.target.closest('[data-bpng]');
  if(pb){const r=B.find(x=>x.id===pb.dataset.bpng);if(!r)return;await pngFor(r,pb,document.querySelector(`#blist [data-out="${CSS.escape(r.id)}"]`));return}
  const b=e.target.closest('button[data-b]');if(!b)return;const id=b.closest('.brow').dataset.bid,r=B.find(x=>x.id===id);if(!r)return;
  const act=b.dataset.b,st=$('#bst');
  if(lpFired){lpFired=false;return}   // clic qui suit un appui long : déjà traité
  if(act==='pick'){sel.has(id)?sel.delete(id):sel.add(id);renderBase();return}
  if(act==='see'){bOpen=bOpen===id?null:id;renderBase();return}
  if(act==='cart'){toggleCourses(id);return}
  if(act==='photo'){pickPhoto(id);return}
  if(act==='send'){openSend([r]);return}
  if(act==='edit'){openEditor(r);return}
  try{
    if(act==='nophoto'){b.disabled=true;await store.removePhoto(U.id,B,id)}
    if(act==='del'){
      if(bDel!==id){bDel=id;clearTimeout(bDelT);bDelT=setTimeout(()=>{bDel=null;renderBase()},4000);renderBase();return}
      bDel=null;clearTimeout(bDelT);await store.removeRecette(U.id,B,id);
    }
    st.textContent='';st.className='status';baseChanged();
  }catch(err){b.disabled=false;st.textContent=store.errText(err);st.className='status err'}
});

// ---------- Sélection multiple (Mes recettes) ----------
function enterSel(id){
  sel=new Set(id?[id]:[]);bOpen=null;bDel=null;
  $('#bsel').textContent='Annuler';$('#bsel').setAttribute('aria-pressed','true');$('#bst').textContent='';
  renderBase();
}
function quitSel(){
  sel=null;$('#bsel').textContent='Sélectionner';$('#bsel').setAttribute('aria-pressed','false');
  renderBase();
}
function renderSelBar(){
  const bar=$('#bselbar');bar.hidden=!sel;if(!sel)return;
  const n=sel.size,all=bShown.length>0&&bShown.every(r=>sel.has(r.id));
  $('#bseln').textContent=n?`${n} sélectionnée${n>1?'s':''}`:'Touche les recettes à choisir';
  $('#bselall').textContent=all?'Tout désélectionner':`Tout sélectionner${bShown.length!==B.length?` (${bShown.length})`:''}`;
  $('#bselall').hidden=!bShown.length;
  const todo=[...sel].filter(id=>!S.props.some(p=>p.baseId===id)).length;
  $('#bselcart').disabled=!todo;$('#bselcart').textContent=n&&!todo?'✓ Déjà aux courses':'🛒 Aux courses';
  $('#bselsend').disabled=!n;
}
$('#bsel').addEventListener('click',()=>sel?quitSel():enterSel());
$('#bselall').addEventListener('click',()=>{
  const all=bShown.every(r=>sel.has(r.id));
  bShown.forEach(r=>all?sel.delete(r.id):sel.add(r.id));renderBase();
});
$('#bselcart').addEventListener('click',()=>{
  const n=addCourses([...sel]),st=$('#bst');quitSel();
  st.className='status';st.textContent=n?`${n} recette${n>1?'s':''} ajoutée${n>1?'s':''} aux courses ✓`:'';
});
$('#bselsend').addEventListener('click',()=>{
  const list=B.filter(r=>sel.has(r.id));if(list.length)openSend(list);
});
// appui long sur une ligne : entre en mode sélection avec cette recette cochée
let lpT=null,lpFired=false,lpXY=null;
$('#blist').addEventListener('pointerdown',e=>{
  const l=e.target.closest('.bline');lpFired=false;if(!l||sel||e.button>0)return;
  lpXY=[e.clientX,e.clientY];clearTimeout(lpT);
  lpT=setTimeout(()=>{lpT=null;lpFired=true;enterSel(l.closest('.brow').dataset.bid);if(navigator.vibrate)navigator.vibrate(15)},500);
});
$('#blist').addEventListener('pointermove',e=>{if(lpT&&lpXY&&Math.hypot(e.clientX-lpXY[0],e.clientY-lpXY[1])>10){clearTimeout(lpT);lpT=null}});
['pointerup','pointercancel'].forEach(t=>$('#blist').addEventListener(t,()=>{clearTimeout(lpT);lpT=null}));
$('#blist').addEventListener('contextmenu',e=>{if(e.target.closest('.bline'))e.preventDefault()});

// ---------- Envoyer des recettes à un autre compte ----------
let nList=null;
function openSend(list){
  nList=list;const n=list.length,max=6;
  $('#ntitle').textContent=n>1?`Envoyer ${n} recettes`:'Envoyer une recette';
  $('#nwhat').innerHTML=n===1?`« <b>${esc(list[0].titre)}</b> »`
    :list.slice(0,max).map(r=>`« <b>${esc(r.titre)}</b> »`).join(', ')+(n>max?` et ${n-max} autre${n-max>1?'s':''}`:'');
  // adresses proposées : les membres de la liste commune, puis les derniers destinataires
  const L=liste.liste(),sugg=[...new Set([...(L?L.membres:[]),...envois.destinataires(U.id)])].filter(envois.emailOk);
  $('#nsugg').innerHTML=sugg.map(e=>`<button type="button" class="pill" data-em="${esc(e)}">${esc(e)}</button>`).join('');
  $('#nemail').value=sugg.length===1?sugg[0]:'';
  $('#nst').textContent='';$('#nst').className='status';$('#nsend').disabled=false;$('#ncancel').textContent='Annuler';
  openSheet('#nsheet','#nemail');
}
$('#nsugg').addEventListener('click',e=>{const b=e.target.closest('[data-em]');if(b)$('#nemail').value=b.dataset.em});
$('#nclose').addEventListener('click',()=>closeSheet('#nsheet'));
$('#ncancel').addEventListener('click',()=>closeSheet('#nsheet'));
$('#nsheet').addEventListener('click',e=>{if(e.target.id==='nsheet')closeSheet('#nsheet')});
$('#nform').addEventListener('submit',async e=>{
  e.preventDefault();if(!nList)return;const st=$('#nst');
  const em=$('#nemail').value.trim().toLowerCase();
  if(!envois.emailOk(em)){st.textContent='Indique une adresse e-mail valide.';st.className='status err';return}
  if(em===String(U.email||'').toLowerCase()){st.textContent="C'est ton adresse : indique celle de l'autre compte.";st.className='status err';return}
  const list=nList;
  $('#nsend').disabled=true;st.className='status';st.textContent='Envoi…';
  try{
    await envois.envoyer(U.id,list,em);
    const n=list.length;
    st.textContent=`${n>1?n+' recettes envoyées':'Recette envoyée'} ✓ Si ce compte existe, il ${n>1?'les':'la'} verra dans « Mes recettes » à sa prochaine ouverture.`;
    $('#ncancel').textContent='Fermer';
    if(sel)quitSel();
  }catch(err){st.textContent=store.errText(err);st.className='status err';$('#nsend').disabled=false}
});

// ---------- Recettes reçues d'autres comptes ----------
let recusL=[];
async function chargerRecus(){
  if(!U)return;
  try{const d=await envois.recus(U.email);if(d)recusL=d}catch(e){/* hors ligne, ou table pas encore créée */}
  renderRecus();
}
function renderRecus(){
  const box=$('#binbox'),n=recusL.length;
  box.hidden=!n;$('[data-tab=base]').classList.toggle('dot',n>0);
  if(!n){box.innerHTML='';return}
  const froms=[...new Set(recusL.map(x=>x.de_email))],nNew=recusL.filter(x=>!envois.doublon(B,x.recette)).length;
  box.innerHTML=`<div class="ihead"><div><b>📥 ${n} recette${n>1?'s':''} reçue${n>1?'s':''}</b><span class="small"> de ${froms.map(esc).join(', ')}</span></div>
    ${n>1&&nNew?`<button class="btn bas" type="button" data-i="all">Tout ajouter${nNew<n?` (${nNew} nouvelle${nNew>1?'s':''})`:''}</button>`:''}</div>`+
    recusL.map(x=>{const r=x.recette||{},d=envois.doublon(B,r);
      const info=[r.temps_min?r.temps_min+' min':'',r.livre?'📖 '+r.livre+(r.page?', p. '+r.page:''):''].filter(Boolean).join(' · ');
      return `<div class="irow" data-iid="${esc(x.id)}">
      ${r.photo?`<img class="bph" src="${esc(r.photo)}" alt="" loading="lazy" crossorigin="anonymous">`:''}
      <div class="imain"><b>${esc(r.titre)}</b><span class="small">${esc(info)}${d?`${info?' · ':''}<span class="idup">Déjà dans tes recettes</span>`:''}</span></div>
      <div class="iacts">${d?'<button type="button" data-i="add">Remplacer</button>':'<button type="button" class="ok" data-i="add">Ajouter</button>'}<button type="button" data-i="skip">Ignorer</button></div></div>`}).join('');
}
$('#binbox').addEventListener('click',async e=>{
  const b=e.target.closest('[data-i]');if(!b)return;const act=b.dataset.i,row=b.closest('[data-iid]');
  // « Tout ajouter » : seulement les nouvelles (les doublons attendent un choix Remplacer / Ignorer)
  const todo=act==='all'?recusL.filter(x=>!envois.doublon(B,x.recette)):recusL.filter(x=>row&&x.id===row.dataset.iid);
  $$('#binbox button').forEach(x=>x.disabled=true);const st=$('#bst');st.className='status';st.textContent='Un instant…';
  let ok=0,err=null;
  for(const x of todo){
    try{if(act==='skip')await envois.supprimer(x.id);else{await envois.accepter(U.id,B,x);ok++}recusL=recusL.filter(y=>y.id!==x.id)}
    catch(er){err=er;break}
  }
  st.textContent=err?store.errText(err):ok?`${ok} recette${ok>1?'s':''} ajoutée${ok>1?'s':''} ✓`:'';if(err)st.className='status err';
  if(ok){baseLoaded=true;baseChanged();if(!Q.length)fillQ()}
  renderRecus();
});
document.addEventListener('visibilitychange',()=>{if(U&&document.visibilityState==='visible')chargerRecus()});

// ---------- Exporter (JSON) ----------
$('#bexport').addEventListener('click',async()=>{
  const out=$('#sexst');if(!B.length){out.textContent='La base est vide.';return}
  const blob=new Blob([store.exportJSON(B)],{type:'application/json'});
  try{const r=await saveFile(blob,`recettes-${new Date().toISOString().slice(0,10)}.json`);
    out.textContent=r==='annule'?'Export annulé.':`${B.length} recettes exportées ✓`}
  catch(e){out.textContent='Export impossible ici.'}
});

// ---------- Importer (JSON), avec confirmation ----------
let pending=null;   // recettes lues dans le fichier, en attente de confirmation
// le bouton est dans les Réglages (et dans l'encadré « base vide ») ; la confirmation s'affiche dans Ma base
const pickFile=()=>{$('#bfile').value='';$('#bfile').click()};
$('#bimport').addEventListener('click',pickFile);
$('#bseed').addEventListener('click',e=>{if(e.target.closest('[data-pick]'))pickFile()});
$('#bfile').addEventListener('change',async()=>{
  const file=$('#bfile').files[0];if(!file)return;
  const box=$('#bconfirm');
  closeSheet('#ssheet');show('base');
  try{
    const list=store.parseExport(await file.text());
    const have=new Set(B.map(r=>r.id)),slugs=list.map(r=>store.clean(r).id);
    const nouv=new Set(slugs.filter(s=>!have.has(s))).size;
    pending=list;
    box.innerHTML=`<p style="margin:0"><b>${esc(file.name)}</b> : ${list.length} recette${list.length>1?'s':''}, dont <b>${nouv}</b> nouvelle${nouv>1?'s':''} et ${list.length-nouv} déjà présente${list.length-nouv>1?'s':''} (ignorée${list.length-nouv>1?'s':''}).</p>
      <div class="row">${nouv?`<button class="btn lem" type="button" data-imp="go">Importer ${nouv} recette${nouv>1?'s':''}</button>`:''}<button class="btn ghost" type="button" data-imp="no">${nouv?'Annuler':'Fermer'}</button></div>`;
  }catch(err){pending=null;box.innerHTML=`<p style="margin:0" class="status err">${esc(err.message)}</p><div class="row"><button class="btn ghost" type="button" data-imp="no">Fermer</button></div>`}
  box.hidden=false;box.scrollIntoView({block:'nearest'});
});
$('#bconfirm').addEventListener('click',async e=>{
  const b=e.target.closest('[data-imp]');if(!b)return;const box=$('#bconfirm');
  if(b.dataset.imp==='no'){pending=null;box.hidden=true;return}
  b.disabled=true;b.textContent='Import en cours…';
  try{
    const r=await store.importRecettes(U.id,B,pending);
    box.hidden=true;pending=null;
    $('#bexst').textContent=`${r.importees} importée${r.importees>1?'s':''}, ${r.presentes} déjà présente${r.presentes>1?'s':''}.`;
    baseLoaded=true;baseChanged();if(!Q.length)fillQ();
  }catch(err){b.disabled=false;b.textContent='Réessayer';$('#bexst').textContent=store.errText(err)}
});

// ---------- Recettes de départ (base vide) ----------
document.addEventListener('click',async e=>{
  const b=e.target.closest('[data-seed]');if(!b)return;
  b.disabled=true;const old=b.textContent;b.textContent='Chargement…';
  try{
    const r=await store.importRecettes(U.id,B,await store.recettesDepart(),'a_valider');
    $('#bexst').textContent=`${r.importees} recettes de départ ajoutées.`;
    baseLoaded=true;baseChanged();restartDeck();
  }catch(err){b.disabled=false;b.textContent=old;$('#bexst').textContent=store.errText(err);$('#st2').textContent=store.errText(err)}
});

// =====================================================================
// Formulaire : ajouter / modifier une recette
// =====================================================================
let edId=null;   // slug de la recette modifiée, null = nouvelle recette
const ed=$('#ed');
ed.categorie.innerHTML=store.CATEGORIES.map(v=>`<option value="${v}">${cap(v)}</option>`).join('');
ed.cuisine.innerHTML=store.CUISINES.map(v=>`<option value="${v}">${CZ[v]}</option>`).join('');
function ingRow(g){
  g=g||{nom:'',quantite:'',unite:'pièce',rayon:'Fruits et légumes',placard:false};
  const units=UNITES.includes(g.unite)?UNITES:[...UNITES,g.unite];
  const div=document.createElement('div');div.className='ei';
  div.innerHTML=`<input class="n" data-i="nom" placeholder="Ingrédient (ex. carotte)" aria-label="Ingrédient" value="${esc(g.nom)}">
    <input data-i="quantite" type="number" inputmode="decimal" step="any" min="0" placeholder="Quantité" aria-label="Quantité" value="${esc(g.quantite)}">
    <select data-i="unite" aria-label="Unité">${units.map(u=>`<option${u===g.unite?' selected':''}>${esc(u)}</option>`).join('')}</select>
    <div class="rx"><select data-i="rayon" aria-label="Rayon">${RAYONS.map(r=>`<option${r===g.rayon?' selected':''}>${esc(r)}</option>`).join('')}</select>
    <label class="pl"><input type="checkbox" data-i="placard"${g.placard?' checked':''}>Placard</label>
    <button class="del" type="button" data-del aria-label="Retirer cet ingrédient">✕</button></div>`;
  return div;
}
function stepRow(t){
  const li=document.createElement('li');
  li.innerHTML=`<div><textarea rows="2" aria-label="Étape" placeholder="Décris l'étape…">${esc(t||'')}</textarea><button class="del" type="button" data-del aria-label="Retirer cette étape">✕</button></div>`;
  return li;
}
$('#eaddi').addEventListener('click',()=>{const r=ingRow();$('#eings').appendChild(r);r.querySelector('input').focus()});
$('#eadds').addEventListener('click',()=>{const r=stepRow();$('#esteps').appendChild(r);r.querySelector('textarea').focus()});
ed.addEventListener('click',e=>{const d=e.target.closest('[data-del]');if(d)d.closest('.ei,li').remove()});
function openEditor(r){
  edId=r?r.id:null;
  edPh={cur:r&&r.photo||null,blob:null,remove:false};renderEdPh();
  $('#etitle').textContent=r?'Modifier la recette':'Nouvelle recette';
  r=r||{titre:'',description:'',categorie:'plat',cuisine:'francaise',difficulte:'facile',portions:4,preparation_min:10,cuisson_min:20,
    leger:false,vegetarien:false,boeuf:false,saisons:[],ingredients:[],etapes:[],astuce:'',groupe:'',source:'Ajout perso',livre:'',page:''};
  for(const k of ['titre','description','categorie','cuisine','difficulte','portions','preparation_min','cuisson_min','astuce','groupe','source','livre','page'])ed[k].value=r[k]??'';
  // propose les livres déjà saisis (évite « Ottolenghi » et « ottolenghi simple » en double)
  $('#livres').innerHTML=[...new Set(B.map(x=>x.livre).filter(Boolean))].sort().map(l=>`<option value="${esc(l)}">`).join('');
  for(const k of ['leger','vegetarien','boeuf'])ed[k].checked=!!r[k];
  $$('#ed [name=saison]').forEach(i=>i.checked=(r.saisons||[]).includes(i.value));
  $('#eings').replaceChildren(...(r.ingredients.length?r.ingredients:[null]).map(ingRow));
  $('#esteps').replaceChildren(...(r.etapes.length?r.etapes:['']).map(stepRow));
  $('#est').textContent='';$('#est').className='status';
  openSheet('#esheet','#ed [name=titre]');
}
$('#badd').addEventListener('click',()=>openEditor(null));
$('#eclose').addEventListener('click',()=>closeSheet('#esheet'));
$('#ecancel').addEventListener('click',()=>closeSheet('#esheet'));
// ---------- Photos ----------
// photo choisie dans le formulaire : envoyée seulement à l'enregistrement
let edPh={cur:null,blob:null,remove:false},edPhUrl=null,phFor=null;
function renderEdPh(){
  if(edPhUrl){URL.revokeObjectURL(edPhUrl);edPhUrl=null}
  if(edPh.blob)edPhUrl=URL.createObjectURL(edPh.blob);
  const src=edPhUrl||(!edPh.remove&&edPh.cur);
  $('#eph').innerHTML=src?`<img src="${esc(src)}" alt="" crossorigin="anonymous">`:'📷';
  $('#ephb').textContent=src?'Changer la photo':'Choisir une photo';$('#ephx').hidden=!src;
}
$('#ephb').addEventListener('click',()=>pickPhoto('ed'));
$('#ephx').addEventListener('click',()=>{edPh.blob=null;edPh.remove=true;renderEdPh()});
function pickPhoto(target){phFor=target;$('#phfile').value='';$('#phfile').click()}
$('#phfile').addEventListener('change',async()=>{
  const file=$('#phfile').files[0];if(!file||!phFor)return;
  const target=phFor;phFor=null;const st=target==='ed'?$('#est'):$('#bst');
  st.className='status';st.textContent='Préparation de la photo…';
  let blob;
  try{blob=await photoCarree(file)}catch(err){st.textContent=err.message;st.className='status err';return}
  if(target==='ed'){edPh.blob=blob;edPh.remove=false;renderEdPh();st.textContent='';return}
  try{
    st.textContent='Envoi de la photo…';
    await store.setPhoto(U.id,B,target,blob);
    st.textContent='Photo enregistrée ✓';renderBase();
  }catch(err){st.textContent=store.errText(err);st.className='status err'}
});

ed.addEventListener('submit',async e=>{
  e.preventDefault();const st=$('#est');
  const titre=ed.titre.value.trim();
  if(!titre){st.textContent='Indique un titre.';st.className='status err';ed.titre.focus();return}
  const old=edId?B.find(x=>x.id===edId):null;
  const r={
    id:edId||undefined,titre,description:ed.description.value,categorie:ed.categorie.value,cuisine:ed.cuisine.value,difficulte:ed.difficulte.value,
    portions:ed.portions.value,preparation_min:ed.preparation_min.value,cuisson_min:ed.cuisson_min.value,temps_min:null,
    leger:ed.leger.checked,vegetarien:ed.vegetarien.checked,boeuf:ed.boeuf.checked,
    saisons:$$('#ed [name=saison]:checked').map(i=>i.value),
    ingredients:$$('#eings .ei').map(d=>({nom:d.querySelector('[data-i=nom]').value,quantite:d.querySelector('[data-i=quantite]').value,
      unite:d.querySelector('[data-i=unite]').value,rayon:d.querySelector('[data-i=rayon]').value,placard:d.querySelector('[data-i=placard]').checked})),
    etapes:$$('#esteps textarea').map(t=>t.value),
    astuce:ed.astuce.value,groupe:ed.groupe.value,source:ed.source.value,livre:ed.livre.value,page:ed.page.value,
    statut:old?old.statut:'valide',   // une recette ajoutée à la main est la tienne : validée d'office
    photo:old?old.photo:null           // la photo change à part (setPhoto / removePhoto), après l'enregistrement
  };
  $('#esave').disabled=true;st.textContent='Enregistrement…';st.className='status';
  try{
    const saved=await store.saveRecette(U.id,B,r,!edId);
    let msg=edId?'Recette modifiée ✓':'Recette ajoutée ✓';
    try{
      if(edPh.blob){st.textContent='Envoi de la photo…';await store.setPhoto(U.id,B,saved.id,edPh.blob)}
      else if(edPh.remove&&old&&old.photo)await store.removePhoto(U.id,B,saved.id);
    }catch(err){msg+=" La photo n'a pas pu être envoyée : réessaie depuis la fiche."}
    closeSheet('#esheet');bOpen=saved.id;baseLoaded=true;
    $('#bst').textContent=msg;$('#bst').className='status';
    baseChanged();if(!Q.length)fillQ();
    const el=document.querySelector(`[data-bid="${CSS.escape(saved.id)}"]`);if(el)el.scrollIntoView({block:'center'});
  }catch(err){st.textContent=store.errText(err);st.className='status err'}
  $('#esave').disabled=false;
});

// =====================================================================
// Réglages
// =====================================================================
function renderPing(){
  const d=store.lastPing(),out=$('#spst');
  const when=d?d.toLocaleDateString('fr-FR',{day:'numeric',month:'long'})+' à '+d.toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'}):'jamais';
  out.className='status'+(pingState==='pause'?' err':'');
  out.textContent=pingState==='pause'?PAUSE_MSG:pingState==='hors-ligne'?`Pas de réseau. Dernier contact : ${when}.`:`Dernier contact avec la base : ${when}.`;
  banner();
}
function openReglages(versListe){$('#semail').textContent=U?U.email:'';renderPing();renderShare();$('#slst').textContent='';
  const t=localStorage.getItem('menus-theme')||'auto';$$('#stheme input').forEach(i=>i.checked=i.value===t);openSheet('#ssheet','#sclose');
  if(versListe)$('#sliste').scrollIntoView({block:'start'})}
$('#sopen').addEventListener('click',()=>openReglages(false));

// =====================================================================
// Liste de courses commune (voir liste.js et la fin de schema.sql)
// =====================================================================
// relit la liste commune sur le serveur (après un court délai, pour regrouper les notifications)
let syncT=null;
function syncListe(){clearTimeout(syncT);syncT=setTimeout(doSync,250)}
async function doSync(){
  if(!U)return;
  await liste.flush();
  let row;try{row=await liste.charger()}catch(e){renderShare();return}
  if(row)appliquer(row);
  renderShare();
}
// remplace la semaine locale par celle du serveur (plus les modifications locales pas encore envoyées)
function appliquer(row){
  const sem=row.semaine||{},before=semSig();
  const st=liste.rejouer({props:Array.isArray(sem.props)?sem.props:[],fiches:Array.isArray(sem.fiches)?sem.fiches:[],
    checked:{...(row.coches||{})},extras:Array.isArray(row.extras)?row.extras:[]});
  S.props=st.props;S.fiches=st.fiches;S.checked=st.checked;S.extras=st.extras;
  lastSem=semSig();try{localStorage.setItem(KEY(),JSON.stringify(S))}catch(e){}
  renderOut();renderBase();
  // recettes gardées changées par l'autre : on met à jour les cartes à swiper
  if(lastSem!==before){Q=Q.filter(q=>!S.props.some(p=>p.baseId===q.baseId));fillQ()}
}
addEventListener('online',()=>{if(U)syncListe()});
document.addEventListener('visibilitychange',()=>{if(U&&document.visibilityState==='visible')syncListe()});

let quitArm=null,slKey='';
function renderShare(){
  const L=liste.liste(),n=liste.enAttente();
  const avec=L&&L.membres.length?L.membres.map(esc).join(', '):'';
  const etat=!L?'':n?(navigator.onLine?' · envoi…':` · ${n} modification${n>1?'s':''} en attente du réseau`):' · à jour ✓';
  $('#lshare').innerHTML=L
    ?`<span>👥 Liste commune ${avec?`avec <b>${avec}</b>`:`· en attente de l'autre personne (code <b>${esc(L.code)}</b>)`}<span class="small">${etat}</span></span><button type="button" class="lnk" data-share>Gérer</button>`
    :`<button type="button" class="lnk" data-share>👥 Partager cette liste avec quelqu'un</button>`;
  // le bloc des Réglages n'est redessiné que s'il change (sinon un code en cours de saisie serait effacé)
  const key=JSON.stringify([L,!!quitArm]);if(key===slKey)return;slKey=key;
  $('#slbody').innerHTML=L
    ?`<p style="margin:0 0 8px">Code d'invitation : <b class="lcode">${esc(L.code)}</b></p>
      <p class="small" style="margin:0 0 10px">${avec?`Partagée avec ${avec}.`:'Personne n\'a encore rejoint la liste : envoie le code.'} Chacun peut ajouter, cocher et retirer ; tout se met à jour chez l'autre.</p>
      <div class="row"><button class="btn bas" type="button" data-l="code">Envoyer le code</button><button class="btn ghost" type="button" data-l="quit">${quitArm?'Sûr ? Appuie encore':'Quitter la liste commune'}</button></div>`
    :`<p class="small" style="margin:0 0 10px">Partage ta liste de courses avec une personne qui a aussi un compte : chacun peut ajouter des recettes et des articles, cocher et retirer. Tout se met à jour en direct, et ça marche aussi hors ligne au supermarché.</p>
      <div class="row"><button class="btn bas" type="button" data-l="new">Créer une liste commune</button></div>
      <form class="row ljoin" data-l="join" style="margin-top:12px"><input name="code" maxlength="6" placeholder="Code reçu" aria-label="Code d'invitation" autocapitalize="characters" autocomplete="off" style="max-width:150px;text-transform:uppercase"><button class="btn ghost" type="submit">Rejoindre</button></form>
      <p class="small" style="margin:6px 0 0">En rejoignant, ta liste actuelle est remplacée par la liste commune.</p>`;
}
$('#lshare').addEventListener('click',e=>{if(e.target.closest('[data-share]'))openReglages(true)});
async function slAct(btn,fn){
  if(btn)btn.disabled=true;$('#slst').textContent='Un instant…';
  try{const row=await fn();if(row)appliquer(row);$('#slst').textContent=''}catch(err){$('#slst').textContent=liste.errText(err)}
  if(btn)btn.disabled=false;renderShare();
}
$('#slbody').addEventListener('click',async e=>{
  const b=e.target.closest('button[data-l]');if(!b)return;const L=liste.liste();
  if(b.dataset.l==='new')slAct(b,()=>liste.creer({props:S.props,fiches:S.fiches,checked:S.checked,extras:S.extras}));
  if(b.dataset.l==='code'&&L){
    const text=`Rejoins ma liste de courses dans l'appli Menus (${location.origin+location.pathname}) : Réglages, puis « Liste de courses commune », code ${L.code}`;
    try{if(navigator.share)await navigator.share({text});else{await navigator.clipboard.writeText(text);$('#slst').textContent='Message copié ✓'}}catch(err){}
  }
  if(b.dataset.l==='quit'){
    if(!quitArm){quitArm=setTimeout(()=>{quitArm=null;renderShare()},4000);renderShare();return}
    clearTimeout(quitArm);quitArm=null;
    slAct(null,async()=>{await liste.quitter();$('#slst').textContent='';return null});
  }
});
$('#slbody').addEventListener('submit',e=>{
  e.preventDefault();const f=e.target.closest('form[data-l=join]');if(!f)return;
  const code=f.code.value.trim().toUpperCase();if(code.length<6){$('#slst').textContent='Le code a 6 caractères.';return}
  slAct(f.querySelector('button'),()=>liste.rejoindre(code));
});
$('#sclose').addEventListener('click',()=>closeSheet('#ssheet'));
$('#ssheet').addEventListener('click',e=>{if(e.target.id==='ssheet')closeSheet('#ssheet')});
$('#sping').addEventListener('click',async()=>{
  const b=$('#sping');b.disabled=true;$('#spst').textContent='Contact en cours…';
  pingState=await store.ping();renderPing();b.disabled=false;
});
$('#stheme').addEventListener('change',e=>{
  const v=e.target.value;try{localStorage.setItem('menus-theme',v)}catch(_){}
  if(v==='auto')delete document.documentElement.dataset.theme;else document.documentElement.dataset.theme=v;
});
$('#slogout').addEventListener('click',async()=>{
  closeSheet('#ssheet');
  try{await signOut()}catch(e){}
  signedOut();
});

// =====================================================================
// Démarrage
// =====================================================================
function renderAll(){writeF();stepper();renderOut();renderBase();render()}

// lit la base sur le serveur (et réveille le projet Supabase au passage)
async function refresh(){
  syncListe();chargerRecus();
  store.ping().then(r=>{pingState=r;renderPing()});
  try{
    B=await store.loadBase(U.id);baseLoaded=true;
    // une carte affichée dont la recette n'existe plus : on repioche
    if(Q.some(q=>!B.find(b=>b.id===q.baseId)))Q=[];
  }catch(e){if(!B.length)$('#bcount').textContent=navigator.onLine?'La base n\'a pas pu être chargée.':'Hors ligne : base pas encore disponible sur cet appareil.'}
  renderBase();if(Q.length<2)fillQ();else render();
}

function start(user){
  if(U&&U.id===user.id){refresh();return}   // déjà ouvert pour ce compte
  U={id:user.id,email:user.email};
  loadS();liste.init(U.id,syncListe);lastSem=semSig();B=store.cachedBase(U.id)||[];baseLoaded=false;Q=[];passed=[];hist2=[];bOpen=null;
  hideAuth();renderAll();banner();
  show((location.hash||'').slice(1)||'propositions',true);
  if(B.length)fillQ();
  refresh();
}
function signedOut(){
  U=null;B=[];Q=[];passed=[];hist2=[];forgetUser();liste.stop();recusL=[];renderRecus();
  $$('.sheetbg').forEach(s=>s.hidden=true);document.body.style.overflow='';
  showAuth('login');
}

initAuth({onSignedIn:start,onSignedOut:()=>{if(!navigator.onLine&&U)return;signedOut()}});
// sans réseau, on ouvre directement l'appli avec le dernier compte connecté (copie locale)
const cu=cachedUser();
if(cu&&!navigator.onLine)start(cu);
