import type { SqlExecutor } from '../database/types';
import type { Category, CategoryWithCount, Status } from '../../types';
import { AppError } from '../../utils/errors';
import { nowIso } from '../../utils/dates';
import { uuid } from '../../utils/ids';
import { optionalText, requireText } from '../../utils/validation';

export async function getCategory(db: SqlExecutor, businessId: string, id: string): Promise<Category> {
  const row = await db.get<Category>('SELECT * FROM categories WHERE id = ? AND business_id = ?', [id, businessId]);
  if (!row) throw new AppError('NOT_FOUND', 'No se encontró la categoría en este negocio.');
  return row;
}

export async function listCategories(
  db: SqlExecutor,
  businessId: string,
  opts: { includeInactive?: boolean } = {},
): Promise<CategoryWithCount[]> {
  const statusFilter = opts.includeInactive ? '' : "AND c.status = 'active'";
  return db.all<CategoryWithCount>(
    `SELECT c.*,
       (SELECT COUNT(*) FROM products p WHERE p.business_id = c.business_id AND p.category_id = c.id AND p.status = 'active') AS product_count
     FROM categories c
     WHERE c.business_id = ? ${statusFilter}
     ORDER BY c.name COLLATE NOCASE`,
    [businessId],
  );
}

async function assertUniqueName(db: SqlExecutor, businessId: string, name: string, exceptId?: string): Promise<void> {
  const dup = await db.get<{ id: string; status: Status }>(
    'SELECT id, status FROM categories WHERE business_id = ? AND name = ? COLLATE NOCASE AND id <> ?',
    [businessId, name, exceptId ?? ''],
  );
  if (dup) {
    throw new AppError(
      'DUPLICATE',
      dup.status === 'inactive'
        ? 'Ya existe una categoría inactiva con ese nombre. Reactívala desde la lista.'
        : 'Ya existe una categoría con ese nombre en este negocio.',
    );
  }
}

export async function createCategory(
  db: SqlExecutor,
  businessId: string,
  input: { name: string; description?: string },
): Promise<Category> {
  const name = requireText(input.name, 'El nombre de la categoría', 60);
  const description = optionalText(input.description, 'La descripción', 200);
  await assertUniqueName(db, businessId, name);
  const id = uuid();
  const now = nowIso();
  await db.run(
    "INSERT INTO categories (id, business_id, name, description, status, created_at, updated_at) VALUES (?, ?, ?, ?, 'active', ?, ?)",
    [id, businessId, name, description, now, now],
  );
  return getCategory(db, businessId, id);
}

export async function updateCategory(
  db: SqlExecutor,
  businessId: string,
  id: string,
  input: { name: string; description?: string },
): Promise<Category> {
  await getCategory(db, businessId, id);
  const name = requireText(input.name, 'El nombre de la categoría', 60);
  const description = optionalText(input.description, 'La descripción', 200);
  await assertUniqueName(db, businessId, name, id);
  await db.run('UPDATE categories SET name = ?, description = ?, updated_at = ? WHERE id = ? AND business_id = ?', [
    name,
    description,
    nowIso(),
    id,
    businessId,
  ]);
  return getCategory(db, businessId, id);
}

export async function setCategoryStatus(db: SqlExecutor, businessId: string, id: string, status: Status): Promise<void> {
  await getCategory(db, businessId, id);
  await db.run('UPDATE categories SET status = ?, updated_at = ? WHERE id = ? AND business_id = ?', [
    status,
    nowIso(),
    id,
    businessId,
  ]);
}
