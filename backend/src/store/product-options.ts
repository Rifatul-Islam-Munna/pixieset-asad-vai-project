import { BadRequestException } from '@nestjs/common';

export type StoreProductOption = { name: string; values: string[]; displayLayout?: 'radio' | 'dropdown' };
export const MAX_PRODUCT_VARIATIONS = 250;

/** Legacy catalog records can declare descriptive groups that were never built as variations.
 * Validate a full price matrix only for newly configured options, marked by an explicit layout.
 */
export function normalizeProductOptions(
  options: StoreProductOption[],
  variants: { id: string; options: Record<string, string>; price: number; extraShipping?: number }[],
): StoreProductOption[] {
  if (!options.some((option) => option?.displayLayout !== undefined)) return options;

  const reject = (message: string): never => { throw new BadRequestException(message); };
  const names = new Set<string>();
  const clean = options.map((option) => {
    const name = typeof option?.name === 'string' ? option.name.trim() : '';
    if (!name || name.length > 80 || /^[\s$]|[.\u0000]/.test(name) ||
      ['__proto__', 'constructor', 'prototype'].includes(name) || names.has(name.toLowerCase())) {
      reject('Use a unique, valid name for every product option');
    }
    if (option.displayLayout !== undefined && option.displayLayout !== 'radio' && option.displayLayout !== 'dropdown') {
      reject('Choose radio buttons or a dropdown for the product option');
    }
    if (!Array.isArray(option.values) || option.values.length === 0 || option.values.length > 30) {
      reject('Every product option needs between 1 and 30 values');
    }
    names.add(name.toLowerCase());
    const seen = new Set<string>();
    const values = option.values.map((value) => {
      const cleanValue = typeof value === 'string' ? value.trim() : '';
      if (!cleanValue || cleanValue.length > 120 || seen.has(cleanValue.toLowerCase())) {
        reject('Use distinct, non-empty values for each product option');
      }
      seen.add(cleanValue.toLowerCase());
      return cleanValue;
    });
    return { name, values, displayLayout: option.displayLayout };
  });
  const count = clean.reduce((total, option) => total * option.values.length, 1);
  if (clean.length > 12 || count > MAX_PRODUCT_VARIATIONS) {
    reject('A product supports up to 12 options and 250 variations');
  }
  if (variants.length !== count) reject('Every option combination needs one variation');
  const ids = new Set<string>();
  const combinations = new Set<string>();
  for (const variant of variants) {
    if (!variant || typeof variant.id !== 'string' || !variant.id.trim() || ids.has(variant.id) ||
      !Number.isFinite(variant.price) || variant.price < 0 ||
      (variant.extraShipping !== undefined && (!Number.isFinite(variant.extraShipping) || variant.extraShipping < 0)) ||
      !variant.options || Object.keys(variant.options).length !== clean.length ||
      !clean.every((option) => option.values.includes(variant.options[option.name]))) {
      reject('Each product variation must have valid options and a non-negative price');
    }
    ids.add(variant.id);
    const key = JSON.stringify(clean.map((option) => variant.options[option.name]));
    if (combinations.has(key)) reject('Duplicate product variation');
    combinations.add(key);
  }
  return clean;
}
