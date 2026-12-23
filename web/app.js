const page = document.getElementById('page'), champ = document.getElementById('recherche')
const zoneEtat = document.getElementById('etat'), annonce = document.getElementById('annonce')
let biblio = { series: [], dossiers: [], etat: {} }
const saisonOuverte = {}, deplies = new Set()
let version = 0, choix = null, brouillon = null, exploration = null, propositions = null
let coffre = null, saisie = null // espace privé : ce que le serveur en dit, et le code en cours de frappe

// Tout texte passe par des nœuds texte : un nom de fichier piégé ne peut rien exécuter.
function h(nom, props = {}, ...enfants) {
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
function svg(d) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS('http://www.w3.org/2000/svg', 'path')
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); p.setAttribute('d', d); s.append(p); return s
}
const LIRE = 'M6 3l15 9-15 9z', ETOILE = 'M12 3l2.7 5.8 6.3.8-4.6 4.3 1.2 6.2L12 17l-5.6 3.1 1.2-6.2L3 9.6l6.3-.8z'

let minuterie
function dire(m) { annonce.textContent = m; annonce.hidden = false; clearTimeout(minuterie); minuterie = setTimeout(() => { annonce.hidden = true }, 6000) }
async function api(chemin, corps) {
  const r = await fetch('/api/' + chemin, corps ? { method: 'POST', body: JSON.stringify(corps) } : undefined)
  const j = await r.json()
  if (!r.ok) throw new Error(j.erreur || 'Ça n’a pas marché. Réessaie.')
  return j
}
const agir = f => async () => { try { await f() } catch (e) { if (biblio) direEtat(biblio.etat); dire(e.message) } }
const faire = (nom, corps) => agir(() => api(nom, corps))

const minutes = s => `${Math.max(1, Math.round(s / 60))} min`
const heure = s => { s = Math.floor(s); const m = Math.floor(s / 60) % 60, x = String(s % 60).padStart(2, '0'); return s >= 3600 ? `${Math.floor(s / 3600)}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}` }
const virgule = n => String(n).replace('.', ',')
const infos = (s, f) => (s.index ??= new Map(s.episodes.map(e => [`${e.saison}x${e.numero}`, e]))).get(`${f.info_saison}x${f.info_numero}`) ?? {}
const film = s => s.type === 'film'
const nomSaison = n => (n === 0 ? 'Spéciaux' : n > 1900 ? `Année ${n}` : `Saison ${n}`)
const lieu = (s, f) => (film(s) ? 'Film' : `${nomSaison(f.saison)}, épisode ${f.episode}`)
const duree = (s, f) => f.duree || (infos(s, f).duree || 0) * 60
const titre = (s, f) => film(s) ? s.titre : infos(s, f).titre || `Épisode ${f.episode}`
const fait = f => f.vu && !f.position ? 100 : f.duree ? Math.round(f.position / f.duree * 100) : 0
const image = (f, t = 'petit') => `/image/episode/${f.id}/${t}`
const presents = s => s.libres ??= s.fichiers.filter(f => f.present && !f.doublon)

function prochain(s) {
  const l = presents(s)
  const i = l.reduce((m, f, k) => (f.regarde_le && (m < 0 || f.regarde_le > l[m].regarde_le) ? k : m), -1)
  if (i >= 0) { if (l[i].position) return l[i]; const n = l.slice(i + 1).find(f => !f.vu); if (n) return n }
  return l.find(f => !f.vu) ?? l[0]
}
const verbe = f => f.position ? `Reprendre à ${heure(f.position)}` : f.vu ? 'Revoir' : 'Regarder'
const EPINGLE = 'M7 2h10v2l-1.5 1.5v5L19 14v2h-6v6l-1 1-1-1v-6H5v-2l3.500-3.500v-5L7 4z'
const boutonEpingle = s => h('button.bouton' + (s.epingle ? '.epingle' : ''), { 'data-cle': `e${s.id}`, 'aria-pressed': String(!!s.epingle), onclick: agir(async () => { const avant = s.epingle; s.epingle = avant ? null : Date.now(); rendre(); try { await api('epingler', { serie: s.id, epingle: !avant }) } catch (e) { s.epingle = avant; rendre(); throw e } }) }, svg(EPINGLE), s.epingle ? 'Épinglé' : 'Épingler')
const boutonLire = f => h('button.bouton.fort', { onclick: faire('lire', { fichier: f.id }) }, svg(LIRE), verbe(f))
const point = f => h('span.point', { style: { '--fait': fait(f) + '%', flex: `${f.duree || 1} 1 0` } })

function fil(s) {
  const l = presents(s), saisons = [...new Set(l.map(f => f.saison))]
  if (l.length > 1) l.forEach(f => { f.long = duree(s, f) })
  const vus = l.filter(f => f.vu).length
  const reste = l.reduce((t, f) => t + (f.vu ? 0 : Math.max(0, duree(s, f) - f.position)), 0)
  return h('div', {},
    h('div.fil' + (l.length > 90 ? '.dense' : ''), { 'aria-hidden': 'true' }, saisons.map(n => {
      const eps = l.filter(f => f.saison === n)
      return h('div.couture', { style: { flex: `${eps.reduce((t, f) => t + (f.duree || 1), 0)} 1 0` } }, eps.map(f => { const p = point(f); p.title = lieu(s, f); return p }))
    })),
    h('p.sous-fil', {}, vus === l.length ? 'Tu as tout vu.' : `${vus ? `${vus} épisode${vus > 1 ? 's' : ''} vu${vus > 1 ? 's' : ''} sur ${l.length}` : `${l.length} épisode${l.length > 1 ? 's' : ''} à découvrir`}, encore ${Math.floor(reste / 3600)} h ${String(Math.floor(reste / 60) % 60).padStart(2, '0')} de visionnage.`))
}

function carteEpisode(s, f) {
  return h('button.carte', { onclick: faire('lire', { fichier: f.id }) },
    h('span.vue', {}, h('img', { src: image(f), alt: '', loading: 'lazy' }), f.position ? point(f) : null),
    h('h3', {}, titre(s, f)), h('span.petit', {}, [film(s) ? s.titre : `${s.titre}, ${lieu(s, f).toLowerCase()}`, duree(s, f) ? minutes(duree(s, f)) : ''].filter(Boolean).join(', ')))
}
function carteSerie(s) {
  const l = presents(s)
  return h('a.carte', { href: `#/serie/${s.id}` },
    h('span.vue', {}, s.affiche ? h('img', { src: `/image/affiche/${s.id}/petit`, alt: '', loading: 'lazy' }) : h('span.sans-image', {}, s.titre)),
    h('h3', {}, s.titre), h('span.petit', {}, !l.length ? 'Disque débranché' : film(s) ? [s.annee, l[0].vu ? 'vu' : l[0].position ? 'en cours' : ''].filter(Boolean).join(', ') : l.length ? `${l.filter(f => f.vu).length} sur ${l.length} vus` : 'Disque débranché'))
}

function accueil() {
  if (!biblio.series.length) {
    return h('section.vide', {}, h('h1', {}, 'Où sont tes vidéos ?'),
      h('p', {}, 'Choisis le dossier où tu ranges tes séries et tes films. Veillée les classe, puis cherche les affiches et les résumés. Tes fichiers ne sont ni déplacés, ni renommés.'),
      biblio.dossiers.length ? h('p', {}, biblio.etat.enCours ? 'Je parcours ton dossier. Tes séries vont apparaître ici.' : 'Je n’ai trouvé aucune vidéo dans les dossiers choisis.') : null,
      h('button.bouton.fort', { onclick: agir(async () => { exploration = await api('explorer?chemin='); location.hash = '#/dossiers' }) }, 'Choisir un dossier'))
  }
  const dispo = biblio.series.filter(s => presents(s).length)
  const recent = s => Math.max(0, ...s.fichiers.map(f => f.regarde_le || 0))
  const s = [...dispo].filter(x => presents(x).some(f => !f.vu)).sort((a, b) => recent(b) - recent(a))[0] ?? dispo[0]
  const blocs = []
  if (s) {
    const f = prochain(s), l = presents(s), suite = l.slice(l.indexOf(f) + 1, l.indexOf(f) + 7)
    blocs.push(h('section.scene', {}, h('img', { src: film(s) && s.fond ? `/image/fond/${s.id}/grand` : image(f, 'grand'), alt: '' }),
      h('div.mots', {}, h('h1' + (s.titre.length > 22 ? '.long' : ''), {}, s.titre), film(s) ? null : h('p.ou', {}, `${lieu(s, f)} : ${titre(s, f)}`), h('p.court', {}, (film(s) ? s.resume : infos(s, f).accroche) || ''),
        h('div.gestes', {}, boutonLire(f), h('a.bouton', { href: `#/serie/${s.id}` }, film(s) ? 'Voir la fiche' : 'Tous les épisodes')))))
    if (suite.length) blocs.push(h('section.pan', {}, h('h2', {}, 'Juste après'), h('div.rangee', {}, suite.map(x => carteEpisode(s, x)))))
  }
  const autres = dispo.filter(x => x !== s && recent(x) && presents(x).some(f => !f.vu)).sort((a, b) => recent(b) - recent(a))
  if (autres.length) blocs.push(h('section.pan', {}, h('h2', {}, 'Aussi en cours'), h('div.rangee', {}, autres.map(x => carteEpisode(x, prochain(x))))))
  const epingles = biblio.series.filter(x => x.epingle).sort((a, b) => b.epingle - a.epingle)
  if (epingles.length) blocs.splice(1, 0, h('section.pan', {}, h('h2', {}, 'Épinglés'), h('div.etagere', {}, epingles.map(carteSerie))))
  const rayon = (nom, l) => l.length ? blocs.push(h('section.pan', {}, h('h2', {}, `${nom}, ${l.length}`), h('div.etagere', {}, l.map(carteSerie)))) : 0
  rayon('Mes séries', biblio.series.filter(x => !film(x))); rayon('Mes films', biblio.series.filter(film))
  return blocs
}

function etoiles(f) {
  return h('span.etoiles', { role: 'group', 'aria-label': 'Ma note' }, [1, 2, 3, 4, 5].map(n =>
    h('button' + (f.ma_note >= n ? '.pleine' : ''), { 'aria-label': `${n} sur 5`, 'aria-pressed': String(f.ma_note === n), 'data-cle': `n${f.id}-${n}`, onclick: faire('note', { fichier: f.id, note: f.ma_note === n ? 0 : n }) }, svg(ETOILE))))
}
function ligneEpisode(s, f) {
  const e = infos(s, f), ouvert = deplies.has(f.id)
  return h('article.ep' + (f.vu ? '.vu' : ''), {},
    h('span.num', {}, String(f.episode)),
    h('button.vue', { 'aria-label': `${verbe(f)}, ${titre(s, f)}`, onclick: faire('lire', { fichier: f.id }) }, h('img', { src: image(f), alt: '', loading: 'lazy' }), fait(f) ? point(f) : null),
    h('div.corps', {}, h('h3', {}, titre(s, f)),
      h('p.petit', {}, [duree(s, f) ? minutes(duree(s, f)) : '', e.note ? `noté ${virgule(e.note)} sur 10` : '', f.position ? `arrêté à ${heure(f.position)}` : f.vu ? 'vu' : ''].filter(Boolean).join(', ')),
      f.duree && e.duree && f.duree < e.duree * 60 * 0.55 ? h('p.alerte', {}, `Ce fichier ne dure que ${minutes(f.duree)} : le téléchargement est sûrement incomplet.`) : null,
      e.accroche ? h('p', { lang: e.langue }, e.accroche) : null,
      ouvert ? h('p', {}, e.resume) : null,
      h('div.ligne', {}, etoiles(f),
        h('button.discret', { 'data-cle': `v${f.id}`, onclick: faire('vu', { fichier: f.id, vu: !f.vu }) }, f.vu ? 'Marquer non vu' : 'Marquer vu'),
        e.resume ? h('button.discret', { 'data-cle': `r${f.id}`, 'aria-expanded': String(ouvert), onclick: () => { ouvert ? deplies.delete(f.id) : deplies.add(f.id); rendre() } }, ouvert ? 'Replier le résumé' : 'Résumé complet, avec spoilers') : null)))
}

function pageSerie(s) {
  const l = presents(s)
  if (!l.length) return h('section.vide', {}, h('h1', {}, s.titre), h('p', {}, 'Le disque de cette série est débranché. Rebranche-le, puis relance l’analyse. Ta progression est gardée.'), h('button.bouton.fort', { onclick: faire('analyser', {}) }, 'Relancer l’analyse'))
  const f = prochain(s), saisons = [...new Set(l.map(x => x.saison))]
  if (film(s)) {
    return h('section.scene.film', {}, s.fond ? h('img', { src: `/image/fond/${s.id}/grand`, alt: '' }) : h('img', { src: image(f, 'grand'), alt: '' }),
      s.affiche ? h('img.affiche', { src: `/image/affiche/${s.id}/grand`, alt: '' }) : null,
      h('div.mots', {}, h('h1' + (s.titre.length > 22 ? '.long' : ''), {}, s.titre), h('p.ou', {}, [s.annee, f.duree ? minutes(f.duree) : '', s.note ? `noté ${virgule(s.note)} sur 10` : ''].filter(Boolean).join(', ')),
        h('p', {}, s.resume || 'Pas de résumé trouvé pour ce film.'), h('div.gestes', {}, boutonLire(f), boutonEpingle(s)),
        h('div.ligne', {}, etoiles(f), h('button.discret', { 'data-cle': `v${f.id}`, onclick: faire('vu', { fichier: f.id, vu: !f.vu }) }, f.vu ? 'Marquer non vu' : 'Marquer vu'))))
  }
  const n = saisons.includes(saisonOuverte[s.id]) ? saisonOuverte[s.id] : f.saison
  const liste = l.filter(x => x.saison === n), doute = liste.filter(x => !x.sur).length
  return [
    h('section.scene.basse', {}, h('img', { src: s.fond ? `/image/fond/${s.id}/grand` : image(l[0], 'grand'), alt: '' }),
      h('div.mots', {}, h('h1' + (s.titre.length > 22 ? '.long' : ''), {}, s.titre), h('p.ou', {}, [s.annee, s.note ? `notée ${virgule(s.note)} sur 10` : ''].filter(Boolean).join(', ')), h('p.court', {}, s.resume || ''),
        h('div.gestes', {}, boutonLire(f), boutonEpingle(s)), h('p', {}, `${lieu(s, f)} : ${titre(s, f)}`))),
    h('section.pan', {}, fil(s)),
    h('section.pan', {},
      h('div.onglets', {}, h('div', { role: 'tablist', 'aria-label': 'Saisons', style: { display: 'flex', gap: '1.6rem', 'flex-wrap': 'wrap' } }, saisons.map(x => h('button.onglet', { role: 'tab', 'data-cle': `s${x}`, 'aria-selected': String(x === n), onclick: () => { saisonOuverte[s.id] = x; rendre() } }, nomSaison(x)))),
        h('a.discret', { href: `#/serie/${s.id}/ranger` }, 'Corriger le classement')),
      doute ? h('p.alerte', {}, `${doute} épisode${doute > 1 ? 's' : ''} de cette saison à vérifier : les noms des fichiers ne suffisent pas. `, h('a', { href: `#/serie/${s.id}/ranger` }, 'Vérifier l’ordre')) : null,
      liste.map(x => ligneEpisode(s, x)))]
}

function pageRanger(s) {
  if (brouillon?.id !== s.id) brouillon = { id: s.id, places: new Map(presents(s).map(f => [f.id, f.info_saison === null ? `${f.saison}x${f.episode}` : `${f.info_saison}x${f.info_numero}`])) }
  if (!presents(s).length) return pageSerie(s)
  const n = saisonOuverte[s.id] ?? prochain(s).saison, saisons = [...new Set(presents(s).map(f => f.saison))]
  const choix = new Map(s.episodes.map(e => [`${e.saison}x${e.numero}`, `S${e.saison} E${e.numero} : ${e.titre}`]))
  for (const v of brouillon.places.values()) if (!choix.has(v)) choix.set(v, v.replace(/(\d+)x(\d+)/, 'S$1 E$2'))
  const changer = (f, v) => {
    // La place est prise ? Les deux fichiers échangent.
    const autre = [...brouillon.places].find(([id, p]) => p === v && id !== f.id)
    brouillon.touche ??= new Set(); brouillon.touche.add(f.id)
    if (autre) { brouillon.touche.add(autre[0]); brouillon.places.set(autre[0], brouillon.places.get(f.id)) }
    brouillon.places.set(f.id, v); rendre()
  }
  const enregistrer = agir(async () => {
    const changements = presents(s).filter(f => f.saison === n || brouillon.touche?.has(f.id))
      .map(f => { const [saison, episode] = brouillon.places.get(f.id).split('x').map(Number); return { fichier: f.id, saison, episode } })
    await api('ordre', { serie: s.id, changements }); brouillon = null; dire('Classement enregistré'); location.hash = `#/serie/${s.id}`
  })
  const lignes = presents(s).filter(f => f.saison === n)
  return h('section.pan', {}, h('h2', {}, `Classement de ${s.titre}`),
    h('p', {}, 'Compare les images avec les titres. Si tu donnes à un fichier la place d’un autre, ils échangent. Rien ne bouge sur ton disque.'),
    h('div.onglets', { style: { 'margin-top': '1rem' } }, saisons.map(x => h('button.onglet', { 'aria-selected': String(x === n), 'data-cle': `s${x}`, onclick: () => { saisonOuverte[s.id] = x; rendre() } }, nomSaison(x)))),
    lignes.map(f => h('div.tri', {},
      h('div', {}, h('p.petit', {}, [f.nom, f.duree ? minutes(f.duree) : ''].filter(Boolean).join(', ')), f.sur ? null : h('p.alerte', {}, 'À vérifier')),
      h('select', { 'aria-label': `Épisode de ${f.nom}`, 'data-cle': `t${f.id}`, onchange: e => changer(f, e.target.value) }, [...choix].map(([v, t]) => h('option', { value: v, selected: brouillon.places.get(f.id) === v }, t))),
      h('div.bandes', {}, [20, 40, 60, 80].map(p => h('img', { src: `/apercu/${f.id}/${p}`, alt: '', loading: 'lazy' }))))),
    h('div.gestes', { style: { 'margin-top': '1rem' } }, h('button.bouton.fort', { onclick: enregistrer }, 'Enregistrer'), h('a.bouton', { href: `#/serie/${s.id}`, onclick: () => { brouillon = null } }, 'Annuler')),
    h('h2', { style: { margin: '3rem 0 1rem' } }, 'Ce n’est pas la bonne série ?'),
    h('form.gestes', { onsubmit: async e => { e.preventDefault(); const q = new FormData(e.target).get('q'); try { propositions = { id: s.id, liste: await api('candidats?q=' + encodeURIComponent(q)) }; rendre() } catch (x) { dire(x.message) } } },
      h('input.champ', { name: 'q', value: s.titre, 'aria-label': 'Nom de la série' }), h('button.bouton', {}, 'Chercher')),
    propositions?.id === s.id ? h('ul.liste', {}, propositions.liste.length ? propositions.liste.map(c => h('li', {}, [c.titre, c.annee, c.pays].filter(Boolean).join(', '), h('button.discret', { onclick: agir(async () => { await api('identifier', { serie: s.id, tvmaze: c.id }); propositions = null; brouillon = null; location.hash = `#/serie/${s.id}` }) }, 'Choisir'))) : h('li', {}, 'Aucune série à ce nom. Essaie le titre original.')) : null)
}

async function chargerPrive() { coffre = await api('prive'); if (coffre.ouvert) saisie = null; if (location.hash === '#/prive') rendre() }
const entrerCode = agir(async () => {
  const s = saisie, code = s.code
  s.code = ''
  try {
    if (s.etape === 'ouvrir') await api('prive/ouvrir', { code })
    else if (s.etape === 'ancien') { await api('prive/ouvrir', { code }); s.ancien = code; s.etape = 'nouveau'; s.erreur = ''; return rendre() }
    else if (s.etape === 'nouveau') { s.premier = code; s.etape = 'confirmer'; s.erreur = ''; return rendre() }
    else if (code !== s.premier) { s.etape = 'nouveau'; s.erreur = 'Les deux codes sont différents. Recommence.'; return rendre() }
    else { await api('prive/code', { code, ancien: s.ancien }); dire('Code enregistré.') }
  } catch (e) { s.erreur = e.message; return rendre() }
  saisie = null; await chargerPrive()
})
function pageCode() {
  saisie ??= { etape: coffre.code ? 'ouvrir' : 'nouveau', code: '', erreur: '' }
  const [titre, aide] = { ouvrir: ['Ton code', 'Les 4 chiffres que tu as choisis.'], ancien: ['Ton code actuel', 'Pour vérifier que c’est bien toi.'],
    nouveau: ['Choisis un code', 'Quatre chiffres. Retiens-le bien : personne ne pourra te le redonner.'], confirmer: ['Encore une fois', 'Retape le même code pour être sûr.'] }[saisie.etape]
  const cases = [0, 1, 2, 3].map(() => h('span')), peindre = v => cases.forEach((c, i) => c.classList.toggle('mis', i < v.length))
  const c = h('input', { id: 'code', type: 'text', inputmode: 'numeric', maxlength: '4', autocomplete: 'off', 'data-cle': 'code', 'aria-label': titre, 'aria-describedby': 'code-aide',
    oninput: e => { saisie.code = e.target.value = e.target.value.replace(/\D/g, ''); peindre(saisie.code); if (saisie.code.length === 4) { e.target.disabled = true; entrerCode() } } })
  c.value = saisie.code; peindre(saisie.code)
  setTimeout(() => { if (c.isConnected) c.focus() })
  return h('section.vide.code', {}, h('h1', {}, titre), h('p', { id: 'code-aide' }, aide), h('div.cases', {}, c, ...cases), h('p.alerte', { role: 'alert' }, saisie.erreur),
    coffre.ouvert ? h('button.discret', { onclick: () => { saisie = null; rendre() } }, 'Annuler') : null)
}
function cartePrivee(v) {
  return h('button.carte', { 'data-cle': `p${v.id}`, onclick: agir(() => api('prive/lire', { video: v.id })) },
    h('span.vue', {}, h('img', { src: `/image/prive/${v.id}`, alt: '', loading: 'lazy', onerror: e => e.target.remove() }), v.position && v.duree ? h('span.point', { style: { '--fait': `${v.position / v.duree * 100}%` } }) : null),
    h('h3.nom', { title: v.nom }, v.nom), h('span.petit', {}, [v.duree ? minutes(v.duree) : '', v.position ? `arrêté à ${heure(v.position)}` : v.vu ? 'vu' : ''].filter(Boolean).join(', ')))
}
function pagePrive(q) {
  if (!coffre) { chargerPrive().catch(e => dire(e.message)); return h('section.vide', {}) }
  if (!coffre.ouvert || saisie) return pageCode()
  const mots = plat(q).split(/\s+/).filter(Boolean), l = coffre.videos.filter(v => mots.every(m => plat(v.nom).includes(m)))
  const rayons = [...new Set(l.map(v => v.rayon))].sort((a, b) => (b === 'Téléchargements') - (a === 'Téléchargements'))
  return [h('section.pan.tete', {}, h('h1', {}, 'Privé'),
    h('div.gestes', {}, h('button.bouton.fort', { onclick: agir(async () => { await api('prive/fermer', {}); coffre = null; location.hash = '#/' }) }, 'Verrouiller'), h('button.discret', { onclick: () => { saisie = { etape: 'ancien', code: '', erreur: '' }; rendre() } }, 'Changer le code'))),
    ...(l.length ? rayons.map(r => { const x = l.filter(v => v.rayon === r); return h('section.pan', {}, h('h2', {}, `${r}, ${x.length}`), h('div.etagere.large', {}, x.map(cartePrivee))) })
      : [h('section.pan', {}, h('p', {}, q ? `Rien pour « ${q} » ici.` : 'Rien ici pour l’instant. Les vidéos que tu ne coches pas en ajoutant un dossier arrivent dans cette page.'))])]
}
// Le serveur referme l'espace après 10 minutes : la page se vide en même temps.
setInterval(async () => { if (coffre?.ouvert && !(await api('prive?etat').catch(() => ({}))).ouvert) { coffre = saisie = null; if (location.hash === '#/prive') rendre() } }, 15_000)

function pageDossiers() {
  const aller = c => agir(async () => { exploration = await api('explorer?chemin=' + encodeURIComponent(c)); rendre() })
  return h('section.pan', {}, h('h2', {}, 'Dossiers'),
    biblio.dossiers.length ? h('ul.liste', {}, biblio.dossiers.map(d => h('li', {}, h('span', {}, d.chemin, d.choisi ? h('span.petit', {}, ', titres choisis') : null, d.present ? '' : h('span.alerte', {}, ' (débranché)')), h('button.discret', { onclick: faire('retirer', { chemin: d.chemin }) }, 'Ne plus surveiller')))) : h('p', {}, 'Aucun dossier pour l’instant.'),
    h('div.gestes', { style: { 'margin-top': '1rem' } }, exploration ? null : h('button.bouton.fort', { onclick: aller('') }, 'Ajouter un dossier'), biblio.dossiers.length ? h('button.bouton', { onclick: faire('analyser', {}) }, 'Relancer l’analyse') : null),
    choix ? h('div.explorer', {}, h('h3', {}, choix.chemin),
      h('p', {}, 'Ce dossier mélange plusieurs choses. Coche ce que tu veux voir dans Veillée. Le reste va dans Privé, derrière ton code, et aucun de ces noms n’est envoyé sur Internet.'),
      h('ul.liste', {}, choix.titres.map(t => { const c = h('input', { type: 'checkbox', onchange: e => { e.target.checked ? choix.pris.add(t.cle) : choix.pris.delete(t.cle) } }); c.checked = choix.pris.has(t.cle); return h('li', {}, h('label', {}, c, ` ${t.titre}`), h('span.petit', {}, String(t.nombre))) })),
      h('div.gestes', {}, h('button.bouton', { onclick: agir(async () => { await api('dossiers', { chemin: choix.chemin, titres: [...choix.pris] }); choix = null; if (!biblio.dossiers.length) location.hash = '#/'; rendre() }) }, 'Valider ce choix'), h('button.discret', { onclick: () => { choix = null; rendre() } }, 'Annuler'))) : null,
    exploration ? h('div.explorer', {}, h('h3', {}, exploration.chemin || 'Où sont tes vidéos ?'),
      h('ul.liste', {}, exploration.parent !== null ? h('li', {}, h('button', { onclick: aller(exploration.parent) }, 'Remonter')) : null, exploration.dossiers.map(d => h('li', {}, h('button', { onclick: aller(d.chemin) }, d.nom)))),
      h('div.gestes', {}, exploration.chemin ? h('button.bouton', { onclick: agir(async () => {
        const c = exploration.chemin
        zoneEtat.textContent = 'Je regarde ce qu’il y a dans ce dossier'; zoneEtat.hidden = false
        const r = await api('contenu?chemin=' + encodeURIComponent(c))
        if (!r.titres.length) throw new Error('Aucune vidéo dans ce dossier.')
        exploration = null
        if (r.vrac) choix = { chemin: c, titres: r.titres, pris: new Set() }
        else { const premier = !biblio.dossiers.length; await api('dossiers', { chemin: c }); if (premier) location.hash = '#/' }
        rendre()
      }) }, 'Ajouter ce dossier') : null, h('button.discret', { onclick: () => { exploration = null; rendre() } }, 'Fermer'))) : null)
}

const plat = s => (s || '').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[’']/g, ' ')
function resultats(q) {
  const mots = plat(q).split(/\s+/).filter(Boolean), ok = t => { t = plat(t); return mots.every(m => t.includes(m)) }
  const series = biblio.series.filter(s => ok(`${s.titre} ${s.alias || ''}`))
  const eps = biblio.series.filter(s => !film(s)).flatMap(s => presents(s).filter(f => { const e = infos(s, f); return e.titre && ok([e.titre, e.titre_vo, e.accroche].join(' ')) }).map(f => [s, f])).slice(0, 60)
  if (!series.length && !eps.length) return h('section.vide', {}, h('h2', {}, `Rien pour « ${q} »`), h('p', {}, 'Essaie un autre mot du titre, ou un personnage.'))
  return [series.length ? h('section.pan', {}, h('h2', {}, 'Titres'), h('div.etagere', {}, series.map(carteSerie))) : null,
    eps.length ? h('section.pan', {}, h('h2', {}, 'Épisodes'), h('div.etagere', { style: { 'grid-template-columns': 'repeat(auto-fill, minmax(15rem, 1fr))' } }, eps.map(([s, f]) => { const c = carteEpisode(s, f); c.querySelector('.vue').style.aspectRatio = '16/9'; return c }))) : null].filter(Boolean)
}

function rendre() {
  const actif = document.activeElement?.dataset?.cle
  const [, zone, id, sous] = location.hash.split('/'), s = biblio.series.find(x => x.id === Number(id))
  const contenu = zone === 'prive' ? pagePrive(champ.value.trim()) : champ.value.trim() ? resultats(champ.value.trim()) : zone === 'dossiers' ? pageDossiers() : zone === 'serie' && s ? (sous === 'ranger' ? pageRanger(s) : pageSerie(s)) : accueil()
  page.replaceChildren(...[contenu].flat(), h('footer.pied', {}, 'Infos et images : TVmaze (CC BY-SA), AniList. Résumés : Wikipédia (CC BY-SA).'))
  if (actif) page.querySelector(`[data-cle="${actif}"]`)?.focus({ preventScroll: true })
  direEtat(biblio.etat)
}
function direEtat(e) { zoneEtat.textContent = e.message || e.erreur; zoneEtat.hidden = !zoneEtat.textContent }
async function charger() { biblio = await api('bibliotheque'); version = biblio.etat.version; if (document.activeElement?.tagName !== 'SELECT' && !choix) { if (location.hash === '#/prive' && coffre?.ouvert && !saisie) await chargerPrive(); else if (location.hash !== '#/prive' || !coffre) rendre() } }

let attente
new EventSource('/api/evenements').onmessage = m => {
  const e = JSON.parse(m.data); biblio.etat = e; direEtat(e)
  if (e.version === version) return
  clearTimeout(attente); attente = setTimeout(() => charger().catch(e => dire(e.message)), 120) }
addEventListener('hashchange', () => { champ.value = ''; saisie = coffre = null; rendre(); scrollTo(0, 0); page.focus({ preventScroll: true }) })
champ.addEventListener('input', rendre)
addEventListener('keydown', e => { if (e.key === '/' && !/INPUT|SELECT/.test(document.activeElement.tagName)) { e.preventDefault(); champ.focus() } else if (e.key === 'Escape' && champ.value) { champ.value = ''; rendre() } })
charger().catch(e => dire(e.message))
