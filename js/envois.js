// ---------- Envoi de recettes entre comptes (table « envois ») ----------
// L'expéditeur dépose une copie de la recette pour une adresse e-mail. Le destinataire la voit
// dans « Mes recettes », l'ajoute ou la remplace (jamais de doublon), puis l'envoi est supprimé.
import { sb } from "./auth.js";
import * as store from "./store.js";

const norm=s=>String(s||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
export const emailOk=e=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);

// adresses déjà utilisées, proposées à l'envoi suivant
const DKEY=uid=>'menus-destinataires:'+uid;
export function destinataires(uid){try{return JSON.parse(localStorage.getItem(DKEY(uid))||'[]')}catch(e){return[]}}
function retenir(uid,email){try{localStorage.setItem(DKEY(uid),JSON.stringify([email,...destinataires(uid).filter(x=>x!==email)].slice(0,8)))}catch(e){}}

// envoie une ou plusieurs recettes (objets de B) à une adresse
export async function envoyer(uid,recettes,email){
  if(!navigator.onLine)throw new Error('hors-ligne');
  email=email.trim().toLowerCase();
  const rows=recettes.map(r=>{const {statut,...rest}=store.clean(r);return {a_email:email,recette:rest}});
  const {error}=await sb.from('envois').insert(rows);if(error)throw error;
  retenir(uid,email);
}

// recettes reçues (les plus anciennes d'abord)
export async function recus(email){
  if(!navigator.onLine)return null;
  const {data,error}=await sb.from('envois').select('id,de_email,recette,created_at')
    .eq('a_email',String(email||'').toLowerCase()).order('created_at');
  if(error)throw error;return data;
}
export async function supprimer(id){const {error}=await sb.from('envois').delete().eq('id',id);if(error)throw error}

// recette déjà présente chez moi ? (même identifiant, ou même titre)
export function doublon(B,r){const c=store.clean(r),t=norm(c.titre);return B.find(x=>x.id===c.id||norm(x.titre)===t)||null}

// ajoute la recette reçue, ou remplace celle qui existe déjà ; la photo est copiée dans mon dossier
export async function accepter(uid,B,envoi){
  const r=envoi.recette,old=doublon(B,r);
  const c={...store.clean(r),statut:'valide',photo:old?old.photo:null};
  if(old)c.id=old.id;
  const saved=await store.saveRecette(uid,B,c,!old);
  if(r.photo){
    try{const res=await fetch(r.photo);if(res.ok)await store.setPhoto(uid,B,saved.id,await res.blob())}
    catch(e){/* photo indisponible : la recette est quand même ajoutée */}
  }
  await supprimer(envoi.id);
  return saved;
}
