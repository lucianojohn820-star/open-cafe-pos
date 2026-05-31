import Dexie, { Table } from 'dexie';

// Define the shape of our offline orders
export interface OfflineOrder {
  id: string; // A local UUID
  payload: any; // The exact same payload we usually send to process_checkout
  created_at: Date;
  status: 'pending_sync' | 'failed';
  error_message?: string;
}

export interface CachedProduct {
  id: string;
  name: string;
  category: string;
  price: number;
  stock: number;
  image_url: string | null;
  store_id: string;
}

export interface OfflineLog {
  id: string;
  payload: any;
  created_at: Date;
}

export class POSDatabase extends Dexie {
  offlineOrders!: Table<OfflineOrder, string>;
  cachedProducts!: Table<CachedProduct, string>;
  offlineLogs!: Table<OfflineLog, string>;

  constructor() {
    super('CoffeePOSLocalDB');
    // Version 1 of our local database schema
    this.version(1).stores({
      offlineOrders: 'id, created_at, status',
      cachedProducts: 'id, category, store_id',
      offlineLogs: 'id, created_at'
    });
  }
}

export const localDB = new POSDatabase();