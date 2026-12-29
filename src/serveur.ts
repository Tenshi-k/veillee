import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { spawn } from 'node:child_process'
import { homedir } from 'node:os'
import { appendFileSync, createReadStream, existsSync, statSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { extname, join, resolve } from 'node:path'
import { DONNEES, IMAGES, RACINE } from './chemins.ts'
import { ensemble, faire, tout, un, type LigneFichier, type Serie } from './base.ts'
import { analyser, contenu, etat, ranger } from './analyse.ts'
import { candidats, identifier, image } from './infos.ts'
import { enLecture, lire, lirePrive, noter } from './lecteur.ts'
import { fichePublique, servir } from './flux.ts'
import { veiller } from './veilleur.ts'
import * as prive from './prive.ts'
import { apercu } from './medias.ts'

process.on('uncaughtExceptionMonitor', e => { try { appendFileSync(join(DONNEES, 'erreurs.log'), `${new Date().toISOString()} ${e.stack}\n`) } catch {} })

const PORT = Number(process.env.VEILLEE_PORT ?? 4848)
const ORIGINE = `http://127.0.0.1:${PORT}`
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' }

const clients = new Set<ServerResponse>()
const prevenir = () => {
  // Page plus à jour seulement si les données ont changé, pas à chaque message d'avancement.
  for (const c of clients) c.write(`data: ${JSON.stringify(etat)}\n\n`) }

function bibliotheque() {
  const parSerie = <T extends { serie: number }>(l: T[]) => l.reduce((m, x) => (m.get(x.serie)?.push(x) ?? m.set(x.serie, [x]), m), new Map<number, T[]>())
  const eps = parSerie(tout<any>('SELECT serie, saison, numero, titre, titre_vo, accroche, langue, resume, note, duree, image IS NOT NULL AS image FROM episodes ORDER BY serie, saison, numero'))
  const fichiers = parSerie(tout<LigneFichier>('SELECT * FROM fichiers ORDER BY saison = 0, saison, episode, id'))
  return {
    etat,
    dossiers: tout<{ chemin: string }>('SELECT chemin, filtre IS NOT NULL AS choisi FROM dossiers ORDER BY chemin').map(d => ({ ...d, present: existsSync(d.chemin) })),
    series: tout<any>('SELECT id, type, titre, alias, annee, note, resume, tvmaze, epingle, affiche IS NOT NULL AS affiche, fond IS NOT NULL AS fond FROM series ORDER BY titre COLLATE NOCASE').map(s => ({
      ...s,
      fichiers: (fichiers.get(s.id) ?? []).map(({ chemin, mtime, taille, numero, explicite, manuel, saison_connue, serie, ...f }) => ({ ...f, duree: Math.max(0, f.duree), nom: chemin.split('\\').pop() })),
      episodes: eps.get(s.id) ?? [],
    })).filter(s => s.fichiers.length),
  }
}

class Refus extends Error {}
const entier = (x: unknown) => { if (!Number.isInteger(x) || (x as number) < 0) throw new Refus('Valeur invalide.'); return x as number }
const relancer = (dossiers?: string[]) => { analyser(prevenir, dossiers).catch(e => { console.error(e); etat.erreur = 'L’analyse s’est arrêtée. Relance-la depuis Dossiers.'; prevenir() }) }

const jeton = (req: IncomingMessage) => req.headers.cookie?.match(/(?:^|; )veillee_prive=([a-f0-9]+)/)?.[1]
const donner = (res: ServerResponse, j: string) => { res.setHeader('set-cookie', `veillee_prive=${j}; HttpOnly; SameSite=Strict; Path=/`) }
const actionsPrivees: Record<string, (c: any, req: IncomingMessage, res: ServerResponse) => unknown> = {
  code: (c, _, res) => donner(res, prive.choisirCode(c.code, c.ancien)),
  ouvrir: (c, _, res) => donner(res, prive.entrer(c.code)),
  fermer: () => prive.fermer(),
  lire: (c, req) => { if (!prive.ouvert(jeton(req))) throw new Refus('L’espace privé s’est refermé. Remets ton code.'); prive.prolonger(); return lirePrive(entier(c.video), prevenir) },
  position: (c, req) => { if (!prive.ouvert(jeton(req))) throw new Refus('L’espace privé s’est refermé. Remets ton code.'); const f = cheminPrive(entier(c.id)); if (f) prive.noterPrive(f, Number(c.position), Number(c.duree)) },
}
const cheminPrive = (id: number) => un<{ chemin: string }>('SELECT chemin FROM prives WHERE id = ? AND present = 1', id)?.chemin

const actions: Record<string, (c: any) => unknown> = {
  lire: c => lire(entier(c.fichier), prevenir).then(() => null),
  position: c => { const f = un<{ chemin: string }>('SELECT chemin FROM fichiers WHERE id = ?', entier(c.id)); if (f) noter(f.chemin, Number(c.position), Number(c.duree)) },
  vu: c => { faire('UPDATE fichiers SET vu = ?, position = 0 WHERE id = ?', c.vu ? 1 : 0, entier(c.fichier)) },
  epingler: c => { faire('UPDATE series SET epingle = ? WHERE id = ?', c.epingle ? Date.now() : null, entier(c.serie)) },
  note: c => { const n = entier(c.note); if (n > 5) throw new Refus('Note de 0 à 5.'); faire('UPDATE fichiers SET ma_note = ? WHERE id = ?', n || null, entier(c.fichier)) },
  ordre: c => ensemble(() => {
    for (const x of c.changements) {
      const s = entier(x.saison), e = entier(x.episode)
      // Si ta numérotation suit celle du site, l'épisode change aussi de place dans la liste.
      faire(`UPDATE fichiers SET saison = CASE WHEN info_saison IS NULL OR (info_saison = saison AND info_numero = episode) THEN ? ELSE saison END,
        episode = CASE WHEN info_saison IS NULL OR (info_saison = saison AND info_numero = episode) THEN ? ELSE episode END,
        info_saison = ?, info_numero = ?, manuel = 1, sur = 1 WHERE id = ? AND serie = ?`, s, e, s, e, entier(x.fichier), entier(c.serie))
    }
  }),
  dossiers: c => {
    const d = resolve(String(c.chemin))
    if (!existsSync(d) || !statSync(d).isDirectory()) throw new Refus('Ce dossier n’existe pas.')
    const filtre = Array.isArray(c.titres) ? JSON.stringify(c.titres.map(String)) : null
    faire('INSERT INTO dossiers (chemin, filtre) VALUES (?, ?) ON CONFLICT(chemin) DO UPDATE SET filtre = excluded.filtre', d, filtre); veilleur?.verifier(); relancer([d])
  },
  retirer: c => {
    const d = String(c.chemin)
    faire('DELETE FROM dossiers WHERE chemin = ?', d); veilleur?.verifier()
    // Les titres disparaissent de l'appli, la progression reste si tu remets le dossier.
    for (const f of tout<{ id: number; chemin: string }>('SELECT id, chemin FROM fichiers')) if (f.chemin.startsWith(d.endsWith('\\') ? d : d + '\\')) faire('UPDATE fichiers SET present = 0 WHERE id = ?', f.id)
    for (const f of prive.chemins()) if (f.startsWith(d.endsWith('\\') ? d : d + '\\')) faire('UPDATE prives SET present = 0 WHERE chemin = ?', f)
    for (const s of tout<{ serie: number }>('SELECT DISTINCT serie FROM fichiers')) ranger(s.serie)
  },
  analyser: () => { faire("UPDATE series SET cherche = 0 WHERE tvmaze IS NULL AND (type = 'serie' OR affiche IS NULL)"); relancer() },
  identifier: async c => {
    const s = un<Serie>('SELECT * FROM series WHERE id = ?', entier(c.serie))
    if (!s) throw new Refus('Série inconnue.')
    await identifier(s, entier(c.tvmaze)); ranger(s.id)
  },
}

async function explorer(chemin: string) {
  if (!chemin) return { chemin: '', parent: null, dossiers: [...[['Vidéos', 'Videos'], ['Téléchargements', 'Downloads'], ['Bureau', 'Desktop']].map(([nom, d]) => ({ nom, chemin: join(homedir(), d) })).filter(x => existsSync(x.chemin)), ...'CDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map(l => l + ':\\').filter(existsSync).map(c => ({ nom: 'Disque ' + c, chemin: c }))] }
  const d = resolve(chemin)
  const contenu = await readdir(d, { withFileTypes: true }).catch(() => { throw new Refus('Je ne peux pas ouvrir ce dossier.') })
  const parent = resolve(d, '..')
  return { chemin: d, parent: parent === d ? '' : parent, dossiers: contenu.filter(e => e.isDirectory() && !/^[$.]|^System Volume/.test(e.name)).map(e => ({ nom: e.name, chemin: join(d, e.name) })).sort((a, b) => a.nom.localeCompare(b.nom, 'fr')) }
}

function fichier(res: ServerResponse, chemin: string, cache = false) {
  if (!existsSync(chemin) || !statSync(chemin).isFile()) { res.writeHead(404).end(); return }
  res.writeHead(200, { 'content-type': TYPES[extname(chemin)] ?? 'application/octet-stream', 'cache-control': cache ? 'max-age=31536000, immutable' : 'no-cache' })
  createReadStream(chemin).pipe(res)
}
async function envoyerImage(res: ServerResponse, urls: string | null | undefined, taille: string, secours?: () => Promise<string | null>) {
  const nom = urls ? await image(JSON.parse(urls)[taille === 'petit' ? 0 : 1]) : null
  const chemin = nom ? join(IMAGES, nom) : await secours?.().catch(() => null)
  if (!chemin) { res.writeHead(404).end(); return }
  fichier(res, chemin)
}
function repondre(res: ServerResponse, x: unknown, code = 200) {
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }).end(JSON.stringify(x ?? { ok: true }))
}
async function corps(req: IncomingMessage) {
  let s = ''
  for await (const m of req) { s += m; if (s.length > 200_000) throw new Refus('Demande trop longue.') }
  try { return JSON.parse(s || '{}') } catch { throw new Refus('Demande illisible.') }
}

const serveur = createServer(async (req, res) => {
  try {
    // Seule notre propre page peut parler à l'appli, pas un site ouvert dans un autre onglet.
    if (req.headers.host !== `127.0.0.1:${PORT}`) { res.writeHead(403).end(); return }
    res.setHeader('content-security-policy', "default-src 'self'; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'")
    res.setHeader('x-content-type-options', 'nosniff')
    const url = new URL(req.url!, ORIGINE), p = url.pathname
    if (req.method === 'POST') {
      if (req.headers.origin !== ORIGINE) { res.writeHead(403).end(); return }
      const secret = p.startsWith('/api/prive/') && Object.hasOwn(actionsPrivees, p.slice(11)) ? actionsPrivees[p.slice(11)] : null
      if (secret) { await secret(await corps(req), req, res); repondre(res, null); return }
      const action = Object.hasOwn(actions, p.slice(5)) && p.startsWith('/api/') ? actions[p.slice(5)] : null
      if (!action) { res.writeHead(404).end(); return }
      const c = await corps(req)
      await action(c); repondre(res, null)
      if (p !== '/api/position') { etat.version++; prevenir() } // la page n'a pas à se redessiner pendant qu'on regarde
      return
    }
    if (p === '/api/bibliotheque') return repondre(res, bibliotheque())
    if (p === '/api/prive') {
      const ok = prive.ouvert(jeton(req))
      if (ok && !url.searchParams.has('etat')) prive.prolonger()
      return repondre(res, { code: prive.codeChoisi(), ouvert: ok, videos: ok && !url.searchParams.has('etat') ? prive.liste() : undefined })
    }
    const ip = p.match(/^\/image\/prive\/(\d+)$/)
    if (ip) {
      const im = prive.ouvert(jeton(req)) ? await prive.preparer(Number(ip[1])) : null
      if (!im?.length) { res.writeHead(404, { 'cache-control': 'no-store' }).end(); return }
      res.writeHead(200, { 'content-type': 'image/jpeg', 'cache-control': 'no-store' }).end(im); return
    }
    const video = p.match(/^\/video\/(prive\/)?(\d+)\/(fiche|fichier|flux|sous)$/)
    if (video) {
      if (req.headers['sec-fetch-site'] === 'cross-site') { res.writeHead(403).end(); return }
      if (video[1] && !prive.ouvert(jeton(req))) throw new Refus('L’espace privé s’est refermé. Remets ton code.')
      if (video[1]) prive.prolonger()
      const chemin = video[1] ? cheminPrive(Number(video[2])) : un<{ chemin: string }>('SELECT chemin FROM fichiers WHERE id = ?', Number(video[2]))?.chemin
      if (!chemin || !existsSync(chemin)) throw new Refus('Fichier introuvable. Si ton disque est débranché, rebranche-le puis réessaie.')
      if (video[3] === 'fiche') return repondre(res, await fichePublique(chemin))
      return await servir(req, res, chemin, video[3], url.searchParams)
    }
    if (p === '/api/explorer') return repondre(res, await explorer(url.searchParams.get('chemin') ?? ''))
    if (p === '/api/candidats') return repondre(res, await candidats(url.searchParams.get('q') ?? ''))
    if (p === '/api/contenu') return repondre(res, await contenu(resolve(url.searchParams.get('chemin') ?? ''), prive.codeChoisi() && !prive.ouvert(jeton(req)) ? prive.chemins() : undefined))
    if (p === '/api/evenements') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' })
      res.write(`data: ${JSON.stringify(etat)}\n\n`)
      clients.add(res); req.on('close', () => clients.delete(res)); return
    }
    // Images téléchargées une seule fois, quand on les regarde vraiment.
    const im = p.match(/^\/image\/(affiche|fond)\/(\d+)\/(petit|grand)$/)
    if (im) return envoyerImage(res, un<any>(`SELECT ${im[1]} AS i FROM series WHERE id = ?`, Number(im[2]))?.i, im[3])
    const ie = p.match(/^\/image\/episode\/(\d+)\/(petit|grand)$/)
    if (ie) {
      const f = un<any>('SELECT f.*, e.image FROM fichiers f LEFT JOIN episodes e ON e.serie = f.serie AND e.saison = f.info_saison AND e.numero = f.info_numero WHERE f.id = ?', Number(ie[1]))
      return envoyerImage(res, f?.image, ie[2], async () => f && existsSync(f.chemin) ? apercu(f.id, f.mtime, f.chemin, f.duree > 0 ? f.duree : 1200, 20) : null)
    }
    const ap = p.match(/^\/apercu\/(\d+)\/(20|40|60|80)$/)
    if (ap) {
      const f = un<LigneFichier>('SELECT * FROM fichiers WHERE id = ?', Number(ap[1]))
      if (!f) { res.writeHead(404).end(); return }
      return fichier(res, await apercu(f.id, f.mtime, f.chemin, f.duree > 0 ? f.duree : 1200, Number(ap[2])), true)
    }
    const page = { '/': 'index.html', '/style.css': 'style.css', '/app.js': 'app.js', '/lecteur.js': 'lecteur.js', '/outils.js': 'outils.js', '/icone.svg': 'icone.svg' }[p]
    if (page) return fichier(res, join(RACINE, 'web', page))
    res.writeHead(404).end()
  } catch (e: any) {
    const prevu = e instanceof Refus || e instanceof prive.CodeRefuse
    if (!prevu) console.error(e)
    if (!res.headersSent) repondre(res, { erreur: e.message }, prevu ? 400 : 500); else res.end()
  }
})

function ouvrir() {
  // Chrome d'abord : s'il est déjà ouvert, Veillée n'y ajoute qu'une page. Edge en secours, présent sur tous les Windows.
  const bases = [process.env.LOCALAPPDATA, process.env.ProgramFiles, process.env['ProgramFiles(x86)']].filter(b => b !== undefined)
  const navigateur = ['Google\\Chrome\\Application\\chrome.exe', 'Microsoft\\Edge\\Application\\msedge.exe'].flatMap(n => bases.map(b => join(b, n))).find(existsSync)
  if (navigateur) spawn(navigateur, [`--app=${ORIGINE}/`, '--start-maximized'], { detached: true, stdio: 'ignore' }).unref()
  else spawn('explorer.exe', [ORIGINE], { detached: true, stdio: 'ignore' }).unref()
}
let veilleur: ReturnType<typeof veiller> | undefined
const doitOuvrir = process.argv.includes('--ouvrir')
serveur.on('error', (e: any) => {
  if (e.code !== 'EADDRINUSE') throw e
  if (doitOuvrir) ouvrir() // déjà lancée : on rouvre juste la fenêtre
  setTimeout(() => process.exit(0), 500)
})
serveur.listen(PORT, '127.0.0.1', () => { console.log(`Veillée tourne sur ${ORIGINE}`); veilleur = veiller(() => tout<{ chemin: string }>('SELECT chemin FROM dossiers').map(d => d.chemin), d => relancer([d])); if (doitOuvrir) { ouvrir(); relancer() } else if (un('SELECT 1 FROM series WHERE cherche = 0 OR francais = 0')) relancer() })

// Fenêtre fermée et rien en lecture : l'appli s'éteint pour libérer la mémoire.
if (doitOuvrir) {
  let vide = 0
  setInterval(() => { vide = clients.size || enLecture() || etat.enCours ? 0 : vide + 1; if (vide >= 6) process.exit(0) }, 10_000)
}
