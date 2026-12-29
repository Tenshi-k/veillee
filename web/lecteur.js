// Le lecteur, dans la même fenêtre que le reste. Les MP4 passent tels quels, les autres arrivent réemballés par le serveur.
import { api, dire, h, heure, svg } from './outils.js'

const DECALAGE = 1 // même valeur que dans src/flux.ts
const AVANCE = 45, GARDE = 60 // secondes gardées en mémoire devant et derrière : le PC a peu de RAM
const IC = {
  retour: 'M20 11H7.800l5.6-5.600L12 4l-8 8 8 8 1.4-1.400L7.8 13H20z', lire: 'M6 3l15 9-15 9z', pause: 'M5 3h5v18H5zM14 3h5v18h-5z',
  avant: 'M4 4l11 8-11 8zM17 4h3v16h-3z', arriere: 'M20 4L9 12l11 8zM4 4h3v16H4z',
  son: 'M3 9v6h4l6 5V4L7 9zM16 8a5 5 0 010 8zM16 4a9 9 0 010 16v-2.500a6.5 6.5 0 000-11z', muet: 'M3 9v6h4l6 5V4L7 9zM16 9.400L17.4 8 19.5 10.1 21.6 8 23 9.4 20.9 11.5 23 13.6 21.6 15 19.5 12.9 17.4 15 16 13.6 18.1 11.500z',
  epingle: 'M7 2h10v2l-1.5 1.5v5L19 14v2h-6v6l-1 1-1-1v-6H5v-2l3.5-3.500v-5L7 4z', plein: 'M3 3h7v2.500H5.500V10H3zM14 3h7v7h-2.500V5.500H14zM3 14h2.500v4.500H10V21H3zM18.5 14H21v7h-7v-2.500h4.500z',
}
class Panne extends Error {} // message fait pour être lu ; les autres erreurs vont dans la console
const attendre = ms => new Promise(ok => setTimeout(ok, ms))
const memoire = (cle, v) => { try { if (v === undefined) return localStorage.getItem(cle); localStorage.setItem(cle, v) } catch { return null } }
const LANGUES = { fr: 'Français', fra: 'Français', fre: 'Français', ja: 'Japonais', jpn: 'Japonais', en: 'Anglais', eng: 'Anglais' }
const nomPiste = (p, i) => LANGUES[p.langue] ?? (p.titre || p.langue || `Piste ${i + 1}`)

/** Remplit la vidéo au fur et à mesure, et repart du bon endroit à chaque saut. */
function brancherFlux(video, adresse, mime, duree, debut, echec) {
  const ms = new MediaSource(), url = URL.createObjectURL(ms)
  let sb, courant = null, detruit = false, minuterie
  const libre = () => sb.updating ? new Promise(ok => sb.addEventListener('updateend', ok, { once: true })) : Promise.resolve()
  const contient = t => { for (let i = 0; i < sb.buffered.length; i++) if (t >= sb.buffered.start(i) - .1 && t < sb.buffered.end(i)) return true; return false }
  const vise = () => video.readyState ? video.currentTime : debut

  async function charger(t) {
    courant?.abort()
    const c = courant = new AbortController(), vivant = () => courant === c && !detruit
    try {
      await libre(); if (!vivant()) return
      if (ms.readyState === 'open') sb.abort() // un morceau peut être à moitié reçu
      sb.timestampOffset = -DECALAGE // rouvre aussi le flux s'il était terminé
      if (sb.buffered.length) { sb.remove(0, Infinity); await libre(); if (!vivant()) return }
      const r = await fetch(adresse(t), { signal: c.signal })
      if (!r.ok) throw new Panne((await r.json().catch(() => ({}))).erreur || 'La vidéo ne répond plus.')
      const source = r.body.getReader()
      for (;;) {
        const { done, value } = await source.read()
        if (!vivant()) return
        if (done) break
        for (;;) {
          await libre(); if (!vivant()) return
          try { sb.appendBuffer(value); break } catch (e) {
            if (e.name !== 'QuotaExceededError') throw e
            await attendre(400); await libre(); if (!vivant()) return
            if (video.currentTime > 12) { sb.remove(0, video.currentTime - 10); await libre() }
          }
        }
        await libre(); if (!vivant()) return
        const b = sb.buffered
        if (b.length && b.start(0) < video.currentTime - GARDE * 1.5) { sb.remove(0, video.currentTime - GARDE); await libre() }
        while (vivant() && sb.buffered.length && sb.buffered.end(sb.buffered.length - 1) - vise() > AVANCE) await attendre(300)
        if (!vivant()) return
      }
      await libre(); if (!vivant()) return
      if (!sb.buffered.length) throw new Panne('Rien à lire à cet endroit de la vidéo.')
      if (ms.readyState === 'open') ms.endOfStream()
    } catch (e) { if (vivant() && e.name !== 'AbortError') echec(e) }
  }
  const saut = () => { if (sb && !contient(video.currentTime)) { clearTimeout(minuterie); minuterie = setTimeout(() => { if (!contient(video.currentTime)) charger(video.currentTime) }, 150) } }
  // Petit trou dans le fichier, ou image clé un peu plus loin que prévu : on passe par-dessus au lieu de rester bloqué.
  const garde = setInterval(() => {
    if (!sb || !video.readyState || detruit || contient(video.currentTime + .3)) return
    for (let i = 0; i < sb.buffered.length; i++) { const d = sb.buffered.start(i); if (d > video.currentTime && d - video.currentTime < 15) { video.currentTime = d + .05; return } }
  }, 700)
  ms.addEventListener('sourceopen', () => {
    if (sb || detruit) return
    URL.revokeObjectURL(url)
    try { sb = ms.addSourceBuffer(mime); ms.duration = duree } catch (e) { return echec(e) }
    video.addEventListener('seeking', saut); charger(debut)
  })
  video.src = url
  return { recharger: () => charger(video.currentTime), arreter() { detruit = true; courant?.abort(); clearTimeout(minuterie); clearInterval(garde); video.removeEventListener('seeking', saut) } }
}

let ouvert = null
export const lecteurOuvert = () => !!ouvert
/** Ferme si une vidéo privée est à l'écran : l'espace vient de se verrouiller. */
export const fermerPrive = () => { if (ouvert?.prive) ouvert.quitter() }

/**
 * liste : [{ id, titre, detail, reprise }], prive : vidéos de l'espace privé.
 * aLaFin : appelé une fois le lecteur fermé et la position enregistrée.
 */
export function regarder(liste, index, { prive = false, aLaFin = () => {} } = {}) {
  if (ouvert) return
  const avantFocus = document.activeElement?.dataset?.cle, titrePage = document.title
  let i = index, f = null, flux = null, audio = 0, sous = -1, tour = 0, classiqueEssaye = false
  let rester = false, saut = null, cachette, dernierEnvoi = 0, ferme = false, reculTouche = 0
  const item = () => liste[i], suivant = () => liste[i + 1]
  const base = () => `/video/${prive ? 'prive/' : ''}${item().id}/`

  const video = h('video', { playsinline: true, preload: 'auto' })
  const bouton = (ic, nom, f) => h('button.bl', { 'aria-label': nom, title: nom, onclick: f }, svg(IC[ic]))
  const changer = (b, ic, nom) => { if (b.dataset.ic === ic) return; b.dataset.ic = ic; b.replaceChildren(svg(IC[ic])); b.title = nom; b.setAttribute('aria-label', nom) }
  const titre = h('h2'), detail = h('p'), temps = h('span.temps'), bulle = h('div.bulle', { hidden: true }), info = h('p.attente', { role: 'status', hidden: true })
  const barre = h('input', { type: 'range', min: '0', max: '1000', step: 'any', value: '0', 'aria-label': 'Position dans la vidéo' }), trait = h('span.trait'), survol = h('span.survol', { hidden: true })
  const son = h('input.volume', { type: 'range', min: '0', max: '1', step: '0.05', 'aria-label': 'Volume' })
  const bPause = bouton('pause', 'Pause', () => basculer()), bMuet = bouton('son', 'Couper le son', () => { video.muted = !video.muted })
  const bAvant = bouton('avant', 'Épisode suivant (N)', () => aller(i + 1)), bArriere = bouton('arriere', 'Épisode précédent (P)', () => aller(i - 1))
  const bEpingle = bouton('epingle', 'Mini-fenêtre toujours visible (T)', () => epingler()), bPlein = bouton('plein', 'Plein écran (F)', () => plein())
  const choixDe = nom => h('select', { 'aria-label': nom, title: nom })
  const sLangue = choixDe('Langue'), sSous = choixDe('Sous-titres'), sVitesse = choixDe('Vitesse')
  sVitesse.append(...[.75, 1, 1.25, 1.5, 2].map(v => h('option', { value: v, selected: v === 1 }, `× ${String(v).replace('.', ',')}`)))
  const suite = h('button.suite', { hidden: true, onclick: () => aller(i + 1) }), panne = h('div.panne', { role: 'alert', hidden: true })
  const boite = h('div.lecteur', { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Lecteur', tabindex: '-1' }, video, info, bulle,
    h('div.haut', {}, bouton('retour', 'Revenir à Veillée (Échap)', () => quitter()), h('div', {}, titre, detail)),
    h('div.bas', {}, h('div.ligne-temps', {}, trait, barre, survol),
      h('div.commandes', {}, bPause, h('button.bl.saut', { 'aria-label': 'Reculer de 10 secondes', onclick: () => sauter(-10) }, '−10'), h('button.bl.saut', { 'aria-label': 'Avancer de 10 secondes', onclick: () => sauter(10) }, '+10'),
        bArriere, bAvant, temps, h('span.pousse'), sSous, sLangue, sVitesse, bMuet, son, bEpingle, bPlein)), suite, panne)

  const duree = () => f?.duree || (Number.isFinite(video.duration) ? video.duration : 0)
  const dit = m => { info.textContent = m; info.hidden = !m }
  const basculer = () => { video.paused ? video.play().catch(() => {}) : video.pause() }
  function montrer() {
    boite.classList.add('actif'); clearTimeout(cachette)
    cachette = setTimeout(() => { if (!video.paused && !boite.querySelector('select:focus')) boite.classList.remove('actif') }, 2600)
  }
  function sauter(s) {
    const d = duree(); if (!d) return
    const t = Math.max(0, Math.min(d - 1, video.currentTime + s)); if (s > 0 && t < video.currentTime) return
    video.currentTime = t
    saut = { total: saut && saut.total > 0 === s > 0 ? saut.total + s : s, fin: (clearTimeout(saut?.fin), setTimeout(() => { saut = null; bulle.hidden = true }, 900)) }
    bulle.textContent = `${saut.total > 0 ? '+' : '−'}${Math.abs(saut.total)} s`; bulle.classList.toggle('gauche', saut.total < 0); bulle.hidden = false
  }
  function noter(partir = false) {
    const x = item(), p = video.currentTime, d = duree()
    if (!d || !video.readyState || !(p > 0)) return Promise.resolve()
    dernierEnvoi = Date.now(); x.reprise = p / d >= .93 ? 0 : p
    const corps = { id: x.id, position: p, duree: d }, chemin = prive ? 'prive/position' : 'position'
    if (partir) { navigator.sendBeacon('/api/' + chemin, JSON.stringify(corps)); return Promise.resolve() }
    return api(chemin, corps).catch(e => { if (prive && !ferme) { dire(e.message); quitter() } })
  }
  const plein = () => { const p = document.fullscreenElement ? document.exitFullscreen() : boite.requestFullscreen(); p.then(() => memoire('plein', document.fullscreenElement ? '1' : '')).catch(() => {}) }
  const epingler = async () => { try { document.pictureInPictureElement ? await document.exitPictureInPicture() : await video.requestPictureInPicture() } catch { dire('La mini-fenêtre n’est pas prête. Réessaie dans une seconde.') } }

  async function classique(raison) {
    const x = item(); await noter(); if (raison) dire(raison)
    try { await api(prive ? 'prive/lire' : 'lire', prive ? { video: x.id } : { fichier: x.id }); quitter() } catch (e) { enPanne(e.message, false) }
  }
  function enPanne(m, secours = true) {
    dit(''); video.pause()
    panne.replaceChildren(h('p', {}, m), h('div.gestes', {}, secours ? h('button.bouton.fort', { onclick: () => classique() }, 'Ouvrir dans le lecteur classique') : null, h('button.bouton', { onclick: () => quitter() }, 'Revenir à Veillée')))
    panne.hidden = false; panne.querySelector('button').focus()
  }

  function mettreSousTitres(n) {
    sous = n; sSous.value = String(n)
    for (const t of video.querySelectorAll('track')) t.remove()
    for (const t of video.textTracks) t.mode = 'disabled'
    const p = f.sous[n]; if (!p) return
    const t = h('track', { kind: 'subtitles', label: nomPiste(p, n), src: `${base()}sous?piste=${p.index}`, default: true })
    video.append(t); t.track.mode = 'showing'
  }
  function brancher(debut, parFlux) {
    flux?.arreter(); flux = null
    const moi = tour, url = base()
    if (!parFlux) { video.src = url + 'fichier'; if (debut) video.addEventListener('loadedmetadata', () => { if (moi === tour) video.currentTime = debut }, { once: true }) }
    else {
      flux = brancherFlux(video, t => `${url}flux?debut=${t.toFixed(2)}&audio=${audio}`, f.mime, f.duree, debut, e => { if (moi === tour) { if (!(e instanceof Panne)) console.error(e); enPanne(e instanceof Panne ? e.message : 'La lecture s’est arrêtée.') } })
      if (debut) video.addEventListener('loadedmetadata', () => { if (moi === tour) video.currentTime = debut }, { once: true })
    }
    video.playbackRate = Number(sVitesse.value)
    video.play().catch(e => { if (e.name === 'NotAllowedError' && moi === tour) montrer() })
  }
  async function ouvrir() {
    const moi = ++tour, x = item()
    f = null; rester = false; suite.hidden = panne.hidden = true; dit('Chargement')
    flux?.arreter(); flux = null; video.removeAttribute('src'); video.load()
    titre.textContent = x.titre; detail.textContent = x.detail; bArriere.hidden = !liste[i - 1]; bAvant.hidden = !suivant()
    document.title = prive ? 'Veillée' : `${x.titre} | Veillée`
    // Windows affiche ce titre dans ses commandes multimédia : rien de privé ne doit y passer.
    if ('mediaSession' in navigator) navigator.mediaSession.metadata = new MediaMetadata({ title: prive ? 'Veillée' : x.titre, artist: prive ? '' : x.detail })
    montrer()
    try {
      const fiche = await api(`..${base()}fiche`)
      if (moi !== tour || ferme) return
      f = fiche; audio = f.audio
      const parFlux = !f.direct
      if (parFlux && !(f.mime && f.duree && MediaSource.isTypeSupported(f.mime))) return classique('Ce format ne passe pas dans la page. Je l’ouvre dans le lecteur classique.')
      sLangue.replaceChildren(...f.audios.map((a, n) => h('option', { value: n, selected: n === audio }, nomPiste(a, n)))); sLangue.hidden = f.audios.length < 2
      sSous.replaceChildren(h('option', { value: -1 }, 'Sans sous-titres'), ...f.sous.map((s, n) => h('option', { value: n }, `Sous-titres ${nomPiste(s, n).toLowerCase()}${s.force ? ' (panneaux)' : ''}`))); sSous.hidden = !f.sous.length
      brancher(x.reprise > 15 && x.reprise < f.duree - 5 ? x.reprise - 3 : 0, parFlux); mettreSousTitres(f.sousTitre)
    } catch (e) { if (moi === tour && !ferme) enPanne(e.message, false) }
  }
  async function aller(n) { if (!liste[n]) return; const envoi = noter(); i = n; await envoi; if (!ferme) ouvrir() }

  // Quitter passe par l'historique : le bouton Retour du navigateur ou de la souris marche aussi.
  function quitter() { if (!ferme) history.back() }
  async function fermer() {
    if (ferme) return
    ferme = true; tour++; clearInterval(horloge); clearTimeout(cachette)
    if (document.pictureInPictureElement) document.exitPictureInPicture().catch(() => {})
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
    const envoi = noter(); video.pause(); flux?.arreter(); video.removeAttribute('src'); video.load()
    removeEventListener('popstate', fermer); removeEventListener('keydown', touches, true); removeEventListener('pagehide', partir)
    if ('mediaSession' in navigator) { navigator.mediaSession.metadata = null; for (const a of Object.keys(media)) navigator.mediaSession.setActionHandler(a, null) }
    boite.remove(); ouvert = null; document.title = titrePage; document.documentElement.classList.remove('regarde')
    for (const x of document.querySelectorAll('body > header, body > main')) x.inert = false
    await envoi; await aLaFin(); if (avantFocus) document.querySelector(`[data-cle="${avantFocus}"]`)?.focus({ preventScroll: true })
  }
  const partir = () => { noter(true) }

  const bougerVolume = d => { video.muted = false; video.volume = Math.max(0, Math.min(1, Math.round((video.volume + d) * 20) / 20)) }
  const proche = () => suivant() && !rester && duree() > 120 && duree() - video.currentTime < 30
  function touches(e) {
    if (e.ctrlKey || e.altKey || e.metaKey) return
    const cible = e.target, surBouton = cible.tagName === 'BUTTON' || cible.tagName === 'SELECT'
    if (surBouton && (e.key === ' ' || e.key === 'Enter' || (cible.tagName === 'SELECT' && /^Arrow/.test(e.key)))) { e.stopPropagation(); return }
    const pas = e.shiftKey ? 20 : 10
    const action = { ' ': basculer, k: basculer, ArrowLeft: () => sauter(-pas), ArrowRight: () => sauter(pas), ArrowUp: () => bougerVolume(.05), ArrowDown: () => bougerVolume(-.05),
      n: () => aller(i + 1), p: () => aller(i - 1), f: plein, t: epingler, m: () => { video.muted = !video.muted }, Escape: quitter,
      a: () => { if (f?.audios.length > 1) choisirLangue((audio + 1) % f.audios.length) }, s: () => { if (f?.sous.length) mettreSousTitres(sous + 1 < f.sous.length ? sous + 1 : -1) },
      Enter: () => proche() ? aller(i + 1) : basculer(), Backspace: () => { if (proche()) { rester = true; suite.hidden = true } } }[e.key.length === 1 ? e.key.toLowerCase() : e.key]
    if (e.key === 'Tab') { montrer(); return }
    if (!action) return
    e.preventDefault(); e.stopPropagation()
    if (e.repeat && !/^Arrow/.test(e.key)) return
    if (e.repeat && Date.now() - reculTouche < 110) return
    reculTouche = Date.now(); action(); montrer()
  }
  function choisirLangue(n) { audio = n; sLangue.value = String(n); flux ? flux.recharger() : brancher(video.currentTime, true) }

  sLangue.addEventListener('change', () => { choisirLangue(Number(sLangue.value)); boite.focus() })
  sSous.addEventListener('change', () => { mettreSousTitres(Number(sSous.value)); boite.focus() })
  sVitesse.addEventListener('change', () => { video.playbackRate = Number(sVitesse.value); boite.focus() })
  son.addEventListener('input', () => { video.muted = false; video.volume = Number(son.value) })
  barre.addEventListener('input', () => { if (duree()) video.currentTime = Number(barre.value) / 1000 * duree() })
  barre.addEventListener('pointermove', e => { const r = barre.getBoundingClientRect(), p = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); survol.textContent = heure(p * duree()); survol.style.left = `${p * 100}%`; survol.hidden = !duree() })
  barre.addEventListener('pointerleave', () => { survol.hidden = true })
  // Après un clic à la souris, les touches reviennent au lecteur (Espace = pause, pas « re-cliquer »).
  boite.addEventListener('click', e => { if (e.detail && !e.target.closest('select')) boite.focus({ preventScroll: true }) })
  boite.addEventListener('pointermove', montrer)
  boite.addEventListener('wheel', e => { bougerVolume(e.deltaY < 0 ? .05 : -.05); montrer() }, { passive: true })
  video.addEventListener('click', () => { basculer(); montrer() }); video.addEventListener('dblclick', plein)
  video.addEventListener('volumechange', () => { son.value = String(video.muted ? 0 : video.volume); changer(bMuet, video.muted || !video.volume ? 'muet' : 'son', video.muted ? 'Remettre le son (M)' : 'Couper le son (M)'); memoire('volume', String(video.volume)) })
  const etatLecture = () => { changer(bPause, video.paused ? 'lire' : 'pause', video.paused ? 'Lire (Espace)' : 'Pause (Espace)'); montrer() }
  video.addEventListener('play', etatLecture); video.addEventListener('pause', () => { etatLecture(); if (!ferme && f) noter() })
  video.addEventListener('waiting', () => dit('Chargement')); for (const e of ['playing', 'canplay']) video.addEventListener(e, () => dit(''))
  for (const [e, v] of [['enterpictureinpicture', true], ['leavepictureinpicture', false]]) video.addEventListener(e, () => { bEpingle.classList.toggle('mis', v); boite.classList.toggle('ailleurs', v) })
  video.addEventListener('error', () => {
    if (ferme || !f || !video.getAttribute('src')) return
    if (!flux && f.mime && f.duree && !classiqueEssaye) { classiqueEssaye = true; return brancher(video.currentTime || 0, true) } // MP4 mal rangé : on tente réemballé
    enPanne('Cette vidéo ne passe pas dans la page.')
  })
  video.addEventListener('ended', () => {
    if (duree() && video.currentTime < duree() * .9) return enPanne('La vidéo s’est arrêtée avant la fin. Le disque est peut-être débranché, ou le fichier incomplet.')
    if (suivant() && !rester) aller(i + 1); else if (!rester) quitter()
  })
  const media = { play: basculer, pause: basculer, seekbackward: () => sauter(-10), seekforward: () => sauter(10), previoustrack: () => aller(i - 1), nexttrack: () => aller(i + 1) }
  if ('mediaSession' in navigator) for (const [a, x] of Object.entries(media)) navigator.mediaSession.setActionHandler(a, x)

  const horloge = setInterval(() => {
    if (!f) return
    const d = duree(), t = video.currentTime, part = d ? t / d * 100 : 0
    let pret = part; for (let k = 0; k < video.buffered.length; k++) if (t >= video.buffered.start(k) - .5 && t <= video.buffered.end(k)) pret = video.buffered.end(k) / d * 100
    if (boite.classList.contains('actif')) {
      trait.style.setProperty('--fait', `${part}%`); trait.style.setProperty('--pret', `${pret}%`)
      if (!barre.matches(':active')) barre.value = String(part * 10)
      barre.setAttribute('aria-valuetext', `${heure(t)} sur ${heure(d)}`); temps.textContent = `${heure(t)} sur ${heure(d)}`
    }
    const p = proche() && video.readyState > 0
    if (p) suite.replaceChildren(h('span', {}, `Épisode suivant dans ${Math.max(0, Math.ceil((d - t) / video.playbackRate))} s`), h('strong', {}, suivant().titre), h('span', {}, 'Entrée pour y aller, Retour arrière pour rester'))
    suite.hidden = !p
    if (!video.paused && Date.now() - dernierEnvoi > 5000) noter()
  }, 250)

  ouvert = { prive, quitter }
  document.body.append(boite); document.documentElement.classList.add('regarde')
  for (const x of document.querySelectorAll('body > header, body > main')) x.inert = true
  history.pushState({ lecteur: true }, '')
  addEventListener('popstate', fermer); addEventListener('keydown', touches, true); addEventListener('pagehide', partir)
  video.volume = Math.max(0, Math.min(1, Number(memoire('volume') ?? 1))); son.value = String(video.volume)
  if (memoire('plein')) boite.requestFullscreen().catch(() => {})
  boite.focus(); ouvrir()
}
