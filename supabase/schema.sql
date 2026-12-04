-- =====================================================================
-- Menus de la semaine : schéma Supabase
-- À coller en entier dans Supabase > SQL Editor > New query > Run.
-- Peut être relancé sans risque (if not exists / or replace).
-- =====================================================================

-- ---------- Table des recettes : une ligne par recette et par compte ----------
create table if not exists public.recettes (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null default auth.uid() references auth.users(id) on delete cascade,
  slug            text not null,                       -- = "id" dans l'export JSON
  titre           text not null,
  description     text not null default '',
  categorie       text not null default 'plat'
                  check (categorie in ('plat','salade','soupe','quiche','bowl','brunch','dessert')),
  cuisine         text not null default 'francaise'
                  check (cuisine in ('francaise','mediterraneenne','italienne','espagnole','orientale',
                                     'asiatique','indienne','mexicaine','antillaise','autre')),
  difficulte      text not null default 'facile' check (difficulte in ('facile','moyen','debr')),
  preparation_min int  not null default 0 check (preparation_min >= 0),
  cuisson_min     int  not null default 0 check (cuisson_min >= 0),
  temps_min       int  not null default 0 check (temps_min >= 0),
  portions        int  not null default 4 check (portions between 1 and 24),
  leger           boolean not null default false,
  vegetarien      boolean not null default false,
  boeuf           boolean not null default false,
  saisons         text[]  not null default '{}',      -- printemps, ete, automne, hiver
  ingredients     jsonb   not null default '[]',      -- [{nom, quantite, unite, rayon, placard}]
  etapes          jsonb   not null default '[]',      -- ["…", "…"]
  astuce          text    not null default '',
  groupe          text,                                -- ex. « Risotto » : évite 2 variantes la même semaine
  source          text    not null default '',
  livre           text,                                -- livre de cuisine (facultatif)
  page            int check (page > 0),                -- page dans ce livre (facultatif)
  statut          text    not null default 'a_valider' check (statut in ('a_valider','valide')),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (user_id, slug)                               -- l'import ignore les slugs déjà présents
);

create index if not exists recettes_user_idx on public.recettes(user_id);

-- updated_at mis à jour automatiquement à chaque modification
create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$ begin new.updated_at = now(); return new; end $$;

drop trigger if exists recettes_touch on public.recettes;
create trigger recettes_touch before update on public.recettes
  for each row execute function public.touch_updated_at();

-- ---------- Sécurité : chaque compte ne voit et ne modifie que ses recettes ----------
alter table public.recettes enable row level security;

drop policy if exists "recettes_select_own" on public.recettes;
drop policy if exists "recettes_insert_own" on public.recettes;
drop policy if exists "recettes_update_own" on public.recettes;
drop policy if exists "recettes_delete_own" on public.recettes;

create policy "recettes_select_own" on public.recettes for select to authenticated
  using (user_id = auth.uid());
create policy "recettes_insert_own" on public.recettes for insert to authenticated
  with check (user_id = auth.uid());
create policy "recettes_update_own" on public.recettes for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "recettes_delete_own" on public.recettes for delete to authenticated
  using (user_id = auth.uid());

-- Les visiteurs non connectés (rôle anon) n'ont aucun accès à la table.
revoke all on public.recettes from anon;

-- ---------- (Plus tard) état de la semaine synchronisé entre appareils ----------
create table if not exists public.etat (
  user_id    uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  data       jsonb not null default '{}',
  updated_at timestamptz not null default now()
);
alter table public.etat enable row level security;
drop policy if exists "etat_own" on public.etat;
create policy "etat_own" on public.etat for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
revoke all on public.etat from anon;

-- ---------- Ping « garder la base active » ----------
-- Lisible sans connexion, ne renvoie que l'heure du serveur : aucune donnée exposée.
-- Appelé par GitHub Actions (tous les 3 jours), à chaque ouverture de l'appli
-- et par le bouton « Garder la base active ».
create or replace function public.ping() returns timestamptz
language sql stable security invoker as $$ select now() $$;

revoke all on function public.ping() from public;
grant execute on function public.ping() to anon, authenticated;

-- ---------- Mise à jour du 2026-12 : livre de cuisine et page ----------
-- (sans effet si les colonnes existent déjà)
alter table public.recettes add column if not exists livre text;
alter table public.recettes add column if not exists page int check (page > 0);

-- ---------- Mise à jour du 2026-12 : catégorie « dessert » ----------
-- (les desserts ne sont pas proposés en cartes à swiper ; on les ajoute aux courses depuis Ma base)
alter table public.recettes drop constraint if exists recettes_categorie_check;
alter table public.recettes add constraint recettes_categorie_check
  check (categorie in ('plat','salade','soupe','quiche','bowl','brunch','dessert'));
