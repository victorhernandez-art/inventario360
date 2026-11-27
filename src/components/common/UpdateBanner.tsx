import { useEffect, useState } from 'react';
import { App as CapApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { Download, X } from 'lucide-react';
import { APP_VERSION, UPDATE_REPO } from '../../appInfo';
import { checkForUpdate, openApkDownload, type UpdateInfo } from '../../services/update/updateService';
import { Banner } from './Feedback';
import { Button } from './Button';

const LAST_CHECK = 'i360.update.lastCheck';
const DISMISSED = 'i360.update.dismissed';
const EVERY_MS = 10 * 60 * 1000;

export function updatesConfigured(): boolean {
  return /^[\w.-]+\/[\w.-]+$/.test(UPDATE_REPO) && !UPDATE_REPO.startsWith('TU_USUARIO');
}

/** Al abrir o reanudar la app (en el teléfono) avisa si hay un release más nuevo en GitHub. Nunca bloquea el uso. */
export function UpdateBanner() {
  const [update, setUpdate] = useState<UpdateInfo | null>(null);

  useEffect(() => {
    if (!Capacitor.isNativePlatform() || !updatesConfigured()) return;

    const runCheck = () => {
      const last = Number(localStorage.getItem(LAST_CHECK) ?? 0);
      if (Date.now() - last < EVERY_MS) return;
      checkForUpdate(UPDATE_REPO, APP_VERSION)
        .then((u) => {
          localStorage.setItem(LAST_CHECK, String(Date.now()));
          if (u && localStorage.getItem(DISMISSED) !== u.version) setUpdate(u);
        })
        .catch(() => undefined); // sin internet: se ignora en silencio
    };

    runCheck();
    const handle = CapApp.addListener('appStateChange', ({ isActive }) => {
      if (isActive) runCheck();
    });
    return () => {
      void handle.then((h) => h.remove());
    };
  }, []);

  if (!update) return null;
  return (
    <div style={{ padding: '8px 12px 0' }}>
      <Banner tone="info" icon={<Download size={20} />}>
        <strong>Nueva versión {update.version} disponible.</strong>
        <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
          <Button small onClick={() => openApkDownload(update.apkUrl)}>Actualizar</Button>
          <Button
            small
            variant="ghost"
            icon={<X size={16} />}
            onClick={() => {
              localStorage.setItem(DISMISSED, update.version);
              setUpdate(null);
            }}
          >
            Después
          </Button>
        </div>
      </Banner>
    </div>
  );
}

