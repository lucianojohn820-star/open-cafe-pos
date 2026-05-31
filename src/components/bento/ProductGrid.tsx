'use client';

import { useEffect, useState, useMemo, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import { usePOSStore } from '@/lib/store';
import { Product } from '@/types/database';
import { formatCurrency } from '@/lib/utils';
import { Coffee, AlertCircle, Package, Search, ImageOff } from 'lucide-react';
import { localDB } from '@/lib/localDB';

export default function ProductGrid() {
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<string>('All');
  const [imageErrors, setImageErrors] = useState<Set<string>>(new Set());

  const addToCart = usePOSStore((state) => state.addToCart);
  const cart = usePOSStore((state) => state.cart);
  const inventoryTrigger = usePOSStore((state) => state.inventoryTrigger);

  useEffect(() => {
    async function fetchProducts() {
      setLoading(true);
      setError(null);

      try {
        if (navigator.onLine) {
          const { data: { user } } = await supabase.auth.getUser();
          if (!user) return;

          const { data, error } = await supabase
            .from('products')
            .select('*')
            .eq('store_id', user.id)
            .eq('is_active', true)
            .order('category', { ascending: true })
            .order('name', { ascending: true });

          if (error) throw error;

          setProducts(data || []);

          // Cache for offline
          if (data && data.length > 0) {
            await localDB.cachedProducts.clear();
            await localDB.cachedProducts.bulkPut(data as any);
          }
        } else {
          const cached = await localDB.cachedProducts.toArray();
          cached.sort((a, b) => {
            const catCompare = a.category.localeCompare(b.category);
            if (catCompare !== 0) return catCompare;
            return a.name.localeCompare(b.name);
          });
          setProducts(cached as unknown as Product[]);
        }
      } catch (err: any) {
        setError(err.message || 'Failed to load menu.');
      } finally {
        setLoading(false);
      }
    }

    fetchProducts();
  }, [inventoryTrigger]);

  // Extract categories from products
  const categories = useMemo(() => {
    const cats = new Set(products.map(p => p.category));
    return ['All', ...Array.from(cats).sort()];
  }, [products]);

  // Filter products by search and active category
  const filteredProducts = useMemo(() => {
    return products.filter(p => {
      const matchesSearch =
        p.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        p.category.toLowerCase().includes(searchQuery.toLowerCase());
      const matchesCategory = activeCategory === 'All' || p.category === activeCategory;
      return matchesSearch && matchesCategory;
    });
  }, [products, searchQuery, activeCategory]);

  const handleImageError = useCallback((productId: string) => {
    setImageErrors(prev => new Set(prev).add(productId));
  }, []);

  if (loading) {
    return (
      <div className="flex flex-col h-full w-full">
        <div className="px-3 pb-4 shrink-0">
          <div className="h-12 bg-gray-200 dark:bg-gray-700 rounded-2xl animate-pulse" />
        </div>
        <div className="flex-1 overflow-y-auto px-3 pb-6">
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-4">
            {Array.from({ length: 8 }).map((_, i) => (
              <SkeletonCard key={i} />
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex h-full items-center justify-center text-red-500 p-6">
        <AlertCircle className="mr-2" /> Error loading products: {error}
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full w-full">
      {/* Search & Category Tabs */}
      <div className="px-3 pb-4 shrink-0 space-y-3">
        {/* Search Bar */}
        <div className="relative group">
          <Search className="absolute left-5 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400 dark:text-gray-500 group-focus-within:text-blue-500 transition-colors" />
          <input
            type="text"
            placeholder="Search items or categories..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-14 pr-6 py-3.5 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-2xl outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 shadow-sm text-gray-900 dark:text-gray-100 font-bold text-base transition-all"
          />
        </div>

        {/* Category Pills */}
        {categories.length > 1 && (
          <div className="flex gap-2 overflow-x-auto scrollbar-hide pb-1">
            {categories.map(cat => (
              <button
                key={cat}
                onClick={() => setActiveCategory(cat)}
                className={`whitespace-nowrap px-4 py-1.5 rounded-full text-xs font-bold transition-colors ${
                  activeCategory === cat
                    ? 'bg-blue-600 text-white shadow-md'
                    : 'bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-600'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Product Grid */}
      <div className="flex-1 overflow-y-auto px-3 pb-6">
        {filteredProducts.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-gray-400 dark:text-gray-500">
            <Search className="w-16 h-16 mb-4 opacity-20" />
            <p className="text-xl font-bold text-gray-500 dark:text-gray-400">No products found</p>
            <p className="text-sm font-medium mt-1">Try a different search term or category.</p>
          </div>
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-4">
            {filteredProducts.map(product => {
              const cartItem = cart.find(item => item.id === product.id);
              const productStock = Number(product.stock) || 0;
              const currentQtyInCart = cartItem ? Number(cartItem.cart_quantity) : 0;
              const remainingStock = Math.max(0, productStock - currentQtyInCart);
              const isOutOfStock = remainingStock <= 0;

              const initialStock = Number(product.initial_stock) || productStock || 1;
              const stockRatio = remainingStock / initialStock;

              let stockColor = 'bg-green-50 dark:bg-green-900/20 text-green-700 dark:text-green-300 border-green-200 dark:border-green-800';
              if (stockRatio <= 0.20) stockColor = 'bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-300 border-red-200 dark:border-red-800';
              else if (stockRatio <= 0.50) stockColor = 'bg-yellow-50 dark:bg-yellow-900/20 text-yellow-700 dark:text-yellow-300 border-yellow-200 dark:border-yellow-800';

              return (
                <button
                  key={product.id}
                  onClick={() => addToCart(product)}
                  disabled={isOutOfStock}
                  className={`flex flex-col items-start justify-between p-3 sm:p-4 rounded-2xl transition-all min-h-[9rem] h-auto border ${
                    isOutOfStock
                      ? 'bg-gray-50 dark:bg-gray-700/50 border-gray-200 dark:border-gray-600 opacity-50 cursor-not-allowed grayscale'
                      : 'bg-white dark:bg-gray-800 border-gray-100 dark:border-gray-700 shadow-sm hover:shadow-lg hover:border-blue-300 dark:hover:border-blue-600 active:scale-[0.98] group'
                  }`}
                >
                  {/* Top: Image or Icon + Name */}
                  <div className="w-full flex items-start gap-3 mb-2">
                    {product.image_url && !imageErrors.has(product.id) ? (
                      <div className="w-12 h-12 rounded-xl overflow-hidden bg-gray-100 dark:bg-gray-700 shrink-0 border border-gray-200 dark:border-gray-600">
                        <img
                          src={product.image_url}
                          alt={product.name}
                          className="w-full h-full object-cover"
                          onError={() => handleImageError(product.id)}
                        />
                      </div>
                    ) : (
                      <div className="w-12 h-12 rounded-xl bg-blue-50 dark:bg-blue-900/20 flex items-center justify-center shrink-0 border border-blue-100 dark:border-blue-800">
                        <Coffee className={`w-6 h-6 ${isOutOfStock ? 'text-gray-400' : 'text-blue-600 dark:text-blue-400'}`} />
                      </div>
                    )}
                    <span className="font-black text-gray-800 dark:text-gray-100 text-left line-clamp-2 leading-tight text-sm sm:text-base group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors flex-1">
                      {product.name}
                    </span>
                  </div>

                  {/* Bottom: Price and Stock */}
                  <div className="w-full mt-auto border-t border-gray-50 dark:border-gray-700 pt-2">
                    <div className="flex flex-col sm:flex-row justify-between items-start sm:items-end gap-1.5 sm:gap-0 w-full">
                      <div className="text-lg sm:text-xl font-black text-gray-900 dark:text-gray-100">
                        {formatCurrency(product.price)}
                      </div>
                      <div className={`flex items-center text-[9px] sm:text-[10px] font-black uppercase tracking-wider px-2 py-1 rounded-lg border ${stockColor}`}>
                        <Package className="w-3 h-3 mr-1 shrink-0" />
                        {isOutOfStock ? 'SOLD OUT' : `${remainingStock} left`}
                      </div>
                    </div>
                    {/* Show cart quantity badge */}
                    {currentQtyInCart > 0 && !isOutOfStock && (
                      <div className="mt-1 text-[10px] font-bold text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-900/20 px-2 py-0.5 rounded-lg inline-flex items-center gap-1">
                        <span className="w-4 h-4 rounded-full bg-blue-600 text-white flex items-center justify-center text-[8px]">
                          {currentQtyInCart}
                        </span>
                        in cart
                      </div>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

// Skeleton Loading Component
const SkeletonCard = () => (
  <div className="bg-white dark:bg-gray-800 rounded-2xl p-3 sm:p-4 min-h-[9rem] border border-gray-100 dark:border-gray-700 animate-pulse">
    <div className="flex gap-3 mb-2">
      <div className="w-12 h-12 rounded-xl bg-gray-200 dark:bg-gray-700" />
      <div className="flex-1 space-y-2">
        <div className="h-4 bg-gray-200 dark:bg-gray-700 rounded w-3/4" />
        <div className="h-3 bg-gray-100 dark:bg-gray-600 rounded w-1/2" />
      </div>
    </div>
    <div className="mt-auto border-t border-gray-50 dark:border-gray-700 pt-2 flex justify-between items-end">
      <div className="h-5 bg-gray-200 dark:bg-gray-700 rounded w-1/3" />
      <div className="h-5 bg-gray-200 dark:bg-gray-700 rounded w-1/4" />
    </div>
  </div>
);