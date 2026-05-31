'use client';

import { useState, useRef, useEffect } from 'react';
import { usePOSStore } from '@/lib/store';
import { supabase } from '@/lib/supabase';
import { formatCurrency } from '@/lib/utils';
import { X, CreditCard, Banknote, Printer, Percent, CheckCircle2, AlertTriangle, WifiOff } from 'lucide-react';
import { useReactToPrint } from 'react-to-print';
import { ThermalReceipt } from '../receipt/ThermalReceipt';
// IMPORT LOCAL DB
import { localDB } from '@/lib/localDB';

interface CheckoutModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type DiscountType = 'None' | 'PWD/Senior (20%)' | 'Manual %' | 'Manual ₱';

export default function CheckoutModal({ isOpen, onClose }: CheckoutModalProps) {
  const { cart, getCartTotal, clearCart, activeStaff, triggerInventoryRefresh, activeOrderId } = usePOSStore();
  const [paymentMethod, setPaymentMethod] = useState<'Cash' | 'GCash'>('Cash');
  const [reference, setReference] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isOfflineSale, setIsOfflineSale] = useState(false);
  
  const [wantsReceipt, setWantsReceipt] = useState(false); 
  const [receiptData, setReceiptData] = useState<any>(null); 
  const [discountType, setDiscountType] = useState<DiscountType>('None');
  const [manualDiscountValue, setManualDiscountValue] = useState<string>('');

  const receiptRef = useRef<HTMLDivElement>(null);

  const subtotal = getCartTotal();
  let discountAmount = 0;
  if (discountType === 'PWD/Senior (20%)') discountAmount = subtotal * 0.20;
  else if (discountType === 'Manual %') discountAmount = subtotal * ((parseFloat(manualDiscountValue) || 0) / 100);
  else if (discountType === 'Manual ₱') discountAmount = parseFloat(manualDiscountValue) || 0;
  if (discountAmount > subtotal) discountAmount = subtotal;
  
  const finalTotal = subtotal - discountAmount;

  const handlePrint = useReactToPrint({
    contentRef: receiptRef,
    onAfterPrint: () => {
      clearCart();
      triggerInventoryRefresh(); 
      setReference('');
      setReceiptData(null);
      setDiscountType('None');
      setManualDiscountValue('');
      setIsSubmitting(false);
      setIsOfflineSale(false);
      onClose(); 
    },
  });

  useEffect(() => {
    if (receiptData) {
      requestAnimationFrame(() => handlePrint());
    }
  }, [receiptData, handlePrint]);

  if (!isOpen) return null;

  const handleCheckout = async () => {
    setIsSubmitting(true);
    setError(null);
    setIsOfflineSale(false);
    
    const cashierName = activeStaff?.name || 'Staff';
    
    // Create the standard payload for the transaction
    const checkoutPayload = {
      cashier_id: activeStaff?.id || null,
      payment_method: paymentMethod,
      payment_reference: paymentMethod === 'GCash' && reference.trim() !== '' ? reference : null,
      discount_type: discountType !== 'None' ? discountType : null,
      manual_discount_value: manualDiscountValue, 
      expected_total_amount: finalTotal, 
      items: cart.map((item) => ({
        product_id: item.id,
        name: item.name, 
        quantity: item.cart_quantity,
        expected_price: item.price, 
        is_pre_deducted: item.is_pre_deducted || false
      }))
    };

    try {
      // Check if browser has internet
      if (navigator.onLine) {
        
        // --- ONLINE MODE (Normal Checkout) ---
        const { data: currentStockData, error: stockError } = await supabase
          .from('products')
          .select('id, name, stock')
          .in('id', cart.map(item => item.id));

        if (stockError) throw new Error("Failed to verify real-time inventory.");

        const outOfStockItems = [];
        for (const cartItem of cart) {
          const dbItem = currentStockData?.find(p => p.id === cartItem.id);
          const requiredStock = cartItem.is_pre_deducted ? 0 : cartItem.cart_quantity;
          if (!dbItem || dbItem.stock < requiredStock) {
            outOfStockItems.push(`• ${cartItem.name} (Only ${dbItem?.stock || 0} left)`);
          }
        }

        if (outOfStockItems.length > 0) throw new Error(`Inventory changed! Insufficient stock for:\n${outOfStockItems.join('\n')}`);

        const { data: newOrderId, error: rpcError } = await supabase.rpc('process_checkout', { payload: checkoutPayload as any });
        if (rpcError) throw rpcError;

        const { data: sessionData } = await supabase.auth.getSession();
        
        await supabase.from('activity_logs').insert([{
          store_id: sessionData.session?.user?.id,
          staff_name: cashierName,
          action: 'CHECKOUT',
          details: `Processed payment of ${formatCurrency(finalTotal)} for ${cart.length} item(s).`
        }]);

        if (activeOrderId) {
           await supabase.from('order_items').delete().eq('order_id', activeOrderId);
           await supabase.from('orders').delete().eq('id', activeOrderId);
        }
      } else {
        
        // --- OFFLINE MODE (No Internet Fallback) ---
        setIsOfflineSale(true);
        
        // 1. Save the order to Dexie LocalDB to be synced later
        await localDB.offlineOrders.add({
          id: crypto.randomUUID(),
          payload: checkoutPayload,
          created_at: new Date(),
          status: 'pending_sync'
        });

        // 2. Save the log locally to be synced later
        await localDB.offlineLogs.add({
          id: crypto.randomUUID(),
          payload: {
             staff_name: cashierName,
             action: 'CHECKOUT',
             details: `[OFFLINE] Processed payment of ${formatCurrency(finalTotal)} for ${cart.length} item(s).`
          },
          created_at: new Date()
        });

        // 3. NEW FIX: Deduct stock locally so THIS iPad knows it's out of stock!
        for (const item of cart) {
          if (item.is_pre_deducted) continue; // Skip online pre-orders (shouldn't happen offline anyway)
          const cachedProduct = await localDB.cachedProducts.get(item.id);
          if (cachedProduct) {
            await localDB.cachedProducts.update(item.id, {
              stock: cachedProduct.stock - item.cart_quantity
            });
          }
        }
      }

      // --- FINALIZATION (Online or Offline) ---
      if (wantsReceipt) {
        setReceiptData({
          orderId: navigator.onLine ? "ONLINE" : "OFFLINE", // Temporary ID display
          items: [...cart], 
          total: finalTotal,
          subtotal: subtotal, 
          discountAmount: discountAmount, 
          discountType: discountType,
          paymentMethod,
          reference: paymentMethod === 'GCash' && reference.trim() !== '' ? reference : null,
          date: new Date(),
          cashierName: cashierName, 
        });
      } else {
        clearCart();
        triggerInventoryRefresh(); 
        setReference('');
        setDiscountType('None');
        setManualDiscountValue('');
        setIsSubmitting(false); 
        setIsOfflineSale(false);
        onClose(); 
      }
      
    } catch (err: any) {
      setError(err.message || 'An error occurred during checkout');
      setIsSubmitting(false); 
      triggerInventoryRefresh();
    }
  };

  return (
    <>
      <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
        {/* FIX: Added max-h-[90dvh] and overflow-y-auto so the modal scrolls safely on small phones! */}
        <div className="bg-white rounded-[2rem] w-full max-w-lg p-6 md:p-8 shadow-2xl relative animate-in zoom-in-95 duration-200 max-h-[90dvh] overflow-y-auto">
          
          {!receiptData && (
            <button onClick={() => { setIsSubmitting(false); onClose(); }} className="absolute top-6 right-6 text-gray-400 hover:text-gray-900 bg-gray-50 hover:bg-gray-100 rounded-full p-2 transition-colors border border-gray-100 z-10">
              <X className="w-5 h-5" />
            </button>
          )}

          {!receiptData ? (
            <>
              <div className="flex justify-between items-start mb-6">
                 <h2 className="text-2xl md:text-3xl font-black text-gray-900 tracking-tight">Checkout</h2>
                 {!navigator.onLine && (
                   <span className="bg-orange-100 text-orange-600 font-bold px-3 py-1 rounded-lg text-xs flex items-center mt-1 mr-10">
                      <WifiOff className="w-4 h-4 mr-1"/> Offline
                   </span>
                 )}
              </div>

              <div className="bg-gray-50 p-5 rounded-2xl mb-6 border border-gray-100 shadow-inner">
                <div className="flex justify-between items-center mb-4">
                  <span className="text-gray-500 font-bold text-sm uppercase tracking-wider">Subtotal</span>
                  <span className="font-black text-gray-900 text-lg">{formatCurrency(subtotal)}</span>
                </div>

                <div className="flex items-center justify-between mb-4 bg-white p-3 rounded-xl shadow-sm border border-gray-200">
                  <span className="text-gray-700 font-bold text-sm flex items-center"><Percent className="w-4 h-4 mr-2 text-blue-500"/> Discount</span>
                  <select 
                    value={discountType}
                    onChange={(e) => { setDiscountType(e.target.value as DiscountType); setManualDiscountValue(''); }}
                    className="text-sm font-bold text-blue-600 bg-transparent outline-none focus:ring-0 cursor-pointer"
                  >
                    <option value="None">None</option>
                    <option value="PWD/Senior (20%)">PWD/Senior (20%)</option>
                    <option value="Manual %">Manual %</option>
                    <option value="Manual ₱">Manual ₱</option>
                  </select>
                </div>

                {(discountType === 'Manual %' || discountType === 'Manual ₱') && (
                  <div className="mb-4 animate-in slide-in-from-top-2">
                    <input 
                      type="number" 
                      min="0" 
                      placeholder={discountType === 'Manual %' ? 'Enter % (e.g. 10)' : 'Amount (₱)'} 
                      value={manualDiscountValue} 
                      onChange={(e) => setManualDiscountValue(e.target.value)}
                      className="w-full p-3 text-sm border border-gray-200 rounded-xl outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 font-bold text-gray-900 bg-white shadow-inner"
                    />
                  </div>
                )}

                {discountAmount > 0 && (
                  <div className="flex justify-between items-center mb-4 text-red-500 bg-red-50 p-3 rounded-xl border border-red-100">
                    <span className="text-sm font-bold uppercase tracking-wider">Saved</span>
                    <span className="font-black text-lg">-{formatCurrency(discountAmount)}</span>
                  </div>
                )}

                <div className="border-t border-dashed border-gray-200 my-4"></div>

                <div className="flex justify-between items-end">
                  <span className="text-gray-900 font-black text-xl">Total Due</span>
                  <span className="text-4xl md:text-5xl font-black text-blue-600 tracking-tighter">{formatCurrency(finalTotal)}</span>
                </div>
              </div>

              <div className="space-y-4 mb-6">
                <label className="text-sm font-bold text-gray-500 uppercase tracking-wider">Select Payment</label>
                <div className="grid grid-cols-2 gap-3">
                  <button onClick={() => setPaymentMethod('Cash')} className={`flex flex-col items-center p-4 rounded-xl border-2 transition-all active:scale-95 ${paymentMethod === 'Cash' ? 'border-blue-600 bg-blue-50 text-blue-700 shadow-sm' : 'border-gray-100 text-gray-500 hover:bg-gray-50'}`}>
                    <Banknote className="w-8 h-8 mb-2" />
                    <span className="font-bold text-sm">Cash</span>
                  </button>
                  <button onClick={() => setPaymentMethod('GCash')} className={`flex flex-col items-center p-4 rounded-xl border-2 transition-all active:scale-95 ${paymentMethod === 'GCash' ? 'border-blue-600 bg-blue-50 text-blue-700 shadow-sm' : 'border-gray-100 text-gray-500 hover:bg-gray-50'}`}>
                    <CreditCard className="w-8 h-8 mb-2" />
                    <span className="font-bold text-sm">GCash</span>
                  </button>
                </div>

                {paymentMethod === 'GCash' && (
                  <div className="animate-in slide-in-from-top-2 pt-2">
                    <input 
                      type="text" 
                      placeholder="Enter Ref No. (Optional)" 
                      value={reference} 
                      onChange={(e) => setReference(e.target.value)} 
                      className="w-full p-4 bg-gray-50 border border-gray-200 rounded-xl focus:border-blue-500 focus:bg-white outline-none font-bold text-gray-900 transition-colors shadow-inner" 
                    />
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between mb-6 bg-gray-50 p-4 rounded-xl border border-gray-100">
                <div>
                  <span className="block font-bold text-gray-900">Print Receipt</span>
                  <span className="text-xs text-gray-500 font-medium">Generate a physical copy</span>
                </div>
                <button onClick={() => setWantsReceipt(!wantsReceipt)} className={`w-14 h-8 rounded-full transition-colors relative shadow-inner ${wantsReceipt ? 'bg-blue-600' : 'bg-gray-300'}`}>
                  <div className={`w-6 h-6 bg-white rounded-full absolute top-1 transition-transform shadow-sm ${wantsReceipt ? 'translate-x-7' : 'translate-x-1'}`} />
                </button>
              </div>

              {error && (
                <div className="flex items-start gap-3 text-red-600 text-sm font-bold mb-4 bg-red-50 p-4 rounded-xl border border-red-100">
                  <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
                  <span className="whitespace-pre-line">{error}</span>
                </div>
              )}

              <button onClick={handleCheckout} disabled={isSubmitting} className={`w-full text-white font-black py-4 md:py-5 rounded-2xl text-lg transition-all active:scale-95 disabled:opacity-50 shadow-xl ${!navigator.onLine ? 'bg-orange-500 hover:bg-orange-600 shadow-orange-600/20' : 'bg-blue-600 hover:bg-blue-700 shadow-blue-600/20'}`}>
                {isSubmitting ? 'Processing...' : wantsReceipt ? 'Pay & Print Receipt' : 'Complete Payment'}
              </button>
            </>
          ) : (
            <div className="flex flex-col items-center justify-center py-12 px-4">
              <div className={`p-6 rounded-full mb-6 relative ${isOfflineSale ? 'bg-orange-50' : 'bg-blue-50'}`}>
                <Printer className={`w-12 h-12 animate-pulse ${isOfflineSale ? 'text-orange-500' : 'text-blue-600'}`} />
                <CheckCircle2 className="w-8 h-8 text-green-500 absolute bottom-1 right-1 bg-white rounded-full shadow-sm" />
              </div>
              <h2 className="text-2xl md:text-3xl font-black text-gray-900 mb-2">
                {isOfflineSale ? 'Saved Offline!' : 'Payment Complete!'}
              </h2>
              <p className="text-gray-500 text-center font-medium">
                {isOfflineSale ? 'Will sync automatically when internet returns. Printing receipt...' : 'Please wait while the receipt is printing.'}
              </p>
            </div>
          )}
        </div>
      </div>

      {receiptData && <ThermalReceipt ref={receiptRef} {...receiptData} />}
    </>
  );
}