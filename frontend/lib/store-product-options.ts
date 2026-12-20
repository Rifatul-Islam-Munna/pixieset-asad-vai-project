import type { StoreProductOption, StoreProductVariant } from "@/api-hooks/use-store";
import type { PublicStoreProduct, PublicStoreVariant } from "@/lib/public-store";

type PublicOption = NonNullable<PublicStoreProduct["options"]>[number];

export function parseProductOptionValues(text: string) {
  return text.split(/[,\n]+/).map((value) => value.trim()).filter(Boolean);
}

export function productOptionError(option: StoreProductOption, others: StoreProductOption[]) {
  const { name, values } = option;
  if (!name || name.length > 80 || /^[\s$]|[.\u0000]/.test(name) ||
      ["__proto__", "constructor", "prototype"].includes(name)) {
    return "Enter a valid option name (up to 80 characters).";
  }
  if (others.some((other) => other.name.trim().toLowerCase() === name.toLowerCase())) {
    return "An option with this name already exists.";
  }
  if (!values.length || values.length > 30 || values.some((value) => value.length > 120)) {
    return "Enter 1 to 30 values, each up to 120 characters.";
  }
  if (new Set(values.map((value) => value.toLowerCase())).size !== values.length) {
    return "Each value must be different.";
  }
  if (others.length >= 12 || others.reduce((count, other) => count * other.values.length, values.length) > 250) {
    return "One product can have up to 12 options and 250 variations.";
  }
  return "";
}

export function buildProductVariants(
  groups: StoreProductOption[],
  existing: StoreProductVariant[],
  basePrice: number,
): StoreProductVariant[] {
  if (!groups.length) return [];
  const combinations = groups.reduce<Record<string, string>[]>(
    (rows, group) => rows.flatMap((row) => group.values.map((value) => ({ ...row, [group.name]: value }))),
    [{}],
  );

  const exact = new Map(existing.map((variant) => [optionKey(variant.options ?? {}), variant]));
  const usedIds = new Set(existing.map((variant) => variant.id));
  return combinations.map((options) => {
    const optionNames = Object.keys(options);
    const key = optionKey(options);
    const previous = exact.get(key);
    // Adding a group should not reset an existing priced Size/Finish or make a hidden choice sellable.
    const inherited = previous ?? existing.find((variant) => {
      const entries = Object.entries(variant.options ?? {});
      return entries.length > 0 && entries.every(([name, value]) => options[name] === value);
    }) ?? existing.filter((variant) => optionNames.every((name) => variant.options?.[name] === options[name]))
      // When an option is removed and distinct rows collapse, avoid silently underpricing the result.
      .sort((a, b) => Number(Boolean(a.hidden)) - Number(Boolean(b.hidden)) || b.price - a.price)[0];
    let id = previous?.id;
    if (!id) {
      const stem = optionNames.map((name) => `${encodeURIComponent(name)}:${encodeURIComponent(options[name])}`).join("|");
      id = stem;
      for (let n = 2; usedIds.has(id); n++) id = `${stem}~${n}`;
      usedIds.add(id);
    }
    return {
      ...previous,
      id,
      label: Object.values(options).join(", "),
      options,
      price: inherited?.price ?? basePrice,
      extraShipping: inherited?.extraShipping,
      hidden: inherited?.hidden ?? false,
    };
  });
}

function optionKey(options: Record<string, string>) {
  return JSON.stringify(Object.entries(options).sort(([a], [b]) => a.localeCompare(b)));
}

export function groupedProductOptions(
  product: PublicStoreProduct,
  variants: PublicStoreVariant[],
): PublicOption[] {
  const groups = product.options ?? [];
  if (!variants.length || !groups.some((group) => group.displayLayout)) return [];
  if (new Set(groups.map((group) => group.name)).size !== groups.length) return [];
  if (new Set(variants.map((variant) => optionKey(variant.options ?? {}))).size !== variants.length) return [];
  return variants.every((variant) => groups.every((group) => group.values.includes(variant.options?.[group.name])))
    ? groups
    : [];
}

export function matchProductOption(
  variants: PublicStoreVariant[],
  current: PublicStoreVariant | undefined,
  groups: PublicOption[],
  optionIndex: number,
  value: string,
) {
  const group = groups[optionIndex];
  if (!group) return undefined;
  const candidates = variants.filter((variant) =>
    variant.options?.[group.name] === value && groups.slice(0, optionIndex).every((prior) =>
      !current || current.options?.[prior.name] === variant.options?.[prior.name]),
  );
  return candidates.find((variant) => groups.slice(optionIndex + 1).every((next) =>
    !current || current.options?.[next.name] === variant.options?.[next.name])) ?? candidates[0];
}
