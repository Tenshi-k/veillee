import { mkdirSync, readdirSync, existsSync } from 'node:fs'
import { join, resolve } from 'node:path'

export const RACINE = resolve(import.meta.dirname, '..')
export const DONNEES = process.env.VEILLEE_DONNEES ?? join(RACINE, 'donnees')
export const IMAGES = join(DONNEES, 'images')
mkdirSync(IMAGES, { recursive: true })

const dossierFf = join(RACINE, 'outils', 'ffmpeg')
const version = existsSync(dossierFf) ? readdirSync(dossierFf)[0] ?? '' : ''
export const FFMPEG = join(dossierFf, version, 'bin', 'ffmpeg.exe')
export const FFPROBE = join(dossierFf, version, 'bin', 'ffprobe.exe')
export const MPV = join(RACINE, 'outils', 'mpv', 'mpv.exe')
