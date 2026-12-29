export interface AdminBrand {
  name: string;
  logoSrc?: string;
}

export function Brand({ brand }: { brand: AdminBrand | undefined }) {
  if (brand?.logoSrc)
    return (
      <img
        src={brand.logoSrc}
        alt={brand.name}
        width={32}
        height={32}
        className="size-8 shrink-0 object-contain"
      />
    );
  return (
    <svg
      role="img"
      aria-label="7Ovr"
      viewBox="0 0 24 24"
      width={32}
      height={32}
      fill="currentColor"
      className="size-8"
    >
      <rect x="3" y="3" width="8" height="8" transform="rotate(-6 7 7)" />
      <rect x="3" y="13" width="8" height="8" transform="rotate(5 7 17)" />
      <rect x="13" y="13" width="8" height="8" transform="rotate(-4 17 17)" />
      <rect x="13" y="3" width="8" height="8" transform="rotate(15 17 7)" />
    </svg>
  );
}
