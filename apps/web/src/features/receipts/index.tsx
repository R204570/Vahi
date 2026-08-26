import type { FeatureRegistration } from '../../app/registry.ts';
import { Icons } from '../../ui/primitives/Icon.tsx';
import { ReceiptEditor } from './ReceiptEditor.tsx';
import { ReceiptList } from './ReceiptList.tsx';
import { receiptNewSkin, receiptsSkin } from './skin/receipts.skin.ts';

export const register: FeatureRegistration = (r) => {
  r.routes(
    { path: '/app/receipts', page: 'receipts', component: ReceiptList, permission: 'payment:read' },
    { path: '/app/receipts/new', page: 'receipt-new', component: ReceiptEditor, permission: 'payment:create' },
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

  r.commands({
    id: 'receipts.new',
    label: 'Record a receipt',
    hint: 'Money in, applied oldest first',
    permission: 'payment:create',
    run: (navigate) => navigate('/app/receipts/new'),
  });

  r.skin(receiptsSkin);
  r.skin(receiptNewSkin);
};
