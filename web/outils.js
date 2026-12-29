// Petits outils partagés par la page et le lecteur.
// Tout texte passe par des nœuds texte : un nom de fichier piégé ne peut rien exécuter.
export function h(nom, props = {}, ...enfants) {
  const [balise, ...classes] = nom.split('.')
  const el = document.createElement(balise || 'div')
  if (classes.length) el.className = classes.join(' ')
  for (const [k, v] of Object.entries(props)) {
    if (v === null || v === undefined || v === false) continue
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v)
    else if (k === 'style') for (const [p, x] of Object.entries(v)) el.style.setProperty(p, x)
    else if (k === 'value') el.value = v
    else el.setAttribute(k, v === true ? '' : v)
  }
  el.append(...enfants.flat().filter(x => x !== null && x !== undefined && x !== false))
  return el
}
export function svg(d) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS('http://www.w3.org/2000/svg', 'path')
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); p.setAttribute('d', d); s.append(p); return s
}

const annonce = document.getElementById('annonce')
let minuterie
export function dire(m) { annonce.textContent = m; annonce.hidden = false; clearTimeout(minuterie); minuterie = setTimeout(() => { annonce.hidden = true }, 6000) }
export async function api(chemin, corps) {
  const r = await fetch('/api/' + chemin, corps ? { method: 'POST', body: JSON.stringify(corps) } : undefined)
  const j = await r.json()
  if (!r.ok) throw new Error(j.erreur || 'Ça n’a pas marché. Réessaie.')
  return j
}
export const heure = s => { s = Math.floor(s); const m = Math.floor(s / 60) % 60, x = String(s % 60).padStart(2, '0'); return s >= 3600 ? `${Math.floor(s / 3600)}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}` }
