import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Package, Plus, ScanLine, Search, Tags } from 'lucide-react';
import { useApp, useBusiness } from '../../contexts/AppContext';
import { useData } from '../../hooks/useData';
import { useMoney } from '../../hooks/useMoney';
import { listProducts, productStockLevel } from '../../services/products/productService';
import { listCategories } from '../../services/categories/categoryService';
import type { StockFilter } from '../../types';
import { Thumb } from '../../components/common/Thumb';
import { Badge, EmptyState, ErrorBox, Spinner } from '../../components/common/Feedback';
import { Button, IconButton } from '../../components/common/Button';
import { formatQty, UNIT_SHORT } from '../../utils/money';

export function StockBadge({ stock, min, unit }: { stock: number; min: number; unit: keyof typeof UNIT_SHORT }) {
  const level = productStockLevel({ stock, min_stock: min });
  const tone = level === 'out' ? 'red' : level === 'low' ? 'orange' : 'green';
  const text = level === 'out' ? 'Agotado' : `${formatQty(stock)} ${UNIT_SHORT[unit]}`;
  return <Badge tone={tone}>{text}</Badge>;
}

export default function Products() {
  const { db } = useApp();
  const business = useBusiness();
  const money = useMoney();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const [stock, setStock] = useState<StockFilter>((params.get('stock') as StockFilter) || 'all');
  const [showInactive, setShowInactive] = useState(false);
  const categoryId = params.get('category');

  const { data, loading, error, reload } = useData(async () => {
    const [products, categories] = await Promise.all([
      listProducts(db, business.id, { search, categoryId, stock, status: showInactive ? 'inactive' : 'active', limit: 300 }),
      listCategories(db, business.id),
    ]);
    return { products, categories };
  }, [business.id, search, categoryId, stock, showInactive]);

  const setCategory = (id: string | null) => {
    const next = new URLSearchParams(params);
    if (id) next.set('category', id);
    else next.delete('category');
    setParams(next, { replace: true });
  };

  return (
    <>
      <div className="page-head">
        <h1 style={{ fontSize: 22 }}>Productos</h1>
        <IconButton label="Categorías" onClick={() => navigate('/categories')}>
          <Tags size={22} />
        </IconButton>
        <IconButton label="Escanear código" onClick={() => navigate('/scan')}>
          <ScanLine size={22} />
        </IconButton>
      </div>

      <div className="search">
        <Search size={20} className="ico" />
        <input className="input" placeholder="Buscar por nombre o código" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>

      <div className="chips">
        <button className={`chip ${!showInactive && stock === 'all' ? 'active' : ''}`} onClick={() => { setStock('all'); setShowInactive(false); }}>Todos</button>
        <button className={`chip ${stock === 'low' ? 'active' : ''}`} onClick={() => { setStock('low'); setShowInactive(false); }}>Stock bajo</button>
        <button className={`chip ${stock === 'out' ? 'active' : ''}`} onClick={() => { setStock('out'); setShowInactive(false); }}>Agotados</button>
        <button className={`chip ${showInactive ? 'active' : ''}`} onClick={() => { setShowInactive(true); setStock('all'); }}>Inactivos</button>
      </div>
      {data && data.categories.length > 0 && (
        <div className="chips">
          <button className={`chip ${!categoryId ? 'active' : ''}`} onClick={() => setCategory(null)}>Todas las categorías</button>
          {data.categories.map((c) => (
            <button key={c.id} className={`chip ${categoryId === c.id ? 'active' : ''}`} onClick={() => setCategory(c.id)}>
              {c.name} ({c.product_count})
            </button>
          ))}
        </div>
      )}

      {loading && !data ? (
        <Spinner />
      ) : error ? (
        <ErrorBox onRetry={reload} />
      ) : data && data.products.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={<Package size={40} />}
            title={search || categoryId || stock !== 'all' || showInactive ? 'No se encontraron productos' : 'Aún no tienes productos'}
            text={search || categoryId || stock !== 'all' || showInactive ? 'Prueba con otra búsqueda o cambia los filtros.' : 'Registra tu primer producto para comenzar a vender y controlar tu inventario.'}
            action={!search && !categoryId && stock === 'all' && !showInactive ? (
              <Button icon={<Plus size={20} />} onClick={() => navigate('/products/new')}>Registrar producto</Button>
            ) : undefined}
          />
        </div>
      ) : (
        <div className="card" style={{ padding: '4px 14px' }}>
          <div className="list">
            {data?.products.map((p) => (
              <Link key={p.id} to={`/products/${p.id}`} className="list-item tappable">
                <Thumb path={p.image_path} fallback={<Package size={22} />} />
                <div className="grow">
                  <div className="item-title">{p.name}</div>
                  <div className="item-sub">{[p.category_name, p.barcode ?? p.internal_code].filter(Boolean).join(' · ') || 'Sin código'}</div>
                </div>
                <div className="item-end">
                  <div className="price">{money(p.sale_price)}</div>
                  {showInactive ? <Badge tone="gray">Inactivo</Badge> : <StockBadge stock={p.stock} min={p.min_stock} unit={p.unit} />}
                </div>
              </Link>
            ))}
          </div>
        </div>
      )}

      <Button className="fab" icon={<Plus size={22} />} onClick={() => navigate('/products/new')}>
        Nuevo
      </Button>
    </>
  );
}
