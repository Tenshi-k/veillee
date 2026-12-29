import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { decrire, tranche } from '../src/flux.ts'
import { interesse, veiller } from '../src/veilleur.ts'
import { analyser } from '../src/analyse.ts'
import { faire, tout } from '../src/base.ts'

const video = { index: 0, codec_type: 'video', codec_name: 'h264', profile: 'High', level: 40, pix_fmt: 'yuv420p' }
const piste = (index: number, codec_type: string, codec_name: string, language?: string, disposition = {}) => ({ index, codec_type, codec_name, tags: { language }, disposition })
const film = (chemin: string, ...streams: object[]) => decrire({ format: { duration: '1400' }, streams }, chemin)

test('un MP4 classique part tel quel, un TS est réemballé', () => {
  assert.equal(film('a.mp4', video, piste(1, 'audio', 'aac')).direct, true)
  const ts = film('a.ts', video, piste(1, 'audio', 'aac'))
  assert.equal(ts.direct, false); assert.equal(ts.mime, 'video/mp4; codecs="avc1.640028, flac"')
})
test('format que la page ne lit pas : lecteur classique', () => {
  assert.equal(film('a.mkv', { ...video, pix_fmt: 'yuv420p10le' }).mime, null)
  assert.equal(film('a.avi', { ...video, codec_name: 'mpeg4' }).mime, null)
  assert.equal(film('a.mp3', piste(0, 'audio', 'mp3')).mime, null)
})
test('le français d’abord, et les sous-titres seulement s’ils servent', () => {
  const deux = film('a.mkv', video, piste(1, 'audio', 'eac3', 'jpn', { default: 1 }), piste(2, 'audio', 'eac3', 'fre'), piste(3, 'subtitle', 'ass', 'fre'))
  assert.equal(deux.audio, 1); assert.equal(deux.sousTitre, -1)
  const vo = film('a.mkv', video, piste(1, 'audio', 'aac', 'jpn'), piste(2, 'subtitle', 'ass', 'eng'), piste(3, 'subtitle', 'ass', 'fre'))
  assert.equal(vo.sousTitre, 1)
})
test('morceaux de fichier demandés par la page', () => {
  assert.deepEqual(tranche(undefined, 100), [0, 99]); assert.deepEqual(tranche('bytes=10-', 100), [10, 99])
  assert.deepEqual(tranche('bytes=10-500', 100), [10, 99]); assert.deepEqual(tranche('bytes=-20', 100), [80, 99]); assert.equal(tranche('bytes=100-', 100), null)
})
test('seuls les changements de vidéos ou de dossiers comptent', () => {
  assert.ok(interesse('change', 'x\\a.MKV')); assert.ok(interesse('rename', 'Nouvelle série')); assert.ok(interesse('rename', null))
  assert.ok(!interesse('change', 'Série')); assert.ok(!interesse('rename', 'a.crdownload')); assert.ok(!interesse('rename', 'photo.jpg'))
})
test('un fichier ajouté, retiré, ou un disque rebranché relance l’analyse une seule fois', async () => {
  const d = join(mkdtempSync(join(tmpdir(), 'veillee-oeil-')), 'series'), pause = (ms: number) => new Promise(ok => setTimeout(ok, ms))
  mkdirSync(join(d, 'Junior'), { recursive: true })
  let n = 0
  const v = veiller(() => [d], () => { n++ }, 300, 200)
  try {
    await pause(200)
    for (let i = 0; i < 4; i++) { writeFileSync(join(d, 'Junior', 'e1.mp4'), 'x'.repeat(i + 1)); await pause(80) }
    await pause(600); assert.equal(n, 1, 'copie en plusieurs fois')
    rmSync(join(d, 'Junior', 'e1.mp4')); await pause(700); assert.equal(n, 2, 'retrait')
    writeFileSync(join(d, 'notes.txt'), 'x'); await pause(600); assert.equal(n, 2, 'autre fichier')
    v.arreter(); const v2 = veiller(() => [d + '-absent'], () => { n++ }, 300, 200)
    try { await pause(300); renameSync(d, d + '-absent'); await pause(900); assert.equal(n, 3, 'disque rebranché') } finally { v2.arreter() }
  } finally { v.arreter() }
})
test('analyser un seul dossier ne touche pas aux autres', async () => {
  const r = mkdtempSync(join(tmpdir(), 'veillee-deux-')), [a, b] = [join(r, 'a'), join(r, 'b')], gros = Buffer.alloc(5_100_000)
  for (const d of [a, b]) { mkdirSync(join(d, 'Koffi'), { recursive: true }); writeFileSync(join(d, 'Koffi', 'Koffi S01E01.mp4'), gros); faire('INSERT INTO dossiers (chemin) VALUES (?)', d) }
  const internet = globalThis.fetch; globalThis.fetch = async () => { throw new Error('pas d’Internet pendant les tests') }
  const muet = console.error; console.error = () => {}
  try { await analyser(() => {}, [a]) } finally { globalThis.fetch = internet; console.error = muet }
  assert.deepEqual(tout<{ chemin: string }>('SELECT chemin FROM fichiers').map(f => f.chemin), [join(a, 'Koffi', 'Koffi S01E01.mp4')])
})
