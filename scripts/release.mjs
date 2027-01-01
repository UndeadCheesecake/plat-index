// Builds the files of one release.
//
//   node scripts/release.mjs
//
// Runs on Linux and makes both the AppImage and the Windows installer, in release/. They are not signed
// here: the private key is only on GitHub, where the "Sign release" workflow
// (.github/workflows/sign.yml) signs them and writes latest.json. docs/releasing.md has the whole routine.

import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { RELEASES } from '../src/whatsNew.ts'

const root = join(import.meta.dirname, '..')
const out = join(root, 'release')
const read = (p) => readFileSync(join(root, p), 'utf8')
const fail = (message) => {
  console.error(`release: ${message}`)
  process.exit(1)
}

const conf = JSON.parse(read('src-tauri/tauri.conf.json'))
const { version } = conf
const updater = conf.plugins.updater

// ---- Refuse a release that installed copies couldn't use.
const others = {
  'package.json': JSON.parse(read('package.json')).version,
  'src-tauri/Cargo.toml': read('src-tauri/Cargo.toml').match(/^version = "(.+)"$/m)?.[1],
}
for (const [file, v] of Object.entries(others)) {
  if (v !== version) fail(`${file} says ${v}, tauri.conf.json says ${version}`)
}
if (!updater.pubkey) fail('plugins.updater.pubkey in tauri.conf.json is empty')
if (!/^https:\/\/github\.com\/[^/]+\/[^/]+\/releases\/latest\/download\/latest\.json$/.test(updater.endpoints[0] ?? '')) fail('plugins.updater.endpoints in tauri.conf.json must be https://github.com/<owner>/<repository>/releases/latest/download/latest.json')
const notes = RELEASES.find((r) => r.version === version)
if (!notes) fail(`src/whatsNew.ts has no notes for ${version}`)

// ---- Build.
const run = (cmd, args, opts) => execFileSync(cmd, args, { cwd: root, stdio: 'inherit', ...opts })
run('pnpm', ['tauri', 'build', '--bundles', 'appimage'])

// tauri.windows.conf.json bundles WebView2Loader.dll from the target folder, which has to hold it before
// the first build.
const windows = 'x86_64-pc-windows-gnu'
const metadata = JSON.parse(
  execFileSync('cargo', ['metadata', '--format-version', '1', '--locked', '--filter-platform', windows], { cwd: join(root, 'src-tauri'), maxBuffer: 1 << 28 }),
)
const webview2 = metadata.packages.find((p) => p.name === 'webview2-com-sys') ?? fail('webview2-com-sys is not in Cargo.lock')
const windowsOut = join(root, 'src-tauri/target', windows, 'release')
mkdirSync(windowsOut, { recursive: true })
copyFileSync(join(dirname(webview2.manifest_path), 'x64/WebView2Loader.dll'), join(windowsOut, 'WebView2Loader.dll'))
run('pnpm', ['tauri', 'build', '--target', windows, '--bundles', 'nsis'])

rmSync(out, { recursive: true, force: true })
mkdirSync(out)
const target = join(root, 'src-tauri/target')
const files = {
  linux: {
    from: join(target, 'release/bundle/appimage', `${conf.productName}_${version}_amd64.AppImage`),
    name: `PlatIndex_${version}_amd64.AppImage`,
  },
  windows: {
    from: join(target, windows, 'release/bundle/nsis', `${conf.productName}_${version}_x64-setup.exe`),
    name: `PlatIndex_${version}_x64-setup.exe`,
  },
}
for (const { from, name } of Object.values(files)) copyFileSync(from, join(out, name))
// For sending to someone by hand: a chat or mail often refuses a bare .exe.
run('zip', ['-j', '-q', join(out, `PlatIndex_${version}_windows_x64.zip`), join(out, files.windows.name)])

// The release notes. The signing workflow puts them in latest.json too, for the app's Update dialog.
writeFileSync(join(out, 'notes.md'), `${notes.items.map((i) => `- ${i.text}`).join('\n')}\n`)
console.log(`release: ${version} is in release/`)
