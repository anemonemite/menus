# Menus de la semaine

Petite web app (PWA) pour choisir ses recettes de la semaine en swipant, obtenir la liste de courses rangée par rayon et garder les fiches recettes. Elle s'installe sur l'écran d'accueil de l'iPhone. Chaque compte a sa propre base de recettes.

- **Front** : HTML, CSS et JavaScript sans framework, hébergé sur GitHub Pages.
- **Backend** : Supabase (base Postgres et comptes), offre gratuite.
- **Hors ligne** : un service worker garde l'appli en cache. La sélection, la liste de courses, les cases cochées et les fiches sont enregistrées sur le téléphone : elles restent consultables au supermarché sans réseau. Les modifications de la base (ajout, modification, suppression) demandent du réseau.

## Fichiers

| Fichier | Rôle |
|---|---|
| `index.html` | Structure : écran de connexion, 4 onglets, panneaux Filtres, Réglages et formulaire de recette |
| `css/style.css` | Design repris de la référence : terracotta, basilic, citron, thèmes clair et sombre, marges iPhone |
| `js/config.js` | Adresse et clé publique du projet Supabase (**à remplir**) |
| `js/auth.js` | Connexion, création de compte, mot de passe oublié, déconnexion |
| `js/store.js` | Lecture et écriture des recettes dans Supabase, copie locale, import, export, ping |
| `js/liste.js` | Liste de courses commune : lecture, file d'attente hors ligne, mises à jour en direct |
| `js/courses.js` | Fusion des ingrédients pour la liste de courses (`merged`, `canon`, tables `PW`, `ALIAS`, `VOL`) |
| `js/fichier.js` | Image PNG d'une fiche (`drawFiche`) et enregistrement / partage iOS |
| `js/app.js` | Logique de l'appli : cartes à swiper, filtres, courses, fiches, Mes recettes, formulaire, réglages |
| `js/vendor/supabase.js` | Bibliothèque supabase-js copiée ici, pour marcher hors ligne |
| `sw.js` | Service worker (cache pour le hors ligne) |
| `manifest.webmanifest`, `icons/` | Nom « Menus » et icône de l'appli installée |
| `data/recettes-depart.json` | Recettes de départ proposées aux comptes dont la base est vide |
| `supabase/schema.sql` | Tables, sécurité (RLS) et fonction `ping()`, à coller dans Supabase |
| `.github/workflows/keepalive.yml` | Tâche programmée qui garde le projet Supabase actif |
| `menus-reference.html`, `menus-webapp.md` | L'artefact d'origine et le brief, gardés comme référence (pas utilisés par l'appli) |

---

## Mise en ligne pas à pas

### 1. Créer le projet Supabase (10 min)

1. Va sur <https://supabase.com/dashboard> et connecte-toi (le même compte que pour le Carnet Forme).
2. Clique sur **New project** :
   - **Name** : `menus` ;
   - **Database password** : clique sur **Generate** et garde-le dans un coin (tu n'en auras normalement pas besoin) ;
   - **Region** : *West EU (Paris)* ou *Central EU (Frankfurt)* ;
   - plan **Free**. C'est ton 2e projet actif : l'offre gratuite en autorise deux.
3. Attends 1 à 2 minutes que le projet soit prêt.
4. Menu de gauche **SQL Editor**, puis **New query**. Colle tout le contenu de `supabase/schema.sql`, puis clique sur **Run**. Résultat attendu : « Success. No rows returned ».
5. Menu **Project Settings**, puis **API Keys**. Note deux valeurs :
   - l'**URL du projet** (en haut de la page **Data API**, de la forme `https://abcd1234.supabase.co`) ;
   - la clé **publishable** (`sb_publishable_…`) ou, à défaut, la clé **anon** (`eyJ…`).
   Ne prends **jamais** la clé `secret` / `service_role`.
6. Menu **Authentication**, puis **URL Configuration** :
   - **Site URL** : `https://anemonemite.github.io/menus/` ;
   - **Redirect URLs** : ajoute la même adresse.
   Les liens des e-mails (confirmation du compte, mot de passe oublié) ramèneront ainsi vers l'appli.

### 2. Brancher l'appli sur Supabase

Ouvre `js/config.js` (sur GitHub : le fichier, puis l'icône crayon) et remplace les deux valeurs :

```js
export const SUPABASE_URL = "https://abcd1234.supabase.co";
export const SUPABASE_ANON_KEY = "sb_publishable_…";
```

Enregistre avec **Commit changes**. (Ou donne-moi les deux valeurs et je le fais.)

### 3. Activer GitHub Pages

1. Sur le dépôt : **Settings**, puis **Pages** dans le menu de gauche.
2. **Source** : *Deploy from a branch*. **Branch** : `main`, dossier `/ (root)`. Clique sur **Save**.
3. Après 1 à 2 minutes, l'appli est en ligne sur <https://anemonemite.github.io/menus/>.

Le dépôt doit être **public** : GitHub Pages n'est gratuit que pour les dépôts publics. Aucun secret n'est dans le code : la clé publique est faite pour être visible, la sécurité repose sur les règles RLS de la base.

### 4. Ajouter les secrets pour la tâche « Garder Supabase actif »

1. Sur le dépôt : **Settings**, puis **Secrets and variables**, puis **Actions**.
2. **New repository secret**, deux fois :
   - `SUPABASE_URL` : l'URL du projet ;
   - `SUPABASE_ANON_KEY` : la clé publique (la même que dans `config.js`).
3. Onglet **Actions** du dépôt, puis **Garder Supabase actif**, puis **Run workflow** pour tester. Une coche verte = tout va bien.

Ensuite la tâche tourne seule tous les 3 jours. Si elle échoue (projet en pause), GitHub t'envoie un e-mail.

À savoir : GitHub met en veille les tâches programmées d'un dépôt sans aucun commit depuis 60 jours. Il prévient par e-mail ; il suffit alors de cliquer sur **Enable workflow** dans l'onglet Actions.

### 5. Créer ton compte et importer tes recettes

1. Ouvre <https://anemonemite.github.io/menus/>, appuie sur **Créer un compte**, indique ton e-mail et un mot de passe (8 caractères minimum).
2. Clique sur le lien reçu par e-mail (regarde dans les spams), puis connecte-toi.
3. Roue dentée (Réglages), bloc **Sauvegarde des recettes**, bouton **Importer (JSON)**, choisis ton fichier `recettes-AAAA-MM-JJ.json`. L'appli affiche ce qu'elle va faire (« 61 nouvelles, 0 déjà présentes ») : confirme avec **Importer**.

Pour un ami : il crée son compte de la même façon. Sa base est vide, l'appli lui propose **Charger les recettes de départ** : il reçoit une copie des recettes de `data/recettes-depart.json`. Ce qu'il modifie ou supprime ne touche pas tes recettes.

### 6. Installer l'appli sur l'iPhone

1. Ouvre <https://anemonemite.github.io/menus/> dans **Safari** (pas Chrome).
2. Bouton **Partager** (le carré avec une flèche vers le haut), puis **Sur l'écran d'accueil**.
3. Le nom proposé est « Menus » : appuie sur **Ajouter**.
4. Ouvre l'appli depuis l'icône à la toque et connecte-toi : la session reste ouverte.

---

## Garder la base active (3 sécurités)

Un projet Supabase gratuit est mis en pause après 7 jours sans activité.

1. **Tâche GitHub Actions** tous les 3 jours (voir étape 4) : elle appelle la fonction `ping()`, qui ne renvoie que l'heure du serveur et n'expose aucune donnée.
2. **Chaque ouverture de l'appli** lit la base et appelle `ping()`.
3. **Réglages** (roue dentée en haut à droite) > **Garder la base active**, avec la date du dernier contact.

Si le projet est quand même en pause, l'appli affiche : « La base est en pause : relance-la depuis le tableau de bord Supabase (bouton Restore) ». Va alors sur <https://supabase.com/dashboard>, ouvre le projet `menus` et clique sur **Restore project**. Les données ne sont pas perdues.

## Mettre à jour l'appli

Après une modification des fichiers, change `VERSION` dans `sw.js` (par exemple `menus-v2`) : l'iPhone récupère la nouvelle version à l'ouverture suivante (parfois il faut fermer et rouvrir l'appli deux fois).

## Liste de courses commune

Deux comptes (ou plus) peuvent partager la même liste : recettes gardées, fiches, articles ajoutés à la main et cases cochées.

1. L'un ouvre **Réglages** > **Liste de courses commune** > **Créer une liste commune**. Sa liste actuelle devient la liste commune et un code de 6 caractères s'affiche ; **Envoyer le code** le partage par message.
2. L'autre ouvre le même bloc, tape le code et appuie sur **Rejoindre**. Sa liste locale est remplacée par la liste commune.
3. Ensuite, tout ce que l'un fait apparaît chez l'autre en direct. Hors ligne, les modifications attendent sur le téléphone et partent au retour du réseau (le bandeau de l'onglet Courses l'indique).

**Quitter la liste commune** garde une copie de la liste sur le téléphone. Une liste dont tout le monde est parti est supprimée. Un compte ne peut être que dans une liste commune à la fois.

Les tables `listes` et `liste_membres` et leurs fonctions sont à la fin de `supabase/schema.sql`. La liste n'est visible que par ses membres (RLS).

## Articles ajoutés à la main

Dans l'onglet **Courses**, le champ **Ajouter un article** accepte tout ce qui n'est pas dans une recette (papier toilette, lessive…). Le rayon est deviné pendant la frappe à partir d'un dictionnaire de mots-clés (`DEVINE` dans `js/courses.js`, à enrichir librement) ; on peut le changer avant d'appuyer sur **Ajouter**. **↺ Recommencer** vide aussi ces articles.

## Photos des recettes

Dans l'onglet **★ Mes recettes**, ouvre une recette puis **📷 Ajouter une photo**, ou passe par le formulaire (**Modifier**, champ **Photo**). Sur iPhone, on peut prendre la photo ou la choisir dans la galerie. Le téléphone la recadre en carré et la réduit à 320 px (environ 20 Ko) avant l'envoi. Elle est rangée dans le Stockage Supabase (dossier `photos`), et la base ne garde que son adresse. 200 photos font environ 4 Mo, très loin du 1 Go gratuit. Une photo déjà vue reste dans le cache du téléphone et s'affiche hors ligne.

## Envoyer des recettes à un autre compte

Dans **★ Mes recettes**, ouvre une recette puis **📤 Envoyer** et indique l'adresse e-mail du compte qui la recevra. Les membres de ta liste commune et tes derniers destinataires sont proposés. 

Pour en envoyer plusieurs d'un coup, appuie sur **Sélectionner** (ou fais un appui long sur une recette), coche les recettes voulues, puis **📤 Envoyer** dans la barre du bas. Les cochées le restent quand on change de filtre ou de recherche. **Tout sélectionner** coche les recettes affichées : avec le filtre 📖 d'un livre, ça envoie tout le livre. La même barre permet aussi de mettre toutes les recettes cochées **🛒 Aux courses**.

Chez l'autre, un encadré « 📥 recettes reçues » apparaît en haut de Mes recettes (et un point citron sur l'onglet) :
- **Ajouter** copie la recette dans sa base, photo comprise (la photo est recopiée dans son dossier) ;
- si une recette avec le même identifiant ou le même titre existe déjà, elle est marquée « Déjà dans tes recettes » et le choix est **Remplacer** ou **Ignorer** : jamais de doublon ;
- **Tout ajouter** n'ajoute que les nouvelles.

L'expéditeur ne sait pas si l'adresse a un compte. Un envoi n'est visible que par l'expéditeur et le destinataire, et il est effacé au bout de 30 jours s'il n'a pas été traité (table `envois`, à la fin de `supabase/schema.sql`).

## Plus tard (idées)

- Synchroniser les filtres et le nombre de personnes entre plusieurs appareils : la table `etat` est déjà créée dans `schema.sql`.
- Propositions de recettes par Claude : une Supabase Edge Function qui appelle l'API Claude, la clé restant dans les secrets Supabase et jamais dans le site.
