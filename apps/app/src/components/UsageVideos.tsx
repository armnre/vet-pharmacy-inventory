import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';
import { PlayCircle } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@project/components/ui/dialog';
import { listUsages } from '../lib/ops.functions';
import { useSession } from '../lib/session';
import { dateTimeFa } from '../lib/jalali';
import { Card } from './ui-bits';

/** Error message of a failed media request (JSON `{ message }` from /api/media). */
async function mediaError(res: Response, fallback: string): Promise<Error> {
  const body = (await res.json().catch(() => null)) as { message?: string } | null;
  return new Error(body?.message || fallback);
}

/** Consumption records that carry a video, each playable in place (streamed from /api/media/video). */
export function UsageVideos({ locationId }: { locationId?: string }) {
  const { q } = useSession();
  const list = useQuery({ queryKey: ['usages', locationId ?? 'all'], queryFn: () => listUsages({ data: { token: q.token, loc: locationId } }) });
  const [open, setOpen] = useState<{ title: string; src: string } | null>(null);
  const play = useMutation({
    mutationFn: async (u: { id: string; title: string }) => {
      const res = await fetch(`/api/media/video/${encodeURIComponent(u.id)}`, { headers: { Authorization: `Bearer ${q.token}` } });
      if (!res.ok) throw await mediaError(res, 'دریافت فیلم ناموفق بود');
      // data: URLs are blocked by the site's media CSP, so play from a blob: URL
      return { title: u.title, src: URL.createObjectURL(await res.blob()) };
    },
    onSuccess: setOpen,
    onError: e => toast.error(e.message),
  });
  const withVideo = (list.data ?? []).filter(u => u.hasVideo).slice(0, 30);
  if (!withVideo.length) return null;
  return (
    <div className="mt-3">
      <b className="text-sm">فیلم‌های مصرف</b>
      <div className="mt-2 grid gap-2 lg:grid-cols-2">
        {withVideo.map(u => (
          <Card key={u.id}>
            <div className="flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-bold">{u.summary}</div>
                <div className="truncate text-xs text-muted-foreground">{u.location} · {u.consumer} · {u.reason} · {dateTimeFa(u.createdAt)}</div>
              </div>
              <Button size="sm" variant="outline" className="shrink-0 rounded-xl" disabled={play.isPending} onClick={() => play.mutate({ id: u.id, title: u.summary })}>
                <PlayCircle className="h-4 w-4" /> فیلم
              </Button>
            </div>
          </Card>
        ))}
      </div>
      <Dialog open={Boolean(open)} onOpenChange={v => { if (!v) { if (open) URL.revokeObjectURL(open.src); setOpen(null); } }}>
        <DialogContent dir="rtl" className="w-[94%] max-w-lg rounded-3xl">
          <DialogHeader className="text-right sm:text-right"><DialogTitle>{open?.title}</DialogTitle></DialogHeader>
          {open && <video src={open.src} controls autoPlay playsInline className="aspect-video w-full rounded-xl bg-black" />}
        </DialogContent>
      </Dialog>
    </div>
  );
}
