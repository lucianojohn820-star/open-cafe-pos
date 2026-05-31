'use client';

import { useEffect, useState, useRef } from 'react';
import { localDB } from '@/lib/localDB';
import { supabase } from '@/lib/supabase';
import { usePOSStore } from '@/lib/store';
import { Wifi, WifiOff } from 'lucide-react';

export default function SyncProvider({ children }: { children: React.ReactNode }) {
  const [isOnline, setIsOnline] = useState(true);
  const [isSyncing, setIsSyncing] = useState(false);
  const { triggerInventoryRefresh } = usePOSStore();
  
  // NEW FIX: A synchronous lock to prevent the browser from double-firing the sync!
  const syncLock = useRef(false);

  useEffect(() => {
    // Check initial status
    setIsOnline(navigator.onLine);

    const handleOnline = async () => {
      setIsOnline(true);
      await syncOfflineData();
    };

    const handleOffline = () => {
      setIsOnline(false);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    // Initial sync check on page load if online
    if (navigator.onLine) {
      syncOfflineData();
    }

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const syncOfflineData = async () => {
    // If the lock is active, completely ignore the duplicate request
    if (syncLock.current) return;
    
    // Immediately lock the door so no other syncs can start
    syncLock.current = true;
    setIsSyncing(true);

    try {
      // 1. Sync Offline Orders
      const pendingOrders = await localDB.offlineOrders.where('status').equals('pending_sync').toArray();
      
      for (const order of pendingOrders) {
        try {
          const { error } = await supabase.rpc('process_checkout', { payload: order.payload });
          
          if (!error) {
            // Success! Remove from local DB
            await localDB.offlineOrders.delete(order.id);
          } else {
            // Update local DB with error so we don't get stuck in a loop
            await localDB.offlineOrders.update(order.id, { status: 'failed', error_message: error.message });
          }
        } catch (err) {
          console.error("Failed to sync order:", order.id, err);
        }
      }

      // 2. Sync Offline Logs
      const pendingLogs = await localDB.offlineLogs.toArray();
      if (pendingLogs.length > 0) {
        const logsPayload = pendingLogs.map(log => log.payload);
        const { error } = await supabase.from('activity_logs').insert(logsPayload);
        if (!error) {
           await localDB.offlineLogs.clear();
        }
      }

      // 3. Refresh live inventory once sync is done
      if (pendingOrders.length > 0) {
        triggerInventoryRefresh();
        alert(`Successfully synced ${pendingOrders.length} offline orders to the cloud!`);
      }

    } catch (error) {
      console.error("Critical Sync Error:", error);
    } finally {
      // Unlock the door when completely finished
      setIsSyncing(false);
      syncLock.current = false;
    }
  };

  return (
    <>
      {!isOnline && (
        <div className="fixed top-0 left-0 right-0 bg-orange-500 text-white p-1 text-center text-xs font-bold z-[100] flex items-center justify-center gap-2 shadow-md h-6">
          <WifiOff className="w-3 h-3" /> OFFLINE MODE: Transactions will be saved locally.
        </div>
      )}
      {isOnline && isSyncing && (
        <div className="fixed top-0 left-0 right-0 bg-blue-500 text-white p-1 text-center text-xs font-bold z-[100] flex items-center justify-center gap-2 shadow-md h-6 animate-pulse">
          <Wifi className="w-3 h-3" /> Syncing offline data to cloud...
        </div>
      )}
      <div className={!isOnline ? "pt-6" : ""}>
        {children}
      </div>
    </>
  );
}