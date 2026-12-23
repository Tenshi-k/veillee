import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { DONNEES } from './chemins.ts'

export const db = new DatabaseSync(join(DONNEES, 'veillee.db'))
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS dossiers (chemin TEXT PRIMARY KEY);
  CREATE TABLE IF NOT EXISTS series (
    id INTEGER PRIMARY KEY, cle TEXT UNIQUE NOT NULL, titre TEXT NOT NULL,
    tvmaze INTEGER, annee TEXT, note REAL, resume TEXT, affiche TEXT, fond TEXT, cherche INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE IF NOT EXISTS episodes (
    serie INTEGER NOT NULL REFERENCES series(id) ON DELETE CASCADE,
    saison INTEGER NOT NULL, numero INTEGER NOT NULL,
    titre TEXT, titre_vo TEXT, accroche TEXT, langue TEXT, resume TEXT, note REAL, duree REAL, image TEXT,
    PRIMARY KEY (serie, saison, numero));
  CREATE TABLE IF NOT EXISTS fichiers (
    id INTEGER PRIMARY KEY, chemin TEXT UNIQUE NOT NULL,
    serie INTEGER NOT NULL REFERENCES series(id) ON DELETE CASCADE,
    taille INTEGER NOT NULL, mtime REAL NOT NULL, duree REAL NOT NULL DEFAULT 0,
    numero INTEGER, explicite INTEGER NOT NULL DEFAULT 0,
    saison INTEGER NOT NULL, episode INTEGER NOT NULL DEFAULT 0,
    sur INTEGER NOT NULL DEFAULT 0, manuel INTEGER NOT NULL DEFAULT 0, present INTEGER NOT NULL DEFAULT 1,
    position REAL NOT NULL DEFAULT 0, vu INTEGER NOT NULL DEFAULT 0, regarde_le INTEGER, ma_note INTEGER);
  CREATE INDEX IF NOT EXISTS fichiers_serie ON fichiers(serie);
`)

if ((db.prepare('PRAGMA user_version').get() as any).user_version < 2) db.exec(`
  ALTER TABLE dossiers ADD COLUMN filtre TEXT;
  ALTER TABLE series ADD COLUMN type TEXT NOT NULL DEFAULT 'serie';
  ALTER TABLE series ADD COLUMN alias TEXT;
  ALTER TABLE series ADD COLUMN recherches TEXT NOT NULL DEFAULT '[]';
  ALTER TABLE series ADD COLUMN anilist INTEGER;
  ALTER TABLE fichiers ADD COLUMN saison_connue INTEGER NOT NULL DEFAULT 1;
  ALTER TABLE fichiers ADD COLUMN info_saison INTEGER;
  ALTER TABLE fichiers ADD COLUMN info_numero INTEGER;
  ALTER TABLE fichiers ADD COLUMN doublon INTEGER NOT NULL DEFAULT 0;
  UPDATE fichiers SET info_saison = saison, info_numero = episode;
  UPDATE series SET cherche = 0, affiche = NULL, fond = NULL;
  UPDATE episodes SET image = NULL;
  PRAGMA user_version = 2;
`)
if ((db.prepare('PRAGMA user_version').get() as any).user_version < 3) db.exec('ALTER TABLE series ADD COLUMN francais INTEGER NOT NULL DEFAULT 0; PRAGMA user_version = 3')
if ((db.prepare('PRAGMA user_version').get() as any).user_version < 4) db.exec('ALTER TABLE series ADD COLUMN epingle INTEGER; PRAGMA user_version = 4')
if ((db.prepare('PRAGMA user_version').get() as any).user_version < 5) db.exec(`
  CREATE TABLE IF NOT EXISTS reglages (cle TEXT PRIMARY KEY, valeur TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS prives (
    id INTEGER PRIMARY KEY, chemin TEXT UNIQUE NOT NULL, rayon TEXT NOT NULL, taille INTEGER NOT NULL, mtime REAL NOT NULL,
    duree REAL NOT NULL DEFAULT 0, position REAL NOT NULL DEFAULT 0, vu INTEGER NOT NULL DEFAULT 0, image BLOB, present INTEGER NOT NULL DEFAULT 1);
  PRAGMA user_version = 5;
`)

type V = string | number | null | Uint8Array
export const tout = <T>(sql: string, ...v: V[]) => db.prepare(sql).all(...v) as T[]
export const un = <T>(sql: string, ...v: V[]) => db.prepare(sql).get(...v) as T | undefined
export const faire = (sql: string, ...v: V[]) => db.prepare(sql).run(...v)
export function ensemble(f: () => void) {
  db.exec('BEGIN')
  try { f(); db.exec('COMMIT') } catch (e) { db.exec('ROLLBACK'); throw e }
}

export type Serie = { id: number; cle: string; titre: string; tvmaze: number | null; cherche: number; type: string; recherches: string }
export type LigneFichier = {
  id: number; chemin: string; serie: number; taille: number; mtime: number; duree: number; numero: number | null
  explicite: number; saison: number; episode: number; sur: number; manuel: number; present: number
  saison_connue: number; info_saison: number | null; info_numero: number | null; doublon: number
  position: number; vu: number; regarde_le: number | null; ma_note: number | null
}
