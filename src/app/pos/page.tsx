'use client';

import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { usePOSStore } from '@/lib/store';
import ProductGrid from '@/components/bento/ProductGrid';
import CartPanel from '@/components/bento/CartPanel';
import PendingOrdersModal from '@/components/ui/PendingOrdersModal';
import TransactionHistoryModal from '@/components/ui/TransactionHistoryModal';
import {
  Coffee, UserCircle, LayoutDashboard, Bell, Lock, Delete, ShieldCheck,
  ShoppingCart, X, Receipt, WifiOff, Moon, Sun, Search
} from 'lucide-react';
import { formatCurrency } from '@/lib/utils';
import { localDB } from '@/lib/localDB';

export default function POSPage() {
  const [pendingCount, setPendingCount] = useState(0);
  const [isPendingModalOpen, setIsPendingModalOpen] = useState(false);
  const [isHistoryModalOpen, setIsHistoryModalOpen] = useState(false);
  const [isMounted, setIsMounted] = useState(false);
  const [isOnline, setIsOnline] = useState(true);
  const [darkMode, setDarkMode] = useState(false);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);
  const [searchTerm, setSearchTerm] = useState(''); // UI ready for future product filtering

  const { activeStaff, setActiveStaff, cart, getCartTotal } = usePOSStore();
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState('');
  const [isCheckingPin, setIsCheckingPin] = useState(false);

  const [isCheckingSetup, setIsCheckingSetup] = useState(true);
  const [isFirstSetup, setIsFirstSetup] = useState(false);
  const [setupName, setSetupName] = useState('Store Admin');
  const [setupPin, setSetupPin] = useState('');
  const [isSubmittingSetup, setIsSubmittingSetup] = useState(false);

  const [isMobileCartOpen, setIsMobileCartOpen] = useState(false);

  // Apply dark mode class to html
  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [darkMode]);

  const showToast = (message: string, type: 'success' | 'error') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 3000);
  };

  const fetchPendingCount = async () => {
    if (!navigator.onLine) return;

    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      const { count } = await supabase
        .from('orders')
        .select('*', { count: 'exact', head: true })
        .eq('status', 'pending')
        .eq('store_id', user.id);

      setPendingCount(count || 0);
    } catch (e) {
      console.error('Failed to fetch pending count', e);
    }
  };

  useEffect(() => {
    setIsMounted(true);
    setIsOnline(navigator.onLine);

    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    let currentStaff = null;
    const savedSession = sessionStorage.getItem('pos_staff');
    if (savedSession) {
      currentStaff = JSON.parse(savedSession);
      setActiveStaff(currentStaff);
    }

    const checkInitialSetup = async () => {
      if (!navigator.onLine) {
        setIsCheckingSetup(false);
        return;
      }

      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) return;

        const { data, error } = await supabase
          .from('staff')
          .select('id')
          .eq('store_id', user.id);

        if (error) throw error;

        if (!data || data.length === 0) {
          setIsFirstSetup(true);
          sessionStorage.removeItem('pos_staff');
          setActiveStaff(null);
        } else if (currentStaff) {
          const belongsToThisStore = data.some(s => s.id === currentStaff.id);
          if (!belongsToThisStore) {
            sessionStorage.removeItem('pos_staff');
            setActiveStaff(null);
          }
        }
      } catch (err) {
        console.error('Setup check error', err);
      } finally {
        setIsCheckingSetup(false);
      }
    };

    checkInitialSetup();
    fetchPendingCount();

    let channel: any;
    if (navigator.onLine) {
      channel = supabase
        .channel('realtime-orders')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, () =>
          fetchPendingCount()
        )
        .subscribe();
    }

    return () => {
      if (channel) supabase.removeChannel(channel);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const handleLockRegister = async () => {
    if (activeStaff) {
      if (navigator.onLine) {
        const { data: { user } } = await supabase.auth.getUser();
        await supabase.from('activity_logs').insert([
          {
            store_id: user?.id,
            staff_name: activeStaff.name,
            action: 'LOGOUT',
            details: 'Locked the POS register',
          },
        ]);
      } else {
        await localDB.offlineLogs.add({
          id: crypto.randomUUID(),
          payload: {
            staff_name: activeStaff.name,
            action: 'LOGOUT',
            details: '[OFFLINE] Locked the POS register',
          },
          created_at: new Date(),
        });
      }
      showToast('Register locked', 'success');
    }

    setActiveStaff(null);
    sessionStorage.removeItem('pos_staff');
  };

  const handleTerminalLogout = async () => {
    if (navigator.onLine) {
      await supabase.auth.signOut();
    }
    setActiveStaff(null);
    sessionStorage.removeItem('pos_staff');
    window.location.href = '/login';
  };

  const handlePinSubmit = async (pin: string) => {
    if (!navigator.onLine) {
      setPinError('Cannot verify PIN while offline.');
      setPinInput('');
      return;
    }

    setIsCheckingPin(true);
    setPinError('');
    try {
      const { data, error } = await supabase.rpc('verify_pin', { entered_pin: pin });
      if (error || !data) throw new Error('Invalid PIN');

      const staffObj = { id: data.id, name: data.name, role: data.role };
      setActiveStaff(staffObj);
      sessionStorage.setItem('pos_staff', JSON.stringify(staffObj));
      setPinInput('');
      showToast(`Welcome back, ${staffObj.name}`, 'success');

      const { data: { user } } = await supabase.auth.getUser();
      await supabase.from('activity_logs').insert([
        {
          store_id: user?.id,
          staff_name: staffObj.name,
          action: 'LOGIN',
          details: 'Unlocked the POS register',
        },
      ]);
    } catch (err) {
      setPinError('Invalid PIN for this store. Try again.');
      setPinInput('');
    } finally {
      setIsCheckingPin(false);
    }
  };

  const handleCreateAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!navigator.onLine) return alert('You must be connected to the internet for the initial setup.');
    if (setupPin.length < 4) return alert('PIN must be at least 4 digits');
    setIsSubmittingSetup(true);

    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error('Terminal session expired.');

      const { data, error } = await supabase.from('staff').insert([
        {
          store_id: user.id,
          name: setupName,
          pin: setupPin,
          role: 'admin',
        },
      ]).select().single();

      if (error) throw error;

      const staffObj = { id: data.id, name: data.name, role: data.role };
      setActiveStaff(staffObj);
      sessionStorage.setItem('pos_staff', JSON.stringify(staffObj));
      setIsFirstSetup(false);
      showToast('Admin created and logged in', 'success');

      await supabase.from('activity_logs').insert([
        {
          store_id: user.id,
          staff_name: staffObj.name,
          action: 'LOGIN',
          details: 'Completed initial store setup and logged in.',
        },
      ]);
    } catch (err: any) {
      alert(err.message || 'Failed to create Admin');
    } finally {
      setIsSubmittingSetup(false);
    }
  };

  if (!isMounted || isCheckingSetup) {
    return (
      <div className="min-h-screen bg-gray-100 dark:bg-gray-900 flex items-center justify-center text-blue-600 dark:text-blue-400 font-bold">
        Loading Terminal...
      </div>
    );
  }

  // Lock Screen / First Setup
  if (!activeStaff) {
    return (
      <div className={`min-h-screen flex flex-col items-center justify-center p-4 transition-colors duration-300 ${darkMode ? 'bg-gray-900' : 'bg-gray-100'}`}>
        <div className={`rounded-[2.5rem] p-8 md:p-10 max-w-sm w-full shadow-2xl text-center animate-in zoom-in-95 duration-300 ${
          darkMode ? 'bg-gray-800 text-white shadow-gray-900/50' : 'bg-white text-gray-900'
        }`}>
          {isFirstSetup ? (
            <form onSubmit={handleCreateAdmin}>
              <div className="w-20 h-20 bg-purple-100 dark:bg-purple-900/30 rounded-full flex items-center justify-center mx-auto mb-6">
                <ShieldCheck className="w-10 h-10 text-purple-600 dark:text-purple-400" />
              </div>
              <h1 className="text-2xl font-black mb-2">Store Setup</h1>
              <p className="text-gray-500 dark:text-gray-400 font-medium mb-8 text-sm">
                Create the first Admin PIN for this terminal.
              </p>

              <div className="space-y-4 mb-8 text-left">
                <div>
                  <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-2">
                    Admin Name
                  </label>
                  <input
                    type="text"
                    required
                    value={setupName}
                    onChange={(e) => setSetupName(e.target.value)}
                    className={`w-full p-4 rounded-2xl outline-none font-bold ${
                      darkMode ? 'bg-gray-700 border-gray-600 text-gray-100' : 'bg-gray-50 border-gray-200 text-gray-900'
                    } border`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-2">
                    Secure PIN
                  </label>
                  <input
                    type="password"
                    maxLength={6}
                    required
                    placeholder="e.g. 1234"
                    value={setupPin}
                    onChange={(e) => setSetupPin(e.target.value.replace(/[^0-9]/g, ''))}
                    className={`w-full p-4 rounded-2xl outline-none font-black text-center text-xl tracking-widest ${
                      darkMode ? 'bg-gray-700 border-gray-600 text-gray-100' : 'bg-gray-50 border-gray-200 text-gray-900'
                    } border`}
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={isSubmittingSetup}
                className="w-full bg-purple-600 hover:bg-purple-700 text-white font-black py-4 rounded-2xl shadow-lg transition-all active:scale-95 disabled:opacity-50"
              >
                {isSubmittingSetup ? 'Creating...' : 'Set Admin PIN'}
              </button>
            </form>
          ) : (
            <>
              <div className="w-20 h-20 bg-blue-100 dark:bg-blue-900/30 rounded-full flex items-center justify-center mx-auto mb-6">
                <Lock className="w-10 h-10 text-blue-600 dark:text-blue-400" />
              </div>
              <h1 className="text-2xl font-black mb-2">System Locked</h1>
              <p className="text-gray-500 dark:text-gray-400 font-medium mb-8 text-sm">
                Enter your staff PIN to access register
              </p>

              <div className="flex justify-center gap-3 mb-8">
                {[...Array(4)].map((_, i) => (
                  <div
                    key={i}
                    className={`w-4 h-4 rounded-full transition-all ${
                      i < pinInput.length
                        ? 'bg-blue-600 dark:bg-blue-400 scale-110'
                        : 'bg-gray-200 dark:bg-gray-600'
                    }`}
                  />
                ))}
              </div>

              {pinError && (
                <p className="text-red-500 dark:text-red-400 font-bold text-sm mb-4 bg-red-50 dark:bg-red-900/30 py-2 rounded-xl animate-pulse">
                  {pinError}
                </p>
              )}

              <div className="grid grid-cols-3 gap-3 md:gap-4 mb-6">
                {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((num) => (
                  <button
                    key={num}
                    onClick={() => {
                      const newPin = pinInput + num;
                      if (newPin.length <= 4) setPinInput(newPin);
                      if (newPin.length === 4) handlePinSubmit(newPin);
                    }}
                    className={`h-14 md:h-16 rounded-2xl text-2xl font-black transition-colors border ${
                      darkMode
                        ? 'bg-gray-700 hover:bg-blue-900/20 text-gray-100 border-gray-600'
                        : 'bg-gray-50 hover:bg-blue-50 text-gray-900 hover:text-blue-600 border-gray-100'
                    }`}
                  >
                    {num}
                  </button>
                ))}
                <button
                  onClick={() => setPinInput('')}
                  className={`h-14 md:h-16 rounded-2xl flex items-center justify-center font-bold transition-colors border ${
                    darkMode
                      ? 'bg-red-900/20 text-red-400 border-red-800'
                      : 'bg-red-50 text-red-500 border-red-100'
                  }`}
                >
                  <Delete className="w-6 h-6" />
                </button>
                <button
                  onClick={() => {
                    const newPin = pinInput + '0';
                    if (newPin.length <= 4) setPinInput(newPin);
                    if (newPin.length === 4) handlePinSubmit(newPin);
                  }}
                  className={`h-14 md:h-16 rounded-2xl text-2xl font-black transition-colors border ${
                    darkMode
                      ? 'bg-gray-700 hover:bg-blue-900/20 text-gray-100 border-gray-600'
                      : 'bg-gray-50 hover:bg-blue-50 text-gray-900 hover:text-blue-600 border-gray-100'
                  }`}
                >
                  0
                </button>
                <button
                  onClick={handleTerminalLogout}
                  className={`h-14 md:h-16 rounded-2xl text-xs font-bold transition-colors border ${
                    darkMode
                      ? 'bg-gray-600 text-gray-300 hover:bg-gray-500 border-gray-500'
                      : 'bg-gray-100 text-gray-500 hover:bg-gray-200 border-gray-200'
                  }`}
                >
                  Sign<br/>Out
                </button>
              </div>
              {isCheckingPin && (
                <p className="text-blue-500 dark:text-blue-400 font-bold text-sm">Verifying...</p>
              )}
            </>
          )}
        </div>
      </div>
    );
  }

  const cartItemCount = cart.reduce((sum, item) => sum + item.cart_quantity, 0);

  return (
    <div
      className={`flex flex-col md:flex-row w-full overflow-hidden font-sans relative transition-colors duration-300 ${
        darkMode ? 'bg-gray-900 text-gray-100' : 'bg-[#f4f4f5] text-gray-900'
      } ${isOnline ? 'h-screen' : 'h-[calc(100vh-24px)]'}`}
    >
      {/* Toast Notification */}
      {toast && (
        <div
          className={`fixed top-6 right-6 z-50 px-6 py-3 rounded-xl shadow-lg text-white font-bold flex items-center gap-2 animate-in slide-in-from-right duration-300 ${
            toast.type === 'success' ? 'bg-green-600' : 'bg-red-600'
          }`}
        >
          {toast.type === 'success' ? (
            <CheckCircle2 className="w-5 h-5" />
          ) : (
            <AlertTriangle className="w-5 h-5" />
          )}
          {toast.message}
          <button onClick={() => setToast(null)} className="ml-2">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* LEFT SIDE: Products */}
      <div className="flex-1 flex flex-col h-full relative w-full pb-20 md:pb-0">
        <header
          className={`h-[72px] md:h-[88px] backdrop-blur-md border-b flex items-center justify-between px-4 md:px-8 z-20 shadow-sm sticky top-0 shrink-0 ${
            darkMode ? 'bg-gray-800/80 border-gray-700' : 'bg-white/80 border-gray-200/60'
          }`}
        >
          <div className="flex items-center gap-3 md:gap-4">
            <div className="bg-gradient-to-br from-blue-500 to-blue-700 text-white p-2 md:p-3 rounded-xl md:rounded-2xl shadow-lg">
              <Coffee className="w-5 h-5 md:w-6 md:h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-xl md:text-2xl font-black tracking-tight leading-none">
                  COFFEE<span className="text-blue-600 dark:text-blue-400">POS</span>
                </h1>
                {!isOnline && (
                  <span className="bg-orange-100 dark:bg-orange-900/40 text-orange-600 dark:text-orange-400 px-2 py-0.5 rounded text-[10px] font-black uppercase tracking-wider flex items-center">
                    <WifiOff className="w-3 h-3 mr-1" /> Offline
                  </span>
                )}
              </div>
              <p className="hidden md:block text-xs font-bold text-gray-400 dark:text-gray-500 tracking-widest uppercase mt-1">
                Cashier Register
              </p>
            </div>
          </div>

          <div className="flex items-center space-x-2 xl:space-x-4">
            {/* Dark Mode Toggle */}
            <button
              onClick={() => setDarkMode(!darkMode)}
              className={`p-2 xl:p-3 rounded-xl xl:rounded-2xl transition-all border shadow-sm ${
                darkMode
                  ? 'bg-gray-700 border-gray-600 text-yellow-400 hover:bg-gray-600'
                  : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-50'
              }`}
              title="Toggle dark mode"
            >
              {darkMode ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
            </button>

            {/* Search (UI placeholder - filtering to be implemented in ProductGrid) */}
            <div className="hidden md:flex items-center relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search products..."
                className={`pl-10 pr-4 py-2 rounded-xl text-sm font-medium outline-none transition w-40 xl:w-56 ${
                  darkMode
                    ? 'bg-gray-700 border-gray-600 text-gray-100 placeholder-gray-400 focus:ring-2 focus:ring-blue-500'
                    : 'bg-gray-100 border-gray-200 text-gray-900 placeholder-gray-400 focus:ring-2 focus:ring-blue-500'
                } border`}
              />
            </div>

            <button
              onClick={() =>
                isOnline
                  ? setIsHistoryModalOpen(true)
                  : alert('Transaction history requires an internet connection.')
              }
              className={`relative p-2 xl:p-3 rounded-xl xl:rounded-2xl transition-all shadow-sm border ${
                !isOnline
                  ? 'opacity-50 cursor-not-allowed bg-gray-100 dark:bg-gray-700'
                  : 'hover:bg-gray-50 dark:hover:bg-gray-700 active:scale-95'
              } ${darkMode ? 'bg-gray-800 border-gray-700' : 'bg-white border-gray-200'}`}
              title="Transaction History"
            >
              <Receipt className={`w-5 h-5 ${darkMode ? 'text-gray-300' : 'text-gray-600'}`} />
            </button>

            <button
              onClick={() =>
                isOnline
                  ? setIsPendingModalOpen(true)
                  : alert('Pending online orders cannot be viewed while offline.')
              }
              className={`relative p-2 xl:p-3 rounded-xl xl:rounded-2xl transition-all shadow-sm border group ${
                !isOnline
                  ? 'opacity-50 cursor-not-allowed bg-gray-100 dark:bg-gray-700'
                  : 'hover:bg-gray-50 dark:hover:bg-gray-700 active:scale-95'
              } ${darkMode ? 'bg-gray-800 border-gray-700' : 'bg-white border-gray-200'}`}
            >
              <Bell
                className={`w-5 h-5 transition-colors ${
                  !isOnline
                    ? 'text-gray-400'
                    : darkMode
                    ? 'text-gray-300 group-hover:text-white'
                    : 'text-gray-600 group-hover:text-gray-900'
                }`}
              />
              {pendingCount > 0 && isOnline && (
                <span className="absolute -top-2 -right-2 bg-red-500 text-white text-[10px] md:text-[11px] font-black w-5 h-5 md:w-6 md:h-6 flex items-center justify-center rounded-full animate-bounce shadow-md ring-4 ring-white dark:ring-gray-800">
                  {pendingCount}
                </span>
              )}
            </button>

            {activeStaff.role === 'admin' && (
              <button
                onClick={() =>
                  isOnline
                    ? (window.location.href = '/admin')
                    : alert('Admin dashboard is not accessible offline.')
                }
                className={`hidden md:flex items-center p-2 xl:px-5 xl:py-3 text-sm font-bold rounded-xl xl:rounded-2xl transition-all border shadow-sm ${
                  !isOnline
                    ? 'opacity-50 cursor-not-allowed'
                    : 'hover:bg-gray-50 dark:hover:bg-gray-700 active:scale-95'
                } ${darkMode ? 'bg-gray-800 border-gray-700 text-gray-300' : 'bg-white border-gray-200 text-gray-700'}`}
              >
                <LayoutDashboard className="w-5 h-5 xl:mr-2 text-blue-600 dark:text-blue-400" />
                <span className="hidden xl:inline">Admin</span>
              </button>
            )}

            <div
              className={`hidden md:flex items-center text-sm font-bold p-2 xl:px-5 xl:py-3 rounded-xl xl:rounded-2xl border ${
                darkMode ? 'bg-blue-900/20 border-blue-800 text-blue-400' : 'bg-blue-50/50 border-blue-100 text-gray-700'
              }`}
            >
              <UserCircle className="w-5 h-5 xl:mr-2 text-blue-500 dark:text-blue-400" />
              <span className="hidden xl:inline">{activeStaff.name}</span>
            </div>

            <button
              onClick={handleLockRegister}
              className={`flex items-center p-2 xl:px-5 xl:py-3 text-xs md:text-sm font-bold rounded-xl xl:rounded-2xl transition-all border shadow-sm active:scale-95 ${
                darkMode
                  ? 'bg-gray-700 hover:bg-gray-600 text-gray-300 border-gray-600'
                  : 'bg-gray-100 hover:bg-gray-200 text-gray-600 border-gray-200'
              }`}
            >
              <Lock className="w-5 h-5 xl:mr-2" />
              <span className="hidden xl:inline">Lock Register</span>
            </button>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto relative p-2 md:p-3">
          <ProductGrid />
        </main>
      </div>

      {/* MOBILE FLOATING CART BUTTON */}
      <div className="md:hidden fixed bottom-4 left-4 right-4 z-30">
        <button
          onClick={() => setIsMobileCartOpen(true)}
          className={`w-full p-4 rounded-2xl shadow-2xl flex items-center justify-between transition-all active:scale-95 border ${
            darkMode
              ? 'bg-gray-800 text-white border-gray-700 hover:bg-gray-700'
              : 'bg-gray-900 text-white border-gray-700 hover:bg-gray-800'
          }`}
        >
          <div className="flex items-center">
            <div className="bg-blue-600 text-white w-10 h-10 rounded-full flex items-center justify-center font-black shadow-inner mr-3">
              {cartItemCount}
            </div>
            <span className="font-bold text-lg">View Register Cart</span>
          </div>
          <div className="font-black text-xl">{formatCurrency(getCartTotal())}</div>
        </button>
      </div>

      {/* RIGHT SIDE / MODAL: Cart Panel */}
      <div
        className={`fixed inset-0 z-50 bg-black/50 md:static md:bg-transparent transition-opacity md:w-[350px] lg:w-[410px] xl:w-[450px] shrink-0 ${
          isMobileCartOpen
            ? 'opacity-100 pointer-events-auto'
            : 'opacity-0 pointer-events-none md:opacity-100 md:pointer-events-auto'
        }`}
      >
        <aside
          className={`absolute bottom-0 left-0 right-0 h-[85dvh] md:h-full md:static w-full rounded-t-3xl md:rounded-none shadow-2xl md:shadow-[-4px_0_24px_rgba(0,0,0,0.05)] border-t md:border-t-0 md:border-l flex flex-col transition-transform duration-300 transform ${
            isMobileCartOpen ? 'translate-y-0' : 'translate-y-full md:translate-y-0'
          } ${darkMode ? 'bg-gray-800 border-gray-700' : 'bg-white border-gray-200/60'}`}
        >
          {/* Mobile Close Button */}
          <div className="md:hidden flex justify-between items-center p-4 border-b rounded-t-3xl shrink-0 bg-gray-50 dark:bg-gray-700/50 border-gray-100 dark:border-gray-700">
            <h2 className="font-black text-lg">Current Order</h2>
            <button
              onClick={() => setIsMobileCartOpen(false)}
              className="p-2 rounded-full text-gray-400 border border-gray-200 dark:border-gray-600 shadow-sm bg-white dark:bg-gray-600"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="flex-1 overflow-hidden flex flex-col pb-8 md:pb-0">
            <CartPanel />
          </div>
        </aside>
      </div>

      <PendingOrdersModal isOpen={isPendingModalOpen} onClose={() => setIsPendingModalOpen(false)} />
      <TransactionHistoryModal isOpen={isHistoryModalOpen} onClose={() => setIsHistoryModalOpen(false)} />
    </div>
  );
}

// Missing icon components (simple inline fallback)
const CheckCircle2 = ({ className }: { className?: string }) => (
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className}>
    <path d="M12 22c5.523 0 10-4.477 10-10S17.523 2 12 2 2 6.477 2 12s4.477 10 10 10z" />
    <path d="m9 12 2 2 4-4" />
  </svg>
);

const AlertTriangle = ({ className }: { className?: string }) => (
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className}>
    <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" />
    <path d="M12 9v4" />
    <path d="M12 17h.01" />
  </svg>
);