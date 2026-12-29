// Lecteur classique (mpv), pour les formats que la page ne sait pas lire. Note aussi où tu en es.
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, rmSync, writeFileSync } from 'node:fs'
import { connect, type Socket } from 'node:net'
import { createInterface } from 'node:readline'
import { join } from 'node:path'
import { DONNEES, MPV, RACINE } from './chemins.ts'
import { etat } from './analyse.ts'
import { nomDe, noterPrive, type Prive } from './prive.ts'
import { faire, tout, un, type LigneFichier } from './base.ts'

let mpv: ChildProcess | null = null
let prise: Socket | null = null
export const enLecture = () => mpv !== null

export function noter(chemin: string, position: number, duree: number) {
  if (!(duree > 0) || !(position >= 0)) return
  const fini = position / duree >= 0.93 || (duree > 600 && duree - position < 60)
  faire('UPDATE fichiers SET duree = ? WHERE chemin = ? AND duree <= 0', duree, chemin)
  if (fini) faire('UPDATE fichiers SET vu = 1, position = 0, regarde_le = ? WHERE chemin = ?', Date.now(), chemin)
  else if (position > 15) faire('UPDATE fichiers SET position = ?, regarde_le = ? WHERE chemin = ?', position, Date.now(), chemin)
}

function ecouter(tube: string, prevenir: () => void, garder: typeof noter, essais = 60) {
  const s = connect(tube)
  s.on('error', () => { if (mpv && !prise && essais > 0) setTimeout(() => ecouter(tube, prevenir, garder, essais - 1), 150) })
  s.on('connect', () => {
    prise = s
    createInterface({ input: s }).on('line', ligne => {
      let m
      try { m = JSON.parse(ligne) } catch { return }
      if (m.event !== 'client-message' || m.args?.[0] !== 'veillee-position') return
      garder(m.args[1], Number(m.args[2]), Number(m.args[3]))
      if (m.args[4] === 'fin') { etat.version++; prevenir() }
    })
  })
  s.on('close', () => { if (prise === s) prise = null })
}

export async function lire(id: number, prevenir: () => void, options: string[] = []) {
  const f = un<LigneFichier>('SELECT * FROM fichiers WHERE id = ?', id)
  if (!f) throw new Error('Cet épisode n’est plus dans ta collection.')
  if (!existsSync(f.chemin)) throw new Error('Fichier introuvable. Si ton disque est débranché, rebranche-le puis réessaie.')
  const suite = tout<LigneFichier & { titre: string | null; serie_titre: string; type: string }>(`
    SELECT f.*, e.titre, s.titre serie_titre, s.type FROM fichiers f JOIN series s ON s.id = f.serie
    LEFT JOIN episodes e ON e.serie = f.serie AND e.saison = f.info_saison AND e.numero = f.info_numero
    WHERE f.serie = ? AND f.present = 1 AND (f.doublon = 0 OR f.id = ?) ORDER BY f.saison = 0, f.saison, f.episode, f.id`, f.serie, id)
  return jouer(suite.map(x => x.chemin), suite.map(x => ({
    titre: x.type === 'film' ? x.serie_titre : x.titre ?? `Épisode ${x.episode}`,
    detail: x.type === 'film' ? 'Film' : `${x.serie_titre}, ${x.saison === 0 ? 'spécial' : x.saison > 1900 ? `année ${x.saison}` : `saison ${x.saison}`}, épisode ${x.episode}`,
    reprise: x.vu && !x.position ? 0 : x.position,
  })), suite.findIndex(x => x.id === id), prevenir, options)
}

export async function lirePrive(id: number, prevenir: () => void, options: string[] = []) {
  const f = un<Prive>('SELECT id, chemin, rayon FROM prives WHERE id = ? AND present = 1', id)
  if (!f || !existsSync(f.chemin)) throw new Error('Vidéo introuvable. Si ton disque est débranché, rebranche-le puis réessaie.')
  const suite = tout<Prive>('SELECT id, chemin, rayon, position FROM prives WHERE present = 1 AND rayon = ? ORDER BY mtime DESC, id', f.rayon)
  return jouer(suite.map(x => x.chemin), suite.map(x => ({ titre: nomDe(x.chemin), detail: x.rayon, reprise: x.position })), suite.findIndex(x => x.id === id), prevenir, options, true)
}

const effacerTraces = () => { for (const f of ['prive.m3u8', 'prive.json']) try { rmSync(join(DONNEES, f), { force: true }) } catch {} }
effacerTraces() // au cas où le PC se serait éteint pendant une lecture

async function jouer(chemins: string[], fiches: object[], depart: number, prevenir: () => void, options: string[], prive = false) {
  if (mpv) {
    const ancien = mpv
    const fini = new Promise(ok => ancien.once('exit', ok))
    if (prise) prise.write('{"command":["quit"]}\n'); else ancien.kill()
    await Promise.race([fini, new Promise(ok => setTimeout(ok, 3000))])
    if (mpv === ancien) { ancien.kill(); await fini }
  }
  const nom = prive ? 'prive' : 'lecture'
  const liste = join(DONNEES, nom + '.m3u8'), fiche = join(DONNEES, nom + '.json')
  writeFileSync(liste, '#EXTM3U\n' + chemins.join('\n') + '\n')
  writeFileSync(fiche, JSON.stringify(fiches))
  const tube = `\\\\.\\pipe\\veillee-${process.pid}-${Date.now()}`
  const p = spawn(MPV, [
    '--config=no', '--fs', '--force-window=immediate', '--hwdec=auto-safe', '--osc=no', '--osd-bar=no',
    '--keep-open=no', '--sub-auto=fuzzy', '--slang=fr,fra,fre', '--alang=fr,fra,fre', '--subs-with-matching-audio=forced', '--cache=yes', '--demuxer-max-bytes=100MiB',
    '--volume-max=130', '--title=Veillée', '--osd-font=Bahnschrift', '--osd-font-size=30', '--cursor-autohide=2000', '--window-dragging=no', '--ontop',
    `--script=${join(RACINE, 'lecteur', 'veillee.lua')}`, `--script-opts=veillee-fiche=${fiche.replaceAll('\\', '/')}`,
    `--input-ipc-server=${tube}`, `--playlist-start=${depart}`,
    ...(prive ? [] : [`--log-file=${join(DONNEES, 'mpv.log')}`]), ...options, `--playlist=${liste}`,
  ], { stdio: 'ignore' })
  mpv = p
  p.on('error', e => { console.error(e); if (mpv === p) mpv = null })
  p.on('exit', () => { if (prive) effacerTraces(); if (mpv === p) { mpv = null; prise = null } setTimeout(() => { etat.version++; prevenir() }, 100) })
  if (p.pid && !options.includes('--focus-on=never')) {
    const lanceur = process.env.VEILLEE_LANCEUR
    const [exe, args] = lanceur ? [lanceur, ['--devant']] : ['wscript.exe', [join(RACINE, 'lecteur', 'devant.vbs')]]
    spawn(exe, [...args, String(p.pid)], { stdio: 'ignore' }).on('error', console.error)
  }
  ecouter(tube, prevenir, prive ? noterPrive : noter)
  return tube
}
