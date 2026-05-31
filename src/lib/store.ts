import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { CartItem } from '@/types/database'; 

interface Staff {
  id: string;
  name: string;
  role: string;
}

interface POSStore {
  cart: CartItem[];
  activeStaff: Staff | null;
  inventoryTrigger: number; 
  activeOrderId: string | null; // NEW: Tracks the online order ID
  setActiveOrderId: (id: string | null) => void; // NEW
  addToCart: (product: any) => void;
  removeFromCart: (productId: string) => void;
  updateQuantity: (productId: string, delta: number) => void;
  updateCartItemStock: (productId: string, newStock: number) => void; 
  clearCart: () => void;
  getCartTotal: () => number;
  setActiveStaff: (staff: Staff | null) => void;
  triggerInventoryRefresh: () => void; 
}

export const usePOSStore = create<POSStore>()(
  persist(
    (set, get) => ({
      cart: [],
      activeStaff: null,
      inventoryTrigger: 0,
      activeOrderId: null, // NEW

      setActiveOrderId: (id) => set({ activeOrderId: id }), // NEW
      
      triggerInventoryRefresh: () => set((state) => ({ inventoryTrigger: state.inventoryTrigger + 1 })),
      
      setActiveStaff: (staff) => set({ activeStaff: staff }),

      updateCartItemStock: (productId, newStock) => {
          set((state) => ({
              cart: state.cart.map(item => {
                  if (item.id === productId) {
                      const adjustedQuantity = item.cart_quantity > newStock ? newStock : item.cart_quantity;
                      return { ...item, stock: newStock, cart_quantity: adjustedQuantity };
                  }
                  return item;
              }).filter(item => item.cart_quantity > 0)
          }));
      },

      addToCart: (product) => {
        set((state) => {
          const existing = state.cart.find((item) => item.id === product.id);
          
          if (existing) {
            const latestStock = product.stock;
            if (existing.cart_quantity >= latestStock) {
              return {
                cart: state.cart.map((item) =>
                  item.id === product.id ? { ...item, stock: latestStock } : item
                ),
              };
            }
            return {
              cart: state.cart.map((item) =>
                item.id === product.id ? { ...item, cart_quantity: item.cart_quantity + 1, stock: latestStock } : item
              ),
            };
          }
          if (product.stock <= 0) return state;
          return { cart: [...state.cart, { ...product, cart_quantity: 1 }] };
        });
      },

      removeFromCart: (productId) => {
        set((state) => {
          const newCart = state.cart.filter((item) => item.id !== productId);
          // NEW: If cart is empty, wipe the active order ID
          return { cart: newCart, activeOrderId: newCart.length === 0 ? null : state.activeOrderId };
        });
      },

      updateQuantity: (productId, delta) => {
        set((state) => {
          const updatedCart = state.cart.map((item) => {
            if (item.id === productId) {
              const newQuantity = item.cart_quantity + delta;
              if (newQuantity <= 0) return null; 
              if (newQuantity <= item.stock) {
                return { ...item, cart_quantity: newQuantity };
              }
            }
            return item;
          });

          const finalCart = updatedCart.filter(Boolean) as CartItem[];
          // NEW: Wipe order ID if cart drops to 0
          return { cart: finalCart, activeOrderId: finalCart.length === 0 ? null : state.activeOrderId };
        });
      },

      clearCart: () => set({ cart: [], activeOrderId: null }), // UPDATED

      getCartTotal: () => {
        return get().cart.reduce((total, item) => total + item.price * item.cart_quantity, 0);
      },
    }),
    {
      name: 'coffee-pos-storage',
      partialize: (state) => ({ 
        cart: state.cart,
        inventoryTrigger: state.inventoryTrigger,
        activeOrderId: state.activeOrderId // NEW: Save to memory
      }),
    }
  )
);