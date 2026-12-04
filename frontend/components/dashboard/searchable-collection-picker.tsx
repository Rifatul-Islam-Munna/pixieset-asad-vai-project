"use client";

import { useState } from "react";
import { Check, ChevronsUpDown, Search } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { cn } from "@/lib/utils";

export type CollectionPickerItem = { _id: string; name: string; slug?: string; status?: string };

export function SearchableCollectionPicker({ collections, value, onChange, placeholder = "Choose one of your collections", emptyLabel, disabled = false }: {
  collections: readonly CollectionPickerItem[];
  value: string;
  onChange: (id: string) => void;
  placeholder?: string;
  emptyLabel?: string;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const selected = collections.find((item) => item._id === value);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" role="combobox" aria-expanded={open} aria-label={placeholder} disabled={disabled} className="flex h-12 w-full min-w-0 items-center gap-2 rounded-md border bg-white px-3 text-left text-sm outline-none hover:border-[#6337d8] focus-visible:ring-2 focus-visible:ring-[#6337d8]/30 disabled:opacity-50">
          <Search className="size-4 shrink-0 text-[#888]" />
          <span className="min-w-0 flex-1 truncate">{selected?.name || (!value && emptyLabel) || placeholder}</span>
          <ChevronsUpDown className="size-4 shrink-0 text-[#888]" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="z-[100] w-[var(--radix-popover-trigger-width)] max-w-[calc(100vw-2rem)] p-0">
        <Command>
          <CommandInput placeholder="Search collection name or URL..." aria-label="Search collections" />
          <CommandList className="max-h-[300px] overflow-y-auto">
            <CommandEmpty>No matching collections.</CommandEmpty>
            {emptyLabel && <CommandItem value="no collection all galleries" onSelect={() => { onChange(""); setOpen(false); }}>{emptyLabel}<Check className={cn("ml-auto size-4", value ? "opacity-0" : "opacity-100")} /></CommandItem>}
            {collections.map((item) => (
              <CommandItem key={item._id} value={item._id} keywords={[item.name, item.slug || "", item.status || ""]} onSelect={() => { onChange(item._id); setOpen(false); }} className="min-h-11 cursor-pointer">
                <span className="min-w-0 flex-1"><span className="block truncate font-medium">{item.name}</span>{item.slug && <span className="block truncate text-xs text-muted-foreground">{item.slug}</span>}</span>
                <Check className={cn("size-4 shrink-0 text-[#6337d8]", value === item._id ? "opacity-100" : "opacity-0")} />
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
