import type { FeatureRegistration } from '../../app/registry.ts';
import { Icons } from '../../ui/primitives/Icon.tsx';
import { PaymentEditor, ReceiptEditor } from './SettlementEditor.tsx';
import { PaymentList, ReceiptList } from './SettlementList.tsx';
import { paymentNewSkin, paymentsSkin, receiptNewSkin, receiptsSkin } from './skin/receipts.skin.ts';

export const register: FeatureRegistration = (r) => {
  r.routes(
    { path: '/app/receipts', page: 'receipts', component: ReceiptList, permission: 'payment:read' },
    { path: '/app/receipts/new', page: 'receipt-new', component: ReceiptEditor, permission: 'payment:create' },
    { path: '/app/payments', page: 'payments', component: PaymentList, permission: 'payment:read' },
    { path: '/app/payments/new', page: 'payment-new', component: PaymentEditor, permission: 'payment:create' },
  );

  r.nav({
    id: 'receipts',
    section: 'Books',
    label: 'Receipts',
    to: '/app/receipts',
    icon: <Icons.bank size={14} />,
    permission: 'payment:read',
    order: 30,
  });

  r.nav({
    id: 'payments',
    section: 'Books',
    label: 'Payments',
    to: '/app/payments',
    icon: <Icons.bank size={14} />,
    permission: 'payment:read',
    order: 31,
  });

  r.commands({
    id: 'receipts.new',
    label: 'Record a receipt',
    hint: 'Money in, applied oldest first',
    permission: 'payment:create',
    run: (navigate) => navigate('/app/receipts/new'),
  });

  r.commands({
    id: 'payments.new',
    label: 'Record a payment',
    hint: 'Money out to a supplier, applied oldest first',
    permission: 'payment:create',
    run: (navigate) => navigate('/app/payments/new'),
  });

  r.skin(receiptsSkin);
  r.skin(receiptNewSkin);
  r.skin(paymentsSkin);
  r.skin(paymentNewSkin);
};
