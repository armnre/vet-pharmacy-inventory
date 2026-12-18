import { Button } from '@project/components/ui/button';

/** Back / next pair under each step of a stepped flow. */
export function StepNav({ onBack, onNext, nextDisabled, nextLabel = 'ادامه' }: { onBack?: () => void; onNext: () => void; nextDisabled?: boolean; nextLabel?: string }) {
  return (
    <div className="flex gap-2 pt-1">
      {onBack && <Button variant="outline" className="h-[52px] rounded-2xl px-5" onClick={onBack}>بازگشت</Button>}
      <Button className="h-[52px] flex-1 rounded-2xl text-base" disabled={nextDisabled} onClick={onNext}>{nextLabel}</Button>
    </div>
  );
}
