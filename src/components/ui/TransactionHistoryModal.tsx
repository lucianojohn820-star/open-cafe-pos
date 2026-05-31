'use client';

import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { formatCurrency } from '@/lib/utils';
import { X, Receipt, RotateCcw, CheckCircle2, AlertCircle, CreditCard, Banknote, ShieldCheck, Delete } from 'lucide-react'; 
import { usePOSStore } from '@/lib/store';

interface TransactionHistoryModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export default function TransactionHistoryModal({ isOpen, onClose }: TransactionHistoryModalProps) {
  const [orders, setOrders] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [processingId, setProcessingId] = useState<string | null>(null);
  const { activeStaff, triggerInventoryRefresh } = usePOSStore();

  // OVERRIDE STATE
  const [isOverrideOpen, setIsOverrideOpen] = useState(false);
  const [overridePin, setOverridePin] = useState('');
  const [overrideError, setOverrideError] = useState('');
  const [isVerifying, setIsVerifying] = useState(false);
  const [orderToRefund, setOrderToRefund] = useState<any>(null);

  useEffect(() => {
    if (isOpen) {
      fetchCompletedOrders();
    } else {
      // Reset state if modal is closed
      setIsOverrideOpen(false);
      setOverridePin('');
      setOrderToRefund(null);
    }
  }, [isOpen]);

  const fetchCompletedOrders = async () => {
    setLoading(true);
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;

    // Fetch orders that are completed or voided for today's history
    const { data, error } = await supabase
      .from('orders')
      .select(`
        *,
        order_items (
          quantity,
          price_at_time,
          products ( id, name, stock )
        )
      `)
      // @ts-ignore
      .eq('store_id', user.id)
      .in('status', ['completed', 'voided'])
      .order('created_at', { ascending: false })
      .limit(20); 

    if (error) {
      console.error("Error fetching transactions:", error);
    } else if (data) {
      setOrders(data);
    }
    setLoading(false);
  };

  // STEP 1: Intercept the Refund Click
  const initiateRefund = (order: any) => {
    if (activeStaff?.role !== 'admin') {
      // Cashier clicked it -> Open Manager Override
      setOrderToRefund(order);
      setOverridePin('');
      setOverrideError('');
      setIsOverrideOpen(true);
    } else {
      // Admin clicked it -> Proceed normally
      executeRefund(order, activeStaff.name);
    }
  };

  // STEP 2: Verify the Manager's PIN
  const handlePinPress = (num: string) => {
    const newPin = overridePin + num;
    if (newPin.length <= 4) setOverridePin(newPin);
    if (newPin.length === 4) verifyOverridePin(newPin);
  };

  const verifyOverridePin = async (pin: string) => {
    setIsVerifying(true);
    setOverrideError('');
    try {
      const { data, error } = await supabase.rpc('verify_pin', { entered_pin: pin });
      if (error || !data) throw new Error("Invalid PIN.");
      
      if (data.role !== 'admin') {
        throw new Error("Only an Admin PIN can authorize a refund.");
      }

      // Success! Close override and execute refund using the Manager's name
      setIsOverrideOpen(false);
      setOverridePin('');
      executeRefund(orderToRefund, data.name);

    } catch (err: any) {
      setOverrideError(err.message || "Verification failed.");
      setOverridePin('');
    } finally {
      setIsVerifying(false);
    }
  };

  // STEP 3: The actual Refund Logic
  const executeRefund = async (order: any, authorizerName: string) => {
    const confirmMessage = `WARNING: Are you sure you want to void Order #${order.id.split('-')[0].toUpperCase()}?\n\nThis will:\n1. Record a refund of ${formatCurrency(order.total_amount)}\n2. Return items to inventory\n3. Log this action under ${authorizerName}.`;
    if (!window.confirm(confirmMessage)) {
       setOrderToRefund(null);
       return;
    }

    setProcessingId(order.id);
    try {
      const { data: { user } } = await supabase.auth.getUser();

      for (const item of order.order_items) {
        if (item.products?.id) {
          const { data: productData } = await supabase
            .from('products')
            .select('stock')
            .eq('id', item.products.id)
            .single();

          if (productData) {
            await supabase
              .from('products')
              .update({ stock: productData.stock + item.quantity })
              .eq('id', item.products.id);
          }
        }
      }

      await supabase
        .from('orders')
        .update({ status: 'voided' })
        .eq('id', order.id);

      await supabase.from('activity_logs').insert([{
        store_id: user?.id,
        staff_name: authorizerName, // Logs the Admin who authorized it, not the cashier!
        action: 'VOID_ORDER',
        details: `Voided completed order #${order.id.split('-')[0].toUpperCase()}. Refunded: ${formatCurrency(order.total_amount)} (Authorized by: ${authorizerName})`
      }]);

      setOrders(orders.map(o => o.id === order.id ? { ...o, status: 'voided' } : o));
      triggerInventoryRefresh();
      
      alert("Order successfully voided. Please hand the cash refund to the customer.");

    } catch (error) {
      console.error("Error voiding transaction:", error);
      alert("Failed to void the transaction. Please check connection.");
    } finally {
      setProcessingId(null);
      setOrderToRefund(null);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="bg-white rounded-3xl w-full max-w-4xl flex flex-col h-[85vh] shadow-2xl relative animate-in zoom-in-95 duration-200 overflow-hidden">
        
        {/* MANAGER OVERRIDE OVERLAY */}
        {isOverrideOpen && (
          <div className="absolute inset-0 z-[60] bg-white/90 backdrop-blur-md flex items-center justify-center p-4">
            <div className="bg-white rounded-3xl p-8 max-w-sm w-full shadow-2xl border border-gray-100 text-center animate-in slide-in-from-bottom-4">
              <div className="w-16 h-16 bg-purple-50 rounded-full flex items-center justify-center mx-auto mb-4">
                 <ShieldCheck className="w-8 h-8 text-purple-600" />
              </div>
              <h3 className="text-xl font-black text-gray-900 mb-1">Manager Override</h3>
              <p className="text-sm text-gray-500 font-medium mb-6">Enter an Admin PIN to authorize this refund.</p>

              <div className="flex justify-center gap-3 mb-6">
                {[...Array(4)].map((_, i) => (
                  <div key={i} className={`w-4 h-4 rounded-full transition-all ${i < overridePin.length ? 'bg-purple-600 scale-110' : 'bg-slate-200'}`} />
                ))}
              </div>

              {overrideError && <p className="text-red-500 font-bold text-xs mb-4 bg-red-50 py-2 rounded-xl animate-pulse">{overrideError}</p>}

              <div className="grid grid-cols-3 gap-3">
                {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((num) => (
                  <button key={num} onClick={() => handlePinPress(num.toString())} className="h-14 rounded-2xl bg-slate-50 hover:bg-purple-50 text-slate-900 hover:text-purple-600 text-xl font-black transition-colors">{num}</button>
                ))}
                <button onClick={() => { setIsOverrideOpen(false); setOverridePin(''); }} className="h-14 rounded-2xl bg-gray-100 text-gray-500 flex items-center justify-center font-bold text-sm transition-colors hover:bg-gray-200">Cancel</button>
                <button onClick={() => handlePinPress('0')} className="h-14 rounded-2xl bg-slate-50 hover:bg-purple-50 text-slate-900 hover:text-purple-600 text-xl font-black transition-colors">0</button>
                <button onClick={() => setOverridePin('')} className="h-14 rounded-2xl bg-red-50 text-red-500 flex items-center justify-center font-bold transition-colors hover:bg-red-100"><Delete className="w-5 h-5"/></button>
              </div>
              
              {isVerifying && <p className="text-purple-500 font-bold text-xs mt-4 animate-pulse">Verifying Authorization...</p>}
            </div>
          </div>
        )}

        <div className="p-6 border-b border-gray-100 flex justify-between items-center bg-gray-50 rounded-t-3xl">
          <div>
            <h2 className="text-2xl font-black text-gray-900 flex items-center gap-2">
              <Receipt className="w-6 h-6 text-blue-600" /> Recent Transactions
            </h2>
            <p className="text-sm text-gray-500 mt-1">Review past orders or process refunds</p>
          </div>
          <button onClick={onClose} className="p-2 bg-white rounded-full text-gray-400 hover:text-gray-900 shadow-sm border border-gray-200 transition-colors">
            <X className="w-6 h-6" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 bg-slate-50">
          {loading ? (
            <div className="flex justify-center py-12 text-gray-400 font-medium animate-pulse">Loading history...</div>
          ) : orders.length === 0 ? (
            <div className="flex justify-center py-12 text-gray-400 font-medium">No recent transactions found.</div>
          ) : (
            <div className="space-y-4">
              {orders.map(order => {
                const isVoided = order.status === 'voided';
                const shortId = order.id.split('-')[0].toUpperCase();
                const isGCash = order.payment_method === 'GCash';

                return (
                  <div key={order.id} className={`p-5 rounded-2xl border ${isVoided ? 'bg-red-50/50 border-red-100 opacity-70' : 'bg-white border-gray-200 shadow-sm'} flex flex-col md:flex-row gap-4 justify-between items-start md:items-center transition-all`}>
                    
                    <div className="flex-1 w-full">
                      <div className="flex items-center gap-3 mb-2 flex-wrap">
                        <span className={`font-black px-3 py-1 rounded-lg text-sm ${isVoided ? 'bg-red-100 text-red-700' : 'bg-gray-100 text-gray-700'}`}>
                          #{shortId}
                        </span>
                        <span className="text-sm font-bold text-gray-500">
                          {new Date(order.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                        
                        {/* PAYMENT METHOD BADGE */}
                        {isGCash ? (
                          <span className="flex items-center text-xs font-bold text-blue-700 bg-blue-50 border border-blue-100 px-2 py-1 rounded-md">
                            <CreditCard className="w-3 h-3 mr-1 text-blue-500" /> 
                            GCash {order.payment_reference ? `(Ref: ${order.payment_reference})` : ''}
                          </span>
                        ) : (
                          <span className="flex items-center text-xs font-bold text-green-700 bg-green-50 border border-green-100 px-2 py-1 rounded-md">
                            <Banknote className="w-3 h-3 mr-1 text-green-500" /> Cash
                          </span>
                        )}

                        {isVoided && (
                          <span className="flex items-center text-xs font-bold text-red-600 bg-red-100 px-2 py-1 rounded-md">
                            <AlertCircle className="w-3 h-3 mr-1" /> VOIDED
                          </span>
                        )}
                        {!isVoided && order.status === 'completed' && (
                          <span className="flex items-center text-xs font-bold text-green-600 bg-green-100 px-2 py-1 rounded-md">
                            <CheckCircle2 className="w-3 h-3 mr-1" /> COMPLETED
                          </span>
                        )}
                      </div>
                      
                      <p className="text-sm text-gray-600 font-medium">
                        {order.order_items.map((item: any) => `${item.quantity}x ${item.products?.name}`).join(', ')}
                      </p>
                    </div>

                    <div className="flex items-center gap-6 w-full md:w-auto justify-between md:justify-end border-t md:border-t-0 pt-4 md:pt-0 border-gray-100">
                      <div className="text-right">
                        <p className="text-xs font-bold text-gray-400 uppercase">Total</p>
                        <p className={`text-xl font-black ${isVoided ? 'text-red-500 line-through' : 'text-gray-900'}`}>
                          {formatCurrency(order.total_amount)}
                        </p>
                      </div>

                      {!isVoided && (
                        <button
                          onClick={() => initiateRefund(order)}
                          disabled={processingId === order.id}
                          className="flex items-center gap-2 bg-red-50 hover:bg-red-100 text-red-600 font-bold py-2 px-4 rounded-xl transition-all active:scale-95 disabled:opacity-50 border border-red-100"
                        >
                          <RotateCcw className="w-4 h-4" /> {processingId === order.id ? 'Voiding...' : 'Refund'}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}