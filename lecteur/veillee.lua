-- Habillage du lecteur Veillée : barre cousue, reprise, épisode suivant.
local mp, utils = require 'mp', require 'mp.utils'
local options = { fiche = '' }
require('mp.options').read_options(options, 'veillee')

local fiche = {}
do
  local f = io.open(options.fiche, 'rb')
  if f then fiche = utils.parse_json(f:read('*a')) or {}; f:close() end
end

-- Couleurs au format ASS (bleu, vert, rouge)
local COTON, SAFRAN, INDIGO, FIL = 'D6EAF2', '33B4F4', '482618', '8A6B55'
local H = 720
local W, sx = 1280, 1
local calque = mp.create_osd_overlay('ass-events')
local visible, zones, glisse, souris = false, {}, false, { x = 0, y = 0 }
local cache_suite, cachette, derniere = false, nil, {}
local epingle, etait_plein, saut = false, true, nil -- mini-fenêtre au-dessus des autres ; dernier saut affiché
local dessiner

local function temps(s)
  s = math.max(0, math.floor(s or 0))
  if s >= 3600 then return string.format('%d:%02d:%02d', s / 3600, s / 60 % 60, s % 60) end
  return string.format('%d:%02d', s / 60, s % 60)
end
local function propre(s) return tostring(s or ''):gsub('\\', '/'):gsub('[{}]', ''):gsub('\n', ' ') end
local function texte(x, y, taille, s, couleur, ancre, gras)
  return string.format('{\\an%d\\pos(%.1f,%.1f)\\fnBahnschrift\\fs%d\\b%d\\bord0\\shad0\\1c&H%s&}%s',
    ancre or 7, x, y, taille, gras and 1 or 0, couleur or COTON, propre(s))
end
local function forme(x, y, couleur, alpha, chemin)
  return string.format('{\\an7\\pos(%.1f,%.1f)\\bord0\\shad0\\1c&H%s&\\1a&H%s&\\p1}%s', x, y, couleur, alpha or '00', chemin)
end
local function rect(x, y, l, h, couleur, alpha)
  return forme(x, y, couleur, alpha, string.format('m 0 0 l %.1f 0 %.1f %.1f 0 %.1f', l, l, h, h))
end

local ICONES = {
  lire = 'm 4 0 l 28 16 4 32', pause = 'm 4 0 l 12 0 12 32 4 32 m 20 0 l 28 0 28 32 20 32',
  avant = 'm 2 4 l 20 16 2 28 m 23 4 l 29 4 29 28 23 28', arriere = 'm 30 4 l 12 16 30 28 m 3 4 l 9 4 9 28 3 28',
  fermer = 'm 5 1 l 16 12 27 1 31 5 20 16 31 27 27 31 16 20 5 31 1 27 12 16 1 5',
  epingle = 'm 9 1 l 23 1 23 4 21 6 21 13 26 18 26 21 18 21 18 30 16 32 14 30 14 21 6 21 6 18 11 13 11 6 9 4',
  plein = 'm 1 1 l 12 1 12 5 5 5 5 12 1 12 m 20 1 l 31 1 31 12 27 12 27 5 20 5 m 1 20 l 5 20 5 27 12 27 12 31 1 31 m 27 20 l 31 20 31 31 20 31 20 27 27 27',
}

local function pos() return (mp.get_property_number('playlist-pos') or 0) + 1 end
local function actuel() return fiche[pos()] end
local function suivant() return fiche[pos() + 1] end
local function dans(z) return souris.x >= z.x and souris.x <= z.x + z.l and souris.y >= z.y and souris.y <= z.y + z.h end

local function pistes(genre)
  local n, choix = 0, nil
  for _, t in ipairs(mp.get_property_native('track-list') or {}) do
    if t.type == genre then n = n + 1; if t.selected then choix = t end end
  end
  return n, choix
end

-- Saut exact, avec le total affiché quand on appuie plusieurs fois de suite.
local function sauter(s)
  local t, d = mp.get_property_number('time-pos'), mp.get_property_number('duration')
  if not t or not d then return end
  if s > 0 and t + s > d - 1 then s = math.max(0, d - 1 - t) end
  mp.commandv('seek', tostring(s), 'relative+exact')
  if saut and (saut.total > 0) == (s > 0) then saut.total = saut.total + s; saut.fin:kill() else
    if saut then saut.fin:kill() end
    saut = { total = s }
  end
  saut.fin = mp.add_timeout(0.9, function() saut = nil; dessiner() end)
end

-- Épingler : petite fenêtre en bas à droite, toujours visible pendant que tu fais autre chose.
local function epingler()
  epingle = not epingle
  if epingle then
    etait_plein = mp.get_property_bool('fullscreen')
    mp.set_property_bool('fullscreen', false); mp.set_property_bool('window-maximized', false)
    mp.set_property('geometry', '30%-24-64')
    mp.set_property_bool('ontop', true)
  else
    mp.set_property_bool('ontop', false); mp.set_property_bool('fullscreen', etait_plein)
  end
end
local function basculer_plein()
  if epingle then epingler() else mp.command('cycle fullscreen') end
end

local function noter(fin)
  local d = derniere
  if d.chemin and d.t and d.duree then
    mp.commandv('script-message', 'veillee-position', d.chemin, tostring(d.t), tostring(d.duree), fin and 'fin' or '')
  end
end

local function suite_proche()
  local r = mp.get_property_number('time-remaining')
  return suivant() and not cache_suite and r and r < 30 and (mp.get_property_number('duration') or 0) > 120, r
end

dessiner = function()
  local ow, oh = mp.get_osd_size()
  if not ow or oh == 0 then return end
  H = epingle and 330 or 720 -- commandes plus grosses dans la petite fenêtre
  W, sx = H * ow / oh, H / oh
  local l, e = {}, actuel()
  zones = {}
  local function bouton(x, y, icone, action, taille)
    local z = { x = x - 10, y = y - 10, l = 52, h = 52, action = action }
    zones[#zones + 1] = z
    l[#l + 1] = forme(x, y, dans(z) and SAFRAN or COTON, '00', ICONES[icone])
  end
  local function lien(x, y, s, largeur, action)
    local z = { x = x - largeur - 8, y = y - 8, l = largeur + 16, h = 40, action = action }
    zones[#zones + 1] = z
    l[#l + 1] = texte(x, y, 22, s, dans(z) and SAFRAN or COTON, 9)
  end

  if visible then
    local t, d = mp.get_property_number('time-pos') or 0, mp.get_property_number('duration') or 0
    for i = 0, 7 do -- voile du bas, en marches douces
      l[#l + 1] = rect(0, H - 190 + i * 24, W, H, INDIGO, 'D8')
    end
    l[#l + 1] = rect(0, 0, W, 90, INDIGO, '70')
    bouton(40, 28, 'fermer', function() mp.command('quit') end)
    bouton(W - 74, 28, 'epingle', epingler)
    if epingle then l[#l + 1] = rect(W - 74, 66, 32, 4, SAFRAN) end
    if e and not epingle then
      l[#l + 1] = texte(100, 20, 30, e.titre, COTON, 7, true)
      l[#l + 1] = texte(100, 54, 20, e.detail, COTON)
    end
    -- Le fil : une rangée de points de couture, colorés jusqu'à la position.
    local bx, bl, by = 40, W - 80, H - 112
    local n = math.floor(bl / 22)
    local pas = bl / n
    local survol = souris.y > by - 22 and souris.y < by + 26 or glisse
    local ep = survol and 8 or 5
    local fait, reste = {}, {}
    local part = d > 0 and t / d or 0
    for i = 0, n - 1 do
      local a, b = i * pas, i * pas + pas - 5
      local c = math.max(a, math.min(b, part * bl))
      if c > a then fait[#fait + 1] = string.format('m %.1f 0 l %.1f 0 %.1f %d %.1f %d', a, c, c, ep, a, ep) end
      if c < b then reste[#reste + 1] = string.format('m %.1f 0 l %.1f 0 %.1f %d %.1f %d', c, b, b, ep, c, ep) end
    end
    l[#l + 1] = forme(bx, by, FIL, '00', table.concat(reste, ' '))
    if #fait > 0 then l[#l + 1] = forme(bx, by, SAFRAN, '00', table.concat(fait, ' ')) end
    zones[#zones + 1] = { x = bx, y = by - 18, l = bl, h = 40, barre = true }
    if survol and d > 0 then
      local x = math.max(bx, math.min(bx + bl, souris.x))
      l[#l + 1] = rect(x - 1.5, by - 6, 3, ep + 12, COTON)
      l[#l + 1] = texte(math.max(bx + 30, math.min(bx + bl - 30, x)), by - 12, 22, temps((x - bx) / bl * d), COTON, 2, true)
    end
    local y = H - 76
    bouton(44, y, mp.get_property_bool('pause') and 'lire' or 'pause', function() mp.command('cycle pause') end)
    local x = 104
    for _, n in ipairs({ -10, 10 }) do
      local z = { x = x - 10, y = y - 10, l = 68, h = 52, action = function() sauter(n) end }
      zones[#zones + 1] = z
      l[#l + 1] = texte(x + 24, y + 2, 28, n < 0 and '−10' or '+10', dans(z) and SAFRAN or COTON, 8, true)
      x = x + 68
    end
    if fiche[pos() - 1] then bouton(x, y, 'arriere', function() mp.command('playlist-prev') end); x = x + 60 end
    if suivant() then bouton(x, y, 'avant', function() mp.command('playlist-next') end); x = x + 60 end
    l[#l + 1] = texte(x + 4, y + 5, 22, temps(t) .. ' sur ' .. temps(d), COTON)
    local d2 = W - 84
    bouton(d2, y, 'plein', basculer_plein)
    if not epingle then
    d2 = d2 - 30
    lien(d2, y + 5, string.format('Volume %d', mp.get_property_number('volume') or 100), 110, function() mp.command('cycle mute') end)
    d2 = d2 - 146
    local v = mp.get_property_number('speed') or 1
    lien(d2, y + 5, 'Vitesse ' .. string.format('%.2f', v):gsub('%.?0+$', ''), 110, function() mp.command('cycle-values speed 1 1.25 1.5 2 0.75') end)
    d2 = d2 - 146
    local na = pistes('audio')
    if na > 1 then lien(d2, y + 5, 'Langue', 70, function() mp.command('cycle audio') end); d2 = d2 - 106 end
    local ns = pistes('sub')
    if ns > 0 then lien(d2, y + 5, 'Sous-titres', 105, function() mp.command('cycle sub') end) end
    end
  end

  if saut then
    local x = saut.total > 0 and W * 0.8 or W * 0.2
    l[#l + 1] = rect(x - 80, H / 2 - 38, 160, 76, INDIGO, '40')
    l[#l + 1] = texte(x, H / 2, 40, string.format('%s%d s', saut.total > 0 and '+' or '−', math.floor(math.abs(saut.total) + 0.5)), SAFRAN, 5, true)
  end

  local proche, r = suite_proche()
  if proche and not epingle then
    local s = suivant()
    local cl, ch = 400, 112
    local cx, cy = W - cl - 40, H - (visible and 260 or 160)
    local z = { x = cx, y = cy, l = cl, h = ch, action = function() mp.command('playlist-next') end }
    zones[#zones + 1] = z
    l[#l + 1] = rect(cx, cy, cl, ch, dans(z) and COTON or SAFRAN)
    l[#l + 1] = texte(cx + 22, cy + 16, 20, string.format('Épisode suivant dans %d s', math.ceil(r)), INDIGO)
    local titre = s.titre
    if #titre > 34 then titre = titre:sub(1, 32):gsub('[\192-\255][\128-\191]*$', '') .. '…' end
    l[#l + 1] = texte(cx + 22, cy + 42, 28, titre, INDIGO, 7, true)
    l[#l + 1] = texte(cx + 22, cy + 80, 18, 'Entrée pour y aller, Retour arrière pour rester', INDIGO)
  end
  calque.res_x, calque.res_y = W, H
  calque.data = table.concat(l, '\n')
  calque:update()
end

local function montrer()
  if not visible then visible = true end
  if cachette then cachette:kill() end
  cachette = mp.add_timeout(2.6, function()
    if glisse or mp.get_property_bool('pause') then montrer() return end
    visible = false; dessiner()
  end)
  dessiner()
end

local function aller(x)
  local d = mp.get_property_number('duration')
  if d then mp.commandv('seek', math.max(0, math.min(1, (x - 40) / (W - 80))) * d, 'absolute+keyframes') end
end

mp.observe_property('mouse-pos', 'native', function(_, m)
  if not m or not m.hover then return end
  local x, y = m.x * sx, m.y * sx
  if math.abs(x - souris.x) + math.abs(y - souris.y) < 2 then return end
  souris = { x = x, y = y }
  if glisse then aller(x) end
  montrer()
end)

mp.add_forced_key_binding('MBTN_LEFT', 'clic', function(ev)
  if ev.event == 'down' or ev.event == 'press' then
    for i = #zones, 1, -1 do
      local z = zones[i]
      if dans(z) then
        if z.barre then glisse = ev.event == 'down'; aller(souris.x) else z.action() end
        montrer(); return
      end
    end
    mp.command('cycle pause'); montrer()
  elseif ev.event == 'up' then glisse = false end
end, { complex = true })
mp.add_forced_key_binding('MBTN_LEFT_DBL', 'double', basculer_plein)

local function touche(k, nom, f, rep) mp.add_forced_key_binding(k, nom, function() f(); montrer() end, { repeatable = rep }) end
touche('SPACE', 'pause', function() mp.command('cycle pause') end)
touche('LEFT', 'recule', function() sauter(-10) end, true)
touche('RIGHT', 'avance', function() sauter(10) end, true)
touche('Shift+LEFT', 'recule20', function() sauter(-20) end, true)
touche('Shift+RIGHT', 'avance20', function() sauter(20) end, true)
touche('t', 'epingle', epingler)
touche('UP', 'plusfort', function() mp.command('no-osd add volume 5') end, true)
touche('DOWN', 'moinsfort', function() mp.command('no-osd add volume -5') end, true)
touche('WHEEL_UP', 'molette+', function() mp.command('no-osd add volume 5') end, true)
touche('WHEEL_DOWN', 'molette-', function() mp.command('no-osd add volume -5') end, true)
touche('n', 'suivant', function() if suivant() then mp.command('playlist-next') end end)
touche('p', 'precedent', function() mp.command('playlist-prev') end)
touche('a', 'langue', function() mp.command('cycle audio') end)
touche('s', 'soustitres', function() mp.command('cycle sub') end)
touche('f', 'plein', basculer_plein)
touche('m', 'muet', function() mp.command('cycle mute') end)
touche('ENTER', 'entree', function() if suite_proche() then mp.command('playlist-next') else mp.command('cycle pause') end end)
touche('BS', 'rester', function() if suite_proche() then cache_suite = true; mp.set_property('keep-open', 'always') end end)
mp.add_forced_key_binding('ESC', 'quitter', function() mp.command('quit') end)

mp.add_hook('on_load', 50, function()
  local e = actuel()
  cache_suite = false
  mp.set_property('keep-open', 'no')
  mp.set_property_bool('pause', false)
  mp.set_property('file-local-options/start', e and e.reprise > 15 and tostring(e.reprise - 3) or 'none')
end)
mp.register_event('file-loaded', function()
  derniere = { chemin = mp.get_property('path'), n = pos() }
  montrer()
end)
mp.observe_property('time-pos', 'number', function(_, t)
  if t and derniere.chemin == mp.get_property('path') then derniere.t, derniere.duree = t, mp.get_property_number('duration') end
end)
mp.add_hook('on_unload', 50, function()
  noter(true)
  local e = fiche[derniere.n or 0]
  if e and derniere.t and derniere.duree then e.reprise = derniere.t / derniere.duree >= 0.93 and 0 or derniere.t end
  derniere = {}
end)
mp.add_periodic_timer(5, function() if not mp.get_property_bool('pause') then noter(false) end end)
mp.add_periodic_timer(0.5, function() if visible or suite_proche() or #calque.data > 0 then dessiner() end end)
mp.observe_property('pause', 'bool', function() montrer() end)
-- Au-dessus de tout au lancement, puis fenêtre normale dès que le lecteur a la main (Alt+Tab marche).
mp.observe_property('focused', 'bool', function(_, f) if f and not epingle then mp.set_property_bool('ontop', false) end end)
