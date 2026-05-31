'use client';

import { Suspense, useEffect, useState, useMemo, useCallback } from 'react';
import { useSearchParams } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { Product } from '@/types/database';
import { formatCurrency } from '@/lib/utils';
import { 
  Coffee, ShoppingBag, Plus, Minus, CheckCircle, Search, Filter, 
  X, ShoppingCart, AlertTriangle, ImageOff, Loader2 
} from 'lucide-react';

// ---------- Types ----------
type CartItem = Product & { cart_quantity: number };

function CustomerOrderFlow() {
  const searchParams = useSearchParams();
  const tableNumber = searchParams.get('table') || 'Takeout';
  const storeId = searchParams.get('store'); // Passed from QR or link

  const [products, setProducts] = useState<Product[]>([]);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [orderComplete, setOrderComplete] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [activeCategory, setActiveCategory] = useState<string>('All');
  const [bannerUrl, setBannerUrl] = useState<string | null>(null);
  const [cartOpen, setCartOpen] = useState(false);

  // Fetch store banner
  useEffect(() => {
    if (!storeId) return;
    supabase
      .from('store_settings')
      .select('setting_text')
      .eq('store_id', storeId)
      .eq('setting_key', 'store_banner')
      .maybeSingle()
      .then(({ data }) => {
        if (data?.setting_text) setBannerUrl(data.setting_text);
      })
      .catch(() => {});
  }, [storeId]);

  // Fetch products filtered by store and active
  useEffect(() => {
    async function fetchMenu() {
      setLoading(true);
      let query = supabase
        .from('products')
        .select('*')
        .eq('is_active', true)
        .order('category', { ascending: true })
        .order('name', { ascending: true });
      
      if (storeId) query = query.eq('store_id', storeId);
      
      const { data, error } = await query;
      if (!error) setProducts(data || []);
      setLoading(false);
    }
    fetchMenu();
  }, [storeId]);

  // Derive categories
  const categories = useMemo(() => {
    const cats = new Set(products.map(p => p.category));
    return ['All', ...Array.from(cats).sort()];
  }, [products]);

  // Filter products by search and category
  const filteredProducts = useMemo(() => {
    return products.filter(p => {
      const matchesSearch = p.name.toLowerCase().includes(searchTerm.toLowerCase());
      const matchesCategory = activeCategory === 'All' || p.category === activeCategory;
      return matchesSearch && matchesCategory;
    });
  }, [products, searchTerm, activeCategory]);

  // Cart helpers
  const updateCart = (product: Product, delta: number) => {
    if (product.stock <= 0) return;
    setCart((prev) => {
      const existing = prev.find((item) => item.id === product.id);
      if (existing) {
        const newQty = existing.cart_quantity + delta;
        if (newQty > product.stock) return prev; // Can't exceed stock
        if (newQty <= 0) return prev.filter((item) => item.id !== product.id);
        return prev.map((item) =>
          item.id === product.id ? { ...item, cart_quantity: newQty } : item
        );
      }
      if (delta > 0) return [...prev, { ...product, cart_quantity: 1 }];
      return prev;
    });
  };

  const removeItem = (productId: string) => {
    setCart(prev => prev.filter(item => item.id !== productId));
  };

  const cartTotal = cart.reduce((sum, item) => sum + item.price * item.cart_quantity, 0);
  const cartItemCount = cart.reduce((sum, item) => sum + item.cart_quantity, 0);

  const submitOrder = async () => {
    if (cart.length === 0) return;
    setIsSubmitting(true);
    try {
      const newOrderId = crypto.randomUUID();
      const { data: order, error: orderError } = await supabase
        .from('orders')
        .insert({
          id: newOrderId,
          store_id: storeId,
          total_amount: cartTotal,
          payment_method: 'Cash',
          status: 'pending',
          payment_reference: `Table: ${tableNumber}`,
        })
        .select()
        .single();

      if (orderError) throw orderError;

      const orderItems = cart.map(item => ({
        id: crypto.randomUUID(),
        order_id: order.id,
        product_id: item.id,
        quantity: item.cart_quantity,
        price_at_time: item.price,
      }));

      const { error: itemsError } = await supabase.from('order_items').insert(orderItems);
      if (itemsError) throw itemsError;

      // Update stock
      for (const item of cart) {
        const { error: stockError } = await supabase
          .from('products')
          .update({ stock: item.stock - item.cart_quantity })
          .eq('id', item.id);
        if (stockError) console.error('Stock update failed', stockError);
      }

      setOrderComplete(true);
    } catch (error) {
      console.error('Submission failed', error);
      alert('Failed to submit order. Please try again or order at the counter.');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (orderComplete) {
    return (
      <div className="min-h-screen bg-gradient-to-b from-blue-50 to-white flex flex-col items-center justify-center p-6 text-center">
        <div className="animate-bounce mb-6">
          <CheckCircle className="w-24 h-24 text-green-500 drop-shadow-lg" />
        </div>
        <h1 className="text-4xl font-black text-gray-900 mb-2">Order Received!</h1>
        <p className="text-gray-600 mb-8 max-w-sm">
          Please proceed to the counter to pay and pick up your order.
        </p>
        <div className="bg-white p-6 rounded-2xl shadow-xl border border-gray-100 w-full max-w-xs">
          <p className="text-sm text-gray-500 mb-1">Table / Location</p>
          <p className="text-3xl font-black text-gray-900">{tableNumber}</p>
        </div>
        <button
          onClick={() => {
            setOrderComplete(false);
            setCart([]);
          }}
          className="mt-6 text-blue-600 font-bold hover:underline"
        >
          Order Again
        </button>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 pb-32">
      {/* Header */}
      <header className="bg-white shadow-sm sticky top-0 z-30">
        {bannerUrl && (
          <div className="w-full h-32 md:h-48 overflow-hidden">
            <img 
              src={bannerUrl} 
              alt="Store Banner" 
              className="w-full h-full object-cover"
            />
          </div>
        )}
        <div className="p-4 flex justify-between items-center max-w-2xl mx-auto">
          <div>
            <h1 className="text-xl font-black tracking-tight text-gray-900">
              COFFEE<span className="text-blue-600">MENU</span>
            </h1>
            <p className="text-sm text-gray-500">Table: {tableNumber}</p>
          </div>
          <button
            onClick={() => setCartOpen(!cartOpen)}
            className="relative p-2 rounded-xl bg-gray-100 hover:bg-gray-200 transition-colors"
            aria-label="Cart"
          >
            <ShoppingCart className="w-6 h-6 text-gray-700" />
            {cartItemCount > 0 && (
              <span className="absolute -top-1 -right-1 bg-blue-600 text-white text-xs font-bold rounded-full w-5 h-5 flex items-center justify-center">
                {cartItemCount}
              </span>
            )}
          </button>
        </div>
      </header>

      {/* Search & Categories */}
      <div className="sticky top-[80px] md:top-[96px] z-20 bg-white/95 backdrop-blur border-b border-gray-200">
        <div className="max-w-2xl mx-auto p-4">
          {/* Search Bar */}
          <div className="relative mb-3">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
            <input
              type="text"
              placeholder="Search menu..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-10 pr-4 py-3 bg-gray-100 border border-gray-200 rounded-xl outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white transition text-gray-900 font-medium"
            />
          </div>
          {/* Category Pills */}
          <div className="flex gap-2 overflow-x-auto pb-2 scrollbar-hide">
            {categories.map(cat => (
              <button
                key={cat}
                onClick={() => setActiveCategory(cat)}
                className={`px-4 py-2 rounded-full text-sm font-bold whitespace-nowrap transition-colors ${
                  activeCategory === cat
                    ? 'bg-blue-600 text-white shadow-md'
                    : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Product Grid / List */}
      <main className="max-w-2xl mx-auto p-4">
        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 animate-pulse">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="bg-white rounded-2xl p-4 h-32 border border-gray-100">
                <div className="h-4 bg-gray-200 rounded w-3/4 mb-2"></div>
                <div className="h-3 bg-gray-100 rounded w-1/2"></div>
                <div className="mt-4 h-8 bg-gray-100 rounded w-1/3"></div>
              </div>
            ))}
          </div>
        ) : filteredProducts.length === 0 ? (
          <div className="text-center py-12 text-gray-500">
            <Filter className="w-12 h-12 mx-auto mb-4 text-gray-300" />
            {searchTerm ? 'No items match your search.' : 'No products available at the moment.'}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {filteredProducts.map(product => {
              const cartItem = cart.find(item => item.id === product.id);
              const qty = cartItem?.cart_quantity || 0;
              const isOutOfStock = product.stock <= 0;

              return (
                <div
                  key={product.id}
                  className={`bg-white rounded-2xl shadow-sm border overflow-hidden transition-all ${
                    isOutOfStock ? 'opacity-60 grayscale' : 'hover:shadow-md'
                  }`}
                >
                  {/* Product Image */}
                  {product.image_url ? (
                    <div className="w-full h-32 bg-gray-100">
                      <img
                        src={product.image_url}
                        alt={product.name}
                        className="w-full h-full object-cover"
                        onError={(e) => {
                          (e.target as HTMLImageElement).src = '';
                          (e.target as HTMLImageElement).style.display = 'none';
                        }}
                      />
                    </div>
                  ) : (
                    <div className="w-full h-32 bg-gray-100 flex items-center justify-center">
                      <ImageOff className="w-8 h-8 text-gray-300" />
                    </div>
                  )}

                  <div className="p-4 flex flex-col h-full">
                    <div className="flex-1">
                      <h3 className="font-bold text-gray-900 text-lg leading-tight line-clamp-2">
                        {product.name}
                      </h3>
                      <p className="text-xs text-gray-500 mt-1 bg-gray-100 inline-block px-2 py-0.5 rounded-full">
                        {product.category}
                      </p>
                      {isOutOfStock ? (
                        <div className="flex items-center gap-1 mt-2 text-red-500 font-bold text-sm">
                          <AlertTriangle className="w-4 h-4" /> Sold Out
                        </div>
                      ) : product.stock < 5 && (
                        <p className="text-xs text-orange-600 mt-1">Only {product.stock} left</p>
                      )}
                    </div>
                    <div className="mt-3 flex items-center justify-between">
                      <span className="text-xl font-black text-blue-600">
                        {formatCurrency(product.price)}
                      </span>
                      {!isOutOfStock && (
                        <div className="flex items-center bg-gray-50 rounded-xl border border-gray-200 p-1">
                          <button
                            onClick={() => updateCart(product, -1)}
                            disabled={qty === 0}
                            className="p-1.5 text-gray-600 hover:bg-white rounded-lg disabled:opacity-30 transition"
                          >
                            <Minus className="w-4 h-4" />
                          </button>
                          <span className="w-8 text-center font-bold text-gray-900 select-none">
                            {qty}
                          </span>
                          <button
                            onClick={() => updateCart(product, 1)}
                            disabled={qty >= product.stock}
                            className="p-1.5 text-gray-600 hover:bg-white rounded-lg disabled:opacity-30 transition"
                          >
                            <Plus className="w-4 h-4" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>

      {/* Cart Overlay (bottom sheet on mobile) */}
      {cartOpen && cart.length > 0 && (
        <div className="fixed inset-0 z-40 bg-black/50 flex items-end sm:items-center justify-center" onClick={() => setCartOpen(false)}>
          <div
            className="bg-white w-full max-w-md rounded-t-3xl sm:rounded-3xl p-6 shadow-2xl animate-in slide-in-from-bottom duration-300 max-h-[80vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-between items-center mb-4">
              <h2 className="text-xl font-black flex items-center gap-2">
                <ShoppingCart className="w-6 h-6" /> Your Order
              </h2>
              <button onClick={() => setCartOpen(false)} className="p-2 rounded-full hover:bg-gray-100">
                <X className="w-5 h-5" />
              </button>
            </div>
            {/* Cart Items */}
            <div className="space-y-3 mb-6">
              {cart.map(item => (
                <div key={item.id} className="flex justify-between items-center bg-gray-50 rounded-xl p-3">
                  <div className="flex-1">
                    <p className="font-bold text-gray-900">{item.name}</p>
                    <p className="text-sm text-gray-500">
                      {formatCurrency(item.price)} × {item.cart_quantity}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-black text-gray-900">
                      {formatCurrency(item.price * item.cart_quantity)}
                    </span>
                    <button
                      onClick={() => removeItem(item.id)}
                      className="p-1 text-red-500 hover:bg-red-50 rounded-lg"
                    >
                      <TrashIcon className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
            {/* Total & Checkout */}
            <div className="border-t pt-4">
              <div className="flex justify-between text-lg font-bold mb-4">
                <span>Total</span>
                <span className="text-blue-600">{formatCurrency(cartTotal)}</span>
              </div>
              <button
                onClick={submitOrder}
                disabled={isSubmitting}
                className="w-full bg-blue-600 hover:bg-blue-700 text-white font-bold py-4 rounded-xl flex items-center justify-center transition-colors disabled:opacity-70 shadow-lg"
              >
                {isSubmitting ? (
                  <Loader2 className="w-5 h-5 mr-2 animate-spin" />
                ) : (
                  <ShoppingBag className="w-5 h-5 mr-2" />
                )}
                {isSubmitting ? 'Placing Order...' : 'Place Order'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Floating Cart Button (when cart has items but overlay closed) */}
      {cart.length > 0 && !cartOpen && (
        <div className="fixed bottom-6 right-6 z-20 sm:hidden">
          <button
            onClick={() => setCartOpen(true)}
            className="bg-blue-600 text-white w-16 h-16 rounded-full shadow-xl flex items-center justify-center relative"
          >
            <ShoppingCart className="w-7 h-7" />
            <span className="absolute -top-2 -right-2 bg-red-500 text-white text-xs font-bold rounded-full w-6 h-6 flex items-center justify-center">
              {cartItemCount}
            </span>
          </button>
        </div>
      )}

      {/* Desktop Sticky Cart Summary (non-modal) */}
      {cart.length > 0 && (
        <div className="hidden sm:block fixed bottom-0 left-0 right-0 bg-white border-t border-gray-200 shadow-[0_-10px_20px_-5px_rgba(0,0,0,0.1)] z-20 p-4">
          <div className="max-w-2xl mx-auto flex items-center justify-between">
            <div>
              <span className="text-gray-500 text-sm">
                {cartItemCount} item{cartItemCount !== 1 ? 's' : ''}
              </span>
              <p className="text-2xl font-black text-gray-900">{formatCurrency(cartTotal)}</p>
            </div>
            <button
              onClick={submitOrder}
              disabled={isSubmitting}
              className="bg-blue-600 hover:bg-blue-700 text-white font-bold py-3 px-8 rounded-xl flex items-center justify-center transition-colors disabled:opacity-70 shadow-lg"
            >
              {isSubmitting ? (
                <Loader2 className="w-5 h-5 mr-2 animate-spin" />
              ) : (
                <ShoppingBag className="w-5 h-5 mr-2" />
              )}
              {isSubmitting ? 'Placing...' : 'Place Order'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// Simple trash icon fallback
const TrashIcon = ({ className }: { className?: string }) => (
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className}>
    <polyline points="3 6 5 6 21 6" />
    <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
    <path d="M10 11v6" />
    <path d="M14 11v6" />
    <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
  </svg>
);

export default function CustomerPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <Loader2 className="w-10 h-10 animate-spin text-blue-600" />
      </div>
    }>
      <CustomerOrderFlow />
    </Suspense>
  );
}