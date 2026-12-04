// ---------- Fichiers : image PNG d'une fiche, enregistrement / partage ----------
import { fmtQ } from "./courses.js";

const IMG_FONT='"Young Serif",Georgia,serif', BODY_FONT='Figtree,system-ui,sans-serif';

// coupe un texte en lignes qui tiennent dans maxW pixels
function wrap(ctx,text,maxW){
  const out=[];for(const para of String(text??'').split('\n')){let line='';
    for(const w of para.split(/\s+/)){const t=line?line+' '+w:w;
      if(ctx.measureText(t).width>maxW&&line){out.push(line);line=w}else line=t}
    out.push(line)}
  return out;
}

// Dessine la fiche sur le canvas (1080 px de large) et renvoie la hauteur utilisée. Reprise de la référence.
function drawFiche(ctx,f){
  const W=1080,P=72,IW=W-2*P;let y=0;
  const tom="#b4553a",bas='#1f5a3c',ink='#1d1b19',mute='#625c55';
  // En-tête terracotta
  ctx.font=`58px ${IMG_FONT}`;const tl=wrap(ctx,f.titre,IW);
  const headH=P+tl.length*64+24+40+P*0.7;
  ctx.fillStyle='#ffffff';ctx.fillRect(0,0,W,99999);
  ctx.fillStyle=tom;ctx.fillRect(0,0,W,headH);
  ctx.fillStyle='#fff';ctx.textBaseline='top';y=P;
  for(const l of tl){ctx.fillText(l,P,y);y+=64}
  y+=24;ctx.font=`600 28px ${BODY_FONT}`;
  ctx.fillText(`${f.portions||4} personnes  ·  Préparation ${f.preparation_min??'?'} min  ·  Cuisson ${f.cuisson_min??'?'} min`,P,y);
  y=headH+56;
  // Ingrédients sur deux colonnes
  ctx.fillStyle=tom;ctx.font=`700 24px ${BODY_FONT}`;ctx.fillText('INGRÉDIENTS',P,y);y+=46;
  const ings=(f.ingredients||[]).map(g=>`${fmtQ(Number(g.quantite)||0,g.unite)} ${g.nom}`.trim());
  const colW=(IW-40)/2,half=Math.ceil(ings.length/2);ctx.font=`28px ${BODY_FONT}`;
  let yc=[y,y];
  ings.forEach((t,i)=>{const c=i<half?0:1,x=P+c*(colW+40);
    ctx.fillStyle=bas;ctx.beginPath();ctx.arc(x+7,yc[c]+17,6,0,7);ctx.fill();
    ctx.fillStyle=ink;for(const l of wrap(ctx,t,colW-28)){ctx.fillText(l,x+28,yc[c]);yc[c]+=40}yc[c]+=6});
  y=Math.max(...yc)+40;
  ctx.fillStyle='#e7e1da';ctx.fillRect(P,y,IW,2);y+=44;
  // Étapes numérotées
  ctx.fillStyle=tom;ctx.font=`700 24px ${BODY_FONT}`;ctx.fillText('ÉTAPES',P,y);y+=50;
  (f.etapes||[]).forEach((s,i)=>{
    ctx.fillStyle=bas;ctx.beginPath();ctx.arc(P+22,y+18,22,0,7);ctx.fill();
    ctx.fillStyle='#fff';ctx.font=`700 22px ${BODY_FONT}`;ctx.textAlign='center';ctx.fillText(String(i+1),P+22,y+6);ctx.textAlign='left';
    ctx.fillStyle=ink;ctx.font=`28px ${BODY_FONT}`;
    for(const l of wrap(ctx,s,IW-70)){ctx.fillText(l,P+70,y);y+=42}y+=22});
  // Astuce
  if(f.astuce){y+=10;ctx.font=`27px ${BODY_FONT}`;const al=wrap(ctx,'Astuce : '+f.astuce,IW-56);const bh=al.length*40+48;
    ctx.fillStyle='#fff6d8';ctx.beginPath();ctx.roundRect?ctx.roundRect(P,y,IW,bh,18):ctx.rect(P,y,IW,bh);ctx.fill();
    ctx.fillStyle=ink;let yy=y+24;for(const l of al){ctx.fillText(l,P+28,yy);yy+=40}y+=bh}
  y+=50;ctx.fillStyle=mute;ctx.font=`22px ${BODY_FONT}`;ctx.fillText((f.livre?`${f.livre}${f.page?', p. '+f.page:''}  ·  `:'')+'Menus de la semaine',P,y);y+=22+P*0.8;
  return y;
}

// Fabrique l'image PNG (2x pour la netteté) et renvoie un Blob
export async function fichePng(f){
  try{await document.fonts.load(`58px ${IMG_FONT}`);await document.fonts.load(`28px ${BODY_FONT}`);await document.fonts.load(`700 28px ${BODY_FONT}`)}catch(e){}
  const m=document.createElement('canvas').getContext('2d');m.canvas.width=1080;m.canvas.height=6000;
  const H=Math.ceil(drawFiche(m,f));   // 1er passage : mesurer la hauteur
  const c=document.createElement('canvas'),k=2;c.width=1080*k;c.height=H*k;
  const ctx=c.getContext('2d');ctx.scale(k,k);drawFiche(ctx,f);
  return new Promise(r=>c.toBlob(r,'image/png'));
}

// nom de fichier sans accents : « gnocchi-brocoli-et-gorgonzola »
export const slugify=t=>String(t||'recette').normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/œ/g,'oe').replace(/æ/g,'ae')
  .replace(/[^\w]+/g,'-').replace(/^-+|-+$/g,'').toLowerCase().slice(0,60)||'recette';

const isIOS=()=>/iPhone|iPad|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);

// Enregistre un fichier.
// iPhone / iPad : feuille de partage iOS (« Enregistrer l'image », « Enregistrer dans Fichiers »…).
// Ordinateur : téléchargement classique.
// Renvoie "partage", "telechargement" ou "annule".
export async function saveFile(blob,filename){
  const file=new File([blob],filename,{type:blob.type});
  if(isIOS()&&navigator.canShare&&navigator.canShare({files:[file]})){
    try{await navigator.share({files:[file]});return "partage"}
    catch(e){if(e&&e.name==='AbortError')return "annule";/* sinon on tente le téléchargement */}
  }
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=filename;
  document.body.appendChild(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(a.href),10000);
  return "telechargement";
}

// ---------- Photo d'une recette : carré recadré au centre, réduit à 320 px (~20 Ko) ----------
// Sur iPhone, une photo HEIC est convertie en JPEG par Safari au moment du choix.
export async function photoCarree(file,size=320){
  let src,w,h,fin=()=>{};
  try{src=await createImageBitmap(file);w=src.width;h=src.height;fin=()=>src.close&&src.close()}
  catch(e){
    const url=URL.createObjectURL(file);fin=()=>URL.revokeObjectURL(url);
    src=await new Promise((ok,ko)=>{const i=new Image();i.onload=()=>ok(i);i.onerror=()=>ko(new Error("Cette image n'a pas pu être lue."));i.src=url});
    w=src.naturalWidth;h=src.naturalHeight;
  }
  const c=Math.min(w,h),cv=document.createElement('canvas');cv.width=cv.height=size;
  const ctx=cv.getContext('2d');ctx.imageSmoothingQuality='high';
  ctx.drawImage(src,(w-c)/2,(h-c)/2,c,c,0,0,size,size);fin();
  const toB=(t,q)=>new Promise(ok=>cv.toBlob(ok,t,q));
  let b=await toB('image/webp',0.8);
  if(!b||b.type!=='image/webp')b=await toB('image/jpeg',0.82);   // Safari ne sait pas toujours produire du WebP
  if(!b)throw new Error("L'image n'a pas pu être préparée.");
  return b;
}
