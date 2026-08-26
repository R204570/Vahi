import { useState } from 'react';
import { PageHeader } from '../../ui/primitives/PageHeader.tsx';
import { Surface } from '../../ui/primitives/Surface.tsx';
import { CompanySettings } from './CompanySettings.tsx';
import { NumberingSettings } from './NumberingSettings.tsx';
import { SecuritySettings } from './SecuritySettings.tsx';
import styles from './Settings.module.css';

/**
 * Settings.
 *
 * Three tabs, each of which changes something the ledger actually reads. There
 * is no "preferences" tab of toggles that do nothing — a settings screen full
 * of controls with no effect teaches people that settings do not matter, and
 * then they miss the one that does.
 *
 * The security tab exists because until now a user could not turn on their own
 * second factor: the endpoints were built and tested and nothing reached them.
 */
const TABS = [
  { id: 'company', label: 'Company', hint: 'Details, GSTINs, how figures are rounded' },
  { id: 'numbering', label: 'Numbering', hint: 'Document prefixes and padding' },
  { id: 'security', label: 'Security', hint: 'Password, two-factor, signed-in devices' },
] as const;

type Tab = (typeof TABS)[number]['id'];

export function Settings() {
  const [tab, setTab] = useState<Tab>('company');
  const current = TABS.find((t) => t.id === tab)!;

  return (
    <Surface role="page">
      <PageHeader title="Settings" subtitle={current.hint} />

      <div className={styles.layout}>
        <nav className={styles.tabs} aria-label="Settings sections">
          {TABS.map((entry) => (
            <button
              key={entry.id}
              onClick={() => setTab(entry.id)}
              data-active={entry.id === tab || undefined}
              aria-current={entry.id === tab ? 'page' : undefined}
            >
              {entry.label}
            </button>
          ))}
        </nav>

        <div className={styles.panel}>
          {tab === 'company' && <CompanySettings />}
          {tab === 'numbering' && <NumberingSettings />}
          {tab === 'security' && <SecuritySettings />}
        </div>
      </div>
    </Surface>
  );
}
