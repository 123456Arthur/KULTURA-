-- Migration 001 : schéma initial
-- Toutes les dates sont en timestamptz (stockées en UTC, affichées en Indian/Antananarivo).

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TYPE role_utilisateur AS ENUM ('administrateur', 'editeur', 'lecteur');
CREATE TYPE statut_page AS ENUM ('actif', 'en_attente_acces', 'suspendu', 'archive');
CREATE TYPE statut_capture AS ENUM ('planifiee', 'en_cours', 'capturee', 'capturee_en_retard', 'en_retry', 'echec_definitif');
CREATE TYPE statut_job AS ENUM ('en_attente', 'en_cours', 'termine', 'echec', 'annule');

CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         text UNIQUE NOT NULL,
  nom           text NOT NULL,
  password_hash text NOT NULL,
  role          role_utilisateur NOT NULL DEFAULT 'lecteur',
  actif         boolean NOT NULL DEFAULT true,
  last_login_at timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE responsables (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nom        text NOT NULL,
  email      text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE pages (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code               text UNIQUE NOT NULL,            -- slug, ex. 'tetik-asako'
  nom                text NOT NULL,
  facebook_page_id   text UNIQUE,                     -- NULL = À compléter
  url                text,                            -- NULL = À compléter
  domaine            text,                            -- NULL = À compléter
  responsable_id     uuid REFERENCES responsables(id),
  followers_initiaux integer,                         -- valeur de départ fournie (à confirmer)
  followers_cibles   integer NOT NULL CHECK (followers_cibles > 0),
  statut             statut_page NOT NULL DEFAULT 'en_attente_acces',
  token_chiffre      bytea,                           -- chiffré, jamais exposé
  created_at         timestamptz NOT NULL DEFAULT now(),
  -- Exclusion formelle de BTC (appliquée aussi dans le code)
  CONSTRAINT pages_exclut_btc CHECK (lower(code) <> 'btc' AND lower(nom) <> 'btc')
);

CREATE TABLE page_follower_snapshots (
  id          bigserial PRIMARY KEY,
  page_id     uuid NOT NULL REFERENCES pages(id),
  followers   integer,                                -- NULL = donnée indisponible
  captured_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX pfs_page_time_idx ON page_follower_snapshots (page_id, captured_at DESC);

CREATE TABLE posts (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id         text NOT NULL UNIQUE,               -- identifiant Facebook
  page_id         uuid NOT NULL REFERENCES pages(id),
  published_at    timestamptz NOT NULL,               -- UTC, depuis created_time
  permalink       text,
  caption         text,
  media_url       text,                               -- photo ou miniature
  format          text,                               -- NULL = À compléter
  first_seen_at   timestamptz NOT NULL DEFAULT now(),
  capture_due_at  timestamptz NOT NULL,               -- published_at + 36 h (calculé dans le code)
  capture_status  statut_capture NOT NULL DEFAULT 'planifiee',
  captured_at     timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX posts_page_pub_idx ON posts (page_id, published_at DESC);
CREATE INDEX posts_due_idx ON posts (capture_status, capture_due_at);

CREATE TABLE metric_snapshots (
  id                    bigserial PRIMARY KEY,
  post_id               uuid NOT NULL REFERENCES posts(id),
  type_capture          text NOT NULL DEFAULT 'J+36h' CHECK (type_capture IN ('J+36h')),
  likes                 integer,                      -- NULL, jamais 0 par défaut
  comments              integer,
  shares                integer,
  views                 integer,
  reach                 integer,
  followers_at_capture  integer,
  engagement_rate       numeric(7,4),                 -- NULL si aucun dénominateur
  denominateur_type     text CHECK (denominateur_type IN ('portee', 'abonnes')),
  donnees_indisponibles text[] NOT NULL DEFAULT '{}',
  is_final              boolean NOT NULL DEFAULT true,
  raw_response          jsonb,
  captured_at           timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT metric_snapshot_unique UNIQUE (post_id, type_capture)
);

CREATE TABLE objectives (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  page_id         uuid NOT NULL REFERENCES pages(id),
  periode_debut   date,                               -- NULL = À compléter
  periode_fin     date,                               -- NULL = À compléter
  cible_followers integer,
  cible_likes     integer,
  cible_partages  integer,
  cible_reach     integer,
  created_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT objectif_periode_valide CHECK (periode_fin IS NULL OR periode_debut IS NULL OR periode_fin > periode_debut)
);

CREATE TABLE competitors (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nom          text NOT NULL,
  url          text,
  domaine      text NOT NULL,
  followers    integer,
  notes        text,
  derniere_maj timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX competitors_domaine_idx ON competitors (domaine);

CREATE TABLE ideas (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  titre       text NOT NULL,
  description text,
  page_id     uuid REFERENCES pages(id),
  format      text,
  objectif    text,
  statut      text NOT NULL DEFAULT 'idee' CHECK (statut IN ('idee', 'en_preparation', 'publiee', 'abandonnee')),
  auteur_id   uuid REFERENCES users(id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- File de tâches persistante (PostgreSQL, FOR UPDATE SKIP LOCKED)
CREATE TABLE jobs (
  id               bigserial PRIMARY KEY,
  type             text NOT NULL CHECK (type IN ('detect_posts', 'capture_post', 'page_followers')),
  cle_idempotence  text NOT NULL UNIQUE,              -- ex. 'capture:<post_uuid>:J+36h'
  payload          jsonb NOT NULL DEFAULT '{}',
  statut           statut_job NOT NULL DEFAULT 'en_attente',
  run_at           timestamptz NOT NULL DEFAULT now(),
  tentatives       integer NOT NULL DEFAULT 0,
  max_tentatives   integer NOT NULL DEFAULT 4,
  verrou_par       text,
  verrou_expire_at timestamptz,
  erreur           text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX jobs_queue_idx ON jobs (statut, run_at);

CREATE TABLE job_runs (
  id          bigserial PRIMARY KEY,
  job_id      bigint REFERENCES jobs(id),
  type        text NOT NULL,
  statut      text NOT NULL CHECK (statut IN ('succes', 'echec', 'partiel')),
  tentative   integer NOT NULL,
  erreur      text,
  started_at  timestamptz NOT NULL,
  finished_at timestamptz
);

CREATE TABLE alerts (
  id           bigserial PRIMARY KEY,
  type         text NOT NULL,
  page_id      uuid REFERENCES pages(id),
  post_id      uuid REFERENCES posts(id),
  message      text NOT NULL,
  statut       text NOT NULL DEFAULT 'ouverte' CHECK (statut IN ('ouverte', 'vue', 'resolue')),
  created_at   timestamptz NOT NULL DEFAULT now(),
  resolved_at  timestamptz
);

CREATE TABLE audit_logs (
  id         bigserial PRIMARY KEY,
  user_id    uuid REFERENCES users(id),
  action     text NOT NULL,
  cible      text,
  details    jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Seed : 7 pages, BTC absente. Responsables, domaines et URLs : À compléter via l'interface.
INSERT INTO pages (code, nom, followers_initiaux, followers_cibles, statut) VALUES
  ('tetik-asako',                  'Tetik’asako',                    2100,  6300,  'en_attente_acces'),
  ('fanilon-mpandraharaha',        'Fanilon’ny Mpandraharaha',       2300,  6900,  'en_attente_acces'),
  ('leadership-training-institute','Leadership Training Institute',  20000, 40000, 'en_attente_acces'),
  ('tanana-art-gallery',           'Tanàna Art Gallery',             1800,  6300,  'en_attente_acces'),
  ('tsidika',                      'Tsidika',                        51000, 76500, 'en_attente_acces'),
  ('tatitra',                      'Tatitra',                        26000, 39000, 'en_attente_acces'),
  ('natiora-kely',                 'Natiora Kely',                   1400,  6300,  'actif');
