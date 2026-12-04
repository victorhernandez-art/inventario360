# Regla: Sincronización Obligatoria entre INVENTARIO 360 y Solución Digital 360

## Propósito
Garantizar que la página oficial de **INVENTARIO 360** en `https://solucion360.viccom.com.mx/sistemas/inventario-360-android` refleje siempre con exactitud las funciones, módulos, versión, enlace APK, SHA-256 y tutorial de la aplicación real.

## Cuándo aplica
Cada vez que en `C:\xampp\htdocs\InventarioCel` se realice cualquiera de estos cambios:
- Se agregue un nuevo módulo, pantalla o función visible para el usuario.
- Se modifique el flujo de ventas, créditos, abonos, comprobantes, reportes o configuración.
- Se publique una nueva versión (`v1.1.7`, `v1.2.0`, `v2.0.0`, etc.) con un nuevo APK en GitHub Releases.

## Protocolo obligatorio
1. Actualizar `C:\xampp\htdocs\Solucion Digital 360\data\sistemas.ts` en el objeto con `slug: "inventario-360-android"`:
   - Actualizar `funciones`, `descripcionCorta`, `requisitos` (versión y SHA-256), `faq` y `downloadUrl` (apuntando al nuevo tag/APK en GitHub Releases).
2. Actualizar `C:\xampp\htdocs\Solucion Digital 360\components\Inventario360Tutorial.tsx` (y sus capturas/video en `public/inventario-360/`) si el cambio agrega o modifica pantallas o pasos del flujo de uso.
3. Verificar `npm run build` en `C:\xampp\htdocs\Solucion Digital 360` (0 errores).
4. **Respetar `AGENTS.md` de Solución Digital 360:** nunca ejecutar `git push origin main` de forma automática; presentar el resumen y solicitar confirmación explícita al usuario antes de desplegar a producción.
