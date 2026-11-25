// Uso: node scripts/bump-version.mjs 1.1.0
// Actualiza package.json y android/app/build.gradle (versionName y versionCode +1).
import { readFileSync, writeFileSync } from 'node:fs';

const version = process.argv[2];
if (!/^\d+\.\d+\.\d+$/.test(version ?? '')) {
  console.error('Uso: node scripts/bump-version.mjs X.Y.Z  (ej. 1.1.0)');
  process.exit(1);
}

const pkgPath = new URL('../package.json', import.meta.url);
const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
pkg.version = version;
writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n');

const gradlePath = new URL('../android/app/build.gradle', import.meta.url);
let g = readFileSync(gradlePath, 'utf8');
const code = Number(/versionCode (\d+)/.exec(g)?.[1] ?? 0) + 1;
g = g.replace(/versionCode \d+/, `versionCode ${code}`).replace(/versionName "[^"]*"/, `versionName "${version}"`);
writeFileSync(gradlePath, g);

console.log(`Versión ${version} (versionCode ${code}). Siguiente: compilar y publicar el release v${version}.`);

