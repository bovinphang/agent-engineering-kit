BEGIN;
SELECT pg_advisory_xact_lock(4876289130);
CREATE TABLE IF NOT EXISTS aek_projects (
  id uuid PRIMARY KEY,
  org text NOT NULL,
  data jsonb NOT NULL,
  UNIQUE (org,id)
);
CREATE UNIQUE INDEX IF NOT EXISTS aek_repository ON aek_projects (lower(data->>'repository'));
CREATE TABLE IF NOT EXISTS aek_runs (
  project uuid NOT NULL REFERENCES aek_projects(id),
  id text NOT NULL,
  data jsonb NOT NULL,
  checked_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project,id)
);
CREATE TABLE IF NOT EXISTS aek_audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  project uuid NOT NULL REFERENCES aek_projects(id),
  at timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor text NOT NULL,
  event text NOT NULL,
  run_id text,
  snapshot jsonb NOT NULL,
  request_id text,
  digest text,
  UNIQUE(project,actor,request_id)
);
CREATE INDEX IF NOT EXISTS aek_history ON aek_audit(project,id DESC);
CREATE TABLE IF NOT EXISTS aek_publications (
  project uuid NOT NULL REFERENCES aek_projects(id),
  sha text NOT NULL,
  run_id text NOT NULL,
  expected boolean NOT NULL,
  sent boolean,
  retry_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project,sha)
);
COMMIT;
