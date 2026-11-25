/** Pitidos generados con Web Audio (sin archivos de sonido). */

let ctx: AudioContext | null = null;

function context(): AudioContext | null {
  try {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    ctx ??= new AC();
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

/** Prepara el audio (llamar al abrir el escáner, tras un toque del usuario). */
export function primeAudio(): void {
  context();
}

function tone(c: AudioContext, freq: number, start: number, dur: number, type: OscillatorType = 'sine') {
  const osc = c.createOscillator();
  const gain = c.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  const t0 = c.currentTime + start;
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.exponentialRampToValueAtTime(0.4, t0 + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(gain).connect(c.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

/** Pitido corto y agudo: producto leído y agregado. */
export function beepSuccess(): void {
  const c = context();
  if (c) tone(c, 1500, 0, 0.12);
}

/** Dos tonos graves: código no registrado o no se pudo agregar. */
export function beepError(): void {
  const c = context();
  if (!c) return;
  tone(c, 330, 0, 0.18, 'square');
  tone(c, 250, 0.2, 0.25, 'square');
}

