// Réglages du projet Supabase « menus » (tableau de bord Supabase > Project Settings > API Keys).
// La clé « anon » / « publishable » est publique par conception : elle peut être dans le code du site,
// car la sécurité repose sur les règles RLS de la base. Ne JAMAIS mettre ici la clé « service_role » / « secret ».
export const SUPABASE_URL = "https://VOTRE-PROJET.supabase.co";      // à remplir
export const SUPABASE_ANON_KEY = "VOTRE-CLE-PUBLIQUE";              // à remplir (commence par sb_publishable_ ou eyJ…)
