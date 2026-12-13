export function InlineCode({ children }: { children: string }) {
  return (
    <code className="box-decoration-clone bg-muted px-1 py-0.5 font-mono text-[0.875em] font-medium text-foreground wrap-anywhere">
      {children.startsWith("https://") || children.startsWith("http://")
        ? children.split(/(?<=[/-])(?!\/)/).map((part, index) => (
            <span key={index}>
              {index > 0 && <wbr />}
              {part}
            </span>
          ))
        : children}
    </code>
  );
}

export function InlineCopy({ children }: { children: string }) {
  return children
    .split(/`([^`\r\n]+)`/g)
    .map((part, index) => (index % 2 === 1 ? <InlineCode key={index}>{part}</InlineCode> : part));
}
