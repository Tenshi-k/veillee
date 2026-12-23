// ffprobe (durées) et ffmpeg (images), un petit nombre à la fois pour ménager le PC.
import { execFile } from 'node:child_process'
import { existsSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { FFMPEG, FFPROBE, IMAGES } from './chemins.ts'

function lancer(exe: string, args: string[]): Promise<string> {
  return new Promise((ok, ko) => execFile(exe, args, { timeout: 30_000, windowsHide: true, maxBuffer: 8e6 },
    (e, sortie) => (e ? ko(e) : ok(sortie))))
}

export async function duree(chemin: string): Promise<number> {
  try {
    const n = Number((await lancer(FFPROBE, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', chemin])).trim())
    return Number.isFinite(n) ? n : 0
  } catch { return 0 }
}

export async function parLots<T>(liste: T[], n: number, f: (x: T) => Promise<void>) {
  const reste = [...liste]
  await Promise.all(Array.from({ length: n }, async () => { while (reste.length) await f(reste.shift()!) }))
}

/** Une image de la vidéo, gardée en mémoire : aucun fichier n'est créé. */
export function vignette(chemin: string, secondes: number, dejaFaite: () => Uint8Array | null): Promise<Uint8Array | null> {
  const travail = file.then(() => dejaFaite() ?? new Promise<Uint8Array | null>(ok => execFile(FFMPEG,
    ['-v', 'error', '-ss', String(secondes), '-i', chemin, '-frames:v', '1', '-vf', 'scale=480:-2', '-q:v', '5', '-f', 'image2pipe', '-c:v', 'mjpeg', '-'],
    { timeout: 30_000, windowsHide: true, maxBuffer: 8e6, encoding: 'buffer' }, (e, sortie) => ok(!e && sortie.length ? sortie : null))))
  file = travail.catch(() => {})
  return travail
}

let file: Promise<unknown> = Promise.resolve()
export function apercu(id: number, mtime: number, chemin: string, secondes: number, part: number): Promise<string> {
  const cible = join(IMAGES, `apercu-${id}-${Math.round(mtime)}-${part}.jpg`)
  const travail = file.then(async () => {
    if (existsSync(cible)) return cible
    const tmp = cible.replace('.jpg', '.tmp.jpg')
    try {
      await lancer(FFMPEG, ['-v', 'error', '-y', '-ss', String(secondes * part / 100), '-i', chemin, '-frames:v', '1', '-vf', 'scale=480:-2', '-q:v', '5', tmp])
      renameSync(tmp, cible)
    } finally { rmSync(tmp, { force: true }) }
    return cible
  })
  file = travail.catch(() => {})
  return travail
}
