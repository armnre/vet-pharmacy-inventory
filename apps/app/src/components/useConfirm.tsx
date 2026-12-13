import { useState, type ReactNode } from 'react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@project/components/ui/alert-dialog';

type Opts = { title: string; body?: ReactNode; confirm?: string; danger?: boolean; onConfirm: () => void };

/** In-app confirmation dialog: const [dialog, ask] = useConfirm(); ask({...}). */
export function useConfirm() {
  const [o, setO] = useState<Opts | null>(null);
  const dialog = (
    <AlertDialog open={Boolean(o)} onOpenChange={v => !v && setO(null)}>
      <AlertDialogContent dir="rtl" className="w-[92%] max-w-sm rounded-3xl">
        <AlertDialogHeader className="text-right sm:text-right">
          <AlertDialogTitle className="leading-7">{o?.title}</AlertDialogTitle>
          {o?.body && <AlertDialogDescription asChild><div className="text-right text-sm leading-7">{o.body}</div></AlertDialogDescription>}
        </AlertDialogHeader>
        <AlertDialogFooter className="flex-row gap-2 sm:justify-start">
          <AlertDialogAction
            className={`h-[52px] flex-1 rounded-2xl ${o?.danger ? 'bg-destructive text-destructive-foreground hover:bg-destructive/90' : ''}`}
            onClick={() => o?.onConfirm()}
          >
            {o?.confirm ?? 'تایید'}
          </AlertDialogAction>
          <AlertDialogCancel className="mt-0 h-[52px] flex-1 rounded-2xl">انصراف</AlertDialogCancel>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
  return [dialog, setO] as const;
}
