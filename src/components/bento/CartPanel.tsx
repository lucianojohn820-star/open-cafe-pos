'use client';

import { useState, useEffect, useRef } from 'react';
import { usePOSStore } from '@/lib/store';
import { supabase } from '@/lib/supabase';
import { formatCurrency } from '@/lib/utils';
import {
  Trash2, Minus, Plus, ShoppingBag, ShoppingCart, AlertCircle, XCircle, UserCheck,
  CheckCircle2, Loader2, ImageOff
} from 'lucide-react';
import CheckoutModal from '../ui/CheckoutModal';
import { localDB } from '@/lib/localDB';

export default function CartPanel() {
  const {
    cart,
    removeFromCart,
    updateQuantity,
    getCartTotal,
    triggerInventoryRefresh,
    activeOrderId,
    clearCart,
    activeStaff,
  } = usePOSStore();

  // Standard Checkout State
  const [isCheckoutOpen, setIsCheckoutOpen] = useState(false);
  const [showSuccessBanner, setShowSuccessBanner] = useState(false);
  const [wasCheckoutOpen, setWasCheckoutOpen] = useState(false);
  const [isProcessingVoid, setIsProcessingVoid] = useState(false);

  // Credit Feature State
  const [isCreditModalOpen, setIsCreditModalOpen] = useState(false);
  const [creditName, setCreditName] = useState('');
  const [isSubmittingCredit, setIsSubmittingCredit] = useState(false);
  const [hasLongPressed, setHasLongPressed] = useState(false);
  const pressTimer = useRef<NodeJS.Timeout | null>(null);

  // Image error tracking
  const [imageErrors, setImageErrors] = useState<Set<string>>(new Set());

  const total = getCartTotal();
  const itemCount = cart.reduce((sum, item) => sum + item.cart_quantity, 0);

  useEffect(() => {
    if (isCheckoutOpen) {
      setWasCheckoutOpen(true);
    } else {
      if (wasCheckoutOpen && cart.length === 0) {
        setShowSuccessBanner(true);
        const timer = setTimeout(() => setShowSuccessBanner(false), 3000);
        return () => clearTimeout(timer);
      }
      setWasCheckoutOpen(false);
    }
  }, [isCheckoutOpen, cart.length, wasCheckoutOpen]);

  // Long Press Logic for Credit
  const startPress = () => {
    if (cart.length === 0) return;
    setHasLongPressed(false);
    pressTimer.current = setTimeout(() => {
      setHasLongPressed(true);
      setIsCreditModalOpen(true);
    }, 4000);
  };

  const clearPress = () => {
    if (pressTimer.current) clearTimeout(pressTimer.current);
  };

  const handleCheckoutClick = (e: React.MouseEvent) => {
    if (hasLongPressed) {
      e.preventDefault();
      return;
    }
    setIsCheckoutOpen(true);
  };

  // Credit Checkout
  const handleCreditCheckout = async () => {
    if (!creditName.trim()) return alert("Please enter the customer's name.");
    setIsSubmittingCredit(true);

    const checkoutPayload = {
      cashier_id: activeStaff?.id || null,
      payment_method: 'Credit',
      payment_reference: creditName,
      discount_type: null,
      manual_discount_value: '',
      expected_total_amount: total,
      items: cart.map((item) => ({
        product_id: item.id,
        name: item.name,
        quantity: item.cart_quantity,
        expected_price: item.price,
        is_pre_deducted: item.is_pre_deducted || false,
      })),
    };

    try {
      if (navigator.onLine) {
        const { data: { user } } = await supabase.auth.getUser();
        const { error: rpcError } = await supabase.rpc('process_checkout', { payload: checkoutPayload as any });
        if (rpcError) throw rpcError;

        await supabase.from('activity_logs').insert([
          {
            store_id: user?.id,
            staff_name: activeStaff?.name || 'Staff',
            action: 'CHECKOUT',
            details: `Issued CREDIT of ${formatCurrency(total)} to ${creditName}.`,
          },
        ]);

        if (activeOrderId) {
          await supabase.from('order_items').delete().eq('order_id', activeOrderId);
          await supabase.from('orders').delete().eq('id', activeOrderId);
        }
      } else {
        // Offline credit handling
        await localDB.offlineOrders.add({
          id: crypto.randomUUID(),
          payload: checkoutPayload,
          created_at: new Date(),
          status: 'pending_sync',
        });
        await localDB.offlineLogs.add({
          id: crypto.randomUUID(),
          payload: {
            staff_name: activeStaff?.name || 'Staff',
            action: 'CHECKOUT',
            details: `[OFFLINE] Issued CREDIT of ${formatCurrency(total)} to ${creditName}.`,
          },
          created_at: new Date(),
        });
        // Deduct stock from local cache
        for (const item of cart) {
          if (item.is_pre_deducted) continue;
          const cachedProduct = await localDB.cachedProducts.get(item.id);
          if (cachedProduct) {
            await localDB.cachedProducts.update(item.id, { stock: cachedProduct.stock - item.cart_quantity });
          }
        }
      }

      clearCart();
      triggerInventoryRefresh();
      setIsCreditModalOpen(false);
      setCreditName('');
      alert(`Credit successfully recorded for ${creditName}`);
    } catch (err: any) {
      alert("Error issuing credit: " + err.message);
    } finally {
      setIsSubmittingCredit(false);
    }
  };

  // Remove item
  const handleRemoveItem = async (item: any) => {
    try {
      if (navigator.onLine) {
        const { data: { user } } = await supabase.auth.getUser();
        if (item.is_pre_deducted) {
          const { data } = await supabase.from('products').select('stock').eq('id', item.id).single();
          if (data) {
            await supabase.from('products').update({ stock: data.stock + item.cart_quantity }).eq('id', item.id);
            triggerInventoryRefresh();
          }
        }
        await supabase.from('activity_logs').insert([
          {
            store_id: user?.id,
            staff_name: activeStaff?.name || 'Unknown Staff',
            action: 'REMOVE_ITEM',
            details: `Removed ${item.cart_quantity}x ${item.name} from the active cart.`,
          },
        ]);
      } else {
        await localDB.offlineLogs.add({
          id: crypto.randomUUID(),
          payload: {
            staff_name: activeStaff?.name || 'Unknown Staff',
            action: 'REMOVE_ITEM',
            details: `[OFFLINE] Removed ${item.cart_quantity}x ${item.name} from the active cart.`,
          },
          created_at: new Date(),
        });
      }
      removeFromCart(item.id);
    } catch (error) {
      removeFromCart(item.id);
    }
  };

  // Quantity change
  const handleQuantityChange = async (item: any, delta: number) => {
    if (item.is_pre_deducted && navigator.onLine) {
      try {
        const { data } = await supabase.from('products').select('stock').eq('id', item.id).single();
        if (data) {
          if (delta < 0) {
            await supabase.from('products').update({ stock: data.stock + Math.abs(delta) }).eq('id', item.id);
            triggerInventoryRefresh();
          } else if (delta > 0 && data.stock >= delta) {
            await supabase.from('products').update({ stock: data.stock - delta }).eq('id', item.id);
            triggerInventoryRefresh();
          }
        }
      } catch (e) {
        // fail silently
      }
    }
    updateQuantity(item.id, delta);
  };

  // Void entire cart
  const handleVoidCart = async () => {
    if (cart.length === 0) return;
    if (!window.confirm("Are you sure you want to void this active transaction? All items will be removed.")) return;
    setIsProcessingVoid(true);
    try {
      if (navigator.onLine) {
        const { data: { user } } = await supabase.auth.getUser();
        const itemsToRestore = cart.filter(item => item.is_pre_deducted);
        for (const item of itemsToRestore) {
          const { data } = await supabase.from('products').select('stock').eq('id', item.id).single();
          if (data) await supabase.from('products').update({ stock: data.stock + item.cart_quantity }).eq('id', item.id);
        }
        if (activeOrderId) await supabase.from('orders').update({ status: 'voided' }).eq('id', activeOrderId);
        await supabase.from('activity_logs').insert([
          {
            store_id: user?.id,
            staff_name: activeStaff?.name || 'Unknown Staff',
            action: 'VOID_CART',
            details: `Voided an active cart. Total: ${formatCurrency(total)}`,
          },
        ]);
      } else {
        await localDB.offlineLogs.add({
          id: crypto.randomUUID(),
          payload: {
            staff_name: activeStaff?.name || 'Unknown Staff',
            action: 'VOID_CART',
            details: `[OFFLINE] Voided an active cart. Total: ${formatCurrency(total)}`,
          },
          created_at: new Date(),
        });
      }
      clearCart();
      triggerInventoryRefresh();
    } catch (error) {
      clearCart();
    } finally {
      setIsProcessingVoid(false);
    }
  };

  // Image error handler
  const handleImageError = (productId: string) => {
    setImageErrors(prev => new Set(prev).add(productId));
  };

  return (
    <div className="flex flex-col h-full bg-white dark:bg-gray-800 w-full relative transition-colors duration-300">
      {/* Credit Modal */}
      {isCreditModalOpen && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bg-white dark:bg-gray-800 rounded-3xl w-full max-w-sm p-8 shadow-2xl relative animate-in zoom-in-95 duration-200 text-center border-t-8 border-purple-600">
            <div className="w-16 h-16 bg-purple-100 dark:bg-purple-900/30 rounded-full flex items-center justify-center mx-auto mb-4">
              <UserCheck className="w-8 h-8 text-purple-600 dark:text-purple-400" />
            </div>
            <h2 className="text-2xl font-black text-gray-900 dark:text-gray-100 tracking-tight">Issue Credit</h2>
            <p className="text-sm text-gray-500 dark:text-gray-400 font-medium mb-6">
              Record this transaction as unpaid (Utang).
            </p>

            <div className="bg-gray-50 dark:bg-gray-700/50 p-4 rounded-xl mb-6 border border-gray-100 dark:border-gray-700 flex justify-between items-center">
              <span className="font-bold text-gray-500 dark:text-gray-300 text-sm">Credit Total</span>
              <span className="font-black text-purple-600 dark:text-purple-400 text-xl">
                {formatCurrency(total)}
              </span>
            </div>

            <div className="mb-6 text-left">
              <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-2">
                Customer Name
              </label>
              <input
                type="text"
                autoFocus
                placeholder="e.g. Kuya John"
                value={creditName}
                onChange={(e) => setCreditName(e.target.value)}
                className="w-full p-4 bg-gray-50 dark:bg-gray-700 border border-gray-200 dark:border-gray-600 rounded-xl focus:border-purple-500 focus:bg-white dark:focus:bg-gray-600 outline-none font-bold text-gray-900 dark:text-gray-100 transition-colors shadow-inner"
              />
            </div>

            <div className="flex gap-3">
              <button
                onClick={() => { setIsCreditModalOpen(false); setCreditName(''); }}
                className="flex-1 bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300 font-bold py-4 rounded-xl hover:bg-gray-200 dark:hover:bg-gray-600 transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleCreditCheckout}
                disabled={isSubmittingCredit}
                className="flex-[2] bg-purple-600 text-white font-black py-4 rounded-xl hover:bg-purple-700 shadow-md shadow-purple-600/20 active:scale-95 transition-all disabled:opacity-50 flex items-center justify-center gap-2"
              >
                {isSubmittingCredit ? <Loader2 className="w-5 h-5 animate-spin" /> : null}
                {isSubmittingCredit ? 'Saving...' : 'Confirm Credit'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Success Banner */}
      {showSuccessBanner && (
        <div className="absolute top-4 left-1/2 -translate-x-1/2 z-50 bg-green-500 text-white px-6 py-3 rounded-full shadow-xl flex items-center gap-2 font-bold text-sm animate-in slide-in-from-top-2 fade-in duration-300 w-[90%] justify-center">
          <CheckCircle2 className="w-5 h-5" /> Payment Successful!
        </div>
      )}

      {/* Header */}
      <div className="p-5 md:p-6 border-b border-gray-100 dark:border-gray-700 flex justify-between items-center bg-white dark:bg-gray-800 z-10 shadow-sm shrink-0">
        <h2 className="text-xl md:text-2xl font-black text-gray-900 dark:text-gray-100 flex items-center tracking-tight">
          <ShoppingBag className="w-5 h-5 md:w-6 md:h-6 mr-3 text-blue-600 dark:text-blue-400" /> Current Order
        </h2>
        <span className="bg-blue-50 dark:bg-blue-900/20 text-blue-700 dark:text-blue-300 px-3 py-1.5 rounded-xl text-xs font-black tracking-wider uppercase border border-blue-100 dark:border-blue-800">
          {itemCount} {itemCount === 1 ? 'Item' : 'Items'}
        </span>
      </div>

      {/* Cart Items */}
      <div className="flex-1 overflow-y-auto p-4 md:p-5 space-y-3 bg-slate-50/80 dark:bg-gray-900/50 scroll-smooth">
        {cart.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-gray-400 dark:text-gray-500 opacity-80">
            <div className="w-24 h-24 bg-white dark:bg-gray-700 rounded-full flex items-center justify-center shadow-sm mb-4 border border-gray-100 dark:border-gray-600">
              <ShoppingCart className="w-12 h-12 text-gray-300 dark:text-gray-400" />
            </div>
            <p className="text-lg font-black text-gray-500 dark:text-gray-400">Cart is empty</p>
            <p className="text-sm font-medium mt-1 text-gray-400 dark:text-gray-500">
              Select an item from the menu to start.
            </p>
          </div>
        ) : (
          cart.map((item) => {
            const isAtMaxStock = item.cart_quantity >= item.stock;

            return (
              <div
                key={item.id}
                className="bg-white dark:bg-gray-800 border border-gray-100 dark:border-gray-700 rounded-2xl p-4 shadow-sm flex flex-col gap-3 animate-in fade-in slide-in-from-right-4 duration-200 hover:shadow-md transition-shadow"
              >
                <div className="flex justify-between items-start">
                  <div className="flex gap-3">
                    {/* Item Image Thumbnail */}
                    {item.image_url && !imageErrors.has(item.id) ? (
                      <img
                        src={item.image_url}
                        alt={item.name}
                        className="w-12 h-12 rounded-xl object-cover bg-gray-100 dark:bg-gray-700 shrink-0"
                        onError={() => handleImageError(item.id)}
                      />
                    ) : (
                      <div className="w-12 h-12 rounded-xl bg-gray-100 dark:bg-gray-700 flex items-center justify-center shrink-0">
                        <ImageOff className="w-5 h-5 text-gray-400 dark:text-gray-500" />
                      </div>
                    )}
                    <div className="flex-1 pr-2">
                      <h3 className="font-bold text-gray-900 dark:text-gray-100 leading-tight line-clamp-2 text-base">
                        {item.name}
                      </h3>
                      <div className="flex items-center gap-2 mt-1">
                        <span className="text-blue-600 dark:text-blue-400 font-black text-sm">
                          {formatCurrency(item.price)}
                        </span>
                        {isAtMaxStock && (
                          <span className="flex items-center text-[10px] font-bold bg-orange-50 dark:bg-orange-900/20 text-orange-600 dark:text-orange-400 px-2 py-0.5 rounded-md uppercase tracking-wider border border-orange-100 dark:border-orange-800">
                            <AlertCircle className="w-3 h-3 mr-1" /> Max Stock
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <button
                    onClick={() => handleRemoveItem(item)}
                    className="p-2.5 text-gray-400 dark:text-gray-500 hover:text-red-500 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-xl transition-all active:scale-95"
                    title="Remove Item"
                  >
                    <Trash2 className="w-4 h-4 md:w-5 md:h-5" />
                  </button>
                </div>

                <div className="flex items-center justify-between border-t border-gray-50 dark:border-gray-700 pt-3">
                  <span className="text-xs font-bold text-gray-400 dark:text-gray-500 uppercase tracking-wider">
                    Quantity
                  </span>
                  <div className="flex items-center space-x-1 bg-gray-50 dark:bg-gray-700 rounded-xl p-1 border border-gray-200 dark:border-gray-600">
                    <button
                      onClick={() => handleQuantityChange(item, -1)}
                      className="p-2 bg-white dark:bg-gray-600 text-gray-700 dark:text-gray-300 hover:text-red-500 hover:shadow-sm rounded-lg transition-all active:scale-95"
                    >
                      <Minus className="w-4 h-4" />
                    </button>
                    <span className="w-8 text-center font-black text-gray-900 dark:text-gray-100 text-sm md:text-base">
                      {item.cart_quantity}
                    </span>
                    <button
                      onClick={() => handleQuantityChange(item, 1)}
                      disabled={isAtMaxStock}
                      className="p-2 bg-white dark:bg-gray-600 text-gray-700 dark:text-gray-300 hover:text-blue-600 dark:hover:text-blue-400 hover:shadow-sm rounded-lg transition-all active:scale-95 disabled:opacity-30 disabled:cursor-not-allowed"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Footer / Checkout */}
      <div className="p-5 md:p-6 bg-white dark:bg-gray-800 border-t border-gray-100 dark:border-gray-700 shadow-[0_-10px_30px_-15px_rgba(0,0,0,0.08)] dark:shadow-[0_-10px_30px_-15px_rgba(0,0,0,0.3)] shrink-0">
        <div className="flex justify-between items-end mb-6">
          <span className="text-gray-500 dark:text-gray-400 font-bold uppercase tracking-wider text-xs md:text-sm">
            Total Due
          </span>
          <span className="text-3xl md:text-4xl font-black text-gray-900 dark:text-gray-100 tracking-tighter leading-none">
            {formatCurrency(total)}
          </span>
        </div>

        <div className="flex gap-3">
          <button
            onClick={handleVoidCart}
            disabled={cart.length === 0 || isProcessingVoid}
            className="flex-1 bg-red-50 dark:bg-red-900/20 hover:bg-red-100 dark:hover:bg-red-900/30 text-red-600 dark:text-red-400 font-black py-4 md:py-5 rounded-2xl text-base md:text-lg transition-all active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 border border-red-100 dark:border-red-800"
          >
            {isProcessingVoid ? <Loader2 className="w-5 h-5 animate-spin" /> : <XCircle className="w-5 h-5" />}
            <span className="hidden md:inline">{isProcessingVoid ? 'Voiding...' : 'Void'}</span>
          </button>

          <button
            onMouseDown={startPress}
            onMouseUp={clearPress}
            onMouseLeave={clearPress}
            onTouchStart={startPress}
            onTouchEnd={clearPress}
            onClick={handleCheckoutClick}
            onContextMenu={(e) => e.preventDefault()}
            disabled={cart.length === 0}
            style={{ WebkitTouchCallout: 'none', WebkitUserSelect: 'none' }}
            className="flex-[2.5] bg-blue-600 hover:bg-blue-700 text-white font-black py-4 md:py-5 rounded-2xl text-base md:text-lg transition-all active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed shadow-xl shadow-blue-600/20 select-none cursor-pointer relative"
          >
            Proceed to Checkout
            {/* Subtle hint for credit feature */}
            <span className="absolute -top-2 -right-1 text-[10px] bg-purple-500 text-white px-2 py-0.5 rounded-full opacity-0 group-hover:opacity-100 transition-opacity">
              Hold for Credit
            </span>
          </button>
        </div>
      </div>

      <CheckoutModal isOpen={isCheckoutOpen} onClose={() => setIsCheckoutOpen(false)} />
    </div>
  );
}