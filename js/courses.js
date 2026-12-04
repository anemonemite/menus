// ---------- Liste de courses : fusion des ingrédients (reprise telle quelle de la référence) ----------
// merged(fiches) additionne les ingrédients de toutes les fiches et renvoie une ligne par article.

export const RAYONS = ["Fruits et légumes","Boucherie et poissonnerie","Crèmerie et œufs","Boulangerie","Épicerie",
  "Conserves et bocaux","Surgelés","Épices et condiments","Boissons","Autre"];

// Unités proposées dans le formulaire de recette
export const UNITES = ["g","kg","ml","cl","l","pièce","gousse","tranche","botte","c. à soupe","c. à café","pincée"];

// Poids moyen d'une pièce (g), pour fusionner « 400 g de carottes » et « 2 carottes »
const PW={'carotte':125,'oignon':150,'oignon rouge':150,'oignon nouveau':30,'échalote':40,'pomme de terre':150,'pomme de terre grenaille':40,'poireau':200,'courgette':250,'aubergine':300,'poivron':180,'tomate':120,'concombre':300,'citron':120,'citron vert':70,'orange':200,'pomme':180,'poire':180,'avocat':200,'patate douce':300,'navet':150,'brocoli':400,'chou-fleur':800,'potimarron':1200,'courge butternut':1200,'endive':120,'sucrine':120,'céleri branche':50,'céleri-rave':600,'champignon de paris':20,'blanc de poulet':150,'escalope de poulet':150,'escalope de dinde':130,'haut de cuisse de poulet':100,'pavé de saumon':130,'dos de cabillaud':150,'saucisse de toulouse':120,'chou vert':800,'panais':150,'fenouil':250,'betterave':150,'mozzarella':125,'œuf':55};
// Noms équivalents (à gauche le nom trouvé dans une recette, à droite le nom commun utilisé dans la liste)
const ALIAS={'oignon jaune':'oignon','oignon blanc':'oignon','gousse d\'ail':'ail','gousses d\'ail':'ail','carottes':'carotte','petit pois':'petits pois','petits pois surgelés':'petits pois','pomme de terre à chair ferme':'pomme de terre','courge':'courge butternut','butternut':'courge butternut','champignon':'champignon de paris','champignons de paris':'champignon de paris','persil':'persil plat','coriandre':'coriandre fraîche','menthe':'menthe fraîche','épinard':'épinard frais','pousse d\'épinard':'épinard frais','crème fraîche épaisse':'crème fraîche','crème liquide':'crème fraîche','yaourt':'yaourt nature','huile':'huile d\'olive'};
// Volumes en ml, et unités « comptables »
const VOL={'ml':1,'c. à soupe':15,'c. à café':5};
const CNT={'pièce':1,'gousse':1};

export function canon(n){n=String(n||'').trim().toLowerCase().replace(/\s+/g,' ');return ALIAS[n]||n}

// Affichage d'une quantité : « 1,5 kg », « 3 », « 200 g »
export const fmtQ=(q,u)=>{
  if(!q)return u&&u!=='pièce'?u:'';
  if(u==='g'&&q>=1000)return (Math.round(q/100)/10).toString().replace('.',',')+' kg';
  if(u==='ml'&&q>=1000)return (Math.round(q/100)/10).toString().replace('.',',')+' l';
  const n=Math.round(q*100)/100;const s=String(n).replace('.',',');
  return u==='pièce'?s:s+' '+u;
};

export function merged(fiches){
  const groups=new Map();
  for(const f of fiches||[])for(const g of f.ingredients||[]){
    let nom=canon(g.nom);if(!nom)continue;
    let u=String(g.unite||'').trim(),q=Number(g.quantite)||0;
    if(u==='kg'){u='g';q*=1000}else if(u==='l'){u='ml';q*=1000}else if(u==='cl'){u='ml';q*=10}
    const raw=String(g.nom||'').trim().toLowerCase();
    const G=groups.get(nom)||{nom,label:raw===nom?String(g.nom).trim():nom,rayon:RAYONS.includes(g.rayon)?g.rayon:'Autre',placard:!!g.placard,src:new Set(),parts:[]};
    // un article ne va « au placard » que si toutes les recettes le marquent comme basique
    G.placard=G.placard&&!!g.placard;G.src.add(f.titre);G.parts.push({u,q});groups.set(nom,G);
  }
  const out=[];
  for(const G of groups.values()){
    const w=PW[G.nom],acc={};let grams=0,cnt=0,vol=0,hasW=false,hasC=false,hasV=false,onlySpoon=true;
    for(const {u,q} of G.parts){
      if(u==='g'){grams+=q;hasW=true}
      else if(u in CNT){cnt+=q;hasC=true}
      else if(u in VOL){vol+=q*VOL[u];hasV=true;if(u==='ml')onlySpoon=false}
      else acc[u]=(acc[u]||0)+q;
    }
    const base={nom:G.label,rayon:G.rayon,placard:G.placard,src:G.src};
    if(hasW&&hasC&&w){                       // poids + pièces : on fusionne grâce au poids moyen
      const tot=grams+cnt*w,n=Math.max(1,Math.round(tot/w*2)/2);
      out.push({...base,u:'g',q:tot,disp:`${fmtQ(n,'pièce')} (≈ ${fmtQ(Math.round(tot/10)*10,'g')})`});
    }else{
      if(hasW)out.push({...base,u:'g',q:grams});
      if(hasC){const gz=G.parts.some(x=>x.u==='gousse')||G.nom==='ail';out.push({...base,u:gz?'gousse':'pièce',q:cnt,disp:gz?`${fmtQ(cnt,'pièce')} gousse${cnt>1?'s':''}`:undefined})}
    }
    if(hasV)out.push(onlySpoon?{...base,u:'c. à soupe',q:Math.round(vol/15*2)/2||0.5}:{...base,u:'ml',q:Math.round(vol)});
    for(const [u,q] of Object.entries(acc))out.push({...base,u,q});
  }
  return out;
}

// Texte de la liste pour « Copier la liste »
export function listText(fiches,p){
  const items=merged(fiches);
  const lab=i=>i.disp||fmtQ(i.q,i.u);
  const txt=RAYONS.map(r=>{const l=items.filter(i=>!i.placard&&i.rayon===r);
    return l.length?r.toUpperCase()+'\n'+l.map(i=>`- ${i.nom}${lab(i)?' : '+lab(i):''}`).join('\n'):''}).filter(Boolean).join('\n\n');
  const pl=items.filter(i=>i.placard);
  return `Courses pour ${p} personne${p>1?'s':''}\n\n${txt}${pl.length?'\n\nPLACARD (à vérifier)\n'+pl.map(i=>'- '+i.nom).join('\n'):''}`;
}

// Quantité recalculée pour un autre nombre de personnes (k = personnes voulues / portions de la recette)
export function scaleQ(q,u,k){
  q=Number(q)||0;if(!q||k===1||u==='pincée')return q;const v=q*k;
  if(u==='g'||u==='ml')return v>=50?Math.round(v/10)*10:Math.max(5,Math.round(v/5)*5);
  return Math.max(0.5,Math.round(v*2)/2);
}
