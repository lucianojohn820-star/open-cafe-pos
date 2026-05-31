'use client';

import React, { forwardRef } from 'react';
import { CartItem } from '@/types/database';
import { formatCurrency } from '@/lib/utils';
import { format } from 'date-fns';

export interface ThermalReceiptProps {
  orderId: string;
  items: CartItem[];
  total: number;
  paymentMethod: string;
  reference?: string | null;
  cashierName?: string;
  date: Date;
}

export const ThermalReceipt = forwardRef<HTMLDivElement, ThermalReceiptProps>(
  ({ orderId, items, total, paymentMethod, reference, cashierName = 'Barista', date }, ref) => {
    return (
      <div className="hidden print:block">
        <div ref={ref} className="w-[80mm] p-4 bg-white text-black font-mono text-sm leading-tight mx-auto">
          {/* Header */}
          <div className="text-center mb-4">
            <h1 className="font-bold text-xl mb-1">COFFEE POS</h1>
            <p className="text-xs">123 Brew Avenue, Coffee City</p>
            <p className="text-xs">VAT Reg TIN: 000-000-000-000</p>
          </div>

          <div className="border-b border-black border-dashed mb-4 pb-2 text-xs">
            <div className="flex justify-between">
              <span>Date:</span>
              <span>{format(date, 'MM/dd/yyyy HH:mm')}</span>
            </div>
            <div className="flex justify-between">
              <span>Order #:</span>
              <span className="truncate max-w-[120px]">{orderId.split('-')[0]}</span>
            </div>
            <div className="flex justify-between">
              <span>Cashier:</span>
              <span>{cashierName}</span>
            </div>
          </div>

          {/* Items */}
          <div className="mb-4">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-black text-left">
                  <th className="pb-1 w-8">Qty</th>
                  <th className="pb-1">Item</th>
                  <th className="pb-1 text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item, index) => (
                  <tr key={index}>
                    <td className="py-1 align-top">{item.cart_quantity}</td>
                    <td className="py-1 pr-2 leading-tight">{item.name}</td>
                    <td className="py-1 text-right align-top">{formatCurrency(item.price * item.cart_quantity)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Totals */}
          <div className="border-t border-black border-dashed pt-2 mb-4">
            <div className="flex justify-between font-bold text-base">
              <span>TOTAL DUE</span>
              <span>{formatCurrency(total)}</span>
            </div>
            <div className="flex justify-between text-xs mt-2">
              <span>Payment Type:</span>
              <span>{paymentMethod}</span>
            </div>
            {reference && (
              <div className="flex justify-between text-xs">
                <span>Reference:</span>
                <span>{reference}</span>
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="text-center text-xs mt-6 pt-4 border-t border-black">
            <p className="mb-1">Thank you for your business!</p>
            <p>This document is not valid for claiming input taxes.</p>
          </div>
        </div>
      </div>
    );
  }
);

ThermalReceipt.displayName = 'ThermalReceipt';