# Publicar actualizaciones (GitHub Releases)

## Configuración inicial (una sola vez)
1. Crea un repositorio **público** en GitHub.
2. En `src/appInfo.ts` cambia `UPDATE_REPO` a `'tu-usuario/tu-repositorio'`.
3. `git init`, haz commit y súbelo al repositorio. La llave `.jks` y `keystore.properties` están en `.gitignore`: **nunca** las subas.
4. Compila y publica la versión inicial. Los usuarios que ya la instalaron con el valor anterior de `UPDATE_REPO` no recibirán avisos. Instala esta versión en todos los teléfonos.

## Cada actualización
1. Sube la versión (actualiza `package.json` y `build.gradle`, y suma 1 al `versionCode`):
   ```
   node scripts/bump-version.mjs 1.1.0
   ```
2. Compila el APK firmado:
   ```
   npm run build
   npx cap sync android
   cd android
   .\gradlew.bat assembleRelease
   ```
3. Renombra `android/app/build/outputs/apk/release/app-release.apk` a `inventario360-1.1.0.apk`.
4. En GitHub: **Releases → Draft a new release**.
   - Tag: `v1.1.0` (debe coincidir con la versión).
   - Adjunta el APK. Debe terminar en `.apk`.
   - Escribe las notas de la versión.
   - **Publish release**. No marques «pre-release» ni la dejes como borrador.
5. Al abrir la app, los teléfonos verán «Nueva versión disponible». Pulsan **Actualizar**, se descarga el APK y tocan **Instalar**.

## Tu página web
Enlaza siempre a la última versión:
`https://github.com/victorhernandez-art/inventario360/releases/latest`

## Notas
- La app comprueba actualizaciones cada 10 minutos al abrirla o volver a ella, solo si hay internet (y en cualquier momento desde *Más → Acerca de → Buscar actualizaciones*).
- Siempre firma con la misma llave, o Android rechazará la actualización.
- Los datos del usuario se conservan al actualizar.

