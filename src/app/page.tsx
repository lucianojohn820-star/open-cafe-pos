import { permanentRedirect } from 'next/navigation';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Coffee POS – Redirecting...',
  description: 'Cloud Point of Sale System – secure staff portal',
};

export default function HomePage() {
  // Use permanent redirect for better SEO and caching
  permanentRedirect('/login');
}