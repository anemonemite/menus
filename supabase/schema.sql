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

-- =====================================================================
-- Mise à jour du 2026-12 : liste de courses commune entre comptes
-- Une liste commune a un code d'invitation (6 caractères). Chaque compte appartient
-- au plus à une liste commune. Tout membre peut lire et modifier la liste ;
-- les autres comptes ne la voient pas.
-- =====================================================================
create table if not exists public.listes (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique,                    -- code d'invitation, ex. « K7MPQ2 »
  semaine     jsonb not null default '{}',             -- {props, fiches} : recettes gardées et leurs fiches
  coches      jsonb not null default '{}',             -- articles cochés : {"oignon|pièce": true, "x:abc": true}
  extras      jsonb not null default '[]',             -- articles ajoutés à la main : [{id, nom, rayon}]
  updated_at  timestamptz not null default now()
);
create table if not exists public.liste_membres (
  liste_id  uuid not null references public.listes(id) on delete cascade,
  user_id   uuid not null default auth.uid() references auth.users(id) on delete cascade,
  email     text,                                      -- pour afficher « partagée avec … »
  primary key (liste_id, user_id)
);
create index if not exists liste_membres_user_idx on public.liste_membres(user_id);

drop trigger if exists listes_touch on public.listes;
create trigger listes_touch before update on public.listes
  for each row execute function public.touch_updated_at();

-- « suis-je membre de cette liste ? » (security definer : évite une boucle dans les règles RLS)
create or replace function public.est_membre(p_liste uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.liste_membres where liste_id = p_liste and user_id = auth.uid())
$$;

alter table public.listes enable row level security;
alter table public.liste_membres enable row level security;
drop policy if exists "listes_membres_lisent" on public.listes;
drop policy if exists "listes_membres_modifient" on public.listes;
drop policy if exists "membres_lisent" on public.liste_membres;
drop policy if exists "membres_quittent" on public.liste_membres;
create policy "listes_membres_lisent" on public.listes for select to authenticated using (public.est_membre(id));
create policy "listes_membres_modifient" on public.listes for update to authenticated
  using (public.est_membre(id)) with check (public.est_membre(id));
create policy "membres_lisent" on public.liste_membres for select to authenticated using (public.est_membre(liste_id));
create policy "membres_quittent" on public.liste_membres for delete to authenticated using (user_id = auth.uid());
-- création et ajout de membres : uniquement par les fonctions ci-dessous
revoke all on public.listes, public.liste_membres from anon;

-- quitte la liste commune actuelle (et supprime les listes devenues vides)
create or replace function public.quitter_liste() returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'non connecté'; end if;
  delete from public.liste_membres where user_id = auth.uid();
  delete from public.listes l where not exists (select 1 from public.liste_membres m where m.liste_id = l.id);
end $$;

-- crée une liste commune à partir de la liste actuelle ; renvoie {id, code}
create or replace function public.creer_liste(p_semaine jsonb, p_coches jsonb, p_extras jsonb) returns json
language plpgsql security definer set search_path = public as $$
declare v_code text; v_id uuid; abc constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
begin
  if auth.uid() is null then raise exception 'non connecté'; end if;
  perform public.quitter_liste();
  loop  -- code de 6 caractères sans 0/O ni 1/I/L, pour éviter les confusions
    v_code := '';
    for i in 1..6 loop v_code := v_code || substr(abc, 1 + floor(random() * length(abc))::int, 1); end loop;
    exit when not exists (select 1 from public.listes where code = v_code);
  end loop;
  insert into public.listes(code, semaine, coches, extras)
    values (v_code, coalesce(p_semaine, '{}'), coalesce(p_coches, '{}'), coalesce(p_extras, '[]'))
    returning id into v_id;
  insert into public.liste_membres(liste_id, user_id, email) values (v_id, auth.uid(), auth.jwt() ->> 'email');
  return json_build_object('id', v_id, 'code', v_code);
end $$;

-- rejoint la liste commune qui a ce code ; renvoie son id
create or replace function public.rejoindre_liste(p_code text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if auth.uid() is null then raise exception 'non connecté'; end if;
  select id into v_id from public.listes where code = upper(trim(p_code));
  if v_id is null then raise exception 'code inconnu'; end if;
  if not public.est_membre(v_id) then
    perform public.quitter_liste();
    insert into public.liste_membres(liste_id, user_id, email) values (v_id, auth.uid(), auth.jwt() ->> 'email');
  end if;
  return v_id;
end $$;

-- petites modifications atomiques (deux personnes peuvent cocher en même temps au supermarché)
create or replace function public.liste_cocher(p_liste uuid, p_cle text, p_val boolean) returns void
language sql security invoker set search_path = public as $$
  update public.listes set coches = case when p_val then coches || jsonb_build_object(p_cle, true) else coches - p_cle end
  where id = p_liste
$$;
create or replace function public.liste_extra_ajout(p_liste uuid, p_item jsonb) returns void
language sql security invoker set search_path = public as $$
  update public.listes set extras = coalesce((select jsonb_agg(e) from jsonb_array_elements(extras) e
    where e ->> 'id' <> p_item ->> 'id'), '[]'::jsonb) || jsonb_build_array(p_item)
  where id = p_liste
$$;
create or replace function public.liste_extra_retrait(p_liste uuid, p_id text) returns void
language sql security invoker set search_path = public as $$
  update public.listes set extras = coalesce((select jsonb_agg(e) from jsonb_array_elements(extras) e
    where e ->> 'id' <> p_id), '[]'::jsonb), coches = coches - ('x:' || p_id)
  where id = p_liste
$$;

revoke all on function public.est_membre(uuid), public.quitter_liste(), public.creer_liste(jsonb, jsonb, jsonb),
  public.rejoindre_liste(text), public.liste_cocher(uuid, text, boolean), public.liste_extra_ajout(uuid, jsonb),
  public.liste_extra_retrait(uuid, text) from public, anon;
grant execute on function public.est_membre(uuid), public.quitter_liste(), public.creer_liste(jsonb, jsonb, jsonb),
  public.rejoindre_liste(text), public.liste_cocher(uuid, text, boolean), public.liste_extra_ajout(uuid, jsonb),
  public.liste_extra_retrait(uuid, text) to authenticated;

-- mises à jour en direct (Realtime) : l'autre téléphone est prévenu de chaque modification
do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'listes') then
    alter publication supabase_realtime add table public.listes;
  end if;
end $$;

-- =====================================================================
-- Mise à jour du 2026-12-08 : synchro de la semaine recette par recette
-- Avant, chaque téléphone renvoyait la semaine entière : une version périmée (téléphone resté
-- hors ligne, appli rouverte plus tard) écrasait les recettes et fiches ajoutées par l'autre.
-- Désormais on ajoute / retire UNE recette à la fois, côté serveur, sans toucher aux autres.
-- La semaine ne peut plus être remplacée d'un bloc (les anciennes versions de l'appli
-- qui essaieraient sont refusées, puis se mettent à jour).
-- =====================================================================
create or replace function public.liste_recette_ajout(p_liste uuid, p_prop jsonb, p_fiche jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare b text := p_prop ->> 'baseId';
begin
  if not public.est_membre(p_liste) then raise exception 'pas membre'; end if;
  update public.listes set semaine = jsonb_build_object(
    'props', coalesce((select jsonb_agg(e) from jsonb_array_elements(coalesce(semaine -> 'props', '[]')) e
                       where e ->> 'baseId' is distinct from b), '[]'::jsonb) || jsonb_build_array(p_prop),
    'fiches', case when p_fiche is null or jsonb_typeof(p_fiche) = 'null' then coalesce(semaine -> 'fiches', '[]')
              else coalesce((select jsonb_agg(e) from jsonb_array_elements(coalesce(semaine -> 'fiches', '[]')) e
                             where e ->> 'baseId' is distinct from b), '[]'::jsonb) || jsonb_build_array(p_fiche) end)
  where id = p_liste;
end $$;

create or replace function public.liste_recette_retrait(p_liste uuid, p_base text, p_fiche boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.est_membre(p_liste) then raise exception 'pas membre'; end if;
  update public.listes set semaine = jsonb_build_object(
    'props', coalesce((select jsonb_agg(e) from jsonb_array_elements(coalesce(semaine -> 'props', '[]')) e
                       where e ->> 'baseId' is distinct from p_base), '[]'::jsonb),
    'fiches', case when not p_fiche then coalesce(semaine -> 'fiches', '[]')
              else coalesce((select jsonb_agg(e) from jsonb_array_elements(coalesce(semaine -> 'fiches', '[]')) e
                             where e ->> 'baseId' is distinct from p_base), '[]'::jsonb) end)
  where id = p_liste;
end $$;

create or replace function public.liste_reset(p_liste uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.est_membre(p_liste) then raise exception 'pas membre'; end if;
  update public.listes set semaine = '{"props":[],"fiches":[]}', coches = '{}', extras = '[]' where id = p_liste;
end $$;

revoke all on function public.liste_recette_ajout(uuid, jsonb, jsonb), public.liste_recette_retrait(uuid, text, boolean),
  public.liste_reset(uuid) from public, anon;
grant execute on function public.liste_recette_ajout(uuid, jsonb, jsonb), public.liste_recette_retrait(uuid, text, boolean),
  public.liste_reset(uuid) to authenticated;

-- l'appli ne modifie plus directement que les cochés et les ajouts ; la semaine passe par les fonctions ci-dessus
revoke update on public.listes from authenticated;
grant update (coches, extras) on public.listes to authenticated;

-- =====================================================================
-- Mise à jour du 2026-12 : photo de chaque recette
-- La photo est réduite sur le téléphone (carré de 320 px, ~20 Ko) puis rangée dans le Stockage
-- Supabase (dossier « photos »), pas dans la base : la table ne garde que son adresse.
-- Dossier public, mais chaque fichier a un nom impossible à deviner, et chacun ne peut
-- ajouter ou supprimer que les fichiers de son propre sous-dossier (son identifiant).
-- =====================================================================
alter table public.recettes add column if not exists photo text;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', true, 300000, array['image/webp', 'image/jpeg'])
on conflict (id) do update set public = true, file_size_limit = 300000, allowed_mime_types = array['image/webp', 'image/jpeg'];

drop policy if exists "photos_ajout_perso" on storage.objects;
drop policy if exists "photos_modif_perso" on storage.objects;
drop policy if exists "photos_suppr_perso" on storage.objects;
create policy "photos_ajout_perso" on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "photos_modif_perso" on storage.objects for update to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "photos_suppr_perso" on storage.objects for delete to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text);

-- =====================================================================
-- Mise à jour du 2026-12 : envoi de recettes entre comptes
-- Une ligne = une recette envoyée à une adresse e-mail. Le destinataire la voit dans
-- « Mes recettes », l'ajoute (ou l'ignore), puis la ligne est supprimée.
-- L'expéditeur ne peut pas savoir si l'adresse a un compte. Les envois de plus de
-- 30 jours sont effacés automatiquement.
-- =====================================================================
create table if not exists public.envois (
  id          uuid primary key default gen_random_uuid(),
  de_user     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  de_email    text not null default lower(auth.jwt() ->> 'email'),
  a_email     text not null check (a_email = lower(a_email) and position('@' in a_email) > 1),
  recette     jsonb not null check (pg_column_size(recette) < 200000),
  created_at  timestamptz not null default now()
);
create index if not exists envois_a_email_idx on public.envois(a_email);

alter table public.envois enable row level security;
drop policy if exists "envois_envoyer" on public.envois;
drop policy if exists "envois_voir" on public.envois;
drop policy if exists "envois_supprimer" on public.envois;
-- on n'envoie qu'en son propre nom, et pas à soi-même
create policy "envois_envoyer" on public.envois for insert to authenticated
  with check (de_user = auth.uid() and de_email = lower(auth.jwt() ->> 'email') and a_email <> de_email);
-- seuls l'expéditeur et le destinataire voient (et peuvent supprimer) un envoi
create policy "envois_voir" on public.envois for select to authenticated
  using (a_email = lower(auth.jwt() ->> 'email') or de_user = auth.uid());
create policy "envois_supprimer" on public.envois for delete to authenticated
  using (a_email = lower(auth.jwt() ->> 'email') or de_user = auth.uid());
revoke all on public.envois from anon;

-- ménage : à chaque nouvel envoi, on efface ceux de plus de 30 jours
create or replace function public.purger_envois() returns trigger
language plpgsql security definer set search_path = public as $$
begin delete from public.envois where created_at < now() - interval '30 days'; return null; end $$;
drop trigger if exists envois_purge on public.envois;
create trigger envois_purge after insert on public.envois
  for each statement execute function public.purger_envois();
