import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'mx.soluciondigital360.inventario360',
  appName: 'INVENTARIO 360',
  webDir: 'dist',
  android: { allowMixedContent: false },
  plugins: {
    SplashScreen: { launchShowDuration: 1200, backgroundColor: '#1558D6', showSpinner: false },
    CapacitorSQLite: { androidIsEncryption: false },
  },
};

export default config;
