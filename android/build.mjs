// Makes android/out/ezyeditor.apk from the web files. No Gradle, no libraries.
//   node android/build.mjs [--debug] [--code 2] [--name 1.0.1]
//   node android/build.mjs --make-key      once per owner; see README.md
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

// Raise both for every new version: Android refuses to install an older code over a newer one.
const VERSION_CODE = 1;
const VERSION_NAME = '1.0.0';

const MIN_SDK = 29;                       // Android 10
const TARGET_SDK = 37;                    // Android 17
const PLATFORM = 'android-37.2', BUILD_TOOLS = '37.0.0';
/** Files of the project that the app does not need. Names starting with a dot are left out as well. */
const LEAVE_OUT = new Set(['android', 'docs', 'images', 'node_modules', 'scripts', 'tests', 'package.json', 'package-lock.json', 'sw.js', 'vercel.json']);

const arg = (n) => { const i = process.argv.indexOf(n); return i < 0 ? undefined : process.argv[i + 1]; };
const debug = process.argv.includes('--debug');
const here = dirname(fileURLToPath(import.meta.url)), web = dirname(here);
const tools = process.env.ANDROID_TOOLS || 'D:/temp/android';
const bt = join(tools, 'sdk/build-tools', BUILD_TOOLS), androidJar = join(tools, 'sdk/platforms', PLATFORM, 'android.jar');
const jdk = (n) => join(tools, 'jdk/bin', n + '.exe');
const keys = join(homedir(), '.ezyeditor'), keyFile = join(keys, 'release.jks'), passFile = join(keys, 'release-password.txt');

function fail(text) { console.error('\n' + text); process.exit(1); }
/** Runs inside the work folder, because some Android tools cannot start in a network folder. */
function run(exe, args) {
  const r = spawnSync(exe, args, { cwd: work, stdio: ['ignore', 'inherit', 'inherit'], windowsHide: true });
  if (r.error) fail(`Could not start ${exe}: ${r.error.message}`);
  if (r.status !== 0) fail(`${exe.split(/[\\/]/).pop()} failed (${r.status}).`);
}
const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));

for (const f of [androidJar, join(bt, 'aapt2.exe'), jdk('javac')]) if (!existsSync(f)) fail(`Missing: ${f}\nSee README.md, "What you need".`);
if (process.argv.includes('--make-key') && (existsSync(keyFile) || existsSync(passFile))) fail(`There is already a key in ${keys}. It stays as it is: a new one could not update the installed app.`);
const work = join(tools, 'build', debug ? 'debug' : 'release');
rmSync(work, { recursive: true, force: true }); mkdirSync(work, { recursive: true });

if (process.argv.includes('--make-key')) {
  mkdirSync(keys, { recursive: true });
  writeFileSync(passFile, randomBytes(24).toString('base64url'), { flag: 'wx' });
  run(jdk('keytool'), ['-genkeypair', '-keystore', keyFile, '-storetype', 'PKCS12', '-storepass:file', passFile, '-alias', 'ezyeditor',
    '-keyalg', 'RSA', '-keysize', '4096', '-validity', '18250', '-dname', 'CN=ezyeditor']);
  console.log(`Key made in ${keys}. Make a backup of that folder now.`); process.exit(0);
}
if (!existsSync(keyFile) || !existsSync(passFile)) fail(`No signing key in ${keys}.\nPut your backup there, or make the first key with: node android/build.mjs --make-key`);

// 1. Web files, fresh every time
const www = join(work, 'assets/www'), packed = [];
for (const e of readdirSync(web)) {
  if (e.startsWith('.') || LEAVE_OUT.has(e) || /\.(md|log)$/i.test(e) || /^thumbs\.db$/i.test(e)) continue;
  cpSync(join(web, e), join(www, e), { recursive: true }); packed.push(e);
}
if (!existsSync(join(www, 'index.html'))) fail('index.html is missing.');
console.log('Web files:', packed.join(', '));

// 2. Icons, texts and manifest
const src = join(work, 'src'); cpSync(join(here, 'src'), src, { recursive: true });
cpSync(join(here, 'res'), join(work, 'res'), { recursive: true }); cpSync(join(here, 'AndroidManifest.xml'), join(work, 'AndroidManifest.xml'));
run(join(bt, 'aapt2.exe'), ['compile', '--dir', 'res', '-o', 'res.zip']);
run(join(bt, 'aapt2.exe'), ['link', '-o', 'app.apk', '--manifest', 'AndroidManifest.xml', '-I', androidJar,
  '--min-sdk-version', String(MIN_SDK), '--target-sdk-version', String(TARGET_SDK),
  '--version-code', arg('--code') || String(VERSION_CODE), '--version-name', arg('--name') || VERSION_NAME,
  ...(debug ? ['--debug-mode'] : []), 'res.zip']);

// 3. Java code
mkdirSync(join(work, 'classes'));
run(jdk('javac'), ['-encoding', 'UTF-8', '--release', '17', '-Xlint:all,-options,-classfile', '-classpath', androidJar, '-d', 'classes', ...walk(src)]);
run(jdk('java'), ['-cp', join(bt, 'lib/d8.jar'), 'com.android.tools.r8.D8', debug ? '--debug' : '--release', '--lib', androidJar, '--min-api', String(MIN_SDK),
  '--output', '.', ...walk(join(work, 'classes')).map((f) => relative(work, f))]);
run(jdk('jar'), ['--update', '--no-manifest', '--file', 'app.apk', 'classes.dex', 'assets']); // aapt2 would write \ in the names on Windows

// 4. Align and sign
const name = debug ? 'ezyeditor-debug.apk' : 'ezyeditor.apk';
run(join(bt, 'zipalign.exe'), ['-P', '16', '-f', '4', 'app.apk', 'aligned.apk']);
run(jdk('java'), ['-jar', join(bt, 'lib/apksigner.jar'), 'sign', '--ks', keyFile, '--ks-pass', 'file:' + passFile, '--v1-signing-enabled', 'false', '--v2-signing-enabled', 'true', '--v4-signing-enabled', 'false', '--out', name, 'aligned.apk']);
run(jdk('java'), ['-jar', join(bt, 'lib/apksigner.jar'), 'verify', '--min-sdk-version', String(MIN_SDK), '-Werr', name]);
mkdirSync(join(here, 'out'), { recursive: true }); cpSync(join(work, name), join(here, 'out', name));
console.log(`Ready: ${join(here, 'out', name)} (${(statSync(join(work, name)).size / 1048576).toFixed(2)} MB)`);
