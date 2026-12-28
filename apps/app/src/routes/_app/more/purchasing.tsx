import { createFileRoute } from '@tanstack/react-router';
import { useState } from 'react';
import { BackHeader } from '../../../components/BackHeader';
import { RoleGate } from '../../../components/RoleGate';
import { Segmented } from '../../../components/Segmented';
import { PurchaseOrders } from '../../../components/purchasing/PurchaseOrders';
import { ReorderSuggestions } from '../../../components/purchasing/ReorderSuggestions';

export const Route = createFileRoute('/_app/more/purchasing')({
  component: () => (
    <RoleGate roles={['admin', 'keeper', 'viewer']}>
      <Purchasing />
    </RoleGate>
  ),
});

function Purchasing() {
  const [tab, setTab] = useState<'orders' | 'suggest'>('orders');
  return (
    <div>
      <BackHeader title="خرید" subtitle="سفارش خرید از تأمین‌کنندهٔ بیرونی و پیشنهاد سفارش بر اساس نقطهٔ سفارش" />
      <Segmented<'orders' | 'suggest'> value={tab} onChange={setTab} options={[{ value: 'orders', label: 'سفارش‌ها' }, { value: 'suggest', label: 'پیشنهاد خرید' }]} />
      {tab === 'orders' ? <PurchaseOrders /> : <ReorderSuggestions onDone={() => setTab('orders')} />}
    </div>
  );
}
