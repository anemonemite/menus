// ---------- Liste de courses : fusion des ingrédients (reprise telle quelle de la référence) ----------
// merged(fiches) additionne les ingrédients de toutes les fiches et renvoie une ligne par article.

export const RAYONS = ["Fruits et légumes","Boucherie et poissonnerie","Crèmerie et œufs","Boulangerie","Épicerie",
  "Conserves et bocaux","Surgelés","Épices et condiments","Boissons","Hygiène et beauté","Entretien et maison","Autre"];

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

// Texte de la liste pour « Copier la liste » (extras : articles ajoutés à la main)
// masque(i) : vrai pour un article retiré de la liste (« Vider les cochés ») ; il n'est pas copié
export function listText(fiches,p,extras=[],masque=()=>false){
  const items=merged(fiches).filter(i=>!masque(i));
  const lab=i=>i.disp||fmtQ(i.q,i.u);
  const txt=RAYONS.map(r=>{const l=[...items.filter(i=>!i.placard&&i.rayon===r).map(i=>`- ${i.nom}${lab(i)?' : '+lab(i):''}`),
      ...extras.filter(x=>x.rayon===r).map(x=>'- '+x.nom)];
    return l.length?r.toUpperCase()+'\n'+l.join('\n'):''}).filter(Boolean).join('\n\n');
  const pl=items.filter(i=>i.placard);
  return `${fiches.length?`Courses pour ${p} personne${p>1?'s':''}`:'Courses'}\n\n${txt}${pl.length?'\n\nPLACARD (à vérifier)\n'+pl.map(i=>'- '+i.nom).join('\n'):''}`;
}

// Quantité recalculée pour un autre nombre de personnes (k = personnes voulues / portions de la recette)
export function scaleQ(q,u,k){
  q=Number(q)||0;if(!q||k===1||u==='pincée')return q;const v=q*k;
  if(u==='g'||u==='ml')return v>=50?Math.round(v/10)*10:Math.max(5,Math.round(v/5)*5);
  return Math.max(0.5,Math.round(v*2)/2);
}

// ---------- Rayon deviné pour un article ajouté à la main ----------
// Petit dictionnaire de mots-clés (sans accents, au singulier). Le mot-clé le plus long trouvé
// dans le texte l'emporte : « lait de coco » (Épicerie) passe devant « lait » (Crèmerie).
// Pour l'enrichir, il suffit d'ajouter des mots dans la bonne ligne.
const DEVINE={
  'Fruits et légumes':'fruit,legume,pomme,poire,banane,orange,citron,clementine,mandarine,kiwi,raisin,fraise,framboise,myrtille,mangue,ananas,melon,pasteque,peche,abricot,cerise,prune,salade,laitue,mache,roquette,epinard,tomate,carotte,oignon,ail,echalote,pomme de terre,patate,courgette,aubergine,poireau,avocat,champignon,concombre,poivron,radis,betterave,brocoli,chou,courge,potiron,potimarron,haricot vert,fenouil,celeri,navet,panais,endive,persil,coriandre,basilic,menthe,ciboulette,aneth,gingembre',
  'Boucherie et poissonnerie':'viande,poulet,boeuf,steak,steak hache,porc,cote de porc,roti,jambon,lardon,saucisse,chipolata,merguez,dinde,veau,agneau,canard,poisson,saumon,cabillaud,colin,lieu,truite,dorade,crevette,moule,saint-jacques,thon frais',
  'Crèmerie et œufs':'lait,yaourt,yogourt,skyr,fromage,beurre,creme fraiche,creme liquide,creme epaisse,oeuf,emmental,gruyere,comte,mozzarella,feta,parmesan,chevre,camembert,brie,raclette,fromage blanc,petit suisse,dessert lacte,margarine',
  'Boulangerie':'pain,baguette,brioche,croissant,pain au chocolat,pain de mie,viennoiserie,tortilla,wrap,pita',
  'Épicerie':"pate,pates,spaghetti,tagliatelle,penne,riz,semoule,quinoa,lentille,farine,sucre,huile,cafe,the,tisane,chocolat,cacao,biscuit,gateau,cereale,muesli,flocon d'avoine,confiture,miel,pate a tartiner,levure,lait de coco,bouillon,chips,fruit sec,amande,noix,noisette,compote,biscotte,sel,poivre",
  'Conserves et bocaux':'conserve,boite,bocal,thon,sardine,maquereau,mais,pois chiche,haricot rouge,haricot blanc,sauce tomate,coulis,passata,tomate concassee,cornichon,olive,capre',
  'Surgelés':'surgele,congele,glace,sorbet,frite,pizza surgelee,poelee',
  'Épices et condiments':'epice,moutarde,ketchup,mayonnaise,vinaigre,sauce soja,cumin,curry,paprika,cannelle,muscade,herbes de provence,piment,curcuma,origan,thym,laurier,vinaigrette,pesto,harissa,tabasco',
  'Boissons':'eau,eau gazeuse,jus,jus de fruit,soda,coca,limonade,sirop,biere,vin,cidre,champagne,the glace',
  'Hygiène et beauté':'dentifrice,brosse a dent,brosse a dents,fil dentaire,bain de bouche,shampoing,shampooing,apres-shampoing,gel douche,savon,deodorant,coton,coton-tige,rasoir,mousse a raser,creme hydratante,creme solaire,serviette hygienique,tampon,protege-slip,couche,lingette,maquillage,demaquillant,vernis,mouchoir,pansement,medicament,doliprane',
  'Entretien et maison':'papier toilette,pq,essuie-tout,sopalin,lessive,adoucissant,liquide vaisselle,produit vaisselle,pastille lave-vaisselle,tablette lave-vaisselle,sel regenerant,liquide de rincage,eponge,sac poubelle,javel,nettoyant,desinfectant,produit menager,vinaigre menager,film alimentaire,papier alu,papier aluminium,papier cuisson,papier sulfurise,ampoule,pile,allumette,bougie,serpillere,balai,gant menage,croquette,litiere,sac congelation'
};
const noAcc=s=>String(s||'').replace(/œ/gi,'oe').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase();
const KW=Object.entries(DEVINE).flatMap(([r,l])=>l.split(',').map(k=>[noAcc(k.trim()),r])).sort((a,b)=>b[0].length-a[0].length);
const esc=k=>k.replace(/[.*+?^${}()|[\]\-]/g,'\$&');
export function devineRayon(nom){
  const t=' '+noAcc(nom).replace(/[^a-z0-9'-]+/g,' ')+' ';
  // mot entier, éventuellement au pluriel (« oignons », « choux »)
  for(const [k,r] of KW)if(new RegExp(`[ ']${esc(k)}(s|x)? `).test(t))return r;
  return 'Autre';
}
