// ---------- Stockage des recettes : Supabase + copie locale ----------
// Dans l'appli, une recette est un objet « comme dans l'export JSON » : son champ id est le slug.
// En base, la ligne a en plus un uuid (colonne id), user_id, created_at et updated_at.
import { sb } from "./auth.js";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./config.js";
import { RAYONS, UNITES } from "./courses.js";
import { slugify } from "./fichier.js";

export const CATEGORIES=['plat','salade','soupe','quiche','bowl','brunch','dessert'];
export const CUISINES=['francaise','mediterraneenne','italienne','espagnole','orientale','asiatique','indienne','mexicaine','antillaise','autre'];
export const DIFFS=['facile','moyen','debr'];
export const SAISONS=['printemps','ete','automne','hiver'];
const COLS='slug,titre,description,categorie,cuisine,difficulte,preparation_min,cuisson_min,temps_min,portions,leger,vegetarien,boeuf,saisons,ingredients,etapes,astuce,groupe,source,statut,livre,page,photo';

// tranche de temps (15, 30, 45 ou 60 = plus de 45 min), recalculée à partir du temps total
export const tranche=t=>{t=Number(t)||0;return t<=15?15:t<=30?30:t<=45?45:60};

const int=(v,min,max,def)=>{const n=Math.round(Number(v));return Number.isFinite(n)?Math.min(max,Math.max(min,n)):def};
const txt=v=>String(v??'').trim();

// Nettoie une recette venant d'un fichier JSON ou du formulaire : valeurs connues, types corrects.
export function clean(r){
  r=r||{};
  const prep=int(r.preparation_min,0,1440,0),cuis=int(r.cuisson_min,0,1440,0);
  const total=r.temps_min==null||r.temps_min===''?prep+cuis:int(r.temps_min,0,2880,prep+cuis);
  return {
    // le slug du fichier est gardé tel quel s'il est « propre », sinon on le refait à partir du titre
    id: /^[\w-]{1,80}$/.test(txt(r.id||r.slug))?txt(r.id||r.slug):slugify(txt(r.id||r.slug)||txt(r.titre)),
    titre: txt(r.titre)||'Sans titre',
    description: txt(r.description),
    categorie: CATEGORIES.includes(r.categorie)?r.categorie:'plat',
    cuisine: CUISINES.includes(r.cuisine)?r.cuisine:'autre',
    difficulte: DIFFS.includes(r.difficulte)?r.difficulte:'facile',
    preparation_min: prep, cuisson_min: cuis, temps_min: total, tranche: tranche(total),
    portions: int(r.portions,1,24,4),
    leger: !!r.leger, vegetarien: !!r.vegetarien, boeuf: !!r.boeuf,
    saisons: (Array.isArray(r.saisons)?r.saisons:[]).filter(s=>SAISONS.includes(s)),
    ingredients: (Array.isArray(r.ingredients)?r.ingredients:[]).map(g=>({
      nom: txt(g&&g.nom), quantite: Math.max(0,Number(g&&g.quantite)||0),
      unite: txt(g&&g.unite)||'pièce',
      rayon: RAYONS.includes(g&&g.rayon)?g.rayon:'Autre', placard: !!(g&&g.placard)
    })).filter(g=>g.nom),
    etapes: (Array.isArray(r.etapes)?r.etapes:[]).map(txt).filter(Boolean),
    astuce: txt(r.astuce), groupe: txt(r.groupe)||null, source: txt(r.source),
    // livre de cuisine d'où vient la recette, et page (facultatifs)
    livre: txt(r.livre)||null, page: r.page==null||r.page===''?null:int(r.page,1,9999,null),
    // adresse de la photo (Stockage Supabase), seulement si c'est une adresse https
    photo: /^https:\/\/\S+$/.test(txt(r.photo))?txt(r.photo):null,
    statut: r.statut==='valide'?'valide':'a_valider'
  };
}
export { UNITES };

// ligne de la base -> recette de l'appli
const fromRow=row=>({...clean(row),id:row.slug,statut:row.statut});
// recette de l'appli -> ligne à écrire
const toRow=(r,uid)=>{const c=clean(r);const {id,tranche:_t,...rest}=c;return {...rest,slug:id,user_id:uid}};

// ---------- copie locale (pour ouvrir l'appli sans réseau) ----------
const cacheKey=uid=>'menus-base:'+uid;
export function cachedBase(uid){try{return JSON.parse(localStorage.getItem(cacheKey(uid))||'null')}catch(e){return null}}
function saveCache(uid,B){try{localStorage.setItem(cacheKey(uid),JSON.stringify(B))}catch(e){}}

// toute écriture a besoin du réseau
function online(){if(!navigator.onLine)throw new Error('hors-ligne')}
export function errText(e){
  if(e&&e.message==='hors-ligne')return 'Pas de réseau : les modifications de la base ne sont pas possibles hors ligne.';
  if(e&&e.code==='23505')return 'Une recette avec ce nom existe déjà.';
  return 'La modification n\'a pas pu être enregistrée. Réessaie.';
}

// ---------- lecture ----------
export async function loadBase(uid){
  const {data,error}=await sb.from('recettes').select(COLS).order('titre');
  if(error)throw error;
  const B=data.map(fromRow);saveCache(uid,B);return B;
}

// ---------- écritures (la RLS garantit qu'on ne touche que ses propres recettes) ----------
export async function setStatut(uid,B,slug,statut){
  online();
  const {error}=await sb.from('recettes').update({statut}).eq('slug',slug);if(error)throw error;
  const r=B.find(x=>x.id===slug);if(r)r.statut=statut;saveCache(uid,B);
}
export async function removeRecette(uid,B,slug){
  online();
  const old=B.find(x=>x.id===slug);if(old&&old.photo)dropPhotoFile(uid,old.photo);
  const {error}=await sb.from('recettes').delete().eq('slug',slug);if(error)throw error;
  const i=B.findIndex(x=>x.id===slug);if(i>=0)B.splice(i,1);saveCache(uid,B);
}
// création (isNew) ou modification ; renvoie la recette enregistrée
export async function saveRecette(uid,B,r,isNew){
  online();
  const c=clean(r);
  if(isNew){
    // slug unique : « risotto », « risotto-2 »…
    let s=c.id,n=2;const used=new Set(B.map(x=>x.id));while(used.has(s))s=c.id.slice(0,56)+'-'+(n++);c.id=s;
    const {error}=await sb.from('recettes').insert(toRow(c,uid));if(error)throw error;
    B.push(c);
  }else{
    const {slug,user_id,...upd}=toRow(c,uid);
    const {error}=await sb.from('recettes').update(upd).eq('slug',c.id);if(error)throw error;
    const i=B.findIndex(x=>x.id===c.id);if(i>=0)B[i]=c;else B.push(c);
  }
  B.sort((a,b)=>a.titre.localeCompare(b.titre,'fr'));saveCache(uid,B);
  return c;
}

// Import : ajoute les recettes dont le slug n'existe pas encore. Renvoie {importees, presentes}.
// statutForce : « a_valider » pour les recettes de départ, sinon on garde le statut du fichier.
export async function importRecettes(uid,B,list,statutForce){
  online();
  const have=new Set(B.map(x=>x.id)),seen=new Set(),rows=[];let presentes=0;
  for(const raw of list){
    const c=clean(raw);if(statutForce)c.statut=statutForce;
    if(have.has(c.id)||seen.has(c.id)){presentes++;continue}
    seen.add(c.id);rows.push(toRow(c,uid));
  }
  let importees=0;
  for(let i=0;i<rows.length;i+=50){   // par paquets de 50
    const {data,error}=await sb.from('recettes')
      .upsert(rows.slice(i,i+50),{onConflict:'user_id,slug',ignoreDuplicates:true}).select('slug');
    if(error)throw error;importees+=data.length;
  }
  presentes+=rows.length-importees;
  const nb=await loadBase(uid);B.splice(0,B.length,...nb);
  return {importees,presentes};
}

// Lit un fichier d'export (texte JSON) : accepte {recettes:[…]} ou directement […]
export function parseExport(text){
  let d;try{d=JSON.parse(text)}catch(e){throw new Error('Ce fichier n\'est pas un JSON valide.')}
  const list=Array.isArray(d)?d:d&&Array.isArray(d.recettes)?d.recettes:null;
  if(!list)throw new Error('Ce fichier ne contient pas de liste de recettes.');
  return list.filter(r=>r&&typeof r==='object'&&r.titre);
}

// Recettes de départ livrées avec l'appli (data/recettes-depart.json)
export async function recettesDepart(){
  const res=await fetch('data/recettes-depart.json');if(!res.ok)throw new Error('Fichier introuvable.');
  return parseExport(await res.text());
}

// Export : même format que l'artefact d'origine
export function exportJSON(B){
  return JSON.stringify({app:'menus-de-la-semaine',version:1,exporte_le:new Date().toISOString(),recettes:B.map(r=>({...r}))},null,1);
}

// ---------- « Garder la base active » ----------
// Appelle la fonction ping() de la base (lisible sans connexion, ne renvoie que l'heure).
// Renvoie "ok", "pause" (projet en pause ou injoignable alors qu'on a du réseau) ou "hors-ligne".
const PKEY='menus-dernier-contact';
export const lastPing=()=>{const v=localStorage.getItem(PKEY);return v?new Date(v):null};
export async function ping(){
  if(!navigator.onLine)return 'hors-ligne';
  try{
    const ctl=new AbortController(),t=setTimeout(()=>ctl.abort(),12000);
    const res=await fetch(SUPABASE_URL+'/rest/v1/rpc/ping',{method:'POST',signal:ctl.signal,
      headers:{apikey:SUPABASE_ANON_KEY,'Content-Type':'application/json'},body:'{}'});
    clearTimeout(t);
    if(res.ok){try{localStorage.setItem(PKEY,new Date().toISOString())}catch(e){}return 'ok'}
    return 'pause';
  }catch(e){return navigator.onLine?'pause':'hors-ligne'}
}

// ---------- photos (Stockage Supabase, dossier « photos/<identifiant du compte>/ ») ----------
const PH='/storage/v1/object/public/photos/';
// chemin du fichier dans le dossier, si la photo est l'une des nôtres
const photoPath=(uid,url)=>{const i=String(url||'').indexOf(PH);if(i<0)return null;const p=decodeURIComponent(url.slice(i+PH.length));return p.startsWith(uid+'/')?p:null};
function dropPhotoFile(uid,url){const p=photoPath(uid,url);if(p)sb.storage.from('photos').remove([p]).catch(()=>{})}
// envoie la photo (déjà réduite) et l'attache à la recette ; remplace l'ancienne
export async function setPhoto(uid,B,slug,blob){
  online();
  const ext=blob.type==='image/webp'?'webp':'jpg',rnd=Math.random().toString(36).slice(2,10);
  const path=`${uid}/${slug.slice(0,60)}-${Date.now().toString(36)}${rnd}.${ext}`;
  const up=await sb.storage.from('photos').upload(path,blob,{contentType:blob.type,cacheControl:'31536000',upsert:false});
  if(up.error)throw up.error;
  const url=sb.storage.from('photos').getPublicUrl(path).data.publicUrl;
  const {error}=await sb.from('recettes').update({photo:url}).eq('slug',slug);
  if(error){sb.storage.from('photos').remove([path]).catch(()=>{});throw error}
  const r=B.find(x=>x.id===slug);if(r){if(r.photo)dropPhotoFile(uid,r.photo);r.photo=url}saveCache(uid,B);
  return url;
}
export async function removePhoto(uid,B,slug){
  online();
  const {error}=await sb.from('recettes').update({photo:null}).eq('slug',slug);if(error)throw error;
  const r=B.find(x=>x.id===slug);if(r){if(r.photo)dropPhotoFile(uid,r.photo);r.photo=null}saveCache(uid,B);
}
