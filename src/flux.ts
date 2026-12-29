// Envoie les vidéos à la page. MP4 classique : tel quel. TS, MKV et le reste : réemballés à la volée par ffmpeg, sans toucher à l'image.
import { execFile, spawn } from 'node:child_process'
import { createReadStream, existsSync, readdirSync, statSync } from 'node:fs'
import { basename, dirname, extname, join } from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { FFMPEG, FFPROBE } from './chemins.ts'

export type Piste = { index: number; codec: string; langue: string; titre: string; defaut: boolean; force: boolean }
export type Fiche = { duree: number; direct: boolean; mime: string | null; audios: Piste[]; sous: Piste[]; audio: number; sousTitre: number }
type Interne = Fiche & { video: number; externes: string[] }

/** Tout part avec 1 s d'avance, que la page retire : sans ça, le tout début du son aurait un temps négatif. */
export const DECALAGE = 1
const FRANCAIS = /^(fr|fra|fre|french|français)/i
const TEXTE = new Set(['subrip', 'ass', 'ssa', 'webvtt', 'mov_text', 'text'])
const PROFILS: Record<string, string> = { 'Constrained Baseline': '42E0', Baseline: '4200', Main: '4D40', High: '6400' }

/** Ce qu'un navigateur peut lire, d'après la description de ffprobe. Sans image lisible, mime vaut null : place au lecteur classique. */
export function decrire(p: any, chemin: string, externes: string[] = []): Interne {
  const pistes = (genre: string): Piste[] => (p.streams ?? []).filter((s: any) => s.codec_type === genre).map((s: any) => ({
    index: s.index, codec: s.codec_name, langue: s.tags?.language ?? '', titre: s.tags?.title ?? '', defaut: !!s.disposition?.default, force: !!s.disposition?.forced }))
  const v = (p.streams ?? []).find((s: any) => s.codec_type === 'video' && !s.disposition?.attached_pic)
  const audios = pistes('audio')
  const sous = [...pistes('subtitle').filter(s => TEXTE.has(s.codec)),
    ...externes.map((f, i): Piste => ({ index: -1 - i, codec: extname(f).slice(1), langue: 'fr', titre: 'Fichier à côté', defaut: false, force: false }))]
  const hexa = (n: number) => n.toString(16).padStart(2, '0'), simple = v && ['yuv420p', 'yuvj420p'].includes(v.pix_fmt)
  const image = !simple ? null : v.codec_name === 'h264' && PROFILS[v.profile] ? `avc1.${PROFILS[v.profile]}${hexa(v.level > 0 ? v.level : 40)}`
    : v.codec_name === 'vp9' ? 'vp09.00.51.08' : v.codec_name === 'av1' ? 'av01.0.12M.08' : null
  const parLangue = audios.findIndex(a => FRANCAIS.test(a.langue)), audio = Math.max(0, parLangue >= 0 ? parLangue : audios.findIndex(a => a.defaut))
  // Son déjà en français : seulement les sous-titres forcés (panneaux). Sinon les sous-titres français.
  const enFrancais = !!audios[audio] && FRANCAIS.test(audios[audio].langue)
  let sousTitre = sous.findIndex(s => FRANCAIS.test(s.langue) && s.force === enFrancais)
  if (sousTitre < 0 && !enFrancais) sousTitre = sous.findIndex(s => s.defaut)
  const ext = extname(chemin).toLowerCase(), son = audios[0]?.codec
  const direct = !!image && audios.length <= 1 && (['.mp4', '.m4v'].includes(ext) ? [undefined, 'aac', 'mp3'].includes(son) : ext === '.webm')
  return { duree: Number(p.format?.duration) || 0, direct, mime: image && `video/mp4; codecs="${image}${audios.length ? ', flac' : ''}"`, audios, sous, audio, sousTitre, video: v?.index ?? -1, externes }
}

function aCote(chemin: string) {
  const nom = basename(chemin, extname(chemin)).toLowerCase()
  try { return readdirSync(dirname(chemin)).filter(f => /\.(srt|ass|ssa|vtt)$/i.test(f) && (f.toLowerCase().startsWith(nom + '.'))).map(f => join(dirname(chemin), f)) } catch { return [] }
}

const connues = new Map<string, Promise<Interne>>()
export function sonder(chemin: string): Promise<Interne> {
  const s = statSync(chemin), cle = `${chemin}|${s.size}|${s.mtimeMs}`
  let r = connues.get(cle)
  if (!r) {
    r = new Promise<Interne>((ok, ko) => execFile(FFPROBE, ['-v', 'error', '-show_entries', 'format=duration:stream=index,codec_type,codec_name,profile,level,pix_fmt:stream_tags=language,title:stream_disposition=default,forced,attached_pic', '-of', 'json', chemin],
      { timeout: 30_000, windowsHide: true, maxBuffer: 8e6 }, (e, sortie) => { try { if (e) throw e; ok(decrire(JSON.parse(sortie), chemin, aCote(chemin))) } catch { ko(new Error('Cette vidéo est illisible. Le fichier est peut-être abîmé ou incomplet.')) } }))
    r.catch(() => connues.delete(cle))
    if (connues.size > 50) connues.delete(connues.keys().next().value!)
    connues.set(cle, r)
  }
  return r
}
export async function fichePublique(chemin: string): Promise<Fiche> { const { video, externes, ...f } = await sonder(chemin); return f }

/** Morceau demandé par la page (en-tête Range). null : demande impossible. */
export function tranche(range: string | undefined, taille: number): [number, number] | null {
  const m = range?.match(/^bytes=(\d*)-(\d*)$/)
  if (!m || (!m[1] && !m[2])) return [0, taille - 1]
  const debut = m[1] ? Number(m[1]) : Math.max(0, taille - Number(m[2])), fin = m[1] && m[2] ? Math.min(Number(m[2]), taille - 1) : taille - 1
  return debut <= fin && debut < taille ? [debut, fin] : null
}

function envoyerFichier(req: IncomingMessage, res: ServerResponse, chemin: string) {
  const taille = statSync(chemin).size, t = tranche(req.headers.range, taille)
  if (!t) { res.writeHead(416, { 'content-range': `bytes */${taille}` }).end(); return }
  res.writeHead(req.headers.range ? 206 : 200, { 'content-type': extname(chemin).toLowerCase() === '.webm' ? 'video/webm' : 'video/mp4', 'accept-ranges': 'bytes', 'cache-control': 'no-store',
    'content-length': t[1] - t[0] + 1, ...(req.headers.range ? { 'content-range': `bytes ${t[0]}-${t[1]}/${taille}` } : {}) })
  const f = createReadStream(chemin, { start: t[0], end: t[1] })
  f.on('error', () => res.destroy()); res.on('close', () => f.destroy()); f.pipe(res)
}

function tuyau(res: ServerResponse, args: string[], type: string) {
  const p = spawn(FFMPEG, ['-v', 'error', '-nostdin', ...args, 'pipe:1'], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true })
  p.on('error', () => res.destroy())
  res.on('close', () => p.kill()) // page fermée ou saut ailleurs dans la vidéo : ffmpeg s'arrête aussitôt
  res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' })
  p.stdout.pipe(res)
}

export async function servir(req: IncomingMessage, res: ServerResponse, chemin: string, quoi: string, q: URLSearchParams) {
  if (!existsSync(chemin)) throw new Error('Fichier introuvable. Si ton disque est débranché, rebranche-le puis réessaie.')
  if (quoi === 'fichier') return envoyerFichier(req, res, chemin)
  const f = await sonder(chemin)
  if (res.destroyed) return
  const nombre = (cle: string) => { const n = Number(q.get(cle)); return Number.isFinite(n) ? n : 0 }
  if (quoi === 'sous') {
    const s = f.sous.find(x => x.index === nombre('piste'))
    if (!s) { res.writeHead(404).end(); return }
    return tuyau(res, s.index < 0 ? ['-i', f.externes[-1 - s.index], '-f', 'webvtt'] : ['-i', chemin, '-map', `0:${s.index}`, '-f', 'webvtt'], 'text/vtt; charset=utf-8')
  }
  const a = f.audios[nombre('audio')], ts = ['.ts', '.m2ts', '.mts'].includes(extname(chemin).toLowerCase())
  // Dans un TS, ffmpeg démarre à l'image clé d'après : on part un peu plus tôt pour couvrir l'instant demandé.
  const debut = Math.max(0, nombre('debut') - (ts ? 12 : 0))
  // Son refait en FLAC : sans perte et très léger à produire. Un TS a souvent un son abîmé par endroits, et un navigateur s'arrête net dessus ; ffmpeg passe outre.
  const son = !a ? [] : ['-map', `0:${a.index}`, '-c:a', 'flac', '-compression_level', '0', '-sample_fmt', 's16', '-ac', '2', '-ar', '48000', '-af', 'aresample=async=1', '-strict', '-2']
  tuyau(res, ['-ss', String(debut), '-copyts', '-start_at_zero', '-i', chemin, '-map', `0:${f.video}`, '-c:v', 'copy', ...son, '-sn', '-dn', '-map_metadata', '-1', '-map_chapters', '-1',
    '-output_ts_offset', String(DECALAGE), '-avoid_negative_ts', 'disabled', '-max_muxing_queue_size', '4096', '-movflags', 'frag_keyframe+delay_moov+default_base_moof+frag_discont', '-f', 'mp4'], 'video/mp4')
}
