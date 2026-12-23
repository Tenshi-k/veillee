// L'espace privé : ce qui n'est pas dans la collection, derrière un code à 4 chiffres.
// Rien d'ici n'est jamais cherché sur Internet, ni écrit ailleurs que dans la base.
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import { existsSync } from 'node:fs'
import { faire, tout, un } from './base.ts'
import { duree, vignette } from './medias.ts'

const OUVERT_PENDANT = 10 * 60_000 // se referme tout seul après 10 minutes sans rien faire
export type Prive = { id: number; chemin: string; rayon: string; taille: number; mtime: number; duree: number; position: number; vu: number; image: Uint8Array | null; present: number }
export class CodeRefuse extends Error {}

let jeton = '', jusqua = 0, rates = 0, attendre = 0

const empreinte = (code: string, sel: string) => scryptSync(code, sel, 32)
const reglage = (cle: string) => un<{ valeur: string }>('SELECT valeur FROM reglages WHERE cle = ?', cle)?.valeur
export const codeChoisi = () => !!reglage('code')
export const prolonger = () => { if (jeton) jusqua = Date.now() + OUVERT_PENDANT }
export const fermer = () => { jeton = ''; jusqua = 0 }
export const ouvert = (j: string | undefined) => !!jeton && Date.now() < jusqua && j === jeton

function verifier(code: unknown) {
  const reste = Math.ceil((attendre - Date.now()) / 1000)
  if (reste > 0) throw new CodeRefuse(`Trop d’essais. Réessaie dans ${reste} s.`)
  const [sel, attendu] = (reglage('code') ?? ':').split(':')
  if (attendu && timingSafeEqual(empreinte(String(code), sel), Buffer.from(attendu, 'hex'))) { rates = 0; return }
  if (++rates >= 5) attendre = Date.now() + 30_000 * 2 ** Math.min(rates - 5, 6)
  throw new CodeRefuse('Ce n’est pas le bon code.')
}
function ouvrir() { jeton = randomBytes(24).toString('hex'); prolonger(); return jeton }
export function entrer(code: unknown) { verifier(code); return ouvrir() }
export function choisirCode(code: unknown, ancien?: unknown) {
  if (typeof code !== 'string' || !/^\d{4}$/.test(code)) throw new CodeRefuse('Le code doit faire 4 chiffres.')
  if (codeChoisi()) verifier(ancien)
  const sel = randomBytes(16).toString('hex')
  faire("INSERT INTO reglages (cle, valeur) VALUES ('code', ?) ON CONFLICT(cle) DO UPDATE SET valeur = excluded.valeur", `${sel}:${empreinte(code, sel).toString('hex')}`)
  return ouvrir()
}

export function ajouter(l: { chemin: string; rayon: string; taille: number; mtime: number }[]) {
  for (const x of l) faire(`INSERT INTO prives (chemin, rayon, taille, mtime) VALUES (?, ?, ?, ?) ON CONFLICT(chemin) DO UPDATE SET present = 1, rayon = excluded.rayon, mtime = excluded.mtime,
    duree = CASE WHEN taille = excluded.taille THEN duree ELSE 0 END, image = CASE WHEN taille = excluded.taille THEN image END, taille = excluded.taille`, x.chemin, x.rayon, x.taille, x.mtime)
}
export const liste = () => tout<any>('SELECT id, chemin, rayon, duree, position, vu FROM prives WHERE present = 1 ORDER BY rayon COLLATE NOCASE, mtime DESC, id')
  .map(({ chemin, ...x }) => ({ ...x, duree: Math.max(0, x.duree), nom: nomDe(chemin) }))
export const nomDe = (chemin: string) => chemin.split('\\').pop()!.replace(/\.[^.]+$/, '')
export const chemins = () => new Set(tout<{ chemin: string }>('SELECT chemin FROM prives WHERE present = 1').map(x => x.chemin))
export const aPreparer = () => tout<{ id: number }>('SELECT id FROM prives WHERE present = 1 AND image IS NULL ORDER BY mtime DESC').map(x => x.id)

/** Durée et image, tirées de la vidéo elle-même. Une image vide veut dire « illisible, ne pas réessayer ». */
export async function preparer(id: number): Promise<Uint8Array | null> {
  const lireLigne = () => un<Prive>('SELECT * FROM prives WHERE id = ?', id)
  const f = lireLigne()
  if (!f || f.image) return f?.image ?? null
  if (!existsSync(f.chemin)) return null
  const d = f.duree > 0 ? f.duree : await duree(f.chemin)
  const dejaFaite = () => lireLigne()?.image ?? null
  const image = await vignette(f.chemin, d > 0 ? d * 0.2 : 5, dejaFaite) ?? new Uint8Array()
  faire('UPDATE prives SET duree = ?, image = ? WHERE id = ? AND taille = ?', d || -1, image, id, f.taille)
  return image
}

export function noterPrive(chemin: string, position: number, total: number) {
  prolonger() // tant que ça joue, on ne referme pas
  if (!(total > 0) || !(position >= 0)) return
  const fini = position / total >= 0.93
  if (fini || position > 15) faire('UPDATE prives SET vu = CASE WHEN ? THEN 1 ELSE vu END, position = ? WHERE chemin = ?', fini ? 1 : 0, fini ? 0 : position, chemin)
}
