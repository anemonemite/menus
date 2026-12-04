# Brief : « Menus de la semaine » en web app

## Contexte

J'ai une petite appli de menus, construite et testée dans un artefact Claude : `menus-reference.html` (fourni). Je veux en faire une **web app installable sur iPhone**, comme mon Carnet Forme : même façon de faire, code simple, hébergement gratuit.

`menus-reference.html` est la **référence fonctionnelle et visuelle** : garder le même comportement et le même design. Il utilise des fonctions propres à Claude (`claude.use("db")`, `claude.use("downloads")`) qu'il faut remplacer par Supabase et par des équivalents web classiques.

## Ce que fait l'appli (à conserver)

### Onglet 1 : Choisir (écran d'accueil)
- Des **cartes à swiper**, une recette à la fois :
  - glisser à droite ou ✓ pour garder ;
  - glisser à gauche ou ✕ pour passer ;
  - ↶ pour annuler le dernier choix ;
  - flèches ← → au clavier sur ordinateur.
- **Pas de nombre de recettes imposé** : je garde autant de recettes que je veux.
- Chaque carte affiche : le titre dans un bandeau terracotta, le temps, la difficulté, la catégorie, « Léger » si besoin, la description, les ingrédients (hors placard), les temps de préparation et de cuisson, le nombre d'étapes et l'astuce.
- La pioche est **aléatoire** parmi les recettes qui passent les filtres. Elle évite les recettes proposées récemment (historique local des 15 derniers titres) et deux variantes d'un même plat (champ `groupe`, par exemple « Risotto »). Quand tout a été vu, les recettes passées reviennent.
- En haut :
  - un compteur « N gardées » ;
  - un bouton **« ↺ Recommencer »** (double appui pour confirmer) : il vide la sélection, la liste et les fiches, mais garde les filtres ;
  - un bouton **« Courses (N) → »** qui crée la liste de courses et les fiches.
- Sous les cartes, la liste **« Gardées »**, avec ✕ pour en retirer une.
- Un bouton **« Filtres »** au-dessus des cartes résume les filtres actifs en une ligne. Il ouvre un panneau qui monte du bas de l'écran :
  - Seulement mes recettes validées ;
  - Personnes, de 1 à 12 (les quantités sont recalculées à partir des portions de la recette) ;
  - Difficulté : Facile, Moyen, Je me débrouille (plusieurs choix possibles) ;
  - Temps total maximum : Peu importe, 15, 30 ou 45 min ;
  - Contraintes : Repas légers, Sans bœuf, De saison (saison calculée selon le mois, en France) ;
  - Cuisines : française, méditerranéenne, italienne, espagnole, orientale, asiatique, indienne, mexicaine, antillaise. Si aucune n'est cochée, toutes sont acceptées ;
  - les boutons « Appliquer » et « Tout réinitialiser ».

### Onglet 2 : Courses
- Les ingrédients de toutes les recettes gardées, **additionnés et rangés par rayon**, avec une case à cocher par article.
- Les **basiques du placard** (sel, poivre, huiles, vinaigres, sucre, farine, beurre) sont regroupés à part, sous « À vérifier dans le placard ».
- La **fusion des doublons** doit marcher comme dans la référence (fonctions `merged()`, `canon()`, tables `PW`, `ALIAS`, `VOL`) :
  - grammes et pièces fusionnés grâce à un poids moyen par pièce, avec un affichage du type « 4 (≈ 530 g) » ;
  - cuillères et ml convertis ;
  - noms équivalents regroupés (« oignon jaune » et « oignon », « gousse d'ail » et « ail »…).
- Un bouton **« Copier la liste »**.

### Onglet 3 : Fiches
- Une fiche par recette gardée : ingrédients avec les quantités pour le nombre de personnes choisi, étapes numérotées, astuce.
- **« Télécharger en image (PNG) »** : l'image est dessinée sur un canvas (fonction `drawFiche()` de la référence). Dans la web app, utiliser un téléchargement classique ou le partage iOS (`navigator.share` avec un fichier) au lieu de `claude.use("downloads")`.

### Onglet 4 : Ma base
- Toutes mes recettes, avec :
  - une recherche par nom ou par ingrédient ;
  - des filtres par catégorie, cuisine, temps et statut ;
  - pour chaque recette : **Voir** la fiche, **Valider**, **Supprimer** (double appui pour confirmer) ;
  - un bouton **Exporter (JSON)**.
- **À ajouter dans la web app** :
  - **Importer (JSON)**, avec confirmation, pour charger mon export de l'artefact ;
  - **Ajouter une recette** : un formulaire simple pour le titre, la description, la catégorie, la cuisine, la difficulté, les temps, les portions, léger, végétarien, bœuf, les saisons, les ingrédients (nom, quantité, unité, rayon, placard), les étapes et l'astuce ;
  - **Modifier une recette** avec le même formulaire.

## Choix techniques retenus

- **Un nouveau projet Supabase dédié**, distinct de celui du Carnet Forme, pour isoler les données, les comptes et les clés. Offre gratuite : c'est mon 2e projet actif.
- **Connexion par adresse e-mail et mot de passe** (Supabase Auth). La session reste ouverte sur l'iPhone. Prévoir « Mot de passe oublié » et « Se déconnecter ».
- **Chaque compte a sa propre base de recettes** : une colonne `user_id` sur toutes les tables, **Row Level Security** activée, et des politiques `user_id = auth.uid()` en lecture comme en écriture. Seule la clé publique (anon) va dans le front, **jamais** la clé `service_role`.
  - **Recettes de départ** : un fichier `data/recettes-depart.json` (mon export) est livré avec l'appli. À la première connexion d'un compte dont la base est vide, l'appli propose « Charger les recettes de départ » et les copie dans sa base, au statut « à valider ». Chacun peut ensuite modifier ou supprimer ses recettes sans toucher à celles des autres.
- **Front** : HTML, CSS et JS vanilla, comme la référence, avec le client `supabase-js`. Pas de framework.
- **Hébergement : GitHub Pages**, sur un nouveau dépôt.
- **PWA** :
  - `manifest.webmanifest` : nom « Menus », couleur de thème `#C2613C` ;
  - icônes à partir de `toque.svg` ;
  - `apple-touch-icon.png` (180 px, fourni) pour l'écran d'accueil iPhone ;
  - service worker pour l'ouverture hors ligne. La liste de courses doit rester consultable au supermarché sans réseau : garder une copie locale de la dernière sélection, de la liste et des fiches.
- **Pas d'IA dans cette version.** Le mode « Idées de Claude » a été retiré de la référence. Phase ultérieure possible : une Supabase Edge Function qui appelle l'API Claude avec ma clé, stockée dans les secrets et jamais dans le front.

## Modèle de données (à affiner)

Table `recettes`, une ligne par recette :
- `id uuid` (clé primaire), `user_id uuid` (référence à `auth.users`), `slug text`, unique par utilisateur ;
- `titre`, `description`, `categorie` (plat, salade, soupe, quiche, bowl, brunch), `cuisine` (francaise, mediterraneenne, italienne, espagnole, orientale, asiatique, indienne, mexicaine, antillaise, autre) ;
- `difficulte` (facile, moyen, debr), `preparation_min`, `cuisson_min`, `temps_min`, `portions` ;
- `leger`, `vegetarien`, `boeuf` (booléens), `saisons text[]` (printemps, ete, automne, hiver) ;
- `ingredients jsonb` : tableau de `{nom, quantite, unite, rayon, placard}` ;
- `etapes jsonb` (tableau de textes), `astuce`, `groupe` (nullable), `source`, `statut` (a_valider, valide) ;
- `created_at`, `updated_at`.

L'état de la semaine (recettes gardées, cases cochées, nombre de personnes, filtres) peut rester **en local sur le téléphone** dans cette version. Une table `etat` (`user_id` en clé primaire, `data jsonb`) pourra le synchroniser plus tard entre appareils.

## Import des recettes existantes

Je fournirai un fichier `recettes-AAAA-MM-JJ.json`, exporté depuis l'onglet Ma base de l'artefact :

```json
{"app":"menus-de-la-semaine","version":1,"exporte_le":"…","recettes":[{"id":"slug-de-la-recette","titre":"…","description":"…","categorie":"plat","cuisine":"francaise","difficulte":"facile","preparation_min":10,"cuisson_min":20,"temps_min":30,"tranche":30,"leger":true,"saisons":["automne","hiver"],"vegetarien":false,"boeuf":false,"portions":4,"ingredients":[{"nom":"carotte","quantite":3,"unite":"pièce","rayon":"Fruits et légumes","placard":false}],"etapes":["…"],"astuce":"…","groupe":null,"source":"Liste perso","statut":"valide"}]}
```

Dans ce fichier, `id` correspond au `slug`. Le champ `tranche` peut être ignoré, il se recalcule à partir de `temps_min`. L'import doit **ignorer les doublons** (même slug) et afficher un résumé du type « 52 importées, 3 déjà présentes ».

## Garder le projet Supabase actif

Les projets gratuits sont mis en pause après une semaine sans activité. Il faut trois sécurités :
1. **Solution principale** : une tâche **GitHub Actions** programmée tous les 3 jours, qui fait une petite requête de lecture sur Supabase. L'URL et la clé anon sont rangées dans les secrets du dépôt. Prévoir une table ou une fonction de « ping » lisible sans connexion, qui n'expose aucune donnée.
2. **Chaque ouverture de l'appli** lit la base.
3. **Un bouton « Garder la base active »** dans les réglages, avec la date du dernier contact. Si le projet est déjà en pause, afficher un message clair : « La base est en pause : relance-la depuis le tableau de bord Supabase (bouton Restore) ».

## Design

- Garder la référence :
  - couleur principale terracotta `#b4553a` (`#9c4630` en thème sombre) ;
  - basilic `#1f5a3c`, citron `#f4c542` ;
  - polices Young Serif pour les titres et Figtree pour le texte ;
  - thème clair et sombre.
- Logo : la toque au trait blanc sur fond terracotta (`toque.svg`, `toque-512.png`, `apple-touch-icon.png`, fournis).
- iPhone d'abord :
  - affichage correct à 380 px de large ;
  - zones de tap d'au moins 44 px ;
  - marges de sécurité iOS (`env(safe-area-inset-*)`) ;
  - le swipe doit bien marcher au doigt (`touch-action: pan-y` sur les cartes, pour garder le défilement vertical).

## Contraintes

- Gratuit : offres gratuites de Supabase et de GitHub.
- Usage privé, éventuellement avec quelques amis : chaque compte ne voit que ses données, aucun secret dans le code côté navigateur.
- Code simple et commenté : je dois pouvoir y revenir facilement avec Claude.

## Première étape demandée à Claude Code

1. Lire `menus-reference.html` et me résumer sa structure.
2. Me proposer l'arborescence du projet, le SQL Supabase (tables, RLS, ping) et le workflow GitHub Actions.
3. Une fois validé : construire l'appli, puis m'expliquer pas à pas comment
   - créer le projet Supabase et y coller le SQL ;
   - activer GitHub Pages et ajouter les secrets ;
   - importer mes recettes ;
   - installer l'appli sur mon iPhone.
