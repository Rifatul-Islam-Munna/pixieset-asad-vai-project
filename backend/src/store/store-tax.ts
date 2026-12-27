type TaxRule = {
  region?: string;
  rate: number;
  active?: boolean;
  applyShipping?: boolean;
  applyDigitalDownloads?: boolean;
};

type TaxItem = {
  type: string;
  total: number;
  exemptFromSalesTax?: boolean;
};

export function calculateStoreTax({ rules, country, items, subtotal, discount = 0, shipping = 0, currency = 'EUR' }: {
  rules: readonly TaxRule[];
  country?: unknown;
  items: readonly TaxItem[];
  subtotal: number;
  discount?: number;
  shipping?: number;
  currency?: string;
}) {
  const destination = String(country ?? '').trim().toLowerCase();
  if (!destination) return { tax: 0, taxRate: 0 };
  const active = rules.filter((rule) => rule.active !== false);
  const region = (rule: TaxRule) => String(rule.region ?? '').trim().toLowerCase();
  // A country-specific rate, including 0%, takes precedence over a default rate.
  const rule = active.find((entry) => region(entry) === destination)
    ?? active.find((entry) => ['', 'all', 'worldwide'].includes(region(entry)));
  const taxRate = Number(rule?.rate ?? 0);
  if (!rule || !Number.isFinite(taxRate) || taxRate <= 0) return { tax: 0, taxRate: 0 };

  const itemSubtotal = items.reduce((sum, item) => sum + item.total, 0);
  const eligibleSubtotal = items
    .filter((item) => !item.exemptFromSalesTax && (item.type !== 'digital-download' || rule.applyDigitalDownloads !== false))
    .reduce((sum, item) => sum + item.total, 0);
  const taxableShare = itemSubtotal > 0 ? eligibleSubtotal / itemSubtotal : 0;
  const taxableProducts = Math.max(0, subtotal - Math.max(0, discount)) * taxableShare;
  const taxableShipping = rule.applyShipping ? shipping : 0;
  const amount = (taxableProducts + taxableShipping) * taxRate / 100;
  const digits = new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2;
  return { tax: Number(amount.toFixed(digits)), taxRate };
}
