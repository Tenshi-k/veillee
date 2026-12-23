// Lit un chemin et en tire : série ou film, saison, épisode. Les dossiers rangés à la main priment.
import { basename, dirname, extname, relative, sep } from 'node:path'

export type Lecture = {
  type: 'serie' | 'film'; titre: string; saison: number; saisonConnue: boolean
  numero: number | null; explicite: boolean; recherches: string[]
}

export const EXTENSIONS = new Set(['.mp4', '.mkv', '.avi', '.ts', '.m2ts', '.mts', '.mov', '.wmv', '.flv', '.webm', '.mpg', '.mpeg', '.m4v', '.ogv', '.3gp', '.vob', '.rmvb', '.divx'])
export const cle = (s: string) => s.toLowerCase().normalize('NFD').replace(/[^\p{L}\p{N}]/gu, '')

const SAISON = /(?<!\p{L})(?:saison|season)\s*(\d{1,2})(?!\d)/iu
const PARASITES = /(?<!\p{L})(?:en streaming|streaming|complet|gratuit|vostfr|vost|multi|truefrench|french|vf|vo|nc|\d{3,4}p|x26[45]|h26[45]|hevc|web-?dl|webrip|bluray|bdrip|hdtv|dvdrip)(?!\p{L}).*$/iu
const FILM = /^films?(?!\p{L})|\(film(?!\p{L})|\[film\]|(?<!\p{L})the movie(?!\p{L})/iu

export function nettoyer(s: string): string {
  return s.replace(/\[[^\]]*\]/g, ' ').replace(/(?:^|\s)@\S+/g, ' ').replace(/»/g, ' - ').replace(PARASITES, ' ')
    .replace(/^\s*(?:série|serie|anime|animé|regarder)\s+/i, '').replace(/[^\p{L}\p{N}\p{P}\p{Sm}\s]/gu, ' ')
    .replace(/\s+/g, ' ').replace(/^[\s\-–—:|]+|[\s\-–—:|(]+$/g, '')
}

function lireDossiers(parts: string[]): { titre: string | null; saison: number | null } {
  let saison: number | null = null
  for (let i = parts.length - 1; i > 0; i--) {
    const p = parts[i].trim()
    if (/(?<!\p{L})arcs?(?!\p{L})/iu.test(p)) continue
    if (/sp[ée]cia(?:l|ux)/i.test(p)) { saison ??= 0; continue }
    const m = p.match(/^(?:s|saison|season)?\s*(\d{1,2})(?:\s*-.*)?$/i) ?? p.match(/^.*\D\s(\d{1,2})$/)
    if (!m) return { titre: nettoyer(p), saison }
    saison ??= Number(m[1])
  }
  return { titre: parts.length ? nettoyer(parts[0]) : null, saison }
}

function lireFilm(nom: string): Lecture {
  const dedans = nom.match(/\(film[^)]*\)\s*(.+)$/i)?.[1]
  const titre = nettoyer((dedans ?? nom).replace(/^film\s+/i, '').replace(/\((?:19|20)\d\d\)/g, ' ').replace(/\s-\s*voiranime.*$/i, ''))
  const premier = nettoyer(nom.replace(/\(film.*$/i, '').replace(/^film\s+/i, '').replace(/\((?:19|20)\d\d\)/g, ' '))
  return { type: 'film', titre: titre || 'Sans titre', saison: 1, saisonConnue: true, numero: 1, explicite: true, recherches: [...new Set([titre, premier].filter(Boolean))] }
}

export function lireNom(chemin: string, racine = dirname(chemin)): Lecture {
  const parts = relative(racine, dirname(chemin)).split(sep).filter(Boolean)
  let nom = basename(chemin, extname(chemin))
  // « _4 » ou « (4) » en fin de nom : ajouté par le téléchargeur, peu fiable.
  let suffixe: number | null = null
  const s = nom.match(/(?:_|\s?\()(\d{1,3})\)?$/)
  if (s) { suffixe = Number(s[1]); nom = nom.slice(0, s.index) }
  nom = nom.replace(/(^|\s)@\w+/g, '$1').replace(/_+/g, ' ')
  if (!/\s/.test(nom)) nom = nom.replace(/\./g, ' ')
  const net = nom.replace(/^\s*-\s*/, '').trim()
  if (parts.some(p => FILM.test(p)) || (FILM.test(net) && !SAISON.test(net))) return lireFilm(net)

  const d = lireDossiers(parts)
  let saison = d.saison, numero = suffixe, explicite = false, coupe = nom.length
  const code = nom.match(/(?<!\p{L})s(\d{1,2})[\s-]*(?:ep|e)\s*(\d{1,3})(?!\d)/iu) ?? nom.match(/(?<![\p{L}\d])(\d{1,2})x(\d{2,3})(?!\d)/iu)
    ?? nom.match(/(?<!\p{L})s(\d{1,2})[\s-]+(\d{1,3})(?!\d)/iu)
  const ms = nom.match(SAISON)
  if (ms) coupe = Math.min(coupe, ms.index!)
  if (code) { saison ??= Number(code[1]); numero = Number(code[2]); explicite = true; coupe = Math.min(coupe, code.index!) }
  else {
    if (ms) saison ??= Number(ms[1])
    const me = nom.match(/(?<!\p{L})(?:[ée]pisode|ep|e)\s*(\d{1,3})(?!\d)/iu)
      ?? nom.match(/(?<![\p{L}\d])(?:sp)?(\d{1,3})\s+(?:vostfr|vf|vost|streaming)(?!\p{L})/iu)
      ?? nom.match(/\s-\s(\d{2,3})(?=-|\s|$)/)
    if (me) { numero = Number(me[1]); explicite = true; coupe = Math.min(coupe, me.index!) }
    else if (!ms && suffixe === null) {
      const fin = nettoyer(nom).match(/^(.*?)[\s-]*(?<!\d)(\d{1,3})$/)
      if (fin) { numero = Number(fin[2]); explicite = true; coupe = fin[1] ? nom.indexOf(fin[1]) + fin[1].length : 0 }
    }
  }

  // « Titre 2 - Titre 2 - 05 » : le 2 est la saison, sauf si le nombre fait partie du titre du dossier.
  const segments = nom.split(/\s+-\s+/)
  const repete = segments[0].match(/^(.+?)\s+S?(\d{1,2})$/i)
  let avant = nom.slice(0, coupe)
  if (segments.length > 2) avant = segments[0]
  if (repete && segments.length > 2) {
    if (d.titre ? cle(repete[1]) === cle(d.titre) : cle(segments[1]).startsWith(cle(segments[0]))) { saison ??= Number(repete[2]); avant = repete[1] }
  }
  const deFichier = nettoyer(avant)
  // Le dossier choisi est lui-même « Wakfu\Saison 2 » ? On remonte d'un cran.
  const dessus = lireDossiers([basename(dirname(racine)), basename(racine)])
  if (!parts.length && saison === null) saison = dessus.saison
  const titre = d.titre || (cle(deFichier).length > 1 ? deFichier : dessus.titre || 'Sans titre')
  const sansNumero = (x: string) => nettoyer(x.replace(/\(saison.*$/i, '')).replace(/\s+S?\d{1,2}$/i, '')
  const recherches = [titre, ...(segments.length > 2 ? [sansNumero(segments[0]), sansNumero(segments[1])] : [deFichier])]
    .concat([...(segments[1] ?? '').matchAll(/\(([^)]{4,})\)/g)].map(m => m[1])).filter(x => cle(x).length > 1 && !/^saison/i.test(x))
  return { type: 'serie', titre, saison: saison ?? 1, saisonConnue: saison !== null, numero, explicite, recherches: [...new Set(recherches)] }
}
