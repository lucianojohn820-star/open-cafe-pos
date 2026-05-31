'use client';

import { useEffect, useState, Suspense, useMemo, useCallback } from 'react';
import { useSearchParams } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { formatCurrency } from '@/lib/utils';
import { 
  Coffee, Search, Plus, Minus, CheckCircle2, Utensils, ShoppingBag, 
  ShoppingCart, ArrowRight, AlertTriangle, ImageOff, Loader2, X 
} from 'lucide-react';
import { Product } from '@/types/database';

function MenuContent() {
  const searchParams = useSearchParams();
  const storeId = searchParams.get('store');

  const [products, setProducts] = useState<Product[]>([]);
  const [isOrderingEnabled, setIsOrderingEnabled] = useState(true);
  const [bannerUrl, setBannerUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<string>('All');
  
  const [cart, setCart] = useState<(Product & { quantity: number })[]>([]);
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [placedOrderId, setPlacedOrderId] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [orderType, setOrderType] = useState<'Dine In' | 'Take Out'>('Dine In');
  const [toast, setToast] = useState<string | null>(null);
  const [imageErrors, setImageErrors] = useState<Set<string>>(new Set());

  const showToast = useCallback((message: string) => {
    setToast(message);
    setTimeout(() => setToast(null), 3000);
  }, []);

  const fetchMenuData = useCallback(async () => {
    if (!storeId) return;
    setLoading(true);
    try {
      const [productRes, orderSettingRes, bannerRes] = await Promise.all([
        supabase
          .from('products')
          .select('*')
          .eq('store_id', storeId)
          .eq('is_active', true)
          .order('category', { ascending: true })
          .order('name', { ascending: true }),
        supabase
          .from('store_settings')
          .select('setting_value')
          .eq('store_id', storeId)
          .eq('setting_key', 'qr_ordering_enabled')
          .maybeSingle(),
        supabase
          .from('store_settings')
          .select('setting_text')
          .eq('store_id', storeId)
          .eq('setting_key', 'store_banner')
          .maybeSingle()
      ]);

      if (productRes.data) {
        setProducts(productRes.data);
        // Adjust cart quantities if stock changed
        setCart(prev =>
          prev
            .map(item => {
              const updated = productRes.data.find(p => p.id === item.id);
              if (!updated) return null;
              return { ...item, quantity: Math.min(item.quantity, updated.stock) };
            })
            .filter(Boolean) as (Product & { quantity: number })[]
        );
      }

      if (orderSettingRes.data) {
        setIsOrderingEnabled(orderSettingRes.data.setting_value);
      }

      if (bannerRes.data?.setting_text) {
        setBannerUrl(bannerRes.data.setting_text);
      } else {
        setBannerUrl(null);
      }
    } catch (err) {
      console.error('Menu fetch error:', err);
    } finally {
      setLoading(false);
    }
  }, [storeId]);

  useEffect(() => {
    fetchMenuData();

    // Real-time subscription to product/stock changes
    const channel = supabase
      .channel(`menu-updates-${storeId || 'global'}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'products', filter: storeId ? `store_id=eq.${storeId}` : undefined },
        () => fetchMenuData()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'store_settings', filter: storeId ? `store_id=eq.${storeId}` : undefined },
        () => fetchMenuData()
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [fetchMenuData, storeId]);

  // Cart manipulation
  const updateCartQuantity = (product: Product, delta: number) => {
    setCart(prev => {
      const existing = prev.find(item => item.id === product.id);
      if (existing) {
        const newQuantity = existing.quantity + delta;
        if (newQuantity > product.stock) {
          showToast(`Only ${product.stock} left in stock`);
          return prev;
        }
        if (newQuantity <= 0) return prev.filter(item => item.id !== product.id);
        return prev.map(item => item.id === product.id ? { ...item, quantity: newQuantity } : item);
      }
      if (delta > 0 && product.stock > 0) {
        return [...prev, { ...product, quantity: 1 }];
      }
      return prev;
    });
  };

  const removeFromCart = (productId: string) => {
    setCart(prev => prev.filter(item => item.id !== productId));
  };

  const cartTotal = useMemo(() => cart.reduce((sum, item) => sum + item.price * item.quantity, 0), [cart]);
  const cartItemCount = useMemo(() => cart.reduce((sum, item) => sum + item.quantity, 0), [cart]);

  const placeOrder = async () => {
    if (cart.length === 0 || !storeId) return;
    setIsSubmitting(true);
    try {
      const newOrderId = crypto.randomUUID();
      const { error: orderError } = await supabase.from('orders').insert({
        id: newOrderId,
        store_id: storeId,
        total_amount: cartTotal,
        payment_method: 'Cash',
        status: 'pending',
        order_type: orderType,
      });
      if (orderError) throw orderError;

      const orderItems = cart.map(item => ({
        id: crypto.randomUUID(),
        order_id: newOrderId,
        product_id: item.id,
        quantity: item.quantity,
        price_at_time: item.price,
      }));
      const { error: itemsError } = await supabase.from('order_items').insert(orderItems);
      if (itemsError) throw itemsError;

      // Update stock locally
      setProducts(prev =>
        prev.map(p => {
          const cartItem = cart.find(c => c.id === p.id);
          return cartItem ? { ...p, stock: p.stock - cartItem.quantity } : p;
        })
      );

      setPlacedOrderId(newOrderId.split('-')[0].toUpperCase());
      setCart([]);
      setIsCartOpen(false);
      showToast('Order placed successfully!');
    } catch (err: any) {
      showToast(err.message || 'Failed to place order');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Derived data
  const filteredProducts = useMemo(() => {
    return products.filter(p => p.name.toLowerCase().includes(searchQuery.toLowerCase()));
  }, [products, searchQuery]);

  const categories = useMemo(() => {
    return ['All', ...Array.from(new Set(products.map(p => p.category)))];
  }, [products]);

  const displayedProducts = useMemo(() => {
    if (activeCategory === 'All') return filteredProducts;
    return filteredProducts.filter(p => p.category === activeCategory);
  }, [filteredProducts, activeCategory]);

  const handleImageError = (productId: string) => {
    setImageErrors(prev => new Set(prev).add(productId));
  };

  // Invalid store
  if (!storeId) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center p-4">
        <div className="bg-white rounded-3xl shadow-xl p-8 max-w-md text-center">
          <AlertTriangle className="w-16 h-16 text-red-500 mx-auto mb-4" />
          <h1 className="text-2xl font-black text-gray-900 mb-2">Invalid QR Code</h1>
          <p className="text-gray-500 font-medium">
            Please scan the QR code on your table to view the correct menu.
          </p>
        </div>
      </div>
    );
  }

  // Order success screen
  if (placedOrderId) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center p-4">
        <div className="bg-white rounded-3xl shadow-xl p-6 md:p-10 max-w-md w-full text-center animate-in zoom-in-95 duration-300">
          <div className="w-20 h-20 mx-auto mb-6 bg-green-100 rounded-full flex items-center justify-center">
            <CheckCircle2 className="w-10 h-10 text-green-600" />
          </div>
          <h1 className="text-2xl md:text-3xl font-black text-gray-900 mb-2">Order Placed!</h1>
          <p className="text-gray-500 mb-6">Show this number at the counter to pay.</p>
          <div className="bg-gray-100 rounded-2xl p-5 mb-6">
            <span className="text-xs font-bold text-gray-400 uppercase tracking-wider">Order Number</span>
            <div className="text-4xl md:text-5xl font-black text-blue-600 break-all mt-1">
              {placedOrderId}
            </div>
          </div>
          <button
            onClick={() => setPlacedOrderId(null)}
            className="w-full bg-gray-900 hover:bg-gray-800 text-white font-bold py-3 rounded-xl transition-colors"
          >
            Start New Order
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 pb-32 selection:bg-blue-100">
      {/* Toast */}
      {toast && (
        <div className="fixed top-4 right-4 z-50 bg-gray-900 text-white px-4 py-3 rounded-xl shadow-lg font-medium text-sm animate-in slide-in-from-right duration-300 flex items-center gap-2">
          {toast}
          <button onClick={() => setToast(null)}>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Banner */}
      {bannerUrl && (
        <div className="relative w-full h-48 md:h-64 overflow-hidden">
          <img
            src={bannerUrl}
            alt="Store banner"
            className="w-full h-full object-cover"
            onError={() => setBannerUrl(null)}
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/30 to-transparent" />
        </div>
      )}

      {/* Header & Filters */}
      <header className="sticky top-0 z-20 bg-white/90 backdrop-blur-xl border-b border-gray-200/60 shadow-sm">
        <div className="max-w-7xl mx-auto px-4 py-4">
          <div className="flex justify-between items-center mb-4">
            <div className="flex items-center gap-3">
              <div className="bg-blue-600 text-white p-2.5 rounded-2xl shadow-lg">
                <Coffee className="w-6 h-6" />
              </div>
              <div>
                <h1 className="text-xl font-black text-gray-900 leading-none">Our Menu</h1>
                <p className="text-xs text-gray-500 font-medium">Order & Pay at Counter</p>
              </div>
            </div>
            {/* Desktop cart button */}
            <button
              onClick={() => setIsCartOpen(true)}
              className="hidden md:flex items-center gap-2 bg-gray-100 hover:bg-gray-200 rounded-xl px-4 py-2 font-bold transition-colors"
            >
              <ShoppingCart className="w-5 h-5" />
              Cart ({cartItemCount})
            </button>
          </div>

          {/* Search */}
          <div className="relative mb-4">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
            <input
              type="text"
              placeholder="Search menu..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-12 pr-4 py-3 bg-gray-100 border border-gray-200 rounded-2xl outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white transition text-gray-900"
            />
          </div>

          {/* Categories */}
          <div className="flex gap-2 overflow-x-auto pb-2 scrollbar-hide">
            {categories.map(cat => (
              <button
                key={cat}
                onClick={() => setActiveCategory(cat)}
                className={`whitespace-nowrap px-4 py-2 rounded-full text-sm font-bold transition-colors ${
                  activeCategory === cat
                    ? 'bg-gray-900 text-white'
                    : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>
      </header>

      {/* Product Grid */}
      <main className="max-w-7xl mx-auto px-4 mt-6">
        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 md:gap-6">
            {Array.from({ length: 8 }).map((_, i) => (
              <SkeletonCard key={i} />
            ))}
          </div>
        ) : displayedProducts.length === 0 ? (
          <div className="text-center py-20 text-gray-500">
            <Search className="w-16 h-16 mx-auto mb-4 opacity-50" />
            <p className="font-bold text-xl mb-1">No items found</p>
            <p className="text-sm">Try a different search or category.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 md:gap-6">
            {displayedProducts.map(product => {
              const cartItem = cart.find(c => c.id === product.id);
              const qty = cartItem?.quantity || 0;
              const isSoldOut = product.stock <= 0;

              return (
                <div
                  key={product.id}
                  className={`bg-white rounded-2xl overflow-hidden shadow-sm border border-gray-100 transition-all flex flex-col ${
                    isSoldOut ? 'opacity-60' : 'hover:shadow-lg hover:-translate-y-1'
                  }`}
                >
                  {/* Product Image */}
                  <div className="h-40 bg-gray-100 relative">
                    {product.image_url && !imageErrors.has(product.id) ? (
                      <img
                        src={product.image_url}
                        alt={product.name}
                        className="w-full h-full object-cover"
                        onError={() => handleImageError(product.id)}
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center">
                        <ImageOff className="w-8 h-8 text-gray-300" />
                      </div>
                    )}
                    {isSoldOut && (
                      <div className="absolute inset-0 bg-black/20 flex items-center justify-center">
                        <span className="bg-red-500 text-white px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider">
                          Sold Out
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Content */}
                  <div className="p-4 flex-1 flex flex-col justify-between">
                    <div>
                      <h3 className="font-bold text-gray-900 mb-1 line-clamp-2">{product.name}</h3>
                      <p className="text-xs text-gray-500 bg-gray-100 px-2 py-0.5 rounded-full inline-block">
                        {product.category}
                      </p>
                    </div>
                    <div className="mt-4 flex items-center justify-between">
                      <span className="text-xl font-black text-blue-600">{formatCurrency(product.price)}</span>
                      {isOrderingEnabled && !isSoldOut && (
                        <div>
                          {qty > 0 ? (
                            <div className="flex items-center bg-gray-100 rounded-xl p-1 border border-gray-200">
                              <button
                                onClick={() => updateCartQuantity(product, -1)}
                                className="p-1.5 text-gray-600 hover:bg-white rounded-lg transition"
                              >
                                <Minus className="w-4 h-4" />
                              </button>
                              <span className="w-8 text-center font-bold">{qty}</span>
                              <button
                                onClick={() => updateCartQuantity(product, 1)}
                                disabled={qty >= product.stock}
                                className="p-1.5 text-gray-600 hover:bg-white rounded-lg transition disabled:opacity-50"
                              >
                                <Plus className="w-4 h-4" />
                              </button>
                            </div>
                          ) : (
                            <button
                              onClick={() => updateCartQuantity(product, 1)}
                              className="bg-gray-900 text-white p-2 rounded-xl shadow hover:bg-gray-800 transition-colors"
                            >
                              <Plus className="w-5 h-5" />
                            </button>
                          )}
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

      {/* Floating Cart Button (Mobile) */}
      {isOrderingEnabled && cartItemCount > 0 && !isCartOpen && (
        <div className="fixed bottom-4 left-4 right-4 z-30 md:hidden">
          <button
            onClick={() => setIsCartOpen(true)}
            className="w-full bg-gray-900 text-white p-3 rounded-full shadow-2xl flex items-center justify-between animate-in slide-in-from-bottom-6 duration-300"
          >
            <div className="flex items-center gap-3">
              <div className="bg-blue-600 w-10 h-10 rounded-full flex items-center justify-center font-bold text-lg">
                {cartItemCount}
              </div>
              <span className="font-medium">View Cart</span>
            </div>
            <span className="font-black text-lg">{formatCurrency(cartTotal)}</span>
          </button>
        </div>
      )}

      {/* Desktop Sticky Cart Bar */}
      {isOrderingEnabled && cartItemCount > 0 && (
        <div className="hidden md:block fixed bottom-0 left-0 right-0 bg-white border-t border-gray-200 p-4 z-20 shadow-2xl">
          <div className="max-w-7xl mx-auto flex justify-between items-center">
            <div className="flex items-center gap-4">
              <span className="text-gray-600">{cartItemCount} items</span>
              <span className="text-2xl font-black">{formatCurrency(cartTotal)}</span>
            </div>
            <button
              onClick={() => setIsCartOpen(true)}
              className="bg-gray-900 hover:bg-gray-800 text-white px-8 py-3 rounded-xl font-bold flex items-center gap-2 transition-colors"
            >
              <ShoppingCart className="w-5 h-5" />
              View Cart
            </button>
          </div>
        </div>
      )}

      {/* Cart Modal */}
      {isCartOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div
            className="bg-white w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl shadow-2xl animate-in slide-in-from-bottom duration-300 max-h-[90vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex justify-between items-center p-4 border-b border-gray-100">
              <h2 className="text-xl font-black flex items-center gap-2">
                <ShoppingCart className="w-6 h-6" /> Your Order
              </h2>
              <button
                onClick={() => setIsCartOpen(false)}
                className="p-2 rounded-full hover:bg-gray-100 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Order type toggle */}
            <div className="p-4 border-b border-gray-100">
              <div className="bg-gray-100 p-1 rounded-xl flex">
                <button
                  onClick={() => setOrderType('Dine In')}
                  className={`flex-1 py-2 rounded-lg font-bold text-sm flex items-center justify-center gap-1 transition-colors ${
                    orderType === 'Dine In' ? 'bg-white shadow-sm text-gray-900' : 'text-gray-500'
                  }`}
                >
                  <Utensils className="w-4 h-4" />
                  Dine In
                </button>
                <button
                  onClick={() => setOrderType('Take Out')}
                  className={`flex-1 py-2 rounded-lg font-bold text-sm flex items-center justify-center gap-1 transition-colors ${
                    orderType === 'Take Out' ? 'bg-white shadow-sm text-gray-900' : 'text-gray-500'
                  }`}
                >
                  <ShoppingBag className="w-4 h-4" />
                  Take Out
                </button>
              </div>
            </div>

            {/* Cart Items */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {cart.map(item => (
                <div key={item.id} className="flex justify-between items-center bg-gray-50 rounded-xl p-3">
                  <div className="flex-1">
                    <h4 className="font-bold text-gray-900">{item.name}</h4>
                    <p className="text-sm text-gray-500">{formatCurrency(item.price)}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="flex items-center bg-white rounded-lg border border-gray-200">
                      <button
                        onClick={() => updateCartQuantity(item, -1)}
                        className="p-1.5 text-gray-600 hover:text-red-500"
                      >
                        <Minus className="w-4 h-4" />
                      </button>
                      <span className="w-8 text-center font-bold">{item.quantity}</span>
                      <button
                        onClick={() => updateCartQuantity(item, 1)}
                        disabled={item.quantity >= item.stock}
                        className="p-1.5 text-gray-600 hover:text-blue-500 disabled:opacity-50"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>
                    <button
                      onClick={() => removeFromCart(item.id)}
                      className="p-2 text-red-500 hover:bg-red-50 rounded-lg"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
              {cart.length === 0 && (
                <div className="text-center py-8 text-gray-400">Your cart is empty</div>
              )}
            </div>

            {/* Total & Checkout */}
            <div className="p-4 border-t border-gray-100 bg-white rounded-b-3xl">
              <div className="flex justify-between items-center mb-4">
                <span className="font-medium text-gray-600">Total</span>
                <span className="text-2xl font-black">{formatCurrency(cartTotal)}</span>
              </div>
              <button
                onClick={placeOrder}
                disabled={isSubmitting || cart.length === 0}
                className="w-full bg-blue-600 hover:bg-blue-700 text-white font-bold py-4 rounded-xl flex items-center justify-center disabled:opacity-50 disabled:cursor-not-allowed transition"
              >
                {isSubmitting ? (
                  <Loader2 className="w-5 h-5 mr-2 animate-spin" />
                ) : (
                  <ShoppingBag className="w-5 h-5 mr-2" />
                )}
                {isSubmitting ? 'Placing Order...' : `Place ${orderType} Order`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// Skeleton loading component
const SkeletonCard = () => (
  <div className="bg-white rounded-2xl overflow-hidden shadow-sm border border-gray-100 animate-pulse">
    <div className="h-40 bg-gray-200" />
    <div className="p-4 space-y-3">
      <div className="h-4 bg-gray-200 rounded w-3/4" />
      <div className="h-3 bg-gray-100 rounded w-1/2" />
      <div className="h-5 bg-gray-200 rounded w-1/4 mt-2" />
    </div>
  </div>
);

export default function CustomerMenu() {
  return (
    <Suspense fallback={
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <Loader2 className="w-10 h-10 animate-spin text-blue-600" />
      </div>
    }>
      <MenuContent />
    </Suspense>
  );
}