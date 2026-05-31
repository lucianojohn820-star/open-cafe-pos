export type Product = {
  id: string;
  store_id?: string; // NEW: Added for Multi-Tenancy
  name: string;
  category: string;
  price: number;
  stock: number;
  initial_stock?: number; // NEW: Added to fix the red line!
  is_active: boolean;
  created_at: string;
};

export type Order = {
  id: string;
  store_id?: string; // NEW: Added for Multi-Tenancy
  cashier_id?: string;
  total_amount: number;
  payment_method: 'Cash' | 'GCash';
  payment_reference?: string;
  status: 'pending' | 'completed' | 'voided';
  created_at: string;
};

export type OrderItem = {
  id: string;
  store_id?: string; // NEW: Added for Multi-Tenancy
  order_id: string;
  product_id: string;
  quantity: number;
  price_at_time: number;
  created_at: string;
};

// Joined type for the POS interface
export type CartItem = Product & {
  cart_quantity: number;
  is_pre_deducted?: boolean; 
};