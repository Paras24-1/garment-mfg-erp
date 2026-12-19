import type { Metadata } from 'next';
import './globals.css';
import { AuthProvider } from '@/context/AuthContext';

export const metadata: Metadata = {
  title: 'Vasan Knitwear — Factory Operations & Accounts ERP',
  description: 'Vasan Knitwear Garment Manufacturing, Raw Material, 8-Stage Production, Barcode Sales & Accounting ERP',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="antialiased bg-slate-50 text-slate-900">
        <AuthProvider>{children}</AuthProvider>
      </body>
    </html>
  );
}
