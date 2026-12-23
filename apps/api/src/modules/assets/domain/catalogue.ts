/**
 * What kinds of asset there are, and what the law says about each.
 *
 * Reference data, in code rather than in a table, because it is law and not
 * something a company configures: a copy per company is a copy that goes stale.
 *
 * Sources, read on 2026-12-23:
 *
 * - Tax rates: Income-tax Rules, 2026, Appendix I (see rule 25), as notified on
 *   20 March 2026. Rates are a percentage of written down value.
 * - Useful lives: Companies Act, 2013, Schedule II, Part C.
 * - Income-tax Act, 2025, s.33: s.33(4) the 180-day rule, s.33(8)–(9)
 *   additional depreciation.
 */

/** The Act's own classes. A block is one class at one rate. */
export type TaxClass = 'building' | 'furniture' | 'plant' | 'intangible';

export interface AssetCategory {
  readonly key: string;
  readonly name: string;
  readonly examples: string;
  /** Ledger account it is carried in, by stable code. */
  readonly accountCode: string;
  /** Null for land: it does not wear out, so neither law lets it be written off. */
  readonly tax: { readonly taxClass: TaxClass; readonly rate: number } | null;
  /**
   * Schedule II life in years. Null where the Schedule gives none (software and
   * other intangibles follow the accounting standard), so the owner must say.
   */
  readonly lifeYears: number | null;
  readonly intangible: boolean;
  /** Could s.33(8) apply at all? Not to vehicles or office appliances. */
  readonly additionalEligible: boolean;
}

export const ASSET_CATEGORIES: readonly AssetCategory[] = [
  category('computers', 'Computers and laptops', 'Desktops, laptops, printers', '1540', 'plant', 40, 3),
  category('servers', 'Servers and network', 'Servers, routers, switches', '1540', 'plant', 40, 6),
  category('furniture', 'Furniture and fittings', 'Desks, chairs, racks, counters', '1530', 'furniture', 10, 10),
  category('electrical', 'Electrical fittings', 'Wiring, fans, lights, switchboards', '1530', 'furniture', 10, 10),
  category('office_equipment', 'Office equipment', 'AC, phone, camera, projector', '1560', 'plant', 15, 5),
  category('machinery', 'Plant and machinery', 'Machines, tools, generators', '1520', 'plant', 15, 15, {
    additionalEligible: true,
  }),
  category('vehicles', 'Cars, vans and trucks', 'For your own use, not run on hire', '1550', 'plant', 15, 8),
  category('two_wheelers', 'Scooters and motorcycles', 'Delivery scooters, bikes', '1550', 'plant', 15, 10),
  category('electric_vehicles', 'Electric vehicles', 'Battery or fuel-cell powered', '1550', 'plant', 40, 8),
  category('hire_vehicles', 'Vehicles run on hire', 'Taxis, buses and lorries let out', '1550', 'plant', 30, 6),
  category('buildings', 'Buildings, concrete frame', 'Office, shop or godown you own', '1510', 'building', 10, 60),
  category('buildings_other', 'Factory and other buildings', 'Factory, or no concrete frame', '1510', 'building', 10, 30),
  category('buildings_residential', 'Residential buildings', 'Staff quarters, flats', '1510', 'building', 5, 60),
  category('temporary_structures', 'Temporary structures', 'Wooden sheds, site offices', '1510', 'building', 40, 3),
  category('software', 'Software', 'Bought or built, kept for years', '1600', 'plant', 40, null, {
    intangible: true,
  }),
  category('intangibles', 'Patents, trademarks, licences', 'Also franchises and know-how', '1600', 'intangible', 25, null, {
    intangible: true,
  }),
  {
    key: 'land',
    name: 'Land',
    examples: 'Never depreciated',
    accountCode: '1500',
    tax: null,
    lifeYears: null,
    intangible: false,
    additionalEligible: false,
  },
];

function category(
  key: string,
  name: string,
  examples: string,
  accountCode: string,
  taxClass: TaxClass,
  rate: number,
  lifeYears: number | null,
  flags: { intangible?: boolean; additionalEligible?: boolean } = {},
): AssetCategory {
  return {
    key,
    name,
    examples,
    accountCode,
    tax: { taxClass, rate },
    lifeYears,
    intangible: flags.intangible ?? false,
    additionalEligible: flags.additionalEligible ?? false,
  };
}

const BY_KEY = new Map(ASSET_CATEGORIES.map((entry) => [entry.key, entry]));

export const findCategory = (key: string): AssetCategory | undefined => BY_KEY.get(key);

export function requireCategory(key: string): AssetCategory {
  const found = BY_KEY.get(key);
  // The column is free text, so a key retired from this list must fail loudly
  // rather than quietly drop an asset out of the depreciation.
  if (!found) throw new Error(`Unknown asset category "${key}".`);
  return found;
}

const CLASS_LABEL: Record<TaxClass, string> = {
  building: 'Buildings',
  furniture: 'Furniture and fittings',
  plant: 'Plant and machinery',
  intangible: 'Intangible assets',
};

export const taxBlockLabel = (taxClass: TaxClass, rate: number): string =>
  `${CLASS_LABEL[taxClass]} · ${rate}%`;

/** Schedule II: residual value is not to exceed five per cent of cost. */
export const RESIDUAL_PERCENT = 5;
