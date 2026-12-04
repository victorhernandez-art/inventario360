import { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { SplashScreen } from '@capacitor/splash-screen';
import logo360 from '../../assets/logo-360.png';
import { APP_BRAND, APP_NAME, APP_SLOGAN } from '../../appInfo';
import { Button } from './Button';

interface LaunchSplashProps {
  status: 'loading' | 'ready' | 'error';
  message?: string;
  retry?: () => void;
}

/**
 * Pantalla de bienvenida animada al abrir la app: muestra el logotipo oficial con efecto spring,
 * halo luminoso, barra de progreso moderna y transición suave de salida al estar lista la base.
 */
export function LaunchSplash({ status, message, retry }: LaunchSplashProps) {
  const [exiting, setExiting] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (Capacitor.isNativePlatform()) {
      void SplashScreen.hide().catch(() => undefined);
    }
  }, []);

  useEffect(() => {
    if (status !== 'ready') return;
    const t1 = setTimeout(() => setExiting(true), 1250);
    const t2 = setTimeout(() => setDone(true), 1650);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [status]);

  if (done && status === 'ready') return null;

  return (
    <div className={`launch-splash ${exiting ? 'exit' : ''}`} role="status" aria-live="polite">
      <div className="ls-orb ls-orb-1" aria-hidden="true" />
      <div className="ls-orb ls-orb-2" aria-hidden="true" />

      <div className="ls-inner">
        <div className="ls-logo-wrap">
          <div className="ls-ring" aria-hidden="true" />
          <div className="ls-logo-card">
            <img src={logo360} alt={APP_NAME} />
          </div>
        </div>

        <h1 className="ls-title">{APP_NAME}</h1>
        <p className="ls-slogan">{APP_SLOGAN}</p>

        {status !== 'error' ? (
          <div className="ls-bar" aria-hidden="true">
            <div className="ls-bar-fill" />
          </div>
        ) : (
          <div className="ls-error">
            <p>{message}</p>
            {retry && (
              <Button variant="outline" onClick={retry}>
                Reintentar
              </Button>
            )}
          </div>
        )}
      </div>

      <div className="ls-brand">{APP_BRAND}</div>
    </div>
  );
}
