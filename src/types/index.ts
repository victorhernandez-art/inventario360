export type Status = 'active' | 'inactive';

export type UnitType = 'piece' | 'pack' | 'box' | 'kg' | 'liter' | 'meter';

export type PaymentMethod = 'cash' | 'transfer' | 'card' | 'other';

export type SaleStatus = 'completed' | 'cancelled';

export type MovementType =
  | 'initial_stock'
  | 'purchase_in'
  | 'manual_in'
  | 'manual_out'
  | 'sale_out'
  | 'return_in'
  | 'adjustment_in'
  | 'adjustment_out'
  | 'sale_cancel_reversal';

export type CodeType =
  | 'EAN13'
  | 'EAN8'
  | 'UPCA'
  | 'UPCE'
  | 'CODE128'
  | 'CODE39'
  | 'QR'
  | 'INTERNAL'
  | 'OTHER';

export interface Business {
  id: string;
  name: string;
  owner: string | null;
  phone: string | null;
  address: string | null;
  bank_name: string | null;
  bank_account: string | null;
  bank_holder: string | null;
  logo_path: string | null;
  currency: string;
  status: Status;
  is_demo: number;
  last_folio: number;
  created_at: string;
  updated_at: string;
}

export interface BusinessInput {
  name: string;
  owner?: string;
  phone?: string;
  address?: string;
  bank_name?: string;
  bank_account?: string;
  bank_holder?: string;
  currency?: string;
  logo_path?: string | null;
}

export interface BusinessOverview extends Business {
  product_count: number;
  sales_count: number;
}

export interface Category {
  id: string;
  business_id: string;
  name: string;
  description: string | null;
  status: Status;
  created_at: string;
  updated_at: string;
}

export interface CategoryWithCount extends Category {
  product_count: number;
}

export interface Product {
  id: string;
  business_id: string;
  category_id: string | null;
  category_name?: string | null;
  name: string;
  description: string | null;
  barcode: string | null;
  internal_code: string | null;
  own_qr_code: string;
  cost_price: number;
  sale_price: number;
  stock: number;
  min_stock: number;
  unit: UnitType;
  image_path: string | null;
  status: Status;
  created_at: string;
  updated_at: string;
}

export interface ProductBarcode {
  id: string;
  business_id: string;
  product_id: string;
  code: string;
  code_type: CodeType;
  status: Status;
  created_at: string;
}

export interface ProductInput {
  name: string;
  description?: string;
  category_id?: string | null;
  barcode?: string;
  internal_code?: string;
  cost_price: number;
  sale_price: number;
  stock?: number;
  min_stock?: number;
  unit: UnitType;
  image_path?: string | null;
  extra_codes?: string[];
}

export type StockFilter = 'all' | 'low' | 'out';

export interface ProductFilters {
  search?: string;
  categoryId?: string | null;
  stock?: StockFilter;
  status?: Status | 'all';
  limit?: number;
  offset?: number;
}

export interface InventoryMovement {
  id: string;
  business_id: string;
  product_id: string;
  product_name?: string;
  movement_type: MovementType;
  quantity: number;
  previous_stock: number;
  resulting_stock: number;
  reference_id: string | null;
  notes: string | null;
  created_at: string;
}

export interface Sale {
  id: string;
  business_id: string;
  folio: string;
  client_request_id: string | null;
  subtotal: number;
  discount: number;
  total: number;
  payment_method: PaymentMethod | 'mixed';
  amount_received: number;
  change_amount: number;
  status: SaleStatus;
  cancellation_reason: string | null;
  cancelled_at: string | null;
  notes: string | null;
  sale_date: string;
  created_at: string;
}

export interface SaleDetail {
  id: string;
  business_id: string;
  sale_id: string;
  product_id: string;
  product_name: string;
  product_code: string | null;
  unit: UnitType;
  quantity: number;
  unit_cost: number;
  unit_price: number;
  discount: number;
  subtotal: number;
  total: number;
  cost_total: number;
}

export interface SalePayment {
  id: string;
  business_id: string;
  sale_id: string;
  payment_method: PaymentMethod;
  amount: number;
  created_at: string;
}

export interface Customer {
  id: string;
  business_id: string;
  name: string;
  department: string | null;
  phone: string | null;
  notes: string | null;
  status: Status;
  created_at: string;
  updated_at: string;
}

export interface CustomerPayment {
  id: string;
  business_id: string;
  customer_id: string;
  amount: number;
  payment_method: PaymentMethod;
  notes: string | null;
  status: 'active' | 'void';
  void_reason: string | null;
  voided_at: string | null;
  client_request_id: string | null;
  created_at: string;
}

/** Parte de una venta que quedó a crédito. */
export interface SaleCredit {
  customer_id: string;
  customer_name: string;
  amount: number;
}

export interface SaleWithDetails {
  sale: Sale;
  details: SaleDetail[];
  payments: SalePayment[];
  credit: SaleCredit | null;
}

export interface DateRange {
  from: string;
  to: string;
}
