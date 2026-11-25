import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Capacitor, SystemBars, SystemBarsStyle, SystemBarType } from '@capacitor/core';
import { SplashScreen } from '@capacitor/splash-screen';
import App from './App';
import { capacitorFileStore } from './services/files/capacitorFileStore';
import { logger, setLogSink } from './utils/logger';
import './assets/app.css';

// Registro técnico de errores en un archivo local para diagnóstico (nunca se muestra al usuario).
let flushTimer: ReturnType<typeof setTimeout> | undefined;
setLogSink((entry) => {
  if (entry.level !== 'error' || !Capacitor.isNativePlatform()) return;
  clearTimeout(flushTimer);
  flushTimer = setTimeout(() => {
    const text = logger
      .entries()
      .map((e) => `${e.at} [${e.level}] ${e.scope}: ${e.message}${e.detail ? ` | ${e.detail}` : ''}`)
      .join('\n');
    void capacitorFileStore.write('logs/app.log', new TextEncoder().encode(text)).catch(() => undefined);
  }, 500);
});

window.addEventListener('unhandledrejection', (e) => logger.error('global', 'Promesa sin manejar', e.reason));
window.addEventListener('error', (e) => logger.error('global', 'Error no controlado', e.error ?? e.message));

if (Capacitor.isNativePlatform()) {
  // WebView moderno: el encabezado azul llega hasta la barra de estado (íconos claros).
  // WebView antiguo: Capacitor reserva el espacio y la barra queda blanca (íconos oscuros).
  const applySystemBars = () => {
    const top = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--safe-area-inset-top')) || 0;
    const edgeToEdge = top > 0;
    void SystemBars.setStyle({ style: edgeToEdge ? SystemBarsStyle.Dark : SystemBarsStyle.Light, bar: SystemBarType.StatusBar }).catch(() => undefined);
    void SystemBars.setStyle({ style: SystemBarsStyle.Light, bar: SystemBarType.NavigationBar }).catch(() => undefined);
  };
  applySystemBars();
  [300, 1000, 2500].forEach((ms) => setTimeout(applySystemBars, ms));
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

if (Capacitor.isNativePlatform()) {
  setTimeout(() => void SplashScreen.hide().catch(() => undefined), 300);
}
