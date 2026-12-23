// Relie les épisodes tels que tu les as rangés à ceux des sites, dont les saisons sont parfois découpées autrement.
export type Place = { id: number; saison: number; episode: number; connue: boolean }
export type Ref = { saison: number; numero: number }

export function relier(places: Place[], refs: Ref[]): { liens: Map<number, Ref>; suivreSite: boolean } {
  const liens = new Map<number, Ref>()
  const ordre = refs.filter(r => r.saison > 0).sort((a, b) => a.saison - b.saison || a.numero - b.numero)
  const compte = (s: number) => ordre.filter(r => r.saison === s).length
  const maxi = new Map<number, number>()
  for (const p of places) if (p.saison > 0) maxi.set(p.saison, Math.max(maxi.get(p.saison) ?? 0, p.episode))
  const saisons = [...maxi.keys()].sort((a, b) => a - b)
  const sansSaison = places.every(p => !p.connue) && saisons.length === 1
  const absolu = (n: number) => (n >= 1 ? ordre[n - 1] : undefined)

  if (sansSaison && ordre.length && ((maxi.get(1) ?? 0) > compte(ordre[0].saison) || ordre[0].saison !== 1)) {
    for (const p of places) { const r = absolu(p.episode); if (r) liens.set(p.id, r) }
    return { liens, suivreSite: true }
  }
  const deborde = saisons.some(s => maxi.get(s)! > compte(s))
  const suivies = saisons.every((s, i) => s === i + 1)
  const total = saisons.reduce((t, s) => t + maxi.get(s)!, 0)
  const cumul = deborde && suivies && saisons.length > 1 && total <= ordre.length
  let avant = 0
  const base = new Map(saisons.map(s => { const x: [number, number] = [s, avant]; avant += maxi.get(s)!; return x }))
  for (const p of places) {
    const r = cumul && p.saison > 0 ? (p.episode > 0 ? absolu(base.get(p.saison)! + p.episode) : undefined)
      : refs.find(x => x.saison === p.saison && x.numero === p.episode)
    if (r) liens.set(p.id, r)
  }
  return { liens, suivreSite: false }
}
