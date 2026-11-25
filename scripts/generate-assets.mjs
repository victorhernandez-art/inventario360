// Genera las imágenes base del ícono y la pantalla de bienvenida; luego se
// procesan con `npx capacitor-assets generate --android` (npm run assets).
import sharp from 'sharp';
import { mkdirSync } from 'node:fs';

mkdirSync('assets', { recursive: true });

const BLUE_LIGHT = '#3C86F7';
const BLUE_DARK = '#0B3A99';

function arrowRing({ radius = 250, stroke = 36, startDeg = -62, sweepDeg = 312 }) {
  const rad = (d) => (d * Math.PI) / 180;
  const end = startDeg + sweepDeg;
  const x1 = radius * Math.cos(rad(startDeg));
  const y1 = radius * Math.sin(rad(startDeg));
  const x2 = radius * Math.cos(rad(end));
  const y2 = radius * Math.sin(rad(end));
  const large = sweepDeg > 180 ? 1 : 0;
  // Punta de flecha en el extremo final, orientada según la tangente (sentido horario).
  const tx = -Math.sin(rad(end));
  const ty = Math.cos(rad(end));
  const nx = Math.cos(rad(end));
  const ny = Math.sin(rad(end));
  const tip = [x2 + tx * 62, y2 + ty * 62];
  const a = [x2 + nx * 52, y2 + ny * 52];
  const b = [x2 - nx * 52, y2 - ny * 52];
  return `
    <path d="M ${x1} ${y1} A ${radius} ${radius} 0 ${large} 1 ${x2} ${y2}" fill="none" stroke="#fff" stroke-width="${stroke}" stroke-linecap="round"/>
    <polygon points="${tip.join(',')} ${a.join(',')} ${b.join(',')}" fill="#fff" stroke="#fff" stroke-width="10" stroke-linejoin="round"/>`;
}

function cube(size = 138) {
  const w = size * 0.866;
  const h = size / 2;
  return `
    <polygon points="0,${-size} ${w},${-h} 0,0 ${-w},${-h}" fill="#ffffff"/>
    <polygon points="${-w},${-h} 0,0 0,${size} ${-w},${h}" fill="#d3e4ff"/>
    <polygon points="${w},${-h} 0,0 0,${size} ${w},${h}" fill="#93b9ff"/>
    <polyline points="0,0 0,${size}" stroke="#0B3A99" stroke-opacity="0.25" stroke-width="4" fill="none"/>`;
}

const mark = (scale = 1) => `<g transform="scale(${scale})">${arrowRing({})}${cube()}</g>`;

const gradient = `
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${BLUE_LIGHT}"/>
      <stop offset="1" stop-color="${BLUE_DARK}"/>
    </linearGradient>
  </defs>`;

const iconOnly = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">${gradient}
  <rect width="1024" height="1024" fill="url(#g)"/>
  <g transform="translate(512 512)">${mark(1.12)}</g>
</svg>`;

const foreground = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  <g transform="translate(512 512)">${mark(0.95)}</g>
</svg>`;

const background = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">${gradient}
  <rect width="1024" height="1024" fill="url(#g)"/>
</svg>`;

const splash = (dark) => `<svg xmlns="http://www.w3.org/2000/svg" width="2732" height="2732" viewBox="0 0 2732 2732">${gradient}
  <rect width="2732" height="2732" fill="${dark ? '#0A2A6E' : 'url(#g)'}"/>
  <g transform="translate(1366 1180)">${mark(1.5)}</g>
  <text x="1366" y="1840" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="150" font-weight="800" fill="#fff" letter-spacing="6">INVENTARIO 360</text>
  <text x="1366" y="1960" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="72" fill="#dbe7ff" letter-spacing="10">SOLUCIÓN DIGITAL 360</text>
</svg>`;

const jobs = [
  ['assets/icon-only.png', iconOnly],
  ['assets/icon-foreground.png', foreground],
  ['assets/icon-background.png', background],
  ['assets/splash.png', splash(false)],
  ['assets/splash-dark.png', splash(true)],
];

for (const [file, svg] of jobs) {
  await sharp(Buffer.from(svg)).png().toFile(file);
  console.log('generado', file);
}
