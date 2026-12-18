import { useRef, useState } from 'react';
import { Camera, Plus, X } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { Input } from '@project/components/ui/input';
import { CameraScanner } from './CameraScanner';

/** Text field + camera button for scanning QR codes; typing digits only is enough. */
export function ScanInput({
  onCode,
  placeholder = 'سریال یا QR (مثلاً ۱۲ یا P-12)',
  busy,
  label = 'افزودن',
  continuous,
}: {
  onCode: (code: string) => void | Promise<unknown>;
  placeholder?: string;
  busy?: boolean;
  label?: string;
  continuous?: boolean;
}) {
  const [v, setV] = useState('');
  const [cam, setCam] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  const submit = async (code: string) => {
    const c = code.trim();
    if (!c) return;
    setV('');
    await onCode(c);
    ref.current?.focus();
  };
  return (
    <>
      <form
        className="flex gap-2"
        onSubmit={e => {
          e.preventDefault();
          void submit(v);
        }}
      >
        <div className="relative min-w-0 flex-1">
          <Input ref={ref} value={v} onChange={e => setV(e.target.value)} placeholder={placeholder} className="h-[52px] rounded-2xl border border-input shadow-sm focus-visible:ring-2 focus-visible:ring-primary/30 pl-9" autoComplete="off" enterKeyHint="go" />
          {v && (
            <button type="button" aria-label="پاک کردن" onClick={() => setV('')} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground">
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
        <Button type="submit" disabled={busy} aria-label={label} className="h-[52px] rounded-2xl px-4">
          <Plus className="h-5 w-5" />
          <span className="hidden sm:inline">{label}</span>
        </Button>
        <Button type="button" variant="outline" onClick={() => setCam(true)} className="h-[52px] rounded-2xl px-4" aria-label="اسکن با دوربین">
          <Camera className="h-5 w-5" />
        </Button>
      </form>
      {cam && <CameraScanner continuous={continuous} onClose={() => setCam(false)} onCode={c => void submit(c)} />}
    </>
  );
}
