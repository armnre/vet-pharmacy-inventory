import { ShieldCheck } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@project/components/ui/dialog';
import { fa } from '../../lib/jalali';

/** First-use privacy notice shown before any attendance scan (staff page and `/a/<code>` link). */
export function AttendanceConsentDialog({ open, onAccept }: { open: boolean; onAccept: () => void }) {
  return (
    <Dialog open={open} onOpenChange={() => undefined}>
      <DialogContent
        dir="rtl"
        className="max-h-[92dvh] w-[94%] max-w-lg overflow-y-auto rounded-3xl"
        onEscapeKeyDown={e => e.preventDefault()}
        onPointerDownOutside={e => e.preventDefault()}
        onInteractOutside={e => e.preventDefault()}
      >
        <DialogHeader className="text-right sm:text-right">
          <DialogTitle className="flex items-center gap-2 text-right">
            <ShieldCheck aria-hidden className="h-5 w-5 text-primary" /> حفظ حریم خصوصی موقعیت مکانی
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-2 text-sm leading-7 text-foreground/90">
          <p>برای ثبت حضور و خروج، هنگام اسکن QR محل، موقعیت مکانی شما گرفته می‌شود. قبل از ادامه این موارد را بدانید:</p>
          <ul className="list-disc space-y-1 pe-5 marker:text-primary">
            <li>موقعیت مکانی فقط در لحظهٔ اسکن دریافت می‌شود؛ ردیابی دائمی در پس‌زمینه انجام نمی‌شود.</li>
            <li>مختصات، دقت موقعیت و فاصله از نقطهٔ حضور برای بررسی محدوده و موارد مشکوک ذخیره می‌شود.</li>
            <li>پس از پایان مدت نگهداری (پیش‌فرض {fa(365)} روز) مختصات خام پاک می‌شود و فقط وضعیت داخل/خارج محدوده و فاصله می‌ماند.</li>
            <li>سوابق حضور شما برای خودتان، مدیر محل و مدیر سیستم قابل مشاهده است.</li>
            <li>اگر GPS در دسترس نباشد یا دقت آن کم باشد، ثبت شما با علامت «نیازمند بررسی» ذخیره می‌شود.</li>
            <li>شناسهٔ دستگاه فقط برای تشخیص دستگاه‌های جدید یا مشترک استفاده می‌شود.</li>
          </ul>
        </div>
        <Button className="h-[52px] w-full rounded-2xl text-base" onClick={onAccept}>
          متوجه شدم و موافقم
        </Button>
      </DialogContent>
    </Dialog>
  );
}
