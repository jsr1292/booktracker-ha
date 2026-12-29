import { useCallback, useState } from 'react';
import type { ToastItem } from '../components/Toasts';

type ToastId = 'progress' | 'finish' | 'error' | 'import' | 'update' | 'install' | 'covers';
export type AppToast = Omit<ToastItem, 'id'> & { id: ToastId };

export default function useToasts() {
  const [items, setItems] = useState<AppToast[]>([]);
  const show = useCallback((item: AppToast) => {
    setItems(previous => [...previous.filter(toast => toast.id !== item.id), item]);
  }, []);
  const dismiss = useCallback((id: string) => {
    if (id === 'install') localStorage.setItem('booktracker_install_dismissed', '1');
    setItems(previous => previous.filter(toast => toast.id !== id));
  }, []);
  const reportError = useCallback((error: unknown) => {
    show({ id: 'error', tone: 'error', message: error instanceof Error ? error.message : String(error), duration: 0 });
  }, [show]);
  return { items, show, dismiss, reportError };
}
