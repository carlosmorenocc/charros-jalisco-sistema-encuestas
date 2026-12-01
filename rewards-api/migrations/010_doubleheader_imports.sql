-- Keep the scheduled date unique for backwards-compatible technical corrections,
-- while recording the real date on which a postponed game was played.
ALTER TABLE rewards_games
  ADD COLUMN actual_played_on date;

UPDATE rewards_games
SET actual_played_on=played_on;

ALTER TABLE rewards_games
  ALTER COLUMN actual_played_on SET NOT NULL;

CREATE INDEX rewards_games_actual_played_on_idx
  ON rewards_games(actual_played_on);

UPDATE rewards_games
SET actual_played_on='2026-11-29',
    display_name='J1 reprogramado: Venados de Mazatlán vs Charros'
WHERE sequence_number=17
  AND played_on='2026-11-27';

CREATE TABLE rewards_doubleheader_imports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_key char(64) NOT NULL UNIQUE,
  first_import_id uuid NOT NULL UNIQUE REFERENCES rewards_imports(id) ON DELETE RESTRICT,
  second_import_id uuid NOT NULL UNIQUE REFERENCES rewards_imports(id) ON DELETE RESTRICT,
  first_game_id uuid NOT NULL REFERENCES rewards_games(id) ON DELETE RESTRICT,
  second_game_id uuid NOT NULL REFERENCES rewards_games(id) ON DELETE RESTRICT,
  cutoff_time time NOT NULL,
  summary jsonb NOT NULL,
  imported_by uuid NOT NULL REFERENCES rewards_users(id) ON DELETE RESTRICT,
  imported_at timestamptz NOT NULL DEFAULT now(),
  CHECK (first_game_id <> second_game_id)
);

ALTER TABLE rewards_attendance
  ADD COLUMN attendance_basis text NOT NULL DEFAULT 'scan'
    CHECK (attendance_basis IN ('scan','doubleheader_inference')),
  ADD COLUMN attendance_metadata jsonb NOT NULL DEFAULT '{}'::jsonb;

CREATE INDEX rewards_attendance_doubleheader_inference_idx
  ON rewards_attendance(game_id,program_id)
  WHERE attendance_basis='doubleheader_inference';
