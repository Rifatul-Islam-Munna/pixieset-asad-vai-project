"use client";

import { useId, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { FieldError } from "@/components/ui/field";
import { billingCountries } from "@/lib/billing-countries";
import { cn } from "@/lib/utils";

export function CountryPicker({
  id,
  value,
  onChange,
  name,
  required = false,
  disabled = false,
  className,
}: {
  id: string;
  value: string;
  onChange: (country: string) => void;
  name?: string;
  required?: boolean;
  disabled?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listId = useId();
  const selectCountry = (country: string) => {
    onChange(country);
    setInvalid(false);
    setOpen(false);
  };

  return (
    <div className="min-w-0">
      {/* Preserve native required validation and FormData for form consumers. */}
      {name && (
        <select
          name={name}
          value={value}
          required={required}
          disabled={disabled}
          autoComplete="billing country-name"
          aria-hidden="true"
          tabIndex={-1}
          className="sr-only"
          onChange={(event) => selectCountry(event.target.value)}
          onInvalid={(event) => {
            event.preventDefault();
            setInvalid(true);
            triggerRef.current?.focus();
          }}
        >
          <option value="">Select a country</option>
          {billingCountries.map((country) => (
            <option key={country} value={country}>
              {country}
            </option>
          ))}
        </select>
      )}
      <Popover open={open} onOpenChange={setOpen} modal>
        <PopoverTrigger asChild>
          <Button
            ref={triggerRef}
            id={id}
            type="button"
            variant="outline"
            role="combobox"
            disabled={disabled}
            aria-expanded={open}
            aria-haspopup="listbox"
            aria-controls={open ? listId : undefined}
            aria-required={required || undefined}
            aria-invalid={invalid || undefined}
            aria-describedby={invalid ? `${id}-error` : undefined}
            className={cn(
              "h-12 w-full min-w-0 justify-between rounded-md px-4",
              className,
            )}
          >
            <span className={cn("truncate", !value && "text-muted-foreground")}>
              {value || "Select a country"}
            </span>
            <ChevronDown data-icon="inline-end" />
          </Button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          className="w-[var(--radix-popover-trigger-width)] max-w-[calc(100vw-2rem)] p-0"
        >
          <Command label="Countries" defaultValue={value}>
            <CommandInput
              placeholder="Search countries..."
              aria-label="Search countries"
            />
            <CommandList
              id={listId}
              className="max-h-[min(16rem,calc(var(--radix-popover-content-available-height)-3.5rem))] overflow-y-auto overscroll-contain"
            >
              <CommandEmpty>No countries found.</CommandEmpty>
              <CommandGroup heading="Countries">
                {billingCountries.map((country) => (
                  <CommandItem
                    key={country}
                    value={country}
                    data-checked={value === country}
                    className="min-h-10 cursor-pointer"
                    onSelect={() => selectCountry(country)}
                  >
                    {country}
                  </CommandItem>
                ))}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      {invalid && (
        <FieldError id={`${id}-error`} className="mt-2">
          Select a country.
        </FieldError>
      )}
    </div>
  );
}
