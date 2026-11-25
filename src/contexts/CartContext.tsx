import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Product, UnitType } from '../types';
import { computeCart, type CartTotals } from '../services/sales/cart';
import { uuid } from '../utils/ids';
import { useApp } from './AppContext';

export interface CartItem {
  productId: string;
  name: string;
  unit: UnitType;
  unitPrice: number;
  quantity: number;
  discount: number;
  stock: number;
  imagePath: string | null;
}

interface CartContextValue {
  items: CartItem[];
  generalDiscount: number;
  requestId: string;
  totals: CartTotals | null;
  totalsError: string | null;
  add: (product: Product, quantity?: number) => void;
  setQuantity: (productId: string, quantity: number) => void;
  setDiscount: (productId: string, discount: number) => void;
  setGeneralDiscount: (discount: number) => void;
  remove: (productId: string) => void;
  clear: () => void;
  /** Renueva el identificador de solicitud tras confirmar una venta. */
  newRequest: () => void;
}

const CartContext = createContext<CartContextValue | null>(null);

export function useCart(): CartContextValue {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart debe usarse dentro de CartProvider');
  return ctx;
}

/** Carrito en memoria (dato transitorio); se vacía al cambiar de negocio. */
export function CartProvider({ children }: { children: ReactNode }) {
  const { active } = useApp();
  const [items, setItems] = useState<CartItem[]>([]);
  const [generalDiscount, setGeneralDiscount] = useState(0);
  const [requestId, setRequestId] = useState(() => uuid());

  useEffect(() => {
    setItems([]);
    setGeneralDiscount(0);
    setRequestId(uuid());
  }, [active?.id]);

  const add = useCallback((product: Product, quantity = 1) => {
    setItems((prev) => {
      const existing = prev.find((i) => i.productId === product.id);
      if (existing) {
        return prev.map((i) => (i.productId === product.id ? { ...i, quantity: Math.round((i.quantity + quantity) * 1000) / 1000, stock: product.stock } : i));
      }
      return [
        ...prev,
        {
          productId: product.id,
          name: product.name,
          unit: product.unit,
          unitPrice: product.sale_price,
          quantity,
          discount: 0,
          stock: product.stock,
          imagePath: product.image_path,
        },
      ];
    });
  }, []);

  const setQuantity = useCallback((productId: string, quantity: number) => {
    setItems((prev) => prev.map((i) => (i.productId === productId ? { ...i, quantity } : i)));
  }, []);

  const setDiscount = useCallback((productId: string, discount: number) => {
    setItems((prev) => prev.map((i) => (i.productId === productId ? { ...i, discount } : i)));
  }, []);

  const remove = useCallback((productId: string) => setItems((prev) => prev.filter((i) => i.productId !== productId)), []);

  const clear = useCallback(() => {
    setItems([]);
    setGeneralDiscount(0);
  }, []);

  const newRequest = useCallback(() => setRequestId(uuid()), []);

  const { totals, totalsError } = useMemo(() => {
    try {
      return {
        totals: computeCart(
          items.map((i) => ({ productId: i.productId, name: i.name, unit: i.unit, quantity: i.quantity, unitPrice: i.unitPrice, discount: i.discount })),
          generalDiscount,
        ),
        totalsError: null,
      };
    } catch (err) {
      return { totals: null, totalsError: err instanceof Error ? err.message : 'Revisa los datos de la venta.' };
    }
  }, [items, generalDiscount]);

  const value = useMemo(
    () => ({ items, generalDiscount, requestId, totals, totalsError, add, setQuantity, setDiscount, setGeneralDiscount, remove, clear, newRequest }),
    [items, generalDiscount, requestId, totals, totalsError, add, setQuantity, setDiscount, remove, clear, newRequest],
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}
