'use client';

import { useEffect, useState, useMemo, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import { formatCurrency } from '@/lib/utils';
import { format, subDays, startOfWeek, endOfWeek, subWeeks } from 'date-fns';
import {
  LayoutDashboard, Package, ClipboardList, LogOut, Home, AlertTriangle, Check, Plus, X,
  TrendingUp, DollarSign, Settings, Users, Monitor, Shield, Activity, UserCircle,
  QrCode, Trash2, Download, Archive, RefreshCcw, Trophy, BookOpen, Banknote, CreditCard,
  Calendar, Search, ChevronDown, ChevronUp, Menu, Moon, Sun, Edit, FileDown, Filter,
  ArrowUpDown
} from 'lucide-react';
import { usePOSStore } from '@/lib/store';

// ---------- Type Definitions ----------
interface Product {
  id: string;
  store_id: string;
  name: string;
  category: string;
  price: number;
  stock: number;
  initial_stock: number;
  image_url?: string;
  is_active: boolean;
}

interface OrderItem {
  id: string;
  order_id: string;
  product_id: string;
  quantity: number;
  products?: { name: string };
  product_name?: string;
  name?: string;
}

interface Order {
  id: string;
  store_id: string;
  payment_method: string;
  payment_reference?: string;
  total_amount: number;
  status: string;
  created_at: string;
  order_items: OrderItem[];
}

interface Staff {
  id: string;
  store_id: string;
  name: string;
  pin: string;
  role: 'admin' | 'cashier';
}

interface ActivityLog {
  id: string;
  store_id: string;
  staff_name: string;
  action: string;
  details: string;
  created_at: string;
}

interface CreditGroup {
  id: string;
  payment_reference: string;
  created_at: string;
  total_amount: number;
  order_items: OrderItem[];
  original_orders: Order[];
}

interface NewProductForm {
  name: string;
  category: string;
  price: string;
  stock: string;
}

interface NewStaffForm {
  name: string;
  pin: string;
  role: 'cashier' | 'admin';
}

// ---------- Constants ----------
const DATE_PRESETS = [
  { label: 'Today', value: format(new Date(), 'yyyy-MM-dd') },
  { label: 'Yesterday', value: format(subDays(new Date(), 1), 'yyyy-MM-dd') },
  { label: 'This Week', value: `${format(startOfWeek(new Date(), { weekStartsOn: 1 }), 'yyyy-MM-dd')}_${format(new Date(), 'yyyy-MM-dd')}` },
  { label: 'Last Week', value: `${format(startOfWeek(subWeeks(new Date(), 1), { weekStartsOn: 1 }), 'yyyy-MM-dd')}_${format(endOfWeek(subWeeks(new Date(), 1), { weekStartsOn: 1 }), 'yyyy-MM-dd')}` },
  { label: 'All Time', value: '' },
];

const ITEMS_PER_PAGE = 10;

// ---------- Component ----------
export default function AdminDashboard() {
  const { activeStaff, setActiveStaff } = usePOSStore();
  const [isMounted, setIsMounted] = useState(false);
  const [activeTab, setActiveTab] = useState<'overview' | 'orders' | 'inventory' | 'credit' | 'logs' | 'settings'>('overview');
  const [selectedDate, setSelectedDate] = useState<string>(format(new Date(), 'yyyy-MM-dd'));
  const [customDateRange, setCustomDateRange] = useState<string>('');

  // Data
  const [orders, setOrders] = useState<Order[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [logs, setLogs] = useState<ActivityLog[]>([]);
  const [staffList, setStaffList] = useState<Staff[]>([]);
  const [loading, setLoading] = useState(true);
  const [updatingStockId, setUpdatingStockId] = useState<string | null>(null);
  const [storeId, setStoreId] = useState<string | null>(null);

  // UI states
  const [bannerUrl, setBannerUrl] = useState('');
  const [isSavingBanner, setIsSavingBanner] = useState(false);
  const [bannerFile, setBannerFile] = useState<File | null>(null);
  const [bannerPreview, setBannerPreview] = useState<string | null>(null);

  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [newProduct, setNewProduct] = useState<NewProductForm>({ name: '', category: '', price: '', stock: '' });
  const [imageFile, setImageFile] = useState<File | null>(null);

  const [isStaffModalOpen, setIsStaffModalOpen] = useState(false);
  const [newStaff, setNewStaff] = useState<NewStaffForm>({ name: '', pin: '', role: 'cashier' });
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [darkMode, setDarkMode] = useState(false);

  // Edit product
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);

  // Search & pagination states
  const [orderSearch, setOrderSearch] = useState('');
  const [orderPage, setOrderPage] = useState(1);
  const [inventorySearch, setInventorySearch] = useState('');
  const [logSearch, setLogSearch] = useState('');
  const [logPage, setLogPage] = useState(1);

  // Sorting states
  const [inventorySortKey, setInventorySortKey] = useState<'name' | 'stock' | 'category'>('name');
  const [inventorySortDir, setInventorySortDir] = useState<'asc' | 'desc'>('asc');
  const [orderSortKey, setOrderSortKey] = useState<'created_at' | 'total_amount'>('created_at');
  const [orderSortDir, setOrderSortDir] = useState<'asc' | 'desc'>('desc');

  // Toast notification
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);
  const showToast = (message: string, type: 'success' | 'error') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 3000);
  };

  // Dark mode effect
  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [darkMode]);

  // Session check and data fetch
  useEffect(() => {
    setIsMounted(true);
    const savedSession = sessionStorage.getItem('pos_staff');
    let currentStaff = activeStaff;
    if (!currentStaff && savedSession) {
      currentStaff = JSON.parse(savedSession);
      setActiveStaff(currentStaff);
    }
    if (!currentStaff || currentStaff.role !== 'admin') {
      window.location.href = '/pos';
      return;
    }
    fetchData();
  }, [activeStaff, setActiveStaff]);

  async function fetchData() {
    setLoading(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      setStoreId(user.id);

      const [ordersRes, productsRes, logsRes, staffRes, bannerRes] = await Promise.all([
        supabase.from('orders').select('*, order_items(*, products(name))').eq('store_id', user.id).order('created_at', { ascending: false }).limit(1000),
        supabase.from('products').select('*').eq('store_id', user.id).order('name', { ascending: true }),
        supabase.from('activity_logs').select('*').eq('store_id', user.id).order('created_at', { ascending: false }).limit(200),
        supabase.from('staff').select('*').eq('store_id', user.id).order('role', { ascending: true }),
        supabase.from('store_settings').select('*').eq('store_id', user.id).eq('setting_key', 'store_banner').maybeSingle()
      ]);

      setOrders(ordersRes.data || []);
      setProducts(productsRes.data || []);
      setLogs(logsRes.data || []);
      setStaffList(staffRes.data || []);
      if (bannerRes.data?.setting_text) setBannerUrl(bannerRes.data.setting_text);
    } catch (error) {
      console.error('Error fetching admin data:', error);
    } finally {
      setLoading(false);
    }
  }

  const handleLogout = async () => {
    await supabase.auth.signOut();
    setActiveStaff(null);
    sessionStorage.removeItem('pos_staff');
    window.location.href = '/login';
  };

  // ---------- Inventory Actions ----------
  const updateStock = async (id: string, newStock: number) => {
    setUpdatingStockId(id);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      await supabase.from('products').update({ stock: newStock }).eq('id', id).eq('store_id', user?.id);
      setProducts(prev => prev.map(p => p.id === id ? { ...p, stock: newStock } : p));
      const product = products.find(p => p.id === id);
      await supabase.from('activity_logs').insert([{
        store_id: user?.id,
        staff_name: activeStaff?.name || 'Admin',
        action: 'INVENTORY_UPDATE',
        details: `Changed stock of ${product?.name} to ${newStock}`
      }]);
      showToast('Stock updated', 'success');
    } catch (error) {
      showToast('Failed to update stock', 'error');
    } finally {
      setUpdatingStockId(null);
    }
  };

  const toggleProductActive = async (id: string, currentStatus: boolean) => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      const newStatus = !currentStatus;
      await supabase.from('products').update({ is_active: newStatus }).eq('id', id).eq('store_id', user?.id);
      setProducts(prev => prev.map(p => p.id === id ? { ...p, is_active: newStatus } : p));
      const product = products.find(p => p.id === id);
      await supabase.from('activity_logs').insert([{
        store_id: user?.id,
        staff_name: activeStaff?.name || 'Admin',
        action: 'INVENTORY_UPDATE',
        details: `${newStatus ? 'Restored' : 'Archived'} product: ${product?.name}`
      }]);
      showToast(newStatus ? 'Product restored' : 'Product archived', 'success');
    } catch (error) {
      showToast('Failed to update product status', 'error');
    }
  };

  const deleteProduct = async (id: string, name: string) => {
    if (!confirm(`Are you sure you want to permanently delete ${name}?`)) return;
    try {
      const { data: { user } } = await supabase.auth.getUser();
      const { error } = await supabase.from('products').delete().eq('id', id).eq('store_id', user?.id);
      if (error) {
        if (error.code === '23503') {
          showToast(`Cannot delete "${name}" because of past sales. Archive instead.`, 'error');
          return;
        }
        throw error;
      }
      setProducts(prev => prev.filter(p => p.id !== id));
      await supabase.from('activity_logs').insert([{
        store_id: user?.id,
        staff_name: activeStaff?.name || 'Admin',
        action: 'INVENTORY_UPDATE',
        details: `Permanently deleted product: ${name}`
      }]);
      showToast('Product deleted', 'success');
    } catch (error: any) {
      showToast(error.message || 'Failed to delete product', 'error');
    }
  };

  const handleEditProduct = (product: Product) => {
    setEditingProduct(product);
    setIsEditModalOpen(true);
  };

  const saveEditedProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProduct) return;
    setIsSubmitting(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      const { error } = await supabase.from('products').update({
        name: editingProduct.name,
        category: editingProduct.category,
        price: editingProduct.price,
        stock: editingProduct.stock,
        initial_stock: editingProduct.initial_stock,
        image_url: editingProduct.image_url,
      }).eq('id', editingProduct.id).eq('store_id', user?.id);
      if (error) throw error;
      setProducts(prev => prev.map(p => p.id === editingProduct.id ? editingProduct : p));
      await supabase.from('activity_logs').insert([{
        store_id: user?.id,
        staff_name: activeStaff?.name || 'Admin',
        action: 'INVENTORY_UPDATE',
        details: `Edited product: ${editingProduct.name}`
      }]);
      showToast('Product updated', 'success');
      setIsEditModalOpen(false);
      setEditingProduct(null);
    } catch (error: any) {
      showToast(error.message || 'Failed to update product', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  // ---------- Credit Actions ----------
  const handleSettleCredit = async (group: CreditGroup) => {
    if (!confirm(`Mark ${group.payment_reference}'s credit of ${formatCurrency(group.total_amount)} as PAID?`)) return;
    try {
      const { data: { user } } = await supabase.auth.getUser();
      const newRef = `Settled Credit: ${group.payment_reference}`;
      const orderIds = group.original_orders.map(o => o.id);
      await supabase.from('orders').update({ payment_method: 'Cash', payment_reference: newRef }).in('id', orderIds);
      setOrders(prev => prev.map(o => orderIds.includes(o.id) ? { ...o, payment_method: 'Cash', payment_reference: newRef } : o));
      await supabase.from('activity_logs').insert([{
        store_id: user?.id,
        staff_name: activeStaff?.name || 'Admin',
        action: 'CREDIT_SETTLED',
        details: `Settled credit for ${group.payment_reference}. Amount: ${formatCurrency(group.total_amount)}`
      }]);
      showToast('Credit settled successfully', 'success');
    } catch (err) {
      showToast('Failed to settle credit', 'error');
    }
  };

  const handleDeleteCredit = async (group: CreditGroup) => {
    if (!confirm(`Delete all credits for ${group.payment_reference}? This will void orders and restore stock.`)) return;
    try {
      const { data: { user } } = await supabase.auth.getUser();
      for (const item of group.order_items) {
        const { data: product } = await supabase.from('products').select('stock').eq('id', item.product_id).single();
        if (product) await supabase.from('products').update({ stock: product.stock + item.quantity }).eq('id', item.product_id);
      }
      const orderIds = group.original_orders.map(o => o.id);
      await supabase.from('orders').update({ status: 'voided' }).in('id', orderIds);
      setOrders(prev => prev.map(o => orderIds.includes(o.id) ? { ...o, status: 'voided' } : o));
      await supabase.from('activity_logs').insert([{
        store_id: user?.id,
        staff_name: activeStaff?.name || 'Admin',
        action: 'VOID_ORDER',
        details: `Voided unpaid credit for ${group.payment_reference}. Amount: ${formatCurrency(group.total_amount)}`
      }]);
      showToast('Credit deleted and stock restored', 'success');
    } catch (err) {
      showToast('Failed to delete credit', 'error');
    }
  };

  // ---------- Product/Staff Modals ----------
  const handleAddProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("No terminal session.");
      let finalImageUrl = null;
      if (imageFile) {
        const fileExt = imageFile.name.split('.').pop();
        const fileName = `${crypto.randomUUID()}.${fileExt}`;
        const { error: uploadError } = await supabase.storage.from('product-images').upload(fileName, imageFile);
        if (uploadError) throw uploadError;
        const { data: publicUrlData } = supabase.storage.from('product-images').getPublicUrl(fileName);
        finalImageUrl = publicUrlData.publicUrl;
      }
      const payload = {
        store_id: user.id,
        id: crypto.randomUUID(),
        name: newProduct.name,
        category: newProduct.category,
        price: parseFloat(newProduct.price),
        stock: parseInt(newProduct.stock, 10),
        initial_stock: parseInt(newProduct.stock, 10),
        image_url: finalImageUrl,
        is_active: true
      };
      const { data, error } = await supabase.from('products').insert([payload]).select().single();
      if (error) throw error;
      setProducts(prev => [...prev, data].sort((a, b) => a.name.localeCompare(b.name)));
      await supabase.from('activity_logs').insert([{
        store_id: user.id,
        staff_name: activeStaff?.name || 'Admin',
        action: 'ADD_PRODUCT',
        details: `Added new product: ${newProduct.name}`
      }]);
      showToast('Product added successfully', 'success');
      setNewProduct({ name: '', category: '', price: '', stock: '' });
      setImageFile(null);
      setIsAddModalOpen(false);
    } catch (error: any) {
      showToast(error.message || 'Failed to add product', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleAddStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newStaff.pin.length < 4) return showToast('PIN must be at least 4 digits', 'error');
    setIsSubmitting(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("No terminal session.");
      const { data, error } = await supabase.from('staff').insert([{
        store_id: user.id,
        name: newStaff.name,
        pin: newStaff.pin,
        role: newStaff.role
      }]).select().single();
      if (error) throw error;
      setStaffList(prev => [...prev, data]);
      await supabase.from('activity_logs').insert([{
        store_id: user.id,
        staff_name: activeStaff?.name || 'Admin',
        action: 'ADD_STAFF',
        details: `Registered new staff: ${newStaff.name}`
      }]);
      showToast('Staff added successfully', 'success');
      setNewStaff({ name: '', pin: '', role: 'cashier' });
      setIsStaffModalOpen(false);
    } catch (error: any) {
      showToast(error.message || 'Failed to add staff', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  // ---------- Banner & QR ----------
  const saveBanner = async () => {
    if (!bannerFile) return;
    setIsSavingBanner(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("No terminal session.");
      const fileExt = bannerFile.name.split('.').pop();
      const fileName = `${user.id}/banner.${fileExt}`;
      const { error: uploadError } = await supabase.storage.from('store-assets').upload(fileName, bannerFile, { cacheControl: '3600', upsert: true });
      if (uploadError) throw uploadError;
      const { data: publicUrlData } = supabase.storage.from('store-assets').getPublicUrl(fileName);
      const finalImageUrl = publicUrlData.publicUrl;
      await supabase.from('store_settings').upsert({
        store_id: user.id,
        setting_key: 'store_banner',
        setting_value: true,
        setting_text: finalImageUrl
      });
      setBannerUrl(finalImageUrl);
      setBannerPreview(null);
      setBannerFile(null);
      showToast('Banner updated successfully', 'success');
    } catch (error) {
      showToast('Failed to save banner', 'error');
    } finally {
      setIsSavingBanner(false);
    }
  };

  const removeBanner = async () => {
    if (!confirm("Remove the customer menu banner?")) return;
    setIsSavingBanner(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      await supabase.from('store_settings').delete().eq('store_id', user.id).eq('setting_key', 'store_banner');
      setBannerUrl('');
      setBannerPreview(null);
      setBannerFile(null);
      showToast('Banner removed', 'success');
    } catch (error) {
      showToast('Failed to remove banner', 'error');
    } finally {
      setIsSavingBanner(false);
    }
  };

  const handleDownloadQR = async () => {
    if (!storeId) return;
    const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=500x500&data=${encodeURIComponent(`${window.location.origin}/menu?store=${storeId}`)}`;
    try {
      const response = await fetch(qrUrl);
      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `Menu-QR-Code-${storeId.substring(0, 6)}.png`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      window.open(qrUrl, '_blank');
    }
  };

  // ---------- Export CSV ----------
  const exportOrdersCSV = () => {
    const headers = ['Order ID', 'Date', 'Items', 'Payment', 'Total', 'Status'];
    const rows = filteredOrders.map(o => {
      const items = o.order_items?.map(i => `${i.quantity}x ${i.products?.name || i.name || 'Unknown'}`).join('; ') || '';
      return [o.id?.split('-')[0].toUpperCase(), o.created_at, items, o.payment_method, o.total_amount.toString(), o.status];
    });
    const csvContent = [headers, ...rows].map(r => r.join(',')).join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `orders_${selectedDate || 'all'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportInventoryCSV = () => {
    const headers = ['Name', 'Category', 'Price', 'Stock', 'Active'];
    const rows = products.map(p => [p.name, p.category, p.price.toString(), p.stock.toString(), p.is_active ? 'Yes' : 'No']);
    const csvContent = [headers, ...rows].map(r => r.join(',')).join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'inventory.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  // ---------- Date filter logic ----------
  const isInDateRange = useCallback((dateString: string) => {
    if (!dateString) return false;
    const orderDate = format(new Date(dateString), 'yyyy-MM-dd');
    if (customDateRange) {
      const [start, end] = customDateRange.split('_');
      return orderDate >= start && orderDate <= end;
    }
    if (selectedDate) {
      return orderDate === selectedDate;
    }
    return true; // all time
  }, [selectedDate, customDateRange]);

  const filteredOrders = useMemo(() => {
    return orders.filter(o => o.created_at && isInDateRange(o.created_at));
  }, [orders, isInDateRange]);

  // ---------- Analytics calculations ----------
  const lowStockItems = useMemo(() => products.filter(p => p.is_active && (p.stock / (p.initial_stock || p.stock || 1)) <= 0.50), [products]);

  const totalRevenue = filteredOrders.filter(o => o.status === 'completed' && o.payment_method !== 'Credit').reduce((sum, o) => sum + (o.total_amount || 0), 0);
  const totalCash = filteredOrders.filter(o => o.status === 'completed' && o.payment_method === 'Cash').reduce((sum, o) => sum + (o.total_amount || 0), 0);
  const totalGCash = filteredOrders.filter(o => o.status === 'completed' && o.payment_method === 'GCash').reduce((sum, o) => sum + (o.total_amount || 0), 0);
  const totalCredit = orders.filter(o => o.status !== 'voided' && o.payment_method === 'Credit').reduce((sum, o) => sum + (o.total_amount || 0), 0);
  const completedOrdersCount = filteredOrders.filter(o => o.status === 'completed' && o.payment_method !== 'Credit').length;
  const activeProductsCount = products.filter(p => p.is_active).length;

  const productSales: Record<string, number> = {};
  orders.filter(o => o.status === 'completed').forEach(order => {
    order.order_items?.forEach(item => {
      const name = item.products?.name || item.product_name || item.name || 'Unknown';
      productSales[name] = (productSales[name] || 0) + (item.quantity || 0);
    });
  });
  const topProducts = Object.entries(productSales)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([name, sold]) => ({ name, sold }));

  const creditGroups = useMemo(() => {
    const groups: Record<string, CreditGroup> = {};
    orders.filter(o => o.payment_method === 'Credit' && o.status !== 'voided').forEach(order => {
      const name = order.payment_reference || 'Unknown';
      if (!groups[name]) {
        groups[name] = { id: name, payment_reference: name, created_at: order.created_at, total_amount: 0, order_items: [], original_orders: [] };
      }
      groups[name].total_amount += order.total_amount || 0;
      groups[name].original_orders.push(order);
      order.order_items?.forEach(item => {
        const existing = groups[name].order_items.find(i => i.product_id === item.product_id);
        if (existing) existing.quantity += item.quantity;
        else groups[name].order_items.push({ ...item });
      });
    });
    return Object.values(groups);
  }, [orders]);

  // ---------- Sorting & filtering for tables ----------
  const sortedInventory = useMemo(() => {
    let list = products.filter(p => p.name.toLowerCase().includes(inventorySearch.toLowerCase()));
    return list.sort((a, b) => {
      let aVal: any, bVal: any;
      if (inventorySortKey === 'name') { aVal = a.name; bVal = b.name; }
      else if (inventorySortKey === 'stock') { aVal = a.stock; bVal = b.stock; }
      else { aVal = a.category; bVal = b.category; }
      if (aVal < bVal) return inventorySortDir === 'asc' ? -1 : 1;
      if (aVal > bVal) return inventorySortDir === 'asc' ? 1 : -1;
      return 0;
    });
  }, [products, inventorySearch, inventorySortKey, inventorySortDir]);

  const sortedOrders = useMemo(() => {
    let list = [...filteredOrders];
    if (orderSearch) {
      list = list.filter(o => {
        const id = o.id?.toLowerCase() || '';
        const items = o.order_items?.map(i => i.products?.name || '').join(' ').toLowerCase() || '';
        const searchLower = orderSearch.toLowerCase();
        return id.includes(searchLower) || items.includes(searchLower) || o.payment_reference?.toLowerCase().includes(searchLower);
      });
    }
    return list.sort((a, b) => {
      let aVal: any, bVal: any;
      if (orderSortKey === 'created_at') { aVal = new Date(a.created_at).getTime(); bVal = new Date(b.created_at).getTime(); }
      else { aVal = a.total_amount; bVal = b.total_amount; }
      if (aVal < bVal) return orderSortDir === 'asc' ? -1 : 1;
      if (aVal > bVal) return orderSortDir === 'asc' ? 1 : -1;
      return 0;
    });
  }, [filteredOrders, orderSearch, orderSortKey, orderSortDir]);

  const filteredLogs = useMemo(() => {
    if (!logSearch) return logs;
    return logs.filter(l => l.staff_name.toLowerCase().includes(logSearch.toLowerCase()) || l.details.toLowerCase().includes(logSearch.toLowerCase()) || l.action.toLowerCase().includes(logSearch.toLowerCase()));
  }, [logs, logSearch]);

  // Pagination
  const paginatedOrders = sortedOrders.slice((orderPage - 1) * ITEMS_PER_PAGE, orderPage * ITEMS_PER_PAGE);
  const totalOrderPages = Math.ceil(sortedOrders.length / ITEMS_PER_PAGE);

  const paginatedLogs = filteredLogs.slice((logPage - 1) * ITEMS_PER_PAGE, logPage * ITEMS_PER_PAGE);
  const totalLogPages = Math.ceil(filteredLogs.length / ITEMS_PER_PAGE);

  if (!isMounted || !activeStaff || activeStaff.role !== 'admin') {
    return (
      <div className="min-h-screen bg-gray-100 dark:bg-gray-900 flex items-center justify-center font-bold text-gray-900 dark:text-white">
        Verifying Access...
      </div>
    );
  }

  // ---------- Render ----------
  return (
    <div className={`min-h-screen bg-gray-100 dark:bg-gray-900 flex flex-col md:flex-row relative font-sans text-gray-900 dark:text-gray-100 transition-colors duration-300`}>
      {/* Toast */}
      {toast && (
        <div className={`fixed top-6 right-6 z-50 px-6 py-3 rounded-xl shadow-lg text-white font-bold flex items-center gap-2 animate-in slide-in-from-right duration-300 ${
          toast.type === 'success' ? 'bg-green-600' : 'bg-red-600'
        }`}>
          {toast.type === 'success' ? <Check className="w-5 h-5" /> : <AlertTriangle className="w-5 h-5" />}
          {toast.message}
          <button onClick={() => setToast(null)} className="ml-2"><X className="w-4 h-4" /></button>
        </div>
      )}

      {/* Mobile sidebar backdrop */}
      {sidebarOpen && (
        <div className="fixed inset-0 bg-black/50 z-30 md:hidden" onClick={() => setSidebarOpen(false)} />
      )}

      {/* Sidebar */}
      <aside className={`fixed md:sticky top-0 left-0 h-screen z-40 w-72 bg-gray-900 dark:bg-gray-950 text-white flex flex-col transition-transform duration-300 transform ${sidebarOpen ? 'translate-x-0' : '-translate-x-full'} md:translate-x-0 md:relative shadow-2xl`}>
        <div className="p-6 border-b border-gray-800 flex items-center justify-between">
          <h1 className="text-2xl font-black tracking-tighter flex items-center gap-3">
            <div className="bg-blue-600 p-2 rounded-xl shadow-lg"><Package className="w-6 h-6" /></div>
            COFFEE<span className="text-blue-500">ADMIN</span>
          </h1>
          <button onClick={() => setSidebarOpen(false)} className="md:hidden text-gray-400 hover:text-white"><X className="w-6 h-6" /></button>
        </div>
        <nav className="flex-1 p-4 space-y-2 overflow-y-auto">
          {[
            { id: 'overview', icon: Home, label: 'Overview' },
            { id: 'orders', icon: LayoutDashboard, label: 'Orders' },
            { id: 'inventory', icon: Package, label: 'Inventory' },
            { id: 'credit', icon: BookOpen, label: 'Credit Book' },
            { id: 'logs', icon: Activity, label: 'Activity Logs' },
            { id: 'settings', icon: Settings, label: 'Settings' },
          ].map(item => (
            <button
              key={item.id}
              onClick={() => { setActiveTab(item.id as any); setSidebarOpen(false); }}
              className={`w-full flex items-center p-3 rounded-xl transition-all font-semibold text-left ${
                activeTab === item.id
                  ? 'bg-blue-600 text-white shadow-md'
                  : 'text-gray-400 hover:bg-gray-800 hover:text-white'
              }`}
            >
              <item.icon className="w-5 h-5 mr-3" /> {item.label}
            </button>
          ))}
        </nav>
        <div className="p-4 border-t border-gray-800 space-y-2">
          <button onClick={() => setDarkMode(!darkMode)} className="w-full flex items-center justify-center p-3 text-gray-400 hover:bg-gray-800 rounded-xl transition-colors font-bold">
            {darkMode ? <Sun className="w-5 h-5 mr-2" /> : <Moon className="w-5 h-5 mr-2" />}
            {darkMode ? 'Light Mode' : 'Dark Mode'}
          </button>
          <button onClick={() => window.location.href = '/pos'} className="w-full flex items-center justify-center p-3 text-gray-400 bg-gray-800/50 hover:bg-gray-800 rounded-xl transition-all font-bold">
            Back to POS
          </button>
          <button onClick={handleLogout} className="w-full flex items-center justify-center p-3 text-red-400 bg-red-500/10 hover:bg-red-500 hover:text-white rounded-xl transition-all font-bold">
            <LogOut className="w-5 h-5 mr-2" /> Sign Out
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 p-4 md:p-8 w-full max-w-7xl mx-auto overflow-y-auto">
        {/* Top bar for mobile */}
        <div className="flex items-center justify-between mb-6 md:hidden">
          <button onClick={() => setSidebarOpen(true)} className="p-3 bg-white dark:bg-gray-800 rounded-xl shadow">
            <Menu className="w-6 h-6" />
          </button>
          <h2 className="text-xl font-black capitalize">{activeTab}</h2>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 animate-pulse">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-32 bg-white dark:bg-gray-800 rounded-3xl border border-gray-200 dark:border-gray-700" />
            ))}
          </div>
        ) : (
          <div className="space-y-6">
            {/* Overview Tab */}
            {activeTab === 'overview' && (
              <>
                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-6">
                  <div>
                    <h2 className="text-3xl font-black">Dashboard</h2>
                    <p className="text-gray-500 dark:text-gray-400 font-medium mt-1">Performance metrics at a glance.</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    {/* Date presets */}
                    {DATE_PRESETS.map(preset => (
                      <button
                        key={preset.label}
                        onClick={() => {
                          if (preset.value.includes('_')) {
                            setCustomDateRange(preset.value);
                            setSelectedDate('');
                          } else {
                            setSelectedDate(preset.value);
                            setCustomDateRange('');
                          }
                        }}
                        className={`px-4 py-2 rounded-xl font-bold text-sm transition-colors ${
                          (preset.value === selectedDate || preset.value === customDateRange)
                            ? 'bg-blue-600 text-white shadow-md'
                            : 'bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700'
                        }`}
                      >
                        {preset.label}
                      </button>
                    ))}
                    <div className="bg-white dark:bg-gray-800 p-2 rounded-xl border border-gray-200 dark:border-gray-700 flex items-center">
                      <Calendar className="w-5 h-5 text-blue-500 ml-2 mr-2" />
                      <input
                        type="date"
                        value={selectedDate}
                        onChange={(e) => { setSelectedDate(e.target.value); setCustomDateRange(''); }}
                        className="bg-transparent font-bold p-2 outline-none text-gray-900 dark:text-gray-100 w-36"
                      />
                    </div>
                  </div>
                </div>

                {/* Stats Cards */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 lg:gap-6 mb-8">
                  <StatCard label="Total Revenue" value={formatCurrency(totalRevenue)} icon={<TrendingUp />} color="blue" />
                  <StatCard label="Cash Payments" value={formatCurrency(totalCash)} icon={<Banknote />} color="green" />
                  <StatCard label="GCash Payments" value={formatCurrency(totalGCash)} icon={<CreditCard />} color="indigo" />
                  <StatCard label="Unpaid Credit" value={formatCurrency(totalCredit)} icon={<BookOpen />} color="rose" />
                  <StatCard label="Completed Orders" value={completedOrdersCount.toString()} icon={<TrendingUp />} color="purple" />
                  <StatCard label="Active Products" value={activeProductsCount.toString()} icon={<Package />} color="orange" />
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  {/* Inventory Alerts */}
                  <div className="bg-white dark:bg-gray-800 rounded-3xl shadow-sm border border-gray-200 dark:border-gray-700 overflow-hidden flex flex-col">
                    <div className="p-6 border-b border-gray-100 dark:border-gray-700 flex items-center bg-red-50/30 dark:bg-red-900/20">
                      <div className="bg-red-100 dark:bg-red-800 p-2 rounded-xl mr-4"><AlertTriangle className="w-6 h-6 text-red-600 dark:text-red-400" /></div>
                      <h3 className="text-xl font-bold text-gray-900 dark:text-gray-100">Inventory Alerts</h3>
                    </div>
                    <div className="p-6 flex-1">
                      {lowStockItems.length === 0 ? (
                        <div className="flex h-full items-center justify-center text-green-600 dark:text-green-400 bg-green-50 dark:bg-green-900/20 p-4 rounded-2xl font-bold">
                          <Check className="w-5 h-5 mr-3" /> All inventory levels are healthy.
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          {lowStockItems.map(item => (
                            <div key={item.id} className="p-4 border border-red-100 dark:border-red-800 bg-red-50/30 dark:bg-red-900/20 rounded-2xl flex justify-between items-center">
                              <div>
                                <p className="font-bold text-gray-900 dark:text-gray-100">{item.name}</p>
                                <p className="text-sm text-gray-500 dark:text-gray-400">{item.category}</p>
                              </div>
                              <div className="text-center bg-white dark:bg-gray-700 px-4 py-2 rounded-xl shadow-sm border border-red-100 dark:border-red-800">
                                <span className="block text-2xl font-black text-red-600 dark:text-red-400">{item.stock}</span>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Top Sellers */}
                  <div className="bg-white dark:bg-gray-800 rounded-3xl shadow-sm border border-gray-200 dark:border-gray-700 overflow-hidden flex flex-col">
                    <div className="p-6 border-b border-gray-100 dark:border-gray-700 flex items-center bg-amber-50/30 dark:bg-amber-900/20">
                      <div className="bg-amber-100 dark:bg-amber-800 p-2 rounded-xl mr-4"><Trophy className="w-6 h-6 text-amber-600 dark:text-amber-400" /></div>
                      <h3 className="text-xl font-bold text-gray-900 dark:text-gray-100">Top 5 Best Sellers</h3>
                    </div>
                    <div className="p-6 flex-1">
                      {topProducts.length === 0 ? (
                        <div className="flex h-full items-center justify-center text-gray-400">No sales data yet.</div>
                      ) : (
                        <div className="space-y-3">
                          {topProducts.map((product, index) => (
                            <div key={index} className="flex items-center justify-between p-4 bg-gray-50 dark:bg-gray-700/50 rounded-2xl border border-gray-100 dark:border-gray-600">
                              <div className="flex items-center gap-4">
                                <div className={`w-10 h-10 rounded-full flex items-center justify-center font-black text-lg shadow-sm ${
                                  index === 0 ? 'bg-amber-400 text-amber-900' :
                                  index === 1 ? 'bg-gray-300 dark:bg-gray-500 text-gray-700 dark:text-gray-200' :
                                  index === 2 ? 'bg-orange-300 text-orange-900' :
                                  'bg-white dark:bg-gray-600 text-gray-500 dark:text-gray-400'
                                }`}>
                                  {index + 1}
                                </div>
                                <span className="font-bold text-gray-900 dark:text-gray-100 text-lg">{product.name}</span>
                              </div>
                              <div className="text-right">
                                <span className="text-xs font-bold text-gray-400 uppercase">Sold</span>
                                <span className="text-xl font-black text-blue-600 dark:text-blue-400 ml-1">{product.sold}</span>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </>
            )}

            {/* Orders Tab */}
            {activeTab === 'orders' && (
              <div className="bg-white dark:bg-gray-800 rounded-3xl shadow-sm border border-gray-200 dark:border-gray-700 overflow-hidden">
                <div className="p-6 border-b border-gray-100 dark:border-gray-700 flex flex-wrap justify-between items-center gap-4">
                  <h2 className="text-2xl font-black">Recent Orders</h2>
                  <div className="flex gap-2 items-center">
                    <div className="relative">
                      <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                      <input
                        type="text"
                        placeholder="Search order ID, item..."
                        value={orderSearch}
                        onChange={(e) => { setOrderSearch(e.target.value); setOrderPage(1); }}
                        className="pl-10 pr-4 py-2 bg-gray-100 dark:bg-gray-700 border border-gray-200 dark:border-gray-600 rounded-xl outline-none focus:ring-2 focus:ring-blue-500 text-sm"
                      />
                    </div>
                    <button onClick={exportOrdersCSV} className="flex items-center gap-2 px-4 py-2 bg-gray-100 dark:bg-gray-700 rounded-xl text-sm font-bold hover:bg-gray-200 dark:hover:bg-gray-600 transition-colors">
                      <FileDown className="w-4 h-4" /> Export CSV
                    </button>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-gray-50 dark:bg-gray-700/50 text-gray-500 dark:text-gray-400 font-semibold border-b border-gray-100 dark:border-gray-700">
                      <tr>
                        <th className="p-4 cursor-pointer" onClick={() => { setOrderSortDir(orderSortKey === 'created_at' && orderSortDir === 'asc' ? 'desc' : 'asc'); setOrderSortKey('created_at'); }}>
                          Date & Time {orderSortKey === 'created_at' && <ArrowUpDown className="inline w-3 h-3 ml-1" />}
                        </th>
                        <th className="p-4">Order Items</th>
                        <th className="p-4">Payment</th>
                        <th className="p-4 text-right cursor-pointer" onClick={() => { setOrderSortDir(orderSortKey === 'total_amount' && orderSortDir === 'asc' ? 'desc' : 'asc'); setOrderSortKey('total_amount'); }}>
                          Total {orderSortKey === 'total_amount' && <ArrowUpDown className="inline w-3 h-3 ml-1" />}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {paginatedOrders.map(order => (
                        <tr key={order.id} className={`border-b border-gray-50 dark:border-gray-700 transition-colors ${order.status === 'voided' ? 'bg-red-50/30 dark:bg-red-900/20 opacity-70' : 'hover:bg-gray-50 dark:hover:bg-gray-700/50'}`}>
                          <td className="p-4 font-medium whitespace-nowrap">{order.created_at ? format(new Date(order.created_at), 'MMM dd, yyyy • hh:mm a') : 'Unknown'}</td>
                          <td className="p-4">
                            <ul className="text-xs space-y-1">
                              {order.order_items?.map((item, idx) => (
                                <li key={idx}><span className="font-black">{item.quantity}x</span> {item.products?.name || item.name || 'Unknown'}</li>
                              ))}
                            </ul>
                          </td>
                          <td className="p-4">
                            <span className={`px-3 py-1 rounded-lg font-bold text-xs ${order.payment_method === 'GCash' ? 'bg-blue-100 text-blue-700 dark:bg-blue-900 dark:text-blue-300' : 'bg-green-100 text-green-700 dark:bg-green-900 dark:text-green-300'}`}>
                              {order.payment_method}
                            </span>
                          </td>
                          <td className="p-4 text-right font-black">
                            <span className={order.status === 'voided' ? 'line-through text-red-500' : ''}>{formatCurrency(order.total_amount)}</span>
                          </td>
                        </tr>
                      ))}
                      {sortedOrders.length === 0 && (
                        <tr><td colSpan={4} className="p-8 text-center text-gray-400">No orders found for this period.</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
                {totalOrderPages > 1 && (
                  <div className="flex justify-between items-center p-4 border-t border-gray-100 dark:border-gray-700">
                    <button onClick={() => setOrderPage(p => Math.max(1, p - 1))} disabled={orderPage === 1} className="px-4 py-2 bg-gray-100 dark:bg-gray-700 rounded-xl font-bold disabled:opacity-50">Previous</button>
                    <span className="font-medium">Page {orderPage} of {totalOrderPages}</span>
                    <button onClick={() => setOrderPage(p => Math.min(totalOrderPages, p + 1))} disabled={orderPage === totalOrderPages} className="px-4 py-2 bg-gray-100 dark:bg-gray-700 rounded-xl font-bold disabled:opacity-50">Next</button>
                  </div>
                )}
              </div>
            )}

            {/* Inventory Tab */}
            {activeTab === 'inventory' && (
              <div className="bg-white dark:bg-gray-800 rounded-3xl shadow-sm border border-gray-200 dark:border-gray-700 overflow-hidden">
                <div className="p-6 border-b border-gray-100 dark:border-gray-700 flex flex-wrap justify-between items-center gap-4">
                  <div>
                    <h2 className="text-2xl font-black">Manage Inventory</h2>
                    <span className="text-sm text-gray-500 dark:text-gray-400">Archived items are hidden from POS.</span>
                  </div>
                  <div className="flex gap-2">
                    <button onClick={exportInventoryCSV} className="px-4 py-2 bg-gray-100 dark:bg-gray-700 rounded-xl font-bold flex items-center gap-2 text-sm">
                      <FileDown className="w-4 h-4" /> Export
                    </button>
                    <button onClick={() => setIsAddModalOpen(true)} className="bg-blue-600 text-white px-5 py-2 rounded-xl font-bold flex items-center shadow-md">
                      <Plus className="w-5 h-5 mr-2" /> Add Product
                    </button>
                  </div>
                </div>
                <div className="p-4 border-b border-gray-100 dark:border-gray-700">
                  <div className="relative max-w-md">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                    <input
                      type="text"
                      placeholder="Search inventory..."
                      value={inventorySearch}
                      onChange={(e) => setInventorySearch(e.target.value)}
                      className="pl-10 pr-4 py-2 w-full bg-gray-100 dark:bg-gray-700 border border-gray-200 dark:border-gray-600 rounded-xl outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-gray-50 dark:bg-gray-700/50 text-gray-500 dark:text-gray-400 font-semibold border-b border-gray-100 dark:border-gray-700">
                      <tr>
                        <th className="p-4 cursor-pointer" onClick={() => { setInventorySortDir(inventorySortKey === 'name' && inventorySortDir === 'asc' ? 'desc' : 'asc'); setInventorySortKey('name'); }}>
                          Product Name {inventorySortKey === 'name' && <ArrowUpDown className="inline w-3 h-3 ml-1" />}
                        </th>
                        <th className="p-4 cursor-pointer" onClick={() => { setInventorySortDir(inventorySortKey === 'category' && inventorySortDir === 'asc' ? 'desc' : 'asc'); setInventorySortKey('category'); }}>
                          Category {inventorySortKey === 'category' && <ArrowUpDown className="inline w-3 h-3 ml-1" />}
                        </th>
                        <th className="p-4 cursor-pointer" onClick={() => { setInventorySortDir(inventorySortKey === 'stock' && inventorySortDir === 'asc' ? 'desc' : 'asc'); setInventorySortKey('stock'); }}>
                          Stock {inventorySortKey === 'stock' && <ArrowUpDown className="inline w-3 h-3 ml-1" />}
                        </th>
                        <th className="p-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sortedInventory.map(product => (
                        <tr key={product.id} className={`border-b border-gray-50 dark:border-gray-700 transition-colors ${!product.is_active ? 'opacity-50 grayscale bg-gray-50 dark:bg-gray-700/30' : 'hover:bg-gray-50 dark:hover:bg-gray-700/50'}`}>
                          <td className="p-4 font-bold">
                            {product.name}
                            {!product.is_active && <span className="ml-2 text-xs bg-gray-200 dark:bg-gray-600 px-2 py-0.5 rounded-md">Archived</span>}
                          </td>
                          <td className="p-4"><span className="bg-gray-100 dark:bg-gray-600 px-3 py-1 rounded-lg text-xs">{product.category}</span></td>
                          <td className="p-4">
                            <input
                              type="number"
                              min="0"
                              disabled={!product.is_active}
                              defaultValue={product.stock}
                              onBlur={(e) => updateStock(product.id, parseInt(e.target.value) || 0)}
                              className="w-24 p-2 bg-gray-50 dark:bg-gray-700 border border-gray-200 dark:border-gray-600 rounded-xl outline-none focus:ring-2 focus:ring-blue-500 font-bold text-lg disabled:opacity-50"
                            />
                          </td>
                          <td className="p-4 text-right">
                            <div className="flex items-center justify-end gap-2">
                              <button onClick={() => handleEditProduct(product)} className="text-xs font-bold text-blue-600 bg-blue-50 dark:bg-blue-900/30 dark:text-blue-400 hover:bg-blue-100 px-3 py-2 rounded-xl flex items-center">
                                <Edit className="w-4 h-4 mr-1" /> Edit
                              </button>
                              {product.is_active ? (
                                <button onClick={() => toggleProductActive(product.id, product.is_active)} className="text-xs font-bold text-orange-600 bg-orange-50 dark:bg-orange-900/30 dark:text-orange-400 hover:bg-orange-100 px-3 py-2 rounded-xl flex items-center">
                                  <Archive className="w-4 h-4 mr-1" /> Archive
                                </button>
                              ) : (
                                <button onClick={() => toggleProductActive(product.id, product.is_active)} className="text-xs font-bold text-green-600 bg-green-50 dark:bg-green-900/30 dark:text-green-400 hover:bg-green-100 px-3 py-2 rounded-xl flex items-center">
                                  <RefreshCcw className="w-4 h-4 mr-1" /> Restore
                                </button>
                              )}
                              <button onClick={() => deleteProduct(product.id, product.name)} className="p-2 text-gray-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/30 rounded-xl transition-colors">
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Credit Book Tab */}
            {activeTab === 'credit' && (
              <div className="bg-white dark:bg-gray-800 rounded-3xl shadow-sm border border-gray-200 dark:border-gray-700 overflow-hidden">
                <div className="p-6 border-b border-gray-100 dark:border-gray-700 flex items-center bg-purple-50/30 dark:bg-purple-900/20">
                  <div className="bg-purple-100 dark:bg-purple-800 p-3 rounded-2xl mr-4"><BookOpen className="w-6 h-6 text-purple-600 dark:text-purple-400" /></div>
                  <div>
                    <h2 className="text-2xl font-black">Credit Book</h2>
                    <p className="text-sm text-gray-500 dark:text-gray-400">Manage unpaid balances. Settlements add to cash revenue.</p>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-gray-50 dark:bg-gray-700/50 text-gray-500 dark:text-gray-400 font-semibold border-b border-gray-100 dark:border-gray-700">
                      <tr>
                        <th className="p-4">Customer</th>
                        <th className="p-4">Date</th>
                        <th className="p-4">Items Owed</th>
                        <th className="p-4 text-right">Amount Due</th>
                        <th className="p-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {creditGroups.map(group => (
                        <tr key={group.id} className="border-b border-gray-50 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors">
                          <td className="p-4 font-black">{group.payment_reference}</td>
                          <td className="p-4">{group.created_at ? format(new Date(group.created_at), 'MMM dd, yyyy') : 'Unknown'}</td>
                          <td className="p-4">
                            <ul className="text-xs space-y-1">
                              {group.order_items.map((item, idx) => (
                                <li key={idx}><span className="font-black">{item.quantity}x</span> {item.products?.name || item.name}</li>
                              ))}
                            </ul>
                          </td>
                          <td className="p-4 text-right font-black text-purple-600 dark:text-purple-400 text-lg">{formatCurrency(group.total_amount)}</td>
                          <td className="p-4 text-right">
                            <div className="flex justify-end gap-2">
                              <button onClick={() => handleSettleCredit(group)} className="text-xs font-bold text-green-700 dark:text-green-300 bg-green-100 dark:bg-green-900/30 hover:bg-green-200 px-4 py-2 rounded-xl flex items-center shadow-sm">
                                <Banknote className="w-4 h-4 mr-1" /> Settle Cash
                              </button>
                              <button onClick={() => handleDeleteCredit(group)} className="p-2 text-red-600 hover:bg-red-50 dark:hover:bg-red-900/30 rounded-xl" title="Delete Credit">
                                <Trash2 className="w-5 h-5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                      {creditGroups.length === 0 && (
                        <tr><td colSpan={5} className="p-12 text-center text-gray-400">No active credits found.</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Activity Logs Tab */}
            {activeTab === 'logs' && (
              <div className="bg-white dark:bg-gray-800 rounded-3xl shadow-sm border border-gray-200 dark:border-gray-700 overflow-hidden">
                <div className="p-6 border-b border-gray-100 dark:border-gray-700 flex items-center justify-between flex-wrap gap-4">
                  <div className="flex items-center">
                    <div className="bg-blue-100 dark:bg-blue-800 p-2 rounded-xl mr-3"><Activity className="w-6 h-6 text-blue-600 dark:text-blue-400" /></div>
                    <h2 className="text-2xl font-black">Activity Logs</h2>
                  </div>
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                    <input
                      type="text"
                      placeholder="Search logs..."
                      value={logSearch}
                      onChange={(e) => { setLogSearch(e.target.value); setLogPage(1); }}
                      className="pl-10 pr-4 py-2 bg-gray-100 dark:bg-gray-700 border border-gray-200 dark:border-gray-600 rounded-xl outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-gray-50 dark:bg-gray-700/50 text-gray-500 dark:text-gray-400 font-semibold border-b border-gray-100 dark:border-gray-700">
                      <tr>
                        <th className="p-4">Date & Time</th>
                        <th className="p-4">Staff</th>
                        <th className="p-4">Action</th>
                        <th className="p-4">Details</th>
                      </tr>
                    </thead>
                    <tbody>
                      {paginatedLogs.map(log => (
                        <tr key={log.id} className="border-b border-gray-50 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors">
                          <td className="p-4 text-xs whitespace-nowrap">{log.created_at ? format(new Date(log.created_at), 'MMM dd • hh:mm:ss a') : 'Unknown'}</td>
                          <td className="p-4 font-bold flex items-center"><UserCircle className="w-4 h-4 mr-2 text-blue-500" />{log.staff_name}</td>
                          <td className="p-4">
                            <span className={`px-3 py-1 rounded-lg text-xs font-black uppercase tracking-wider ${
                              log.action === 'CHECKOUT' ? 'bg-green-100 text-green-700 dark:bg-green-900 dark:text-green-300' :
                              log.action === 'LOGIN' || log.action === 'LOGOUT' ? 'bg-blue-100 text-blue-700 dark:bg-blue-900 dark:text-blue-300' :
                              log.action === 'INVENTORY_UPDATE' ? 'bg-purple-100 text-purple-700 dark:bg-purple-900 dark:text-purple-300' :
                              'bg-gray-100 text-gray-700 dark:bg-gray-600 dark:text-gray-300'
                            }`}>
                              {log.action}
                            </span>
                          </td>
                          <td className="p-4">{log.details}</td>
                        </tr>
                      ))}
                      {filteredLogs.length === 0 && (
                        <tr><td colSpan={4} className="p-8 text-center text-gray-400">No activity logs found.</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
                {totalLogPages > 1 && (
                  <div className="flex justify-between items-center p-4 border-t border-gray-100 dark:border-gray-700">
                    <button onClick={() => setLogPage(p => Math.max(1, p - 1))} disabled={logPage === 1} className="px-4 py-2 bg-gray-100 dark:bg-gray-700 rounded-xl font-bold disabled:opacity-50">Previous</button>
                    <span>Page {logPage} of {totalLogPages}</span>
                    <button onClick={() => setLogPage(p => Math.min(totalLogPages, p + 1))} disabled={logPage === totalLogPages} className="px-4 py-2 bg-gray-100 dark:bg-gray-700 rounded-xl font-bold disabled:opacity-50">Next</button>
                  </div>
                )}
              </div>
            )}

            {/* Settings & Staff Tab */}
            {activeTab === 'settings' && (
              <div className="space-y-6">
                <h2 className="text-3xl font-black">Settings & Staff</h2>

                {/* Banner */}
                <div className="bg-white dark:bg-gray-800 rounded-3xl shadow-sm border border-gray-200 dark:border-gray-700 p-6">
                  <h3 className="text-xl font-bold mb-4 flex items-center gap-2"><Monitor className="w-6 h-6 text-purple-600" /> Menu Banner</h3>
                  <div className="flex flex-col md:flex-row gap-6">
                    <div className="flex-1 space-y-4">
                      <label className="flex flex-col items-center justify-center h-32 border-2 border-dashed border-gray-300 dark:border-gray-600 rounded-2xl cursor-pointer bg-gray-50 dark:bg-gray-700 hover:bg-gray-100 dark:hover:bg-gray-600 transition-colors">
                        <div className="text-center p-4">
                          {bannerFile ? <p className="text-sm font-bold text-purple-600">{bannerFile.name}</p> : <p className="text-sm text-gray-500"><span className="font-semibold text-purple-600">Click to upload</span> or drag</p>}
                        </div>
                        <input type="file" accept="image/*" className="hidden" onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) { setBannerFile(file); const reader = new FileReader(); reader.onloadend = () => setBannerPreview(reader.result as string); reader.readAsDataURL(file); }
                        }} />
                      </label>
                      <div className="flex gap-3">
                        <button onClick={saveBanner} disabled={!bannerFile || isSavingBanner} className="flex-1 bg-purple-600 text-white px-6 py-3 rounded-xl font-bold shadow-md disabled:opacity-50">
                          {isSavingBanner ? 'Saving...' : 'Save Banner'}
                        </button>
                        {(bannerUrl || bannerPreview) && (
                          <button onClick={removeBanner} disabled={isSavingBanner} className="bg-red-50 dark:bg-red-900/30 text-red-600 px-4 py-3 rounded-xl font-bold"><Trash2 className="w-5 h-5" /></button>
                        )}
                      </div>
                    </div>
                    <div className="w-full md:w-64 h-32 bg-gray-100 dark:bg-gray-700 rounded-2xl border border-gray-200 dark:border-gray-600 overflow-hidden flex items-center justify-center">
                      {bannerPreview ? <img src={bannerPreview} alt="Preview" className="w-full h-full object-cover" /> : bannerUrl ? <img src={bannerUrl} alt="Active" className="w-full h-full object-cover" /> : <span className="text-gray-400 text-sm font-bold">Preview</span>}
                    </div>
                  </div>
                </div>

                {/* QR Code */}
                <div className="bg-white dark:bg-gray-800 rounded-3xl shadow-sm border border-gray-200 dark:border-gray-700 p-6">
                  <h3 className="text-xl font-bold mb-4 flex items-center gap-2"><QrCode className="w-6 h-6 text-green-600" /> Customer Menu QR</h3>
                  {storeId && (
                    <div className="flex flex-col md:flex-row gap-6 items-center bg-gray-50 dark:bg-gray-700/50 p-6 rounded-2xl border border-gray-100 dark:border-gray-600">
                      <img src={`https://api.qrserver.com/v1/create-qr-code/?size=250x250&data=${encodeURIComponent(`${window.location.origin}/menu?store=${storeId}`)}`} className="w-48 h-48 bg-white p-3 rounded-3xl shadow-sm" alt="QR" />
                      <div className="flex-1 space-y-4 w-full">
                        <input readOnly value={`${window.location.origin}/menu?store=${storeId}`} className="w-full p-4 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-600 rounded-2xl font-mono text-sm" />
                        <div className="flex flex-wrap gap-3">
                          <button onClick={handleDownloadQR} className="bg-blue-600 text-white px-5 py-2.5 rounded-xl font-bold shadow-md flex items-center"><Download className="w-4 h-4 mr-2" /> Download QR</button>
                          <button onClick={() => { navigator.clipboard.writeText(`${window.location.origin}/menu?store=${storeId}`); showToast('Link copied!', 'success'); }} className="bg-gray-900 dark:bg-gray-700 text-white px-5 py-2.5 rounded-xl font-bold">Copy Link</button>
                          <a href={`${window.location.origin}/menu?store=${storeId}`} target="_blank" className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-600 px-5 py-2.5 rounded-xl font-bold">Test Menu</a>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* Staff Management */}
                <div className="bg-white dark:bg-gray-800 rounded-3xl shadow-sm border border-gray-200 dark:border-gray-700 overflow-hidden">
                  <div className="p-6 border-b border-gray-100 dark:border-gray-700 flex justify-between items-center bg-blue-50/30 dark:bg-blue-900/20">
                    <div className="flex items-center gap-3">
                      <Users className="w-6 h-6 text-blue-600" />
                      <h3 className="text-xl font-bold">Staff & PINs</h3>
                    </div>
                    <button onClick={() => setIsStaffModalOpen(true)} className="bg-gray-900 dark:bg-gray-700 text-white px-5 py-2 rounded-xl font-bold flex items-center"><Plus className="w-5 h-5 mr-2" /> Add Staff</button>
                  </div>
                  <table className="w-full text-left text-sm">
                    <thead className="bg-gray-50 dark:bg-gray-700/50 text-gray-500 dark:text-gray-400 font-semibold border-b border-gray-100 dark:border-gray-700">
                      <tr><th className="p-4">Name</th><th className="p-4">Role</th><th className="p-4 text-right">PIN</th></tr>
                    </thead>
                    <tbody>
                      {staffList.map(staff => (
                        <tr key={staff.id} className="border-b border-gray-50 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700/50">
                          <td className="p-4 font-bold">{staff.name}</td>
                          <td className="p-4">
                            <span className={`px-3 py-1 rounded-lg text-xs font-bold uppercase ${staff.role === 'admin' ? 'bg-purple-100 text-purple-700 dark:bg-purple-900 dark:text-purple-300' : 'bg-blue-100 text-blue-700 dark:bg-blue-900 dark:text-blue-300'}`}>
                              {staff.role}
                            </span>
                          </td>
                          <td className="p-4 text-right font-mono text-gray-400">••{staff.pin?.slice(-1)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}
      </main>

      {/* Edit Product Modal */}
      {isEditModalOpen && editingProduct && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-md p-4">
          <div className="bg-white dark:bg-gray-800 rounded-3xl w-full max-w-md p-8 shadow-2xl animate-in zoom-in-95 duration-200">
            <button onClick={() => { setIsEditModalOpen(false); setEditingProduct(null); }} className="absolute top-6 right-6 text-gray-400 hover:text-gray-900 dark:hover:text-white"><X className="w-5 h-5" /></button>
            <h2 className="text-2xl font-black mb-6 flex items-center gap-3"><Edit className="w-6 h-6 text-blue-600" /> Edit Product</h2>
            <form onSubmit={saveEditedProduct} className="space-y-4">
              <div>
                <label className="block text-sm font-bold mb-1">Name</label>
                <input required value={editingProduct.name} onChange={e => setEditingProduct({ ...editingProduct, name: e.target.value })} className="w-full p-3 bg-gray-50 dark:bg-gray-700 border border-gray-200 dark:border-gray-600 rounded-xl" />
              </div>
              <div>
                <label className="block text-sm font-bold mb-1">Category</label>
                <input required value={editingProduct.category} onChange={e => setEditingProduct({ ...editingProduct, category: e.target.value })} className="w-full p-3 bg-gray-50 dark:bg-gray-700 border border-gray-200 dark:border-gray-600 rounded-xl" />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-bold mb-1">Price</label>
                  <input required type="number" step="0.01" value={editingProduct.price} onChange={e => setEditingProduct({ ...editingProduct, price: parseFloat(e.target.value) })} className="w-full p-3 bg-gray-50 dark:bg-gray-700 border border-gray-200 dark:border-gray-600 rounded-xl" />
                </div>
                <div>
                  <label className="block text-sm font-bold mb-1">Stock</label>
                  <input required type="number" value={editingProduct.stock} onChange={e => setEditingProduct({ ...editingProduct, stock: parseInt(e.target.value) })} className="w-full p-3 bg-gray-50 dark:bg-gray-700 border border-gray-200 dark:border-gray-600 rounded-xl" />
                </div>
              </div>
              <button type="submit" disabled={isSubmitting} className="w-full bg-blue-600 text-white font-black py-3 rounded-xl mt-4 shadow-lg">{isSubmitting ? 'Saving...' : 'Save Changes'}</button>
            </form>
          </div>
        </div>
      )}

      {/* Add Product Modal */}
      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-md p-4">
          <div className="bg-white dark:bg-gray-800 rounded-3xl w-full max-w-md p-8 shadow-2xl animate-in zoom-in-95 duration-200">
            <button onClick={() => setIsAddModalOpen(false)} className="absolute top-6 right-6 text-gray-400 hover:text-gray-900 dark:hover:text-white"><X className="w-5 h-5" /></button>
            <h2 className="text-2xl font-black mb-6 flex items-center gap-3"><Plus className="w-6 h-6 text-blue-600" /> New Product</h2>
            <form onSubmit={handleAddProduct} className="space-y-4">
              <input required placeholder="Product Name" value={newProduct.name} onChange={e => setNewProduct({...newProduct, name: e.target.value})} className="w-full p-3 bg-gray-50 dark:bg-gray-700 border border-gray-200 dark:border-gray-600 rounded-xl" />
              <input required placeholder="Category" value={newProduct.category} onChange={e => setNewProduct({...newProduct, category: e.target.value})} className="w-full p-3 bg-gray-50 dark:bg-gray-700 border border-gray-200 dark:border-gray-600 rounded-xl" />
              <div className="grid grid-cols-2 gap-4">
                <input required type="number" step="0.01" placeholder="Price" value={newProduct.price} onChange={e => setNewProduct({...newProduct, price: e.target.value})} className="p-3 bg-gray-50 dark:bg-gray-700 border border-gray-200 dark:border-gray-600 rounded-xl" />
                <input required type="number" placeholder="Stock" value={newProduct.stock} onChange={e => setNewProduct({...newProduct, stock: e.target.value})} className="p-3 bg-gray-50 dark:bg-gray-700 border border-gray-200 dark:border-gray-600 rounded-xl" />
              </div>
              <label className="flex flex-col items-center justify-center h-32 border-2 border-dashed border-gray-300 dark:border-gray-600 rounded-2xl cursor-pointer bg-gray-50 dark:bg-gray-700 hover:bg-gray-100 dark:hover:bg-gray-600 transition-colors">
                <div className="text-center p-4">
                  {imageFile ? <p className="text-sm font-bold text-blue-600">{imageFile.name}</p> : <p className="text-sm text-gray-500"><span className="font-semibold text-blue-600">Click to upload</span> image</p>}
                </div>
                <input type="file" accept="image/*" className="hidden" onChange={(e) => setImageFile(e.target.files?.[0] || null)} />
              </label>
              <button type="submit" disabled={isSubmitting} className="w-full bg-blue-600 text-white font-black py-3 rounded-xl mt-4 shadow-lg">{isSubmitting ? 'Saving...' : 'Save Product'}</button>
            </form>
          </div>
        </div>
      )}

      {/* Add Staff Modal */}
      {isStaffModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-md p-4">
          <div className="bg-white dark:bg-gray-800 rounded-3xl w-full max-w-md p-8 shadow-2xl animate-in zoom-in-95 duration-200">
            <button onClick={() => setIsStaffModalOpen(false)} className="absolute top-6 right-6 text-gray-400 hover:text-gray-900 dark:hover:text-white"><X className="w-5 h-5" /></button>
            <h2 className="text-2xl font-black mb-6 flex items-center gap-3"><Users className="w-6 h-6 text-blue-600" /> Register Staff</h2>
            <form onSubmit={handleAddStaff} className="space-y-4">
              <input required placeholder="Staff Name" value={newStaff.name} onChange={e => setNewStaff({...newStaff, name: e.target.value})} className="w-full p-3 bg-gray-50 dark:bg-gray-700 border border-gray-200 dark:border-gray-600 rounded-xl" />
              <div className="grid grid-cols-2 gap-4">
                <input required type="text" maxLength={6} placeholder="PIN (min 4 digits)" value={newStaff.pin} onChange={e => setNewStaff({...newStaff, pin: e.target.value.replace(/[^0-9]/g, '')})} className="p-3 bg-gray-50 dark:bg-gray-700 border border-gray-200 dark:border-gray-600 rounded-xl" />
                <select value={newStaff.role} onChange={e => setNewStaff({...newStaff, role: e.target.value as 'cashier' | 'admin'})} className="p-3 bg-gray-50 dark:bg-gray-700 border border-gray-200 dark:border-gray-600 rounded-xl font-bold">
                  <option value="cashier">Cashier</option>
                  <option value="admin">Admin</option>
                </select>
              </div>
              <button type="submit" disabled={isSubmitting} className="w-full bg-gray-900 dark:bg-gray-700 text-white font-black py-3 rounded-xl mt-4 shadow-lg">{isSubmitting ? 'Registering...' : 'Register Staff'}</button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------- Helper Components ----------
const StatCard = ({ label, value, icon, color }: { label: string; value: string; icon: React.ReactNode; color: string }) => {
  const colorClasses: Record<string, string> = {
    blue: 'border-blue-100 dark:border-blue-800 bg-blue-50/50 dark:bg-blue-900/20',
    green: 'border-green-100 dark:border-green-800 bg-green-50/50 dark:bg-green-900/20',
    indigo: 'border-indigo-100 dark:border-indigo-800 bg-indigo-50/50 dark:bg-indigo-900/20',
    rose: 'border-rose-100 dark:border-rose-800 bg-rose-50/50 dark:bg-rose-900/20',
    purple: 'border-purple-100 dark:border-purple-800 bg-purple-50/50 dark:bg-purple-900/20',
    orange: 'border-orange-100 dark:border-orange-800 bg-orange-50/50 dark:bg-orange-900/20',
  };
  return (
    <div className={`p-5 rounded-3xl border shadow-sm flex items-center justify-between gap-4 ${colorClasses[color] || ''}`}>
      <div>
        <p className="text-xs font-bold uppercase tracking-wider mb-1 opacity-70">{label}</p>
        <p className="text-3xl lg:text-4xl font-black leading-none">{value}</p>
      </div>
      <div className="w-12 h-12 bg-white/50 dark:bg-gray-700 rounded-2xl flex items-center justify-center">
        {icon}
      </div>
    </div>
  );
};