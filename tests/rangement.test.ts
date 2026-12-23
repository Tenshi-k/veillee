import test from 'node:test'
import assert from 'node:assert/strict'
import { lireNom } from '../src/noms.ts'
import { associer } from '../src/association.ts'
import { relier } from '../src/liens.ts'
import { episodesModeles, episodesWiki, histoire, nettoyerWiki, pagesUtiles } from '../src/infos.ts'

test('noms de fichiers', () => {
  const v = (c: string) => { const l = lireNom(c); return [l.titre, l.saison, l.numero, l.explicite] }
  assert.deepEqual(v('D:\\INVINCIBLE\\Invincible - Saison 1 » UnSite - Des Films et Séries_10.ts'), ['Invincible', 1, 10, false])
  assert.deepEqual(v('D:\\INVINCIBLE\\série INVINCIBLE saison 3 en streaming complet.mp4'), ['INVINCIBLE', 3, null, false])
  assert.deepEqual(v('D:\\ANIME\\Wakfu\\Saison 2\\Wakfu.S02E05.1080p.mkv'), ['Wakfu', 2, 5, true])
  assert.deepEqual(v('D:\\ANIME\\Wakfu\\Saison 2\\05.mkv'), ['Wakfu', 2, 5, true])
  assert.deepEqual(v('D:\\ANIME\\Wakfu - Episode 12 VF.mp4'), ['Wakfu', 1, 12, true])
  assert.deepEqual(v('D:\\ANIME\\[Team] One Piece - 101 [1080p].mkv'), ['One Piece', 1, 101, true])
  assert.deepEqual(v('D:\\ANIME\\Breaking Bad 3x07 VOSTFR.avi'), ['Breaking Bad', 3, 7, true])
})

test('saison 3 : MP4 et TS mélangés, retrouvés par les durées', () => {
  const f = [[1, 1, 48.59, 1], [2, 2, 48.74, 4], [3, 1, 50.39, 3], [4, 2, 49.22, 2], [5, 4, 48.51, 5], [6, 5, 53.84, 6], [7, 6, 51.15, 7], [8, 7, 45.53, 8]]
    .map(([id, numero, duree, mtime]) => ({ id, numero, duree, mtime, explicite: false }))
  const r = associer(f, [49, 49, 50, 49, 49, 54, 51, 45].map((duree, i) => ({ numero: i + 1, duree })))
  for (const id of [1, 3, 5, 6, 7, 8]) assert.equal(r.get(id)!.episode, id)
  assert.equal(r.get(6)!.sur, true)
  // Mêmes durées, mêmes numéros : impossible à trancher, donc signalé à l'utilisateur.
  assert.equal(r.get(2)!.sur, false); assert.equal(r.get(4)!.sur, false)
})

test('numéros écrits en clair : on les respecte, même incomplets', () => {
  const r = associer([3, 7].map(n => ({ id: n, numero: n, explicite: true, duree: 22, mtime: n })), Array.from({ length: 26 }, (_, i) => ({ numero: i + 1, duree: 22 })))
  assert.equal(r.get(7)!.episode, 7); assert.equal(r.get(3)!.episode, 3)
})

test('plus de fichiers que d’épisodes connus', () => {
  const r = associer([1, 2, 3].map(n => ({ id: n, numero: n, explicite: false, duree: 22, mtime: n })), [])
  assert.equal(r.get(3)!.episode, 3)
})

test('tableau Wikipédia', () => {
  const t = `=== S1 ===\n{| class="wikitable"\n|-\n! rowspan="2" |1\n|''Il était temps''\n| ''It’s About Time''\n|A\n|-\n| colspan="5" style="x" |${'Mark attend ses pouvoirs. '.repeat(6)}\n|-\n|2\n|Fin\n|The End\n|}\n== Autre ==\n${'blabla '.repeat(40)}`
  const r = episodesWiki(t, ["It's About Time", 'The End'])
  assert.equal(r.get("It's About Time")!.titre, 'Il était temps')
  assert.match(r.get("It's About Time")!.resume, /^Mark attend/)
  assert.deepEqual(r.get('The End'), { titre: 'Fin', resume: '' })
})

test('dossiers rangés à la main', () => {
  const R = 'D:\\ANIME'
  const v = (c: string) => { const l = lireNom(R + '\\' + c, R); return [l.titre, l.saison, l.numero, l.saisonConnue] }
  assert.deepEqual(v('BAKI\\BAKI Son of ogre\\2\\Hanma Baki 2 - Hanma Baki 2 - 14 VOSTFR - 14.ts'), ['BAKI Son of ogre', 2, 14, true])
  assert.deepEqual(v('Black clover ✅\\Black Clover - Black Clover - 086 VOSTFR - 086 - UnSite.ts'), ['Black clover', 1, 86, false])
  assert.deepEqual(v('Black Clover\\Black Clover 2 - Black Clover 2 - 05 VOSTFR - 05 - UnSite.ts'), ['Black Clover', 2, 5, true])
  assert.deepEqual(v('kaiju\\1\\Kaiju No 8 - Kaiju No 8 - 07 VOSTFR - 07 - UnSite.ts'), ['kaiju', 1, 7, true])
  assert.deepEqual(v('kaiju\\2\\Kaiju No 8 S2 - Kaiju No 8 S2 - 00 VOSTFR - 00 - UnSite.mp4'), ['kaiju', 2, 0, true])
  assert.deepEqual(v("SEVEN DEADLY SEANS ✅\\seven deadly sins\\Saison 2-Revial of the Commandments\\V-Arc Ravens 9 à 14\\12.MP4"), ['seven deadly sins', 2, 12, true])
  assert.deepEqual(v("Bleach\\3- Arc du Hueco Mundo (Épisodes 110 à 167)\\Bleach - Bleach - 139 VOSTFR - 139 - UnSite.ts"), ['Bleach', 1, 139, false])
  assert.deepEqual(v("SNK ✅\\SHINGEKI NO KYOJIN 3\\L'attaque des Titan S3 17.mp4"), ['SNK', 3, 17, true])
  assert.deepEqual(v("SNK ✅\\SHINGEKI NO KYOJIN 2\\Shingeki no Kyojin Saison 2 Episode 6 Streaming(1).mp4"), ['SNK', 2, 6, true])
  assert.deepEqual(v("SNK ✅\\SHINGEKI NO KYOJIN 2\\Attack on Titan Saison 2 05 Vostfr - UNE EQUIPE.mp4"), ['SNK', 2, 5, true])
  assert.deepEqual(v('one punch man\\One punch man 2 Spécials\\One Punch Man 2 Specials - One Punch Man 2 Specials - SP04 VOSTFR - SP04 - UnSite.ts'), ['one punch man', 0, 4, true])
  assert.deepEqual(v('fire force\\1\\Fire_Force_S1_10_VOSTFR.mp4'), ['fire force', 1, 10, true])
  assert.deepEqual(v('Vinland saga  ✅\\SAISON 1\\VS20.mp4'), ['Vinland saga', 1, 20, true])
  assert.deepEqual(v('hunter x hunter ✅\\[Team] Hunter x Hunter (2011) - 26 VF VOSTFR [720p].mkv'), ['hunter x hunter', 1, 26, false])
  assert.deepEqual(v('86\\86- Eighty Six - 86 Eighty Six - 12 VOSTFR - 12 - UnSite.ts'), ['86', 1, 12, false])
})

test('fichiers en vrac et films', () => {
  const v = (n: string) => { const l = lireNom('C:\\V\\' + n, 'C:\\V'); return [l.type, l.titre, l.saison, l.numero] }
  assert.deepEqual(v('Série Wakfu saison 1 épisode 10 VOSTFR - VF.mp4'), ['serie', 'Wakfu', 1, 10])
  assert.deepEqual(v('Black Clover 2 - Black Clover 2 - 09 VOSTFR - 09 - UnSite.ts'), ['serie', 'Black Clover', 2, 9])
  assert.deepEqual(v('Kimi no Na wa. - (FILM VOSTFR) Kimi no Na wa.ts'), ['film', 'Kimi no Na wa', 1, 1])
  assert.deepEqual(v('Film HAIKYÛ !! La Guerre des Poubelles (2024) en streaming complet_2.mp4'), ['film', 'HAIKYÛ !! La Guerre des Poubelles', 1, 1])
  assert.equal(lireNom('D:\\A\\FILM ANIME\\Encanto (2021) @UNE_EQUIPE.mp4', 'D:\\A').titre, 'Encanto')
  assert.deepEqual(v('- [@UneEquipe]Jujutsu Kaisen 0 [Film] VOSTFR.mp4'), ['film', 'Jujutsu Kaisen 0', 1, 1])
})

test('saisons découpées autrement sur les sites', () => {
  const refs = [26, 7, 11, 11].flatMap((n, s) => Array.from({ length: n }, (_, i) => ({ saison: s + 1, numero: i + 1 })))
  const p = (saison: number, episode: number, connue = true) => ({ id: saison * 100 + episode, saison, episode, connue })
  const r = relier([p(1, 26), p(2, 1), p(2, 8), p(2, 18), p(3, 1), p(3, 11)], refs).liens
  assert.deepEqual(r.get(208), { saison: 3, numero: 1 }); assert.deepEqual(r.get(301), { saison: 4, numero: 1 })
  const b = relier([p(1, 30, false), p(1, 55, false)], refs)
  assert.equal(b.suivreSite, true); assert.deepEqual(b.liens.get(130), { saison: 2, numero: 4 })
  assert.deepEqual(relier([p(1, 3, false)], [{ saison: 2002, numero: 3 }, { saison: 2002, numero: 1 }, { saison: 2002, numero: 2 }]).liens.get(103), { saison: 2002, numero: 3 })
  assert.equal(relier([p(1, 3), p(1, 40)], refs).liens.get(140), undefined)
})

test('Wikipédia : épisodes d’anime en modèles', () => {
  const m = (n: string, t: string) => `{{Épisode anime\n| NumeroEpisode   = ${n}\n| TitreFrançais   = ${t}\n| DateSortie = {{date|6|avril|2019}}\n| CourtResume     = Tanjiro {{nobr|vend}} du [[charbon de bois|charbon]] au village.\n}}\n`
  const eps = [1, 2].flatMap(s => [1, 2, 3].map(numero => ({ saison: s, numero })))
  const page = (titre: string, texte: string) => ({ titre, texte, intro: '' })
  const r = episodesModeles([page('Saison 1 de X', m('01', 'Cruauté') + m('02', 'B') + m('03', 'C')), page('Saison 2 de X', m('01 (04)', 'Suite'))], eps)
  assert.equal(r.get('1x1')!.titre, 'Cruauté'); assert.match(r.get('1x1')!.resume, /du charbon au village\.$/)
  assert.equal(r.get('2x1')!.titre, 'Suite')
  // Nombre d'épisodes différent et aucun numéro global : on ne devine pas.
  assert.equal(episodesModeles([page('Saison 2 de X', m('01', 'A') + m('02', 'B'))], eps).size, 0)
  assert.equal(episodesModeles([page('Liste des épisodes de X', [1, 2, 3, 4, 5].map(n => m(String(n), 'E' + n)).join(''))], eps).get('2x2')!.titre, 'E5')
  const p = (titre: string, intro = '') => ({ titre, intro, texte: '' })
  assert.deepEqual(pagesUtiles([p('Naruto'), p('Liste des épisodes de Naruto'), p('Liste des épisodes de Naruto: Shippuden')], ['Naruto']).map(x => x.titre), ['Naruto', 'Liste des épisodes de Naruto'])
  assert.equal(pagesUtiles([p("L'Attaque des Titans", 'L’Attaque des Titans (Shingeki no Kyojin) est un manga'), p("Saison 1 de L'Attaque des Titans")], ['Attack on Titan', 'Shingeki no Kyojin']).length, 2)
  assert.match(histoire({ intro: 'X est un manga.', texte: 'a\n== Synopsis ==\n[[Tokyo]] est envahie par des créatures étranges venues d’un autre monde, la nuit.\n== Suite ==' }), /^Tokyo est envahie/)
})

test('Wikipédia : texte propre', () => {
  assert.equal(nettoyerWiki("En {{date-|décembre 2016}}, à la fin du {{s-|XX}}, {{nobr|[[Yuta]] a}} {{unité|17|ans}}{{refnec}}."), 'En décembre 2016, à la fin du XXe siècle, Yuta a 17 ans.')
  assert.equal(nettoyerWiki('{{Japonais|[[Personnages|Chihiro Ogino]]|荻野 千尋|Ogino Chihiro}}, dix ans, boude'), 'Chihiro Ogino, dix ans, boude')
  assert.equal(nettoyerWiki("[[Fichier:a.jpg|vignette|Le modèle est une [[C62]] à vapeur.]]Le train part."), 'Le train part.')
})
