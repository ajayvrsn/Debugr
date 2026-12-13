import type { ReactNode } from 'react';
import { Loader2 } from 'lucide-react';

export function Loading({ children, className }: { children: ReactNode; className: string }) {
  return (
    <div className={className} role="status">
      <Loader2 className="spinner" size={16} aria-hidden="true" />
      {children}
    </div>
  );
}
