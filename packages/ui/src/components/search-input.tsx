"use client";

import { useRef, type RefObject } from "react";
import { SearchIcon, XIcon } from "lucide-react";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupButton,
} from "@/components/input-group";
import { useAdminUI } from "@/components/provider";

export function SearchInput({
  value,
  onChange,
  label,
  placeholder = label,
  className,
  inputRef,
  maxLength,
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
  placeholder?: string;
  className?: string;
  inputRef?: RefObject<HTMLInputElement | null>;
  maxLength?: number;
}) {
  const local = useRef<HTMLInputElement>(null);
  const ref = inputRef ?? local;
  const { lang } = useAdminUI();
  function clear() {
    onChange("");
    ref.current?.focus();
  }
  return (
    <InputGroup className={className}>
      <InputGroupAddon>
        <SearchIcon aria-hidden="true" />
      </InputGroupAddon>
      <InputGroupInput
        ref={ref}
        type="text"
        role="searchbox"
        inputMode="search"
        enterKeyHint="search"
        autoCorrect="off"
        autoCapitalize="none"
        autoComplete="off"
        className="min-w-0 select-text"
        aria-label={label}
        placeholder={placeholder}
        value={value}
        maxLength={maxLength}
        onChange={(event) => onChange(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape" && value && !event.nativeEvent.isComposing) {
            event.preventDefault();
            event.stopPropagation();
            clear();
          }
        }}
      />
      {value && (
        <InputGroupAddon align="inline-end">
          <InputGroupButton
            size="icon-xs"
            aria-label={lang === "pl" ? "Wyczyść wyszukiwanie" : "Clear search"}
            onClick={clear}
          >
            <XIcon aria-hidden="true" />
          </InputGroupButton>
        </InputGroupAddon>
      )}
    </InputGroup>
  );
}
