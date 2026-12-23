// Titres, résumés, notes et images : TVmaze + Wikipédia en français. Aucune clé nécessaire.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { IMAGES, RACINE } from './chemins.ts'
import { ensemble, faire, tout, un, type Serie } from './base.ts'
import { cle } from './noms.ts'

const AGENT = { 'user-agent': 'Veillee/1.0 (lecteur video personnel)' }
const dodo = (ms: number) => new Promise(r => setTimeout(r, ms))
const libre = new Map<string, number>()
async function json(url: string, options: RequestInit = {}, essais = 5): Promise<any> {
  const hote = new URL(url).hostname
  // Une demande toutes les 0,55 s par site : on respecte leurs limites.
  const quand = Math.max(Date.now(), libre.get(hote) ?? 0)
  libre.set(hote, quand + (hote.includes('wikipedia') ? 4500 : hote.includes('anilist') ? 2100 : 550))
  await dodo(quand - Date.now())
  const r = await fetch(url, { ...options, headers: { ...AGENT, ...options.headers }, signal: AbortSignal.timeout(20_000) })
  if (r.status === 429 && essais > 0) {
    const pause = Math.min(Number(r.headers.get('retry-after')) || 10, 30) * 1000
    libre.set(hote, Math.max(libre.get(hote) ?? 0, Date.now() + pause))
    return json(url, options, essais - 1)
  }
  if (!r.ok) throw new Error(`${hote} a répondu ${r.status}`)
  return r.json()
}

const HOTES = new Set(['static.tvmaze.com', 's4.anilist.co', 'upload.wikimedia.org'])
export async function image(url: string | undefined | null): Promise<string | null> {
  if (!url || !HOTES.has(new URL(url).hostname)) return null
  const nom = createHash('sha1').update(url).digest('hex') + '.jpg'
  const cible = join(IMAGES, nom)
  if (existsSync(cible)) return nom
  try {
    const r = await fetch(url, { headers: AGENT, signal: AbortSignal.timeout(30_000) })
    if (!r.ok) return null
    writeFileSync(cible, Buffer.from(await r.arrayBuffer()))
    return nom
  } catch { return null }
}

const sansHtml = (s: string | null) => (s ?? '').replace(/\s*\((?:Source|Written)[^)]*\)/gi, '').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&#0?39;/g, "'").replace(/&quot;/g, '"').trim()

export async function candidats(q: string) {
  const r = await json('https://api.tvmaze.com/search/shows?q=' + encodeURIComponent(q))
  return r.map((x: any) => ({ id: x.show.id, titre: x.show.name, annee: x.show.premiered?.slice(0, 4) ?? '', pays: x.show.network?.country?.name ?? x.show.webChannel?.name ?? '' }))
}

/** Dates, siècles, nombres : leur texte compte dans la phrase. Les autres modèles sont de la décoration. */
function modeleSimple(m: string): string {
  const [nom, ...tous] = m.split('|').map(x => x.trim()), a = tous.filter(x => x && !/^[\p{L}\d]+\s*=/u.test(x)), n = nom.toLowerCase()
  if (/^date-?$/.test(n)) return a.filter(x => !/^(?:en |au |à la )/.test(x)).join(' ')
  if (/^(?:s|s-|sp|sp-|siècle)$/.test(n)) return a[0] ? `${a[0]}e siècle` : ''
  if (/^[ivx]+e siècle/i.test(n)) return nom
  if (/^(?:unité|nombre|nb|heure|nobr|nowrap|citation|guil|incise|japonais|nom japonais)$/.test(n)) return n === 'nom japonais' || n === 'japonais' ? a[0] ?? '' : a.join(' ')
  if (/^(?:lang|langue)$/.test(n)) return a.at(-1) ?? ''
  return ''
}

export function nettoyerWiki(s: string): string {
  return s.replace(/<!--[\s\S]*?-->/g, '').replace(/<ref[^>]*\/>/g, '').replace(/<ref[\s\S]*?<\/ref>/g, '')
    .replace(/\[\[(?:Fichier|File|Image):(?:[^\[\]]|\[\[[^\]]*\]\])*\]\]/gi, '')
    .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1') // les liens d'abord : ils contiennent aussi des barres
    .replace(/\{\{([^{}]*)\}\}/g, (_, m) => modeleSimple(m)).replace(/\{\{[^{}]*\}\}/g, '')
    .replace(/'{2,}/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
}

export function episodesWiki(wikitexte: string, titresVo: string[]): Map<string, { titre: string; resume: string }> {
  const cellules = wikitexte.split(/\n==+[^\n]*==+/).flatMap(section => [
    ...section.replace(/\n\|\}[\s\S]*?(?=\n\{\||$)/g, '\n').split(/\n[|!](?![-}])|\|\||!!/)
      .map(c => nettoyerWiki(c.replace(/^\s*(?:(?:colspan|rowspan|style|class|align|width|scope)\s*=\s*(?:"[^"]*"|[^\s|]+)\s*)+\|/i, '').replace(/\n\|-[^\n]*/g, ''))),
    '§', // une section ne déborde jamais sur la suivante
  ])
  const cles = cellules.map(cle), connus = new Set(titresVo.map(cle)), res = new Map()
  for (const vo of titresVo) {
    const i = cles.indexOf(cle(vo))
    if (i < 1) continue
    const avant = cellules[i - 1]
    let resume = ''
    for (let k = i + 1; k < Math.min(i + 9, cellules.length); k++) {
      if (cellules[k] === '§' || connus.has(cles[k])) break
      if (cellules[k].length > 100 && cellules[k].length < 5000) { resume = cellules[k]; break }
    }
    const titre = avant && avant.length < 120 && !/^[\d\s§()-]+$/.test(avant) ? avant : ''
    res.set(vo, { titre, resume })
  }
  return res
}

const WIKI = 'https://fr.wikipedia.org/w/api.php?format=json&formatversion=2&action=query&redirects=1&generator=search&exintro=1&explaintext=1&exlimit=max&'
type PageWiki = { titre: string; texte: string; intro: string }
const base = (t: string) => t.replace(/^(?:Liste des épisodes (?:de la |du |de |d['’])|Saison \d+ (?:de la |du |de |d['’]))/i, '').replace(/\s*\(.*\)$/, '')
const estListe = (t: string) => /^(?:Liste des épisodes|Saison \d+)/i.test(t)

async function wikipedia(noms: string[]): Promise<PageWiki[]> {
  const r = await json(WIKI + 'gsrlimit=12&prop=revisions|extracts&rvprop=content&rvslots=main&gsrsearch=' + encodeURIComponent('Liste des épisodes ' + noms[0]))
  const pages: PageWiki[] = (r.query?.pages ?? []).sort((x: any, y: any) => x.index - y.index)
    .map((p: any) => ({ titre: p.title, texte: p.revisions?.[0]?.slots?.main?.content ?? '', intro: p.extract ?? '' }))
  return pagesUtiles(pages, noms)
}

/** Ne garde que les pages de cette œuvre-là, même si son titre français est différent. */
export function pagesUtiles(pages: PageWiki[], noms: string[]): PageWiki[] {
  const connus = new Set(noms.map(cle).filter(n => n.length > 1))
  const fiches = pages.filter(p => !estListe(p.titre) && !/^Liste|\((?:film|comics|jeu|album|bande)/i.test(p.titre))
  const fiche = fiches.find(p => connus.has(cle(base(p.titre)))) ?? fiches.find(p => {
    const debut = cle(p.intro.slice(0, 250)) // « L'Attaque des Titans (Shingeki no Kyojin)… est un manga »
    return /manga|anime|animation|série|roman/i.test(p.intro.slice(0, 400)) && noms.some(n => cle(n).length > 5 && debut.includes(cle(n)))
  })
  if (fiche) connus.add(cle(base(fiche.titre)))
  let listes = pages.filter(p => estListe(p.titre) && connus.has(cle(base(p.titre))))
  if (!listes.length) listes = pages.filter(p => estListe(p.titre) && /\s?: /.test(base(p.titre)) && connus.has(cle(base(p.titre).split(/\s?: /)[0])))
  return [...(fiche ? [fiche] : []), ...listes]
}

/** Le contenu de chaque {{Épisode anime}} ou {{Saison de série télévisée/Épisode}}, accolades imbriquées comprises. */
function modeles(texte: string) {
  const res: Record<string, string>[] = []
  for (const m of texte.matchAll(/\{\{\s*(?:Épisode|Saison de série télévisée\/Épisode)[^|{}]*\|/gi)) {
    let n = 0, fin = m.index
    for (; fin < texte.length; fin++) {
      if (texte.startsWith('{{', fin)) { n++; fin++ } else if (texte.startsWith('}}', fin) && --n === 0) break
      else if (texte.startsWith('}}', fin)) fin++
    }
    const champs: Record<string, string> = {}
    for (const c of texte.slice(m.index, fin).split(/\n\s*\|/).slice(1)) {
      const e = c.indexOf('=')
      if (e > 0) champs[cle(c.slice(0, e))] = c.slice(e + 1).trim()
    }
    res.push(champs)
  }
  return res
}

/** Épisodes numérotés des pages d'animes. Dans le doute sur la saison, on ne prend rien : mieux vaut pas de résumé qu'un faux. */
export function episodesModeles(pages: PageWiki[], eps: { saison: number; numero: number }[]) {
  const res = new Map<string, { titre: string; resume: string }>()
  const saisons = [...new Set(eps.map(e => e.saison))].filter(s => s > 0).sort((x, y) => x - y)
  const de = (s: number) => eps.filter(e => e.saison === s), ordre = saisons.flatMap(de)
  for (const p of pages) {
    const l = modeles(p.texte).map(c => {
      const n = (c.numeroepisode ?? c.numero ?? '').match(/(\d+)(?:\D+(\d+))?/)
      return { n: n ? Number(n[1]) : 0, total: n?.[2] ? Number(n[2]) : 0, titre: nettoyerWiki(c.titrefrancais || c.titrefrançais || c.titrefr || ''),
        resume: nettoyerWiki(c.courtresume || c.longresume || c.resume || '').replace(/^\[Chapitres?[^\]]*\]\s*[-–:]?\s*/i, '') }
    }).filter(e => e.n)
    const groupes: (typeof l)[] = []
    for (const e of l) { const g = groupes.at(-1); if (!g || e.n <= g.at(-1)!.n) groupes.push([e]); else g.push(e) }
    const laSaison = Number(p.titre.match(/^Saison (\d+)/i)?.[1] ?? 0)
    groupes.forEach((g, k) => {
      const s = laSaison ? (groupes.length === 1 ? laSaison : 0) : saisons[k], cible = de(s)
      const pareil = cible.length > 0 && g[0].n === 1 && g.at(-1)!.n === cible.length
      const absolu = !pareil && !laSaison && groupes.length === 1 && g[0].n === 1 && g.at(-1)!.n <= ordre.length
      for (const e of g) {
        const but = pareil ? cible[e.n - 1] : e.total ? ordre[e.total - 1] : absolu || (laSaison > 1 && g[0].n > 1) ? ordre[e.n - 1] : null
        if (but && (e.titre || e.resume)) res.set(`${but.saison}x${but.numero}`, { titre: e.titre, resume: e.resume })
      }
    })
  }
  return res
}

const sansKanji = (s: string) => s.replace(/\s*\([^()]*[\u3040-\u9fff][^()]*\)/g, '')
/** Le synopsis de la fiche, sinon sa première phrase de présentation. */
export function histoire(p?: { texte: string; intro: string }): string {
  if (!p) return ''
  const m = p.texte.match(/\n==+\s*(?:Synopsis|Trame|Histoire|Résumé|Intrigue|Scénario)\s*==+\n([\s\S]*?)(?=\n==|$)/i)
  const propre = (m?.[1] ?? '').replace(/\{\{(?:Article détaillé|Loupe|Section vide)[^}]*\}\}/gi, '').split(/\n\s*\n|\n(?=[*:|{=])/).map(nettoyerWiki).filter(x => x.length > 60 && /^[\p{Lu}\d«"“'’]/u.test(x))
  const texte = propre.length ? propre.slice(0, 2).join(' ') : p.intro.split('\n')[0]
  return sansKanji(texte.length > 750 ? (texte.slice(0, 750).match(/^[\s\S]*[.!?](?=\s)/)?.[0] ?? texte.slice(0, 750)) : texte)
}

/** Deuxième passage, plus lent : titres et résumés en français. */
export async function franciser(s: Serie & { titre: string }) {
  if (s.type === 'film') return franciserFilm(s)
  const plus = un<{ alias: string | null; recherches: string }>('SELECT alias, recherches FROM series WHERE id = ?', s.id)!
  const pages = await wikipedia([...new Set([s.titre, plus.alias, ...JSON.parse(plus.recherches ?? '[]')].filter(Boolean))] as string[])
  const eps = tout<{ saison: number; numero: number; titre_vo: string }>('SELECT saison, numero, titre_vo FROM episodes WHERE serie = ? ORDER BY saison, numero', s.id)
  const parTitre = episodesWiki(pages.map(p => p.texte).join('\n== ==\n'), eps.map(e => e.titre_vo)), parNumero = episodesModeles(pages, eps)
  const maison = resumesMaison(s.tvmaze), synopsis = histoire(pages.find(p => !estListe(p.titre)))
  ensemble(() => {
    if (synopsis) faire('UPDATE series SET resume = ? WHERE id = ?', synopsis, s.id)
    for (const e of eps) {
      const code = `${e.saison}x${e.numero}`, w = parNumero.get(code) ?? parTitre.get(e.titre_vo)
      if (!w) continue
      const phrase = w.resume.match(/^.{40,}?[.!?](?=\s|$)/)?.[0]
      if (w.titre) faire('UPDATE episodes SET titre = ? WHERE serie = ? AND saison = ? AND numero = ?', w.titre, s.id, e.saison, e.numero)
      if (w.resume) faire('UPDATE episodes SET resume = ? WHERE serie = ? AND saison = ? AND numero = ?', w.resume, s.id, e.saison, e.numero)
      if (phrase && !maison[code]) faire("UPDATE episodes SET accroche = ?, langue = 'fr' WHERE serie = ? AND saison = ? AND numero = ?", phrase, s.id, e.saison, e.numero)
    }
    faire('UPDATE series SET francais = 1 WHERE id = ?', s.id)
  })
}
const resumesMaison = (tvmaze: number | null): Record<string, string> => {
  const local = join(RACINE, 'resumes-fr', `${tvmaze}.json`)
  return existsSync(local) ? JSON.parse(readFileSync(local, 'utf8')) : {}
}

const petite = (img: any) => (img ? JSON.stringify([img.medium ?? img.original, img.original ?? img.medium]) : null)

/** Titre original d'une série au nom français, grâce aux liens entre les Wikipédia. */
async function titreAnglais(titre: string): Promise<string | null> {
  const r = await json(WIKI + 'gsrlimit=4&prop=extracts|langlinks&lllang=en&gsrsearch=' + encodeURIComponent(titre + ' série télévisée'))
  const p = (r.query?.pages ?? []).sort((a: any, b: any) => a.index - b.index).find((p: any) => p.langlinks?.[0] && /série|anime/i.test(p.extract ?? '') && ressemble(titre, p.title + ' ' + p.extract.slice(0, 300)) >= 0.7)
  return p?.langlinks[0].title.replace(/\s*\(.*\)$/, '') ?? null
}

async function choisir(serie: Serie, secours = true): Promise<number | null> {
  const besoin = tout<{ saison: number; n: number }>('SELECT saison, COUNT(DISTINCT episode) n FROM fichiers WHERE serie = ? AND saison > 0 GROUP BY saison', serie.id)
  const total = besoin.reduce((t, x) => t + x.n, 0)
  const noms = [...new Set([serie.titre, ...JSON.parse(serie.recherches)].flatMap((x: string) => [x, x.replace(/\s*\([^)]*\)/g, '')]).filter(x => cle(x).length > 1))].slice(0, 5), notes = new Map<number, { show: any; note: number; max: number }>()
  for (const q of noms) {
    for (const [rang, x] of (await json('https://api.tvmaze.com/search/shows?q=' + encodeURIComponent(q))).slice(0, 5).entries()) {
      const v = notes.get(x.show.id) ?? { show: x.show, note: 0, max: 0 }
      const n = Math.min(x.score, 1.2) - rang * 0.1 + (cle(x.show.name) === cle(q) ? 0.8 : 0)
      v.note += n; v.max = Math.max(v.max, n)
      notes.set(x.show.id, v)
    }
  }
  const tries = [...notes.values()].map(v => ({ ...v, note: v.max * 0.6 + v.note / noms.length * 0.4 + (v.show.type === 'Animation' ? 0.4 : 0) })).sort((a, b) => b.note - a.note).slice(0, 3)
  for (const v of tries) {
    const eps = await json(`https://api.tvmaze.com/shows/${v.show.id}/episodes`)
    if (eps.length < total * 0.8) v.note -= 0.8 // trop court pour ce que tu as
  }
  tries.sort((a, b) => b.note - a.note)
  if (tries[0]?.note > 0.5) return tries[0].show.id
  const en = secours ? await titreAnglais(serie.titre).catch(() => null) : null
  return en ? choisir({ ...serie, titre: en, recherches: '[]' }, false) : null
}

/** Remplit une série. Lève une erreur si le réseau manque : on réessaiera plus tard. */
export async function identifier(serie: Serie, choisi?: number) {
  const tvmaze = choisi ?? serie.tvmaze ?? await choisir(serie)
  if (!tvmaze) { faire('UPDATE series SET cherche = 1 WHERE id = ?', serie.id); return }
  const fiche = await json(`https://api.tvmaze.com/shows/${Number(tvmaze)}?embed[]=episodes&embed[]=images`)
  const aujourdhui = new Date().toISOString().slice(0, 10)
  const sortis = fiche._embedded.episodes.filter((e: any) => e.number && e.airdate && e.airdate <= aujourdhui)
  const maison = resumesMaison(fiche.id)
  // Les fonds de TVmaze portent souvent un logo : on préfère l'épisode le mieux noté de la première saison.
  const beau = sortis.filter((e: any) => e.season === sortis[0]?.season && e.image).sort((a: any, b: any) => (b.rating?.average ?? 0) - (a.rating?.average ?? 0))[0]
  const fond = beau?.image ?? fiche._embedded.images.find((x: any) => x.type === 'background')?.resolutions?.original?.url
  ensemble(() => {
    faire('UPDATE series SET titre=?, alias=COALESCE(alias, titre), tvmaze=?, annee=?, note=?, resume=?, affiche=?, fond=?, cherche=1, francais=0 WHERE id=?',
      fiche.name, fiche.id, fiche.premiered?.slice(0, 4) ?? null, fiche.rating?.average ?? null,
      sansHtml(fiche.summary), petite(fiche.image), typeof fond === 'string' ? JSON.stringify([fond, fond]) : petite(fond), serie.id)
    faire('DELETE FROM episodes WHERE serie = ?', serie.id)
    for (const e of sortis) {
      const code = `${e.season}x${e.number}`
      faire('INSERT OR IGNORE INTO episodes (serie,saison,numero,titre,titre_vo,accroche,langue,resume,note,duree,image) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
        serie.id, e.season, e.number, e.name, e.name, maison[code] || sansHtml(e.summary), maison[code] ? 'fr' : 'en',
        null, e.rating?.average ?? null, e.runtime ?? null, petite(e.image))
    }
  })
}

const mots = (s: string) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').split(/[^\p{L}\p{N}]+/u).filter(m => m.length > 1)
function ressemble(q: string, texte: string) { const a = mots(q), b = new Set(mots(texte)); return a.length ? a.filter(m => b.has(m)).length / a.length : 0 }

export async function identifierFilm(film: Serie) {
  const noms: string[] = [...new Set([film.titre, ...JSON.parse(film.recherches)])].slice(0, 2)
  let ani: any = null
  for (const q of noms) {
    const r = await json('https://graphql.anilist.co', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
      query: 'query($q:String){Page(perPage:4){media(search:$q,type:ANIME,format:MOVIE){id seasonYear averageScore title{romaji english} synonyms coverImage{large extraLarge} bannerImage description(asHtml:false)}}}', variables: { q } }) })
    ani = r.data.Page.media.find((m: any) => ressemble(q, [m.title.romaji, m.title.english, ...m.synonyms].join(' ')) >= 0.75)
    if (ani) break
  }
  ensemble(() => {
    const jumeau = ani && un<{ id: number }>("SELECT id FROM series WHERE type = 'film' AND anilist = ? AND id <> ?", ani.id, film.id)
    if (jumeau) { // même film en deux fichiers
      faire('UPDATE fichiers SET serie = ? WHERE serie = ?', jumeau.id, film.id)
      faire('DELETE FROM series WHERE id = ?', film.id)
      return
    }
    faire('UPDATE series SET titre=?, alias=COALESCE(alias, titre), recherches=?, anilist=?, annee=?, note=?, resume=?, affiche=?, fond=?, cherche=1, francais=0 WHERE id=?',
      ani?.title.english ?? ani?.title.romaji ?? film.titre, JSON.stringify([...new Set([ani?.title.english, ani?.title.romaji, ...noms].filter(Boolean))]),
      ani?.id ?? null, ani?.seasonYear ? String(ani.seasonYear) : null, ani?.averageScore ? ani.averageScore / 10 : null, sansHtml(ani?.description ?? ''),
      ani ? JSON.stringify([ani.coverImage.large, ani.coverImage.extraLarge]) : null, ani?.bannerImage ? JSON.stringify([ani.bannerImage, ani.bannerImage]) : null, film.id)
  })
}

async function franciserFilm(film: Serie) {
  const { affiche, recherches } = un<{ affiche: string | null; recherches: string }>('SELECT affiche, recherches FROM series WHERE id = ?', film.id)!
  let page: any = null
  for (const q of (JSON.parse(recherches) as string[]).slice(0, 3)) {
    const r = await json(WIKI + 'gsrlimit=4&prop=extracts|langlinks|revisions&rvprop=content&rvslots=main&lllang=en&gsrsearch=' + encodeURIComponent(q.replace(/\s[-–:]\s/g, ' ') + ' film'))
    // Le titre le plus proche gagne : « Across the Spider-Verse » n'est pas « Beyond the Spider-Verse ».
    page = (r.query?.pages ?? []).sort((a: any, b: any) => ressemble(q, b.title) - ressemble(q, a.title) || a.index - b.index)
      .find((p: any) => /(?:est|était) un (?:long[- ]métrage|film|anime)/i.test(p.extract ?? '') && ressemble(q, p.title + ' ' + p.extract.slice(0, 500)) >= 0.99)
    if (page) break
  }
  let image: string | null = affiche
  if (!image && page?.langlinks?.[0]?.title) {
    const r = await json('https://en.wikipedia.org/w/api.php?format=json&formatversion=2&action=query&prop=pageimages&pilicense=any&pithumbsize=500&redirects=1&titles=' + encodeURIComponent(page.langlinks[0].title))
    const u = r.query?.pages?.[0]?.thumbnail?.source
    if (u) image = JSON.stringify([u, u])
  }
  if (page) faire('UPDATE series SET titre = ?, resume = ?, annee = COALESCE(annee, ?), affiche = ? WHERE id = ?', page.title.replace(/\s*\((?:film|anime).*\)$/i, ''),
    histoire({ texte: page.revisions?.[0]?.slots?.main?.content ?? '', intro: page.extract }), page.extract.match(/(?:sorti|réalisé)[^.]{0,80}?((?:19|20)\d\d)/)?.[1] ?? null, image, film.id)
  faire('UPDATE series SET francais = 1 WHERE id = ?', film.id)
}

export const aFranciser = () => tout<Serie>("SELECT * FROM series WHERE cherche = 1 AND francais = 0 AND (tvmaze IS NOT NULL OR type = 'film') AND id IN (SELECT serie FROM fichiers WHERE present = 1) ORDER BY id DESC")
export const aIdentifier = () => tout<Serie>("SELECT * FROM series WHERE cherche = 0 AND id IN (SELECT serie FROM fichiers WHERE present = 1) ORDER BY id")
