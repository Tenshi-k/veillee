import { readdir, stat } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, extname, join, sep } from 'node:path'
import { ensemble, faire, tout, un, type LigneFichier, type Serie } from './base.ts'
import { associer } from './association.ts'
import { relier } from './liens.ts'
import { aFranciser, aIdentifier, franciser, identifier, identifierFilm } from './infos.ts'
import { duree, parLots } from './medias.ts'
import { ajouter, aPreparer, preparer } from './prive.ts'
import { cle, EXTENSIONS, lireNom } from './noms.ts'

const IGNORES = new Set(['node_modules', '$recycle.bin', 'system volume information', 'windows', 'appdata', '.git'])
const TAILLE_MIN = 5_000_000 // évite les bandes-annonces et le code TypeScript (.ts)

export const etat = { enCours: false, message: '', erreur: '', version: 1 }

async function* videos(dossier: string): AsyncGenerator<string> {
  let entrees
  try { entrees = await readdir(dossier, { withFileTypes: true }) } catch { return }
  for (const e of entrees) {
    const chemin = join(dossier, e.name)
    if (e.isDirectory()) { if (!IGNORES.has(e.name.toLowerCase())) yield* videos(chemin) }
    else if (e.isFile() && EXTENSIONS.has(extname(e.name).toLowerCase())) yield chemin
  }
}

export function ranger(serie: number) {
  const fichiers = tout<LigneFichier>('SELECT * FROM fichiers WHERE serie = ? AND present = 1', serie)
  const eps = tout<{ saison: number; numero: number; duree: number | null }>('SELECT saison, numero, duree FROM episodes WHERE serie = ?', serie)
  const film = un<Serie>('SELECT * FROM series WHERE id = ?', serie)?.type === 'film'
  ensemble(() => {
    const auto = fichiers.filter(f => !f.manuel)
    for (const f of auto) if (f.explicite) { f.episode = f.numero!; f.sur = 1 }
    for (const s of new Set(auto.filter(f => !f.explicite).map(f => f.saison))) {
      const pris = new Set(fichiers.filter(f => f.saison === s && (f.manuel || f.explicite)).map(f => f.episode))
      const perdus = pris.size > 0 // fichiers au nom illisible parmi des épisodes numérotés : ils comblent les trous
      const trous = eps.filter(e => e.saison === s && !pris.has(e.numero)), flous = auto.filter(f => f.saison === s && !f.explicite)
      if (perdus && trous.length < flous.length) {
        let n = Math.max(...pris, ...eps.filter(e => e.saison === s).map(e => e.numero))
        for (const f of flous) { f.episode = ++n; f.sur = 0 }
        continue
      }
      const r = associer(flous.map(f => ({ id: f.id, numero: perdus ? null : f.numero, explicite: false, duree: Math.max(0, f.duree) / 60, mtime: f.mtime })),
        trous)
      for (const f of auto) { const x = r.get(f.id); if (x) { f.episode = x.episode; f.sur = x.sur ? 1 : 0 } }
    }
    if (!film) {
      const { liens, suivreSite } = relier(auto.map(f => ({ id: f.id, saison: f.saison_connue ? f.saison : 1, episode: f.episode, connue: !!f.saison_connue })), eps)
      for (const f of auto) {
        const l = liens.get(f.id)
        f.info_saison = l?.saison ?? null; f.info_numero = l?.numero ?? null
        if (suivreSite && l) f.saison = l.saison
      }
    }
    // Plusieurs fichiers pour le même épisode : on montre le plus gros.
    const meilleurs = new Map<string, LigneFichier>()
    for (const f of [...fichiers].sort((a, b) => b.manuel - a.manuel || b.taille - a.taille || a.id - b.id)) {
      const k = film ? 'film' : `${f.saison}x${f.episode}`
      f.doublon = meilleurs.has(k) ? 1 : 0
      if (!f.doublon) meilleurs.set(k, f)
    }
    for (const f of fichiers) faire('UPDATE fichiers SET saison=?, episode=?, sur=?, info_saison=?, info_numero=?, doublon=? WHERE id=?', f.saison, f.episode, f.sur, f.info_saison, f.info_numero, f.doublon, f.id)
  })
}

/** Titres trouvés dans un dossier, sans rien enregistrer ni rien envoyer sur Internet. */
export async function contenu(racine: string, caches = new Set<string>()) {
  const groupes = new Map<string, { cle: string; titre: string; type: string; nombre: number }>()
  const poses = new Set<string>() // titres posés directement dans le dossier, sans sous-dossier
  for await (const chemin of videos(racine)) {
    if (caches.has(chemin)) continue
    if (((await stat(chemin).catch(() => null))?.size ?? 0) < TAILLE_MIN) continue
    const l = lireNom(chemin, racine), k = cle(l.titre)
    const g = groupes.get(k) ?? { cle: k, titre: l.titre, type: l.type, nombre: 0 }
    g.nombre++; groupes.set(k, g)
    if (dirname(chemin) === racine) poses.add(k)
  }
  return { vrac: poses.size > 1, titres: [...groupes.values()].sort((a, b) => b.nombre - a.nombre || a.titre.localeCompare(b.titre, 'fr')) }
}

let encore = false
let suivants: Set<string> | null = new Set() // dossiers à revoir ensuite ; null : tous
const dans = (a: string, b: string) => (a + sep).startsWith(b.endsWith(sep) ? b : b + sep)

/** Le rayon d'une vidéo privée : « Téléchargements », ou le nom de son sous-dossier. */
function rayonDe(chemin: string, racine: string) {
  const d = dirname(chemin), commun = join(homedir(), 'Downloads')
  return d === commun || (d === racine && (racine + sep).startsWith(commun + sep)) ? 'Téléchargements' : basename(d) || d
}

/** Même série trouvée dans deux dossiers : on la réunit, sauf si les épisodes se marchent dessus. */
function reunir(id: number) {
  const s = un<Serie>('SELECT * FROM series WHERE id = ?', id)
  if (!s?.tvmaze) return
  const place = (x: number) => tout<LigneFichier>('SELECT * FROM fichiers WHERE serie = ? AND present = 1', x).map(f => `${f.saison}x${f.episode}`)
  for (const autre of tout<Serie>('SELECT * FROM series WHERE tvmaze = ? AND id <> ?', s.tvmaze, id)) {
    const ici = new Set(place(id))
    if (place(autre.id).some(p => ici.has(p))) continue
    const [garde, part] = autre.id < id ? [autre.id, id] : [id, autre.id]
    ensemble(() => { faire('UPDATE fichiers SET serie = ? WHERE serie = ?', garde, part); faire('DELETE FROM series WHERE id = ?', part) })
    ranger(garde)
    return
  }
}

/** Sans liste : tous les dossiers. Avec : seulement ceux-là, et ceux qui les contiennent ou qu'ils contiennent. */
export async function analyser(prevenir: () => void, seulement?: string[]) {
  if (etat.enCours) { encore = true; if (!seulement) suivants = null; else for (const d of seulement) suivants?.add(d); return }
  const dire = (m: string, donnees = false) => { etat.message = m; if (donnees) etat.version++; prevenir() }
  const mesurer = async (liste: { id: number; chemin: string }[]) => {
    let faits = 0
    await parLots(liste, 1, async f => { // un seul à la fois : un disque dur déteste faire deux choses
      if (encore) return // un dossier vient d'être ajouté : il passe devant, la suite reprendra après
      if (existsSync(f.chemin)) faire('UPDATE fichiers SET duree = ? WHERE id = ?', (await duree(f.chemin)) || -1, f.id)
      if (++faits % 10 === 0 || faits === liste.length) dire(`Tu peux déjà regarder. Je lis les durées, ${faits} sur ${liste.length}`, faits % 200 === 0)
    })
  }
  etat.enCours = true; etat.erreur = ''
  try {
    dire('Je parcours tes dossiers')
    const touchees = new Set<number>()
    for (const { chemin: racine, filtre } of tout<{ chemin: string; filtre: string | null }>('SELECT * FROM dossiers')) {
      if (seulement && !seulement.some(d => dans(d, racine) || dans(racine, d))) continue
      const prefixe = racine.endsWith(sep) ? racine : racine + sep
      const garder = filtre ? new Set<string>(JSON.parse(filtre)) : null
      const connus = new Map(tout<LigneFichier>('SELECT * FROM fichiers').filter(f => f.chemin.startsWith(prefixe)).map(f => [f.chemin, f]))
      const vus = new Set<string>(), arrivees: { chemin: string; taille: number; mtime: number }[] = []
      const prives: { chemin: string; rayon: string; taille: number; mtime: number }[] = []
      if (existsSync(racine)) for await (const chemin of videos(racine)) {
        const s = await stat(chemin).catch(() => null)
        if (!s || s.size < TAILLE_MIN) continue
        if (garder && !garder.has(cle(lireNom(chemin, racine).titre))) { prives.push({ chemin, rayon: rayonDe(chemin, racine), taille: s.size, mtime: s.mtimeMs }); continue }
        vus.add(chemin)
        const ancien = connus.get(chemin)
        if (ancien?.present && ancien.taille === s.size) continue
        if (ancien) {
          faire('UPDATE fichiers SET duree = CASE WHEN taille = ? THEN duree ELSE 0 END, taille = ?, mtime = ?, present = 1 WHERE id = ?', s.size, s.size, s.mtimeMs, ancien.id)
          touchees.add(ancien.serie)
        } else arrivees.push({ chemin, taille: s.size, mtime: s.mtimeMs })
      }
      ensemble(() => {
        for (const p of tout<{ id: number; chemin: string }>('SELECT id, chemin FROM prives WHERE present = 1')) if (p.chemin.startsWith(prefixe)) faire('UPDATE prives SET present = 0 WHERE id = ?', p.id)
        ajouter(prives)
        for (const x of arrivees) {
          const l = lireNom(x.chemin, racine), k = (l.type === 'film' ? 'film:' : '') + cle(l.titre)
          faire('INSERT OR IGNORE INTO series (cle, titre, type) VALUES (?, ?, ?)', k, l.titre, l.type)
          const serie = un<Serie>('SELECT * FROM series WHERE cle = ?', k)!
          const noms = [...new Set([...JSON.parse(serie.recherches), ...l.recherches])].slice(0, 6)
          faire('UPDATE series SET recherches = ? WHERE id = ?', JSON.stringify(noms), serie.id)
          faire('INSERT OR IGNORE INTO fichiers (chemin, serie, taille, mtime, numero, explicite, saison, saison_connue, episode) VALUES (?,?,?,?,?,?,?,?,?)',
            x.chemin, serie.id, x.taille, x.mtime, l.numero, l.explicite ? 1 : 0, l.saison, l.saisonConnue ? 1 : 0, l.numero ?? 0)
          touchees.add(serie.id)
        }
        // Disque débranché ou fichier déplacé : on garde la progression, on marque juste l'absence.
        for (const f of connus.values()) if (!vus.has(f.chemin) && f.present) { faire('UPDATE fichiers SET present = 0 WHERE id = ?', f.id); touchees.add(f.serie) }
      })
    }
    faire('UPDATE prives SET present = 0 WHERE chemin IN (SELECT chemin FROM fichiers WHERE present = 1)') // déjà dans la collection
    const aMesurer = (filtre: string) => tout<{ id: number; chemin: string }>(`SELECT id, chemin FROM fichiers WHERE present = 1 AND duree = 0 ${filtre} ORDER BY chemin`)
    await mesurer(aMesurer('AND explicite = 0')) // celles qui servent au classement d'abord
    for (const id of touchees) ranger(id)
    dire('Je cherche les infos', true)
    const liste = aIdentifier()
    let faits = 0
    // Trois à la fois : pendant qu'un site fait patienter, on avance avec les autres.
    await parLots(liste, 3, async s => {
      if (encore) return
      try {
        await (s.type === 'film' ? identifierFilm(s) : identifier(s))
        for (const x of tout<{ id: number }>("SELECT id FROM series WHERE id = ? OR (type = 'film' AND anilist IS NOT NULL)", s.id)) ranger(x.id)
        reunir(s.id)
      } catch (e) { etat.erreur = `Infos introuvables pour ${s.titre}. Vérifie ta connexion, puis relance l’analyse.`; console.error(s.titre, e) }
      dire(`Je cherche les infos, ${++faits} titres sur ${liste.length}`, faits % 8 === 0)
    })
    dire('', true)
    let nFr = 0
    const fr = aFranciser()
    await Promise.all([ // le disque d'un côté, Internet de l'autre
      mesurer(aMesurer('')),
      parLots(fr, 1, async s => {
        if (encore) return
        nFr++
        await franciser(s).catch(e => console.error('Français', s.titre, e.message)) // on réessaiera à la prochaine analyse
        if (nFr % 6 === 0) { etat.version++; prevenir() }
      }),
    ])
    await parLots(aPreparer(), 1, async id => { if (!encore) await preparer(id) })
  } finally { etat.enCours = false; dire('', true) }
  if (encore) { const l = suivants; encore = false; suivants = new Set(); await analyser(prevenir, l ? [...l] : undefined) }
}
