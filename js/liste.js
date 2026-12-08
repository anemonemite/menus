// ---------- Liste de courses commune entre comptes ----------
// Une liste commune (table « listes ») contient la semaine (recettes gardées et fiches), les cases cochées
// et les articles ajoutés à la main. Chaque modification locale est mise dans une file d'attente, gardée
// sur le téléphone : hors ligne (au supermarché), elle part dès que le réseau revient.
// Les autres membres sont prévenus en direct (Supabase Realtime) et relisent la liste.
import { sb } from "./auth.js";

let uid=null,L=null,ops=[],chan=null,onChange=()=>{},flushing=null;
const LK=()=>'menus-liste:'+uid,FK=()=>'menus-liste-file:'+uid;
const read=k=>{try{return JSON.parse(localStorage.getItem(k)||'null')}catch(e){return null}};
const write=(k,v)=>{try{v==null?localStorage.removeItem(k):localStorage.setItem(k,JSON.stringify(v))}catch(e){}};
const setL=v=>{L=v;write(LK(),v)};
const keepOps=()=>write(FK(),ops);

// à l'ouverture de l'appli pour un compte ; cb est appelé quand la liste change ailleurs
export function init(u,cb){
  stop();uid=u;onChange=cb;L=read(LK());
  // les anciennes versions envoyaient la semaine entière (« semaine ») : une version périmée restée dans la file
  // écrasait au réseau suivant ce que l'autre avait changé entre-temps. On ne les envoie plus.
  ops=(read(FK())||[]).filter(o=>o.t!=='semaine');keepOps();
  if(L)subscribe();
}
export function stop(){if(chan){sb.removeChannel(chan);chan=null}uid=null;L=null;ops=[]}
// {id, code, membres:[e-mails des autres membres]} ou null
export const liste=()=>L;
export const enAttente=()=>ops.length;

// lit la liste commune du compte sur le serveur ; renvoie la ligne, ou null s'il n'y en a pas
export async function charger(){
  if(!uid||!navigator.onLine)return undefined;   // undefined : on ne sait pas (hors ligne)
  const {data,error}=await sb.from('listes').select('id,code,semaine,coches,extras').limit(1).maybeSingle();
  if(error)throw error;
  if(!data){if(L){setL(null);ops=[];keepOps();unsubscribe()}return null}
  const {data:m}=await sb.from('liste_membres').select('user_id,email').eq('liste_id',data.id);
  const fresh=!L||L.id!==data.id;
  setL({id:data.id,code:data.code,membres:(m||[]).filter(x=>x.user_id!==uid).map(x=>x.email||'un autre compte')});
  if(fresh||!chan)subscribe();
  return data;
}

// ---------- modifications ----------
// op : {t:'coche',k,v} | {t:'extra+',item} | {t:'extra-',id} | {t:'vider'} (cochés et ajouts)
//    | {t:'rec+',prop,fiche} : ajoute ou remplace UNE recette gardée (et sa fiche si fiche n'est pas null)
//    | {t:'rec-',baseId,fiche} : retire UNE recette gardée (et sa fiche si fiche vaut true)
//    | {t:'reset'} : vide tout (↺ Recommencer)
// Chaque modification ne touche que la recette concernée : ce que l'autre a changé en même temps est gardé.
export function envoyer(op){
  if(!L)return;
  ops.push(op);keepOps();flush();
}
// rejoue sur un état lu sur le serveur les modifications pas encore envoyées
export function rejouer(st){
  for(const o of ops){
    if(o.t==='coche'){if(o.v)st.checked[o.k]=true;else delete st.checked[o.k]}
    else if(o.t==='extra+'){st.extras=st.extras.filter(x=>x.id!==o.item.id).concat(o.item)}
    else if(o.t==='extra-'){st.extras=st.extras.filter(x=>x.id!==o.id);delete st.checked['x:'+o.id]}
    else if(o.t==='rec+'){
      st.props=st.props.filter(x=>x.baseId!==o.prop.baseId).concat(o.prop);
      if(o.fiche)st.fiches=st.fiches.filter(x=>x.baseId!==o.prop.baseId).concat(o.fiche);
    }
    else if(o.t==='rec-'){
      st.props=st.props.filter(x=>x.baseId!==o.baseId);
      if(o.fiche)st.fiches=st.fiches.filter(x=>x.baseId!==o.baseId);
    }
    else if(o.t==='vider'){st.checked={};st.extras=[]}
    else if(o.t==='reset'){st.props=[];st.fiches=[];st.checked={};st.extras=[]}
  }
  return st;
}
async function send(o){
  const id=L.id;let r;
  if(o.t==='coche')r=await sb.rpc('liste_cocher',{p_liste:id,p_cle:o.k,p_val:o.v});
  else if(o.t==='extra+')r=await sb.rpc('liste_extra_ajout',{p_liste:id,p_item:o.item});
  else if(o.t==='extra-')r=await sb.rpc('liste_extra_retrait',{p_liste:id,p_id:o.id});
  else if(o.t==='rec+')r=await sb.rpc('liste_recette_ajout',{p_liste:id,p_prop:o.prop,p_fiche:o.fiche||null});
  else if(o.t==='rec-')r=await sb.rpc('liste_recette_retrait',{p_liste:id,p_base:String(o.baseId),p_fiche:!!o.fiche});
  else if(o.t==='reset')r=await sb.rpc('liste_reset',{p_liste:id});
  else if(o.t==='vider')r=await sb.from('listes').update({coches:{},extras:[]}).eq('id',id);
  if(r&&r.error)throw r.error;
}
// envoie la file d'attente, dans l'ordre ; s'arrête à la première erreur (on réessaiera plus tard)
export function flush(){
  if(flushing)return flushing;
  const p=(async()=>{
    try{while(L&&ops.length&&navigator.onLine){await send(ops[0]);ops.shift();keepOps()}}
    catch(e){/* réseau ou serveur indisponible : la file reste sur le téléphone */}
  })();
  flushing=p;
  // Remise à zéro APRÈS l'affectation ci-dessus. (Avant, un « finally » dans la fonction s'exécutait tout de suite
  // quand il n'y avait rien à envoyer, avant que flushing soit affecté : flushing restait bloqué sur un envoi
  // terminé, et plus aucune modification ne partait jusqu'au redémarrage de l'appli.)
  p.then(()=>{if(flushing===p)flushing=null});
  return p;
}

// ---------- créer, rejoindre, quitter ----------
export async function creer(st){
  const {error}=await sb.rpc('creer_liste',{p_semaine:{props:st.props,fiches:st.fiches},p_coches:st.checked,p_extras:st.extras});
  if(error)throw error;ops=[];keepOps();return charger();
}
export async function rejoindre(code){
  const {error}=await sb.rpc('rejoindre_liste',{p_code:code});
  if(error)throw error;ops=[];keepOps();return charger();   // la liste commune remplace la liste locale
}
export async function quitter(){
  const {error}=await sb.rpc('quitter_liste');if(error)throw error;
  unsubscribe();setL(null);ops=[];keepOps();
}
export function errText(e){
  const m=String(e&&e.message||'');
  if(/code inconnu/.test(m))return 'Ce code ne correspond à aucune liste. Vérifie-le avec la personne qui te l\'a donné.';
  if(!navigator.onLine)return 'Pas de réseau : réessaie quand tu es connecté.';
  if(/listes|liste_|function|schema cache/.test(m))return 'La base n\'est pas encore prête pour les listes communes (le SQL de mise à jour n\'a pas été lancé).';
  return 'Ça n\'a pas marché. Réessaie dans un instant.';
}

// ---------- mises à jour en direct ----------
function subscribe(){
  unsubscribe();if(!L)return;
  chan=sb.channel('liste-'+L.id)
    .on('postgres_changes',{event:'*',schema:'public',table:'listes',filter:'id=eq.'+L.id},()=>onChange())
    .subscribe();
}
function unsubscribe(){if(chan){sb.removeChannel(chan);chan=null}}
