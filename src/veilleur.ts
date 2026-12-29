// Surveille les dossiers choisis : un fichier ajouté, retiré ou renommé relance l'analyse de ce dossier tout seul.
import { existsSync, watch, type FSWatcher } from 'node:fs'
import { extname } from 'node:path'
import { EXTENSIONS } from './noms.ts'

/** Un changement qui peut concerner une vidéo : le fichier lui-même, ou un dossier entier qu'on dépose ou retire. */
export const interesse = (genre: string, nom: string | null) => {
  if (!nom) return true // trop de changements d'un coup : Windows ne donne plus les noms
  const ext = extname(nom).toLowerCase()
  return EXTENSIONS.has(ext) || (genre === 'rename' && !/^\.[a-z0-9]{2,12}$/.test(ext))
}

export function veiller(dossiers: () => string[], changement: (dossier: string) => void, calme = 8_000, tour = 20_000) {
  const yeux = new Map<string, FSWatcher>(), attentes = new Map<string, NodeJS.Timeout>(), absents = new Set<string>()
  const bouge = (d: string) => { clearTimeout(attentes.get(d)); attentes.set(d, setTimeout(() => { attentes.delete(d); changement(d) }, calme)) } // copie en cours : on attend la fin
  const lacher = (d: string) => { yeux.get(d)?.close(); yeux.delete(d); clearTimeout(attentes.get(d)); attentes.delete(d) }
  function verifier() {
    const voulus = new Set(dossiers())
    for (const d of [...yeux.keys()]) if (!voulus.has(d)) lacher(d)
    for (const d of [...absents]) if (!voulus.has(d)) absents.delete(d)
    for (const d of voulus) {
      if (!existsSync(d)) { if (yeux.has(d)) { lacher(d); bouge(d) } absents.add(d); continue }
      if (yeux.has(d)) continue
      try {
        const o = watch(d, { recursive: true }, (genre, nom) => { if (interesse(genre, nom)) bouge(d) })
        o.on('error', () => { if (yeux.get(d) === o) { lacher(d); bouge(d) } })
        yeux.set(d, o)
      } catch (e) { console.error('Surveillance', e); continue }
      if (absents.delete(d)) bouge(d) // disque rebranché
    }
  }
  verifier()
  const minuterie = setInterval(verifier, tour)
  return { verifier, arreter: () => { clearInterval(minuterie); for (const d of [...yeux.keys()]) lacher(d); for (const t of attentes.values()) clearTimeout(t) } }
}
