import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

const migrationUrl = new URL('../migrations/010_doubleheader_imports.sql',import.meta.url);

test('la migración conserva la fecha programada y registra la fecha real de J17',async() => {
  const sql = await fs.readFile(migrationUrl,'utf8');
  assert.match(sql,/ADD COLUMN actual_played_on date/iu);
  assert.match(sql,/SET actual_played_on=played_on/iu);
  assert.match(sql,/CREATE INDEX rewards_games_actual_played_on_idx/iu);
  assert.match(sql,/UPDATE rewards_games[\s\S]*actual_played_on\s*=\s*'2026-11-29'[\s\S]*sequence_number\s*=\s*17/iu);
  assert.doesNotMatch(sql,/DROP CONSTRAINT[\s\S]*rewards_games_played_on_key/iu);
  assert.doesNotMatch(sql,/INSERT INTO rewards_attendance/iu);
});

test('el lote de doble cartelera es idempotente y enlaza exactamente dos importaciones y juegos',async() => {
  const sql = await fs.readFile(migrationUrl,'utf8');
  assert.match(sql,/CREATE TABLE rewards_doubleheader_imports/iu);
  assert.match(sql,/batch_key char\(64\) NOT NULL UNIQUE/iu);
  assert.match(sql,/first_import_id uuid NOT NULL UNIQUE REFERENCES rewards_imports/iu);
  assert.match(sql,/second_import_id uuid NOT NULL UNIQUE REFERENCES rewards_imports/iu);
  assert.match(sql,/first_game_id uuid NOT NULL REFERENCES rewards_games/iu);
  assert.match(sql,/second_game_id uuid NOT NULL REFERENCES rewards_games/iu);
  assert.match(sql,/CHECK \(first_game_id <> second_game_id\)/iu);
  assert.match(sql,/cutoff_time time NOT NULL/iu);
  assert.match(sql,/summary jsonb NOT NULL/iu);
  assert.match(sql,/ADD COLUMN attendance_basis text NOT NULL DEFAULT 'scan'/iu);
  assert.match(sql,/CHECK \(attendance_basis IN \('scan','doubleheader_inference'\)\)/iu);
  assert.match(sql,/ADD COLUMN attendance_metadata jsonb NOT NULL/iu);
});
