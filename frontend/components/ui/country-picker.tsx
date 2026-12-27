"use client";

import { useId, useState } from "react";
import { ChevronDown } from "lucide-react";
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { billingCountries } from "@/lib/billing-countries";

export function CountryPicker({
  id,
  value,
  onChange,
}: {
  id: string;
  value: string;
  onChange: (country: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const listId = useId();

  return (
    <Popover open={open} onOpenChange={setOpen} modal>
      <PopoverTrigger asChild>
        <button
          id={id}
          type="button"
          role="combobox"
          aria-expanded={open}
          aria-haspopup="listbox"
          aria-controls={open ? listId : undefined}
          className="flex h-12 w-full min-w-0 items-center justify-between gap-2 border bg-white px-4 text-left text-base outline-none focus-visible:ring-2 focus-visible:ring-[#6337d8]/30"
        >
          <span className="truncate">{value || "Select a country"}</span>
          <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="z-[100] w-[var(--radix-popover-trigger-width)] max-w-[calc(100vw-2rem)] p-0"
      >
        <Command label="Countries">
          <CommandInput
            placeholder="Search countries..."
            aria-label="Search countries"
          />
          <CommandList id={listId} className="max-h-64 overflow-y-auto">
            <CommandEmpty>No countries found.</CommandEmpty>
            {billingCountries.map((country) => (
              <CommandItem
                key={country}
                value={country}
                data-checked={value === country}
                className="min-h-10 cursor-pointer"
                onSelect={() => {
                  onChange(country);
                  setOpen(false);
                }}
              >
                {country}
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
