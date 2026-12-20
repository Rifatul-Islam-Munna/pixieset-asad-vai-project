import { useId } from "react";
import type { PublicStoreProduct, PublicStoreVariant } from "@/lib/public-store";
import { matchProductOption } from "@/lib/store-product-options";

type Option = NonNullable<PublicStoreProduct["options"]>[number];

export function PublicProductOptionControls({
  groups,
  variants,
  selected,
  onChange,
}: {
  groups: Option[];
  variants: PublicStoreVariant[];
  selected?: PublicStoreVariant;
  onChange: (variant: PublicStoreVariant) => void;
}) {
  const id = useId();
  return (
    <div className="grid gap-5">
      {groups.map((group, index) => {
        const controlId = `${id}-${index}`;
        const selectedValue = selected?.options?.[group.name] ?? "";
        const choose = (value: string) => {
          const variant = matchProductOption(variants, selected, groups, index, value);
          if (variant) onChange(variant);
        };
        const entries = group.values.map((value) => ({
          value,
          enabled: Boolean(matchProductOption(variants, selected, groups, index, value)),
        }));
        if (group.displayLayout === "dropdown") {
          return (
            <div key={group.name} className="grid gap-2">
              <label htmlFor={controlId} className="text-sm font-semibold">{group.name}</label>
              <select id={controlId} value={selectedValue} onChange={(event) => choose(event.target.value)}
                className="min-h-11 w-full rounded-md border border-[#ded8eb] bg-white px-3 text-sm outline-offset-2">
                {entries.map(({ value, enabled }) => (
                  <option key={value} value={value} disabled={!enabled}>
                    {value}{enabled ? "" : " (Unavailable)"}
                  </option>
                ))}
              </select>
            </div>
          );
        }
        return (
          <fieldset key={group.name} className="grid gap-2 sm:grid-cols-2">
            <legend className="mb-2 text-sm font-semibold">{group.name}</legend>
            {entries.map(({ value, enabled }) => (
              <label key={value} className={`flex items-center gap-2 rounded-md border px-3 py-2.5 text-sm ${enabled ? "cursor-pointer" : "opacity-55"} ${selectedValue === value ? "border-[#6337d8] bg-[#f3efff]" : "border-[#ded8eb]"}`}>
                <input type="radio" className="accent-[#6337d8]" name={controlId} value={value}
                  checked={selectedValue === value} disabled={!enabled} onChange={() => choose(value)} />
                <span className="min-w-0 break-words">{value}{enabled ? "" : " (Unavailable)"}</span>
              </label>
            ))}
          </fieldset>
        );
      })}
    </div>
  );
}
