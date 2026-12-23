import test from 'node:test'
import assert from 'node:assert/strict'
import { faire } from '../src/base.ts'
import { ajouter, choisirCode, codeChoisi, entrer, fermer, liste, noterPrive, ouvert } from '../src/prive.ts'

test('espace privé : code, essais limités, reprise', () => {
  faire('DELETE FROM reglages'); faire('DELETE FROM prives')
  assert.equal(codeChoisi(), false)
  assert.throws(() => choisirCode('12a4'), /4 chiffres/)
  const j = choisirCode('4821')
  assert.ok(ouvert(j)); assert.equal(ouvert('autre'), false); assert.equal(ouvert(undefined), false)
  fermer(); assert.equal(ouvert(j), false); assert.equal(ouvert(''), false)
  assert.throws(() => choisirCode('1111'), /bon code/) // changer exige l'ancien
  const k = choisirCode('9035', '4821'); assert.ok(ouvert(k))
  assert.throws(() => entrer('4821'), /bon code/); assert.ok(ouvert(entrer('9035')))
  ajouter([{ chemin: 'C:\\x\\Vacances test.mp4', rayon: 'x', taille: 9, mtime: 1 }])
  noterPrive('C:\\x\\Vacances test.mp4', 40, 100); assert.equal(liste()[0].position, 40); assert.equal(liste()[0].chemin, undefined)
  noterPrive('C:\\x\\Vacances test.mp4', 95, 100); assert.deepEqual([liste()[0].vu, liste()[0].position], [1, 0])
  for (let i = 0; i < 5; i++) assert.throws(() => entrer('0000'), /bon code/)
  assert.throws(() => entrer('9035'), /Trop d’essais/)
})
