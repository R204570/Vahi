import type { FeatureRegistration } from '../../app/registry.ts';
import { Icons } from '../../ui/primitives/Icon.tsx';
import { InvoiceDetail } from './InvoiceDetail.tsx';
import { InvoiceEditor } from './InvoiceEditor.tsx';
import { InvoiceList } from './InvoiceList.tsx';
import { invoiceNewSkin } from './skin/invoice-new.skin.ts';
import { invoicesSkin } from './skin/invoices.skin.ts';

/**
 * The invoices feature, and everything it contributes.
 *
 * Delete the import of this file from `features.ts` and the feature is gone —
 * route, navigation entry, command-palette entry and skin (TR-3.3.3). Nothing
 * in the shell mentions invoices, so nothing in the shell needs changing.
 */
export const register: FeatureRegistration = (r) => {
  r.routes(
    {
      path: '/app/invoices',
      page: 'invoices',
      component: InvoiceList,
      permission: 'invoice:read',
    },
    {
      // Declared before ':id' so the static segment is not swallowed by it.
      path: '/app/invoices/new',
      page: 'invoice-new',
      component: InvoiceEditor,
      permission: 'invoice:create',
    },
    {
      path: '/app/invoices/$id',
      page: 'invoice-detail',
      component: InvoiceDetail,
      permission: 'invoice:read',
    },
  );

  r.nav({
    id: 'invoices',
    section: 'Billing',
    label: 'Invoices',
    to: '/app/invoices',
    icon: <Icons.invoice size={14} />,
    kbd: 'G I',
    permission: 'invoice:read',
    order: 10,
  });

  r.commands(
    {
      id: 'invoices.open',
      label: 'Go to invoices',
      kbd: 'G I',
      permission: 'invoice:read',
      run: (navigate) => navigate('/app/invoices'),
    },
    {
      id: 'invoices.new',
      label: 'New invoice',
      hint: 'Raise a tax invoice',
      kbd: 'N',
      permission: 'invoice:create',
      run: (navigate) => navigate('/app/invoices/new'),
    },
  );

  r.skin(invoicesSkin);
  r.skin(invoiceNewSkin);
};
