import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Package, Plus, ScanLine, ShoppingCart } from 'lucide-react';
import { useApp, useBusiness } from '../../contexts/AppContext';
import { useMoney } from '../../hooks/useMoney';
import { findByCode } from '../../services/products/productService';
import type { CodeType, Product } from '../../types';
import { ScannerOverlay } from '../../components/modals/ScannerOverlay';
import { Thumb } from '../../components/common/Thumb';
import { Button } from '../../components/common/Button';
import { Badge, EmptyState } from '../../components/common/Feedback';
import { StockBadge } from '../Products/Products';
import { PageHeader } from '../../components/common/Layout';

type Result =
  | { kind: 'found'; product: Product }
  | { kind: 'not_found'; code: string; type: CodeType }
  | { kind: 'other_business'; code: string }
  | null;

/** Escáner de consulta: busca el código en el negocio activo y ofrece acciones sobre el producto. */
export default function ScannerPage() {
  const { db, reportError } = useApp();
  const business = useBusiness();
  const money = useMoney();
  const navigate = useNavigate();
  const [open, setOpen] = useState(true);
  const [result, setResult] = useState<Result>(null);

  const handle = async (code: string, type: CodeType) => {
    try {
      const found = await findByCode(db, business.id, code);
      if (found.kind === 'found') setResult({ kind: 'found', product: found.product });
      else if (found.kind === 'other_business') setResult({ kind: 'other_business', code });
      else setResult({ kind: 'not_found', code, type });
    } catch (err) {
      reportError(err, 'scan-lookup');
    }
  };

  return (
    <>
      <PageHeader title="Escáner de códigos" backTo="/" />
      <div className="card">
        <EmptyState
          icon={<ScanLine size={40} />}
          title="Escanea un producto"
          text="Apunta la cámara a un código de barras o QR de tu negocio para ver el producto, venderlo o registrarlo."
          action={<Button icon={<ScanLine size={20} />} onClick={() => setOpen(true)}>Abrir escáner</Button>}
        />
      </div>

      {open && (
        <ScannerOverlay title="Escanear código" onCode={handle} onClose={() => { setOpen(false); setResult(null); }}>
          {result && (
            <div className="scan-result">
              {result.kind === 'found' && (
                <>
                  <div className="row">
                    <Thumb path={result.product.image_path} fallback={<Package size={22} />} />
                    <div className="grow">
                      <div className="item-title">{result.product.name}</div>
                      <div className="item-sub">{money(result.product.sale_price)}</div>
                    </div>
                    <StockBadge stock={result.product.stock} min={result.product.min_stock} unit={result.product.unit} />
                  </div>
                  <div className="row mt">
                    <Button small className="grow" variant="secondary" onClick={() => navigate(`/products/${result.product.id}`)}>Ver producto</Button>
                    <Button small className="grow" icon={<ShoppingCart size={18} />} onClick={() => navigate(`/sales/new?add=${result.product.id}`)} disabled={result.product.status !== 'active'}>Vender</Button>
                  </div>
                </>
              )}
              {result.kind === 'not_found' && (
                <>
                  <div className="bold">Código no registrado</div>
                  <div className="muted small">El código <strong>{result.code}</strong> no existe en {business.name}.</div>
                  <Button small block className="mt" icon={<Plus size={18} />} onClick={() => navigate(`/products/new?code=${encodeURIComponent(result.code)}&type=${result.type}`)}>
                    Registrar producto con este código
                  </Button>
                </>
              )}
              {result.kind === 'other_business' && (
                <>
                  <div className="bold">Este QR pertenece a otro negocio</div>
                  <div className="muted small">Cambia al negocio correspondiente para usarlo. <Badge tone="orange">{business.name}</Badge> es el negocio activo.</div>
                </>
              )}
            </div>
          )}
        </ScannerOverlay>
      )}
    </>
  );
}
