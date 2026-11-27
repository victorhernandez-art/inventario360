import { describe, it, expect } from 'vitest';
import { zipSync, unzipSync, strToU8 } from 'fflate';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDatabase } from '../src/services/database/types';
import { runMigrations } from '../src/services/database/migrations';
import { createNodeDriver, createTestDb } from './helpers/testDb';
import { MemoryFileStore } from './helpers/memoryFileStore';
import { seedBusiness, seedProduct, createCategory } from './helpers/fixtures';
import { createBackup, inspectBackup, restoreBackup } from '../src/services/backup/backupService';
import { confirmSale, listSales } from '../src/services/sales/saleService';
import { getProduct, listProducts, updateProduct } from '../src/services/products/productService';
import { listBusinesses } from '../src/services/business/businessService';
import { listMovements } from '../src/services/inventory/inventoryService';
import { uuid } from '../src/utils/ids';

async function populated() {
  const db = await createTestDb();
  const files = new MemoryFileStore();
  const a = await seedBusiness(db, 'Papelería');
  const b = await seedBusiness(db, 'Boutique');
  const cat = await createCategory(db, a.id, { name: 'Útiles' });
  const p = await seedProduct(db, a.id, { name: 'Cuaderno', barcode: '7501', category_id: cat.id, stock: 10, sale_price: 2000 });
  await seedProduct(db, b.id, { name: 'Blusa', stock: 3 });
  await files.write('media/products/foto.jpg', new Uint8Array([1, 2, 3, 4, 5]));
  await updateProduct(db, a.id, p.id, { name: 'Cuaderno', cost_price: 1000, sale_price: 2000, unit: 'piece', barcode: '7501', category_id: cat.id, image_path: 'media/products/foto.jpg' });
  await confirmSale(db, a.id, { clientRequestId: uuid(), items: [{ productId: p.id, quantity: 3 }], payments: [{ method: 'cash', amount: 10000 }] });
  return { db, files, a, b, p };
}

describe('respaldos', () => {
  it('crea un respaldo identificable con manifiesto, base de datos y fotografías', async () => {
    const { db, files } = await populated();
    const backup = await createBackup(db, files);
    expect(backup.fileName).toMatch(/^INVENTARIO360-respaldo-\d{8}-\d{6}\.i360bak$/);
    const entries = unzipSync(backup.bytes);
    expect(Object.keys(entries).sort()).toEqual(['database.json', 'manifest.json', 'media/products/foto.jpg']);
    expect(backup.manifest).toMatchObject({ format: 'INVENTARIO360-BACKUP', formatVersion: 1, schemaVersion: 4 });
    expect(backup.manifest.tables.businesses).toBe(2);
    expect(backup.manifest.tables.sales).toBe(1);
  });

  it('restaura datos, historial y fotografías en una base vacía', async () => {
    const { db, files, a, p } = await populated();
    const backup = await createBackup(db, files);

    const freshDb = await createTestDb();
    const freshFiles = new MemoryFileStore();
    const res = await restoreBackup(freshDb, freshFiles, backup.bytes);
    expect(res.manifest.tables.products).toBe(2);
    expect((await listBusinesses(freshDb)).map((x) => x.name).sort()).toEqual(['Boutique', 'Papelería']);
    const product = await getProduct(freshDb, a.id, p.id);
    expect(product).toMatchObject({ name: 'Cuaderno', stock: 7, image_path: 'media/products/foto.jpg' });
    expect(await listSales(freshDb, a.id)).toHaveLength(1);
    expect(await listMovements(freshDb, a.id, { productId: p.id })).toHaveLength(2);
    expect(Array.from(await freshFiles.read('media/products/foto.jpg'))).toEqual([1, 2, 3, 4, 5]);
    // Los triggers de protección siguen activos tras restaurar.
    await expect(freshDb.run('UPDATE products SET stock = 1 WHERE id = ?', [p.id])).rejects.toThrow();
  });

  it('reemplaza los datos actuales, crea un respaldo de seguridad y elimina fotos huérfanas', async () => {
    const { db, files } = await populated();
    const backup = await createBackup(db, files);
    const other = await seedBusiness(db, 'Se perderá');
    await seedProduct(db, other.id, { name: 'Temporal' });
    await files.write('media/products/huerfana.jpg', new Uint8Array([9]));
    const res = await restoreBackup(db, files, backup.bytes);
    expect((await listBusinesses(db)).map((x) => x.name).sort()).toEqual(['Boutique', 'Papelería']);
    expect(await files.exists(res.safetyBackupPath)).toBe(true);
    expect(await files.exists('media/products/huerfana.jpg')).toBe(false);
    // El respaldo de seguridad contiene el estado previo.
    const safety = await inspectBackup(await files.read(res.safetyBackupPath));
    expect(safety.manifest.tables.businesses).toBe(3);
  });

  it('rechaza archivos corruptos o ajenos sin modificar los datos', async () => {
    const { db, files, a } = await populated();
    const before = (await listProducts(db, a.id)).length;
    await expect(restoreBackup(db, files, new Uint8Array([1, 2, 3]))).rejects.toThrow(/no es un respaldo válido/);
    await expect(restoreBackup(db, files, zipSync({ 'otro.txt': strToU8('hola') }))).rejects.toThrow(/faltan partes/);

    const backup = await createBackup(db, files);
    const entries = unzipSync(backup.bytes);
    // Base de datos alterada
    const tampered = { ...entries, 'database.json': strToU8(new TextDecoder().decode(entries['database.json']).replace('Cuaderno', 'Hackeado')) };
    await expect(restoreBackup(db, files, zipSync(tampered))).rejects.toThrow(/integridad/);
    // Foto alterada
    const badPhoto = { ...entries, 'media/products/foto.jpg': new Uint8Array([7, 7, 7]) };
    await expect(restoreBackup(db, files, zipSync(badPhoto))).rejects.toThrow(/foto\.jpg/);
    // Foto faltante
    const { 'media/products/foto.jpg': _removed, ...noPhoto } = entries;
    await expect(restoreBackup(db, files, zipSync(noPhoto))).rejects.toThrow(/falta el archivo/);
    // Versión futura
    const manifest = JSON.parse(new TextDecoder().decode(entries['manifest.json']));
    manifest.schemaVersion = 99;
    await expect(restoreBackup(db, files, zipSync({ ...entries, 'manifest.json': strToU8(JSON.stringify(manifest)) }))).rejects.toThrow(/más reciente/);

    expect((await listProducts(db, a.id)).length).toBe(before);
    expect((await listProducts(db, a.id))[0].name).toBe('Cuaderno');
  });

  it('revierte todo si el respaldo trae datos inconsistentes (firmados pero inválidos)', async () => {
    const { db, files, a } = await populated();
    const backup = await createBackup(db, files);
    const entries = unzipSync(backup.bytes);
    const data = JSON.parse(new TextDecoder().decode(entries['database.json']));
    data.tables.sale_details[0].product_id = 'no-existe';
    const dbBytes = strToU8(JSON.stringify(data));
    const { sha256Hex } = await import('../src/utils/base64');
    const manifest = JSON.parse(new TextDecoder().decode(entries['manifest.json']));
    manifest.databaseSha256 = await sha256Hex(dbBytes);
    const forged = zipSync({ ...entries, 'database.json': dbBytes, 'manifest.json': strToU8(JSON.stringify(manifest)) });
    await expect(restoreBackup(db, files, forged)).rejects.toThrow(/inconsistentes|inválidos/);
    expect((await listProducts(db, a.id))[0].name).toBe('Cuaderno');
    expect(await listSales(db, a.id)).toHaveLength(1);
  });

  it('conserva los datos después de cerrar y reabrir la base (reinicio de la app)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'inv360-'));
    const path = join(dir, 'inventario360.db');
    try {
      const db1 = createDatabase(createNodeDriver(path));
      await runMigrations(db1);
      const biz = await seedBusiness(db1, 'Persistente');
      const p = await seedProduct(db1, biz.id, { name: 'Producto', stock: 8 });
      await db1.close();

      const db2 = createDatabase(createNodeDriver(path));
      await runMigrations(db2);
      expect((await listBusinesses(db2)).map((x) => x.name)).toEqual(['Persistente']);
      expect((await getProduct(db2, biz.id, p.id)).stock).toBe(8);
      await db2.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
