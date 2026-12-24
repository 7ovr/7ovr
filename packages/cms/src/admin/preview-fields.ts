import { fieldIndex } from "@/admin/field-tools";
import type { Fields, ContentObject } from "@/schema";

export interface PreviewEditing {
  fields: Fields;
  content: ContentObject;
  onEdit: (name: string) => void;
}

export function previewFields(doc: Document, editing: PreviewEditing, t: (key: string) => string) {
  const fields = fieldIndex(editing.fields, editing.content, t);
  const targets = new Map<HTMLElement, { name: string; title: string }>();
  for (const element of doc.querySelectorAll<HTMLElement>("[data-7ovr-field]")) {
    const name = element.getAttribute("data-7ovr-field")!;
    const field = fields.get(name);
    if (
      !field ||
      field.field.type === "group" ||
      field.field.type === "array" ||
      !element.style ||
      element.closest("[hidden],[inert],[aria-hidden=true]")
    )
      continue;
    targets.set(element, { name, title: field.title });
  }
  return targets;
}

export function enableEditing(
  doc: Document,
  targets: ReturnType<typeof previewFields>,
  label: (title: string) => string,
  select: (name: string) => void,
  exit: () => void,
) {
  const restore: Array<() => void> = [];
  for (const [element, { title }] of targets) {
    for (const [attr, value] of [
      ["role", "button"],
      ["tabindex", "0"],
      ["aria-label", label(title)],
    ] as const) {
      const old = element.getAttribute(attr);
      element.setAttribute(attr, value);
      restore.push(() => {
        if (old === null) element.removeAttribute(attr);
        else element.setAttribute(attr, old);
      });
    }
    const style = element.style;
    const { outline, outlineOffset, cursor } = style;
    style.outline = "2px dashed #2563eb";
    style.outlineOffset = "3px";
    style.cursor = "pointer";
    const focus = () => {
      style.outline = "3px solid #2563eb";
    };
    const blur = () => {
      style.outline = "2px dashed #2563eb";
    };
    element.addEventListener("focus", focus);
    element.addEventListener("blur", blur);
    restore.push(() => {
      element.removeEventListener("focus", focus);
      element.removeEventListener("blur", blur);
      Object.assign(style, { outline, outlineOffset, cursor });
    });
  }
  function activate(event: MouseEvent | KeyboardEvent) {
    if ("key" in event) {
      if (event.isComposing || event.repeat) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopImmediatePropagation();
        exit();
        return;
      }
      if (event.key !== "Enter" && event.key !== " ") return;
    }
    const element = event.composedPath().find((node) => targets.has(node as HTMLElement)) as
      | HTMLElement
      | undefined;
    if (!element) return;
    const binding = targets.get(element)!;
    if (element.getAttribute("data-7ovr-field") !== binding.name) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    select(binding.name);
  }
  doc.addEventListener("click", activate, true);
  doc.addEventListener("keydown", activate, true);
  return () => {
    doc.removeEventListener("click", activate, true);
    doc.removeEventListener("keydown", activate, true);
    for (const undo of restore) undo();
  };
}
