'use client';

import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { formatCurrency } from '@/lib/utils';
import { X, CheckCircle, Clock, Utensils, ShoppingBag, XCircle } from 'lucide-react';
import { usePOSStore } from '@/lib/store';

interface PendingOrdersModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export default function PendingOrdersModal({ isOpen, onClose }: PendingOrdersModalProps) {
  const [orders, setOrders] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;

    fetchPendingOrders();

    const channel = supabase
      .channel('modal-pending-orders')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, async (payload: any) => {
        const { data: { user } } = await supabase.auth.getUser();
        
        if (payload.new && payload.new.store_id === user?.id) {
          fetchPendingOrders();
        }
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [isOpen]);

  const fetchPendingOrders = async () => {
    setLoading(true);
    
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
      setLoading(false);
      return;
    }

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
      .eq('status', 'pending')
      .order('created_at', { ascending: true });

    if (error) {
      console.error("Error fetching pending orders:", error);
    }

    if (data) setOrders(data);
    setLoading(false);
  };

  const transferToRegister = async (order: any) => {
    setProcessingId(order.id);
    try {
      const { data: { user } } = await supabase.auth.getUser();

      const transferredCart = order.order_items.map((item: any) => ({
        id: item.products?.id || crypto.randomUUID(),
        name: item.products?.name || 'Unknown Product',
        category: 'Online Order',
        price: item.price_at_time, 
        stock: (item.products?.stock || 0) + item.quantity,
        is_active: true,
        cart_quantity: item.quantity,
        is_pre_deducted: true 
      }));

      // NEW: We are saving the order.id into the store as activeOrderId!
      usePOSStore.setState({ cart: transferredCart, activeOrderId: order.id });

      await supabase
        .from('orders')
        .update({ status: 'transferred_to_pos' })
        .eq('id', order.id)
        // @ts-ignore 
        .eq('store_id', user?.id); 

      setOrders(orders.filter(o => o.id !== order.id));
      
      setToastMessage(`Order sent to register!`);
      setTimeout(() => {
        setToastMessage(null);
        onClose(); 
      }, 2000); 
      
    } catch (error) {
      console.error("Transfer error:", error);
      alert("Failed to transfer order to register.");
    } finally {
      setProcessingId(null);
    }
  };

  // NEW: Reject and Void the Order
  const rejectOrder = async (order: any) => {
    if (!window.confirm("Are you sure you want to reject this order? The customer will not receive their items and stock will be restored.")) return;
    
    setProcessingId(order.id);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      const activeStaff = usePOSStore.getState().activeStaff;

      // 1. Restore the stock for each item back into the DB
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

      // 2. Update order status to voided
      await supabase
        .from('orders')
        .update({ status: 'voided' })
        .eq('id', order.id)
        // @ts-ignore
        .eq('store_id', user?.id);

      // 3. Log the activity for security audit
      await supabase.from('activity_logs').insert([{
        store_id: user?.id,
        staff_name: activeStaff?.name || 'Unknown Staff',
        action: 'VOID_ORDER',
        details: `Rejected pending online order #${order.id.split('-')[0].toUpperCase()}. Restored stock.`
      }]);

      // 4. Remove from UI
      setOrders(orders.filter(o => o.id !== order.id));
      
      setToastMessage(`Order rejected and voided!`);
      setTimeout(() => {
        setToastMessage(null);
        if (orders.length === 1) onClose(); // Close if it was the last order
      }, 2000);
      
    } catch (error) {
      console.error("Reject error:", error);
      alert("Failed to reject order.");
    } finally {
      setProcessingId(null);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      
      {toastMessage && (
        <div className="absolute top-8 left-1/2 -translate-x-1/2 z-[60] bg-green-500 text-white px-6 py-3 rounded-full shadow-2xl flex items-center gap-3 font-bold animate-in slide-in-from-top-4 fade-in duration-300">
          <CheckCircle className="w-5 h-5 text-white" />
          {toastMessage}
        </div>
      )}

      <div className="bg-white rounded-3xl w-full max-w-3xl flex flex-col h-[80vh] shadow-2xl relative animate-in zoom-in-95 duration-200">
        
        <div className="p-6 border-b border-gray-100 flex justify-between items-center bg-gray-50 rounded-t-3xl">
          <div>
            <h2 className="text-2xl font-black text-gray-900">Pending Online Orders</h2>
            <p className="text-sm text-gray-500 mt-1">Customers waiting to pay at counter</p>
          </div>
          <button onClick={onClose} className="p-2 bg-white rounded-full text-gray-400 hover:text-gray-900 shadow-sm border border-gray-200">
            <X className="w-6 h-6" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 bg-gray-50/50">
          {loading ? (
            <div className="flex justify-center py-12 text-gray-400">Loading queue...</div>
          ) : orders.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-20 text-gray-400">
              <CheckCircle className="w-16 h-16 text-gray-200 mb-4" />
              <p className="text-xl font-bold text-gray-400">The queue is clear!</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4">
              {orders.map(order => {
                const shortId = order.id.split('-')[0].toUpperCase();
                const isDineIn = order.order_type === 'Dine In';
                
                return (
                  <div key={order.id} className="bg-white border border-gray-200 rounded-2xl p-5 shadow-sm flex flex-col md:flex-row gap-6">
                    
                    {/* Order Info */}
                    <div className="flex-1">
                      <div className="flex flex-wrap items-center gap-3 mb-4">
                        <span className="bg-blue-100 text-blue-700 font-black px-3 py-1 rounded-lg text-lg">
                          #{shortId}
                        </span>
                        
                        <span className={`flex items-center text-xs font-bold px-2.5 py-1 rounded-md ${isDineIn ? 'bg-purple-100 text-purple-700' : 'bg-green-100 text-green-700'}`}>
                          {isDineIn ? <Utensils className="w-3 h-3 mr-1" /> : <ShoppingBag className="w-3 h-3 mr-1" />}
                          {order.order_type || 'Take Out'}
                        </span>

                        <span className="flex items-center text-xs font-bold text-orange-500 bg-orange-50 px-2 py-1 rounded-md border border-orange-100">
                          <Clock className="w-3 h-3 mr-1" /> Pending Payment
                        </span>
                      </div>
                      
                      <div className="space-y-2 bg-gray-50 p-3 rounded-xl border border-gray-100">
                        {order.order_items.map((item: any, idx: number) => (
                          <div key={idx} className="flex justify-between text-sm text-gray-700">
                            <span><span className="font-black text-gray-900 mr-2">{item.quantity}x</span> {item.products?.name || 'Unknown Product'}</span>
                            <span className="text-gray-500 font-medium">{formatCurrency(item.price_at_time * item.quantity)}</span>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Action Area */}
                    <div className="flex flex-col justify-end items-end border-t md:border-t-0 md:border-l border-gray-100 pt-4 md:pt-0 md:pl-6 min-w-[200px] gap-2">
                      <span className="text-sm text-gray-500 font-medium mb-1">Total Due</span>
                      <span className="text-3xl font-black text-gray-900 mb-2">{formatCurrency(order.total_amount)}</span>
                      
                      <button
                        onClick={() => transferToRegister(order)}
                        disabled={processingId === order.id}
                        className="w-full bg-blue-600 hover:bg-blue-700 text-white font-bold py-3 px-4 rounded-xl shadow-sm transition-all active:scale-95 disabled:opacity-50"
                      >
                        {processingId === order.id ? 'Processing...' : 'Send to Register'}
                      </button>

                      {/* NEW REJECT BUTTON */}
                      <button
                        onClick={() => rejectOrder(order)}
                        disabled={processingId === order.id}
                        className="w-full flex items-center justify-center gap-2 bg-red-50 hover:bg-red-100 text-red-600 font-bold py-3 px-4 rounded-xl transition-all active:scale-95 disabled:opacity-50"
                      >
                        <XCircle className="w-5 h-5" /> Reject Order
                      </button>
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