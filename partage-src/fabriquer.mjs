// npm run paquet : fabrique partage/Veillee.zip, sans aucune donnée personnelle.
// node partage-src/fabriquer.mjs --dossier : s'arrête au dossier partage/Veillee, pour installer ici.
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { userInfo } from 'node:os'
import { join } from 'node:path'
const R = join(import.meta.dirname, '..'), S = join(R, 'partage'), D = join(S, 'Veillee'), A = join(D, 'appli')
rmSync(D, { recursive: true, force: true }); const zip = !process.argv.includes('--dossier'); if (zip) rmSync(join(S, 'Veillee.zip'), { force: true }); mkdirSync(A, { recursive: true })
for (const x of ['src', 'web', 'lecteur', 'resumes-fr', 'package.json']) cpSync(join(R, x), join(A, x), { recursive: true })
cpSync(process.execPath, join(A, 'node.exe'))
mkdirSync(join(A, 'outils', 'mpv'), { recursive: true })
for (const x of ['mpv.exe', 'vulkan-1.dll']) if (existsSync(join(R, 'outils/mpv', x))) cpSync(join(R, 'outils/mpv', x), join(A, 'outils/mpv', x))
const v = readdirSync(join(R, 'outils/ffmpeg'))[0]
for (const x of ['LICENSE', 'bin/ffmpeg.exe', 'bin/ffprobe.exe']) cpSync(join(R, 'outils/ffmpeg', v, x), join(A, 'outils/ffmpeg', v, x))
// BOM + fins de ligne Windows, pour le Bloc-notes et le compilateur
const texte = (de, vers) => writeFileSync(vers, '\ufeff' + readFileSync(join(R, 'partage-src', de), 'utf8').replace(/\r?\n/g, '\r\n'))
texte('LISEZ-MOI.txt', join(D, 'LISEZ-MOI.txt')); texte('LICENCES.txt', join(A, 'LICENCES.txt')); texte('Lanceur.cs', join(S, 'Lanceur.cs'))
const net = join(process.env.SystemRoot, 'Microsoft.NET/Framework64/v4.0.30319')
execFileSync(join(net, 'csc.exe'), ['/nologo', '/optimize', '/target:winexe', '/platform:x64', `/win32icon:${join(R, 'web/icone.ico')}`, '/r:System.Windows.Forms.dll', '/r:Microsoft.CSharp.dll', '/r:System.Core.dll', `/out:${join(D, 'Veillee.exe')}`, join(S, 'Lanceur.cs')], { stdio: 'inherit' })
rmSync(join(S, 'Lanceur.cs'))
// Garde-fou : rien de personnel ne doit partir.
const fuite = readdirSync(D, { recursive: true }).map(String).filter(f => /donnees|\.(db|log|env)|mpv\.log/i.test(f) || (/\.(ts|js|json|lua|vbs|txt|html|css)$/.test(f) && [/C:\\+Users\\+\w/i, new RegExp(RegExp.escape(userInfo().username), 'i')].some(r => r.test(readFileSync(join(D, f), 'utf8')))))
if (fuite.length) throw new Error('Données personnelles dans le paquet : ' + fuite.join(', '))
if (!zip) { console.log('Dossier prêt :', D); process.exit(0) }
execFileSync(join(process.env.SystemRoot, 'System32/tar.exe'), ['-a', '-cf', 'Veillee.zip', 'Veillee'], { cwd: S })
rmSync(D, { recursive: true })
console.log('Paquet prêt :', join(S, 'Veillee.zip'), Math.round(statSync(join(S, 'Veillee.zip')).size / 1e6), 'Mo')
