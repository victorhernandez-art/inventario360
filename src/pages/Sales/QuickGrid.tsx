import { useState } from 'react';
import { Package } from 'lucide-react';
import { useApp, useBusiness } from '../../contexts/AppContext';
import { useCart } from '../../contexts/CartContext';
import { useData } from '../../hooks/useData';
import { useMoney } from '../../hooks/useMoney';
import { listCategories } from '../../services/categories/categoryService';
import { listProducts } from '../../services/products/productService';
import type { Product } from '../../types';
import { Thumb } from '../../components/common/Thumb';

/**
 * Venta rápida sin códigos: cuadrícula de productos con foto, filtrada por categoría y con los más
 * vendidos primero. Un toque agrega una pieza al carrito.
 */
export function QuickGrid({ onAdd }: { onAdd: (p: Product) => boolean }) {
  const { db } = useApp();
  const business = useBusiness();
  const cart = useCart();
  const money = useMoney();
  const [categoryId, setCategoryId] = useState<string | null>(null);

  const { data } = useData(async () => {
    const [categories, products, popular] = await Promise.all([
      listCategories(db, business.id),
      listProducts(db, business.id, { categoryId, limit: 300 }),
      db.all<{ product_id: string; q: number }>(
        `SELECT d.product_id AS product_id, SUM(d.quantity) AS q
         FROM sale_details d JOIN sales s ON s.id = d.sale_id AND s.business_id = d.business_id
         WHERE d.business_id = ? AND s.status = 'completed' GROUP BY d.product_id`,
        [business.id],
      ),
    ]);
    const rank = new Map(popular.map((r) => [r.product_id, r.q]));
    const sorted = [...products].sort((a, b) => (rank.get(b.id) ?? 0) - (rank.get(a.id) ?? 0) || a.name.localeCompare(b.name, 'es'));
    return { categories: categories.filter((c) => c.product_count > 0), products: sorted, hasSales: popular.length > 0 };
  }, [business.id, categoryId]);

  if (!data) return null;
  const inCart = new Map(cart.items.map((i) => [i.productId, i.quantity]));

  return (
    <div className="card" style={{ padding: '10px 12px' }}>
      <h2>{data.hasSales && !categoryId ? 'Más vendidos primero' : 'Productos'}</h2>
      {data.categories.length > 0 && (
        <div className="chips" style={{ marginBottom: 8 }}>
          <button className={`chip ${categoryId === null ? 'active' : ''}`} onClick={() => setCategoryId(null)}>Todos</button>
          {data.categories.map((c) => (
            <button key={c.id} className={`chip ${categoryId === c.id ? 'active' : ''}`} onClick={() => setCategoryId(c.id)}>{c.name}</button>
          ))}
        </div>
      )}
      {data.products.length === 0 ? (
        <div className="muted">No hay productos en esta categoría.</div>
      ) : (
        <div className="quick-grid">
          {data.products.map((p) => {
            const qty = inCart.get(p.id) ?? 0;
            const out = p.stock <= 0;
            return (
              <button key={p.id} className={`qtile ${out ? 'out' : ''}`} onClick={() => onAdd(p)} aria-label={`Agregar ${p.name}`}>
                {qty > 0 && <span className="qbadge">{qty}</span>}
                <Thumb path={p.image_path} fallback={<Package size={22} />} />
                <span className="qname">{p.name}</span>
                <span className="qprice">{out ? 'Agotado' : money(p.sale_price)}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

