'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/components/auth-provider';
import { getRoleHomePath } from '@/lib/auth-types';

export default function HomePage() {
  const router = useRouter();
  const { user, status } = useAuth();

  useEffect(() => {
    if (status === 'signed-in' && user) {
      router.replace(getRoleHomePath(user.role));
      return;
    }

    if (status === 'signed-out') {
      router.replace('/login');
    }
  }, [status, user, router]);

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 p-6 text-slate-700">
      <p className="text-sm font-medium">
        {status === 'loading' ? 'Loading session...' : 'Redirecting...'}
      </p>
    </main>
  );
}
