// Chaque fichier de tests a sa propre base temporaire : les tests ne touchent jamais à une vraie bibliothèque.
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

process.env.VEILLEE_DONNEES = mkdtempSync(join(tmpdir(), 'veillee-tests-'))
