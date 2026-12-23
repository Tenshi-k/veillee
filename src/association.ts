// Décide quel fichier est quel épisode, en croisant numéros et durées.
export type Fichier = { id: number; numero: number | null; explicite: boolean; duree: number; mtime: number }
export type Episode = { numero: number; duree: number | null }
export type Resultat = { episode: number; sur: boolean }

const POIDS_RANG = 0.35 // une minute d'écart pèse environ trois places d'écart

export function associer(fichiers: Fichier[], episodes: Episode[]): Map<number, Resultat> {
  const res = new Map<number, Resultat>()
  if (!fichiers.length) return res
  const tries = [...fichiers].sort((a, b) => (a.numero ?? 1) - (b.numero ?? 1) || a.mtime - b.mtime || a.id - b.id)
  const numeros = tries.map(f => f.numero ?? 1)
  const uniques = new Set(numeros).size === numeros.length
  const suite = uniques && numeros.every((n, i) => n === i + 1)

  if (uniques && tries.every(f => f.explicite)) {
    for (const f of tries) res.set(f.id, { episode: f.numero!, sur: true })
    return res
  }
  if (episodes.length < fichiers.length) {
    tries.forEach((f, i) => res.set(f.id, { episode: uniques ? numeros[i] : i + 1, sur: suite }))
    return res
  }
  const eps = [...episodes].sort((a, b) => a.numero - b.numero)
  const complet = eps.length === tries.length
  const attendu = tries.map((_, i) => (complet || !uniques ? i + 1 : numeros[i]))

  // Écart constant (générique coupé, par exemple) : on le retire avant de comparer.
  const ecarts = complet
    ? tries.map((f, i) => (eps[i].duree ? f.duree - eps[i].duree! : null)).filter(x => x !== null).sort((a, b) => a - b)
    : []
  const decalage = ecarts.length ? ecarts[ecarts.length >> 1] : 0
  const cout = tries.map((f, i) => eps.map((e, j) => {
    const d = e.duree && f.duree ? Math.min(Math.abs(f.duree - decalage - e.duree), 10) : 0
    return d + POIDS_RANG * Math.abs(attendu[i] - (j + 1))
  }))
  const choix = hongrois(cout)
  tries.forEach((f, i) => {
    const j = choix[i]
    const ambigu = choix.some((k, m) => m !== i && cout[i][k] + cout[m][j] - cout[i][j] - cout[m][k] < 0.8)
    res.set(f.id, { episode: eps[j].numero, sur: complet && (suite || !ambigu) })
  })
  return res
}

/** Affectation de coût minimal (méthode hongroise). Lignes <= colonnes. */
export function hongrois(a: number[][]): number[] {
  const n = a.length, m = a[0].length
  const u = Array(n + 1).fill(0), v = Array(m + 1).fill(0), p = Array(m + 1).fill(0), voie = Array(m + 1).fill(0)
  for (let i = 1; i <= n; i++) {
    p[0] = i
    let j0 = 0
    const min = Array(m + 1).fill(Infinity), vu = Array(m + 1).fill(false)
    do {
      vu[j0] = true
      const i0 = p[j0]
      let delta = Infinity, j1 = 0
      for (let j = 1; j <= m; j++) if (!vu[j]) {
        const c = a[i0 - 1][j - 1] - u[i0] - v[j]
        if (c < min[j]) { min[j] = c; voie[j] = j0 }
        if (min[j] < delta) { delta = min[j]; j1 = j }
      }
      for (let j = 0; j <= m; j++) if (vu[j]) { u[p[j]] += delta; v[j] -= delta } else min[j] -= delta
      j0 = j1
    } while (p[j0] !== 0)
    do { const j1 = voie[j0]; p[j0] = p[j1]; j0 = j1 } while (j0)
  }
  const r = Array(n).fill(0)
  for (let j = 1; j <= m; j++) if (p[j]) r[p[j] - 1] = j - 1
  return r
}
