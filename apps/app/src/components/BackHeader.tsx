import { Link } from '@tanstack/react-router';
import { ChevronRight } from 'lucide-react';

export function BackHeader({ title, action }: { title: string; action?: React.ReactNode }) {
  return (
    <div className="no-print mb-4 flex items-center gap-2">
      <Link to="/more" aria-label="بازگشت" className="grid h-11 w-11 place-items-center rounded-xl border">
        <ChevronRight className="h-5 w-5" />
      </Link>
      <h2 className="min-w-0 flex-1 truncate text-lg font-bold">{title}</h2>
      {action}
    </div>
  );
}
