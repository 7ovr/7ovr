import {
  BoldIcon,
  Heading2Icon,
  ItalicIcon,
  LinkIcon,
  ListIcon,
  QuoteIcon,
  TableIcon,
} from "lucide-react";
import { baseKeymap, chainCommands, setBlockType, toggleMark, wrapIn } from "prosemirror-commands";
import { closeHistory, history, redo, undo } from "prosemirror-history";
import {
  InputRule,
  inputRules,
  textblockTypeInputRule,
  wrappingInputRule,
  undoInputRule,
} from "prosemirror-inputrules";
import { keymap } from "prosemirror-keymap";
import { Fragment, Slice } from "prosemirror-model";
import {
  editTable,
  exitTable,
  insertTable,
  markdownParser,
  markdownSerializer,
  moveCell,
  nextTableRow,
  schema,
  tableActions,
  type TableAction,
} from "@/admin/markdown-table";
import { inline, pasteParser, replaceCells, webAddress } from "@/admin/pasted-table";
import { liftListItem, sinkListItem, splitListItem, wrapInList } from "prosemirror-schema-list";
import { EditorState, type Command } from "prosemirror-state";
import { liftTarget } from "prosemirror-transform";
import { Decoration, DecorationSet, EditorView } from "prosemirror-view";
import { youtubeEmbedUrl } from "@/youtube";
import { type AriaAttributes, type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { useAdminLanguage } from "@/admin/i18n";
import { Button } from "@7ovr/ui/button";
import { Input } from "@7ovr/ui/input";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@7ovr/ui/tooltip";

const { heading, paragraph, bullet_list, list_item, blockquote } = schema.nodes;
const { strong, em, link } = schema.marks;

function inList(state: EditorState) {
  const pos = state.selection.$from;
  for (let depth = pos.depth; depth > 0; depth--)
    if (pos.node(depth).type === bullet_list) return true;
  return false;
}

const clearCells: Command = (state, dispatch) => {
  const tr = replaceCells(state);
  if (tr) dispatch?.(tr.scrollIntoView());
  return Boolean(tr);
};

function selectedQuote({ selection: { $from, $to } }: EditorState) {
  return $from.blockRange($to, (node) => node.type === blockquote);
}

const toggleQuote: Command = (state, dispatch) => {
  const range = selectedQuote(state);
  if (!range) return wrapIn(blockquote)(state, dispatch);
  const target = liftTarget(range);
  if (target !== range.depth - 1) return false;
  dispatch?.(state.tr.lift(range, target).scrollIntoView());
  return true;
};

const commands = [
  { label: "Insert table", Icon: TableIcon, run: insertTable },
  {
    label: "Section heading",
    Icon: Heading2Icon,
    run: (state, dispatch) =>
      (state.selection.$from.parent.hasMarkup(heading, { level: 2 })
        ? setBlockType(paragraph)
        : setBlockType(heading, { level: 2 }))(state, dispatch),
  },
  { label: "Bold", Icon: BoldIcon, run: toggleMark(strong) },
  { label: "Italic", Icon: ItalicIcon, run: toggleMark(em) },
  { label: "Blockquote", Icon: QuoteIcon, run: toggleQuote },
  {
    label: "Bulleted list",
    Icon: ListIcon,
    run: (state, dispatch) =>
      (inList(state) ? liftListItem(list_item) : wrapInList(bullet_list))(state, dispatch),
  },
] satisfies { label: string; Icon: typeof BoldIcon; run: Command }[];

const tableLabels: Record<TableAction, string> = {
  addRow: "Add row",
  removeRow: "Remove row",
  addColumn: "Add column",
  removeColumn: "Remove column",
  removeTable: "Remove table",
};

function availableTableActions(state: EditorState) {
  let found = false;
  state.doc.descendants((node) => {
    found ||= node.type === schema.nodes.table;
    return !found && !node.isTextblock;
  });
  return found
    ? ["table", ...tableActions.filter((action) => editTable(action)(state))].join()
    : "";
}

function editorState(value: string, openLink: () => void) {
  return EditorState.create({
    doc: markdownParser.parse(value),
    plugins: [
      history(),
      inputRules({
        rules: [
          textblockTypeInputRule(/^#{1,6}\s$/, heading, (match) => ({
            level: match[0].length - 1,
          })),
          wrappingInputRule(/^[-*+]\s$/, bullet_list),
          new InputRule(
            /\*\*([^*\n]+)\*\*$/,
            (state, match, start, end) => {
              const text = match[1];
              if (!text) return null;
              return state.tr
                .insertText(text, start, end)
                .addMark(start, start + text.length, strong.create())
                .removeStoredMark(strong);
            },
            { inCodeMark: false },
          ),
        ],
      }),
      keymap({
        Tab: moveCell(false),
        "Shift-Tab": moveCell(true),
        "Mod-b": toggleMark(strong),
        "Mod-i": toggleMark(em),
        "Mod-k": () => {
          openLink();
          return true;
        },
        "Mod-z": undo,
        "Mod-Shift-z": redo,
        "Mod-y": redo,
        Enter: chainCommands(nextTableRow, splitListItem(list_item)),
        "Mod-Enter": exitTable,
        Backspace: chainCommands(undoInputRule, clearCells),
        Delete: clearCells,
        "Mod-Backspace": clearCells,
        "Mod-Delete": clearCells,
        "Mod-[": liftListItem(list_item),
        "Mod-]": sinkListItem(list_item),
      }),
      keymap(baseKeymap),
    ],
  });
}

interface Props extends AriaAttributes {
  id: string;
  value: string;
  onEdit: (value: string) => void;
  disabled: boolean;
}

function FormattingButton({
  label,
  pressed,
  disabled,
  onClick,
  children,
}: {
  label: string;
  pressed?: boolean | undefined;
  disabled: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={<Button type="button" size="icon-sm" variant="ghost" disabled={disabled} />}
        aria-label={label}
        aria-pressed={pressed}
        className="aria-pressed:bg-secondary"
        onMouseDown={(event) => event.preventDefault()}
        onClick={onClick}
      >
        {children}
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

export function MarkdownInput(props: Props) {
  const { t } = useAdminLanguage();
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const latest = useRef(props);
  const source = useRef(props.value);
  const [url, setUrl] = useState<string | null>(null);
  const [quoted, setQuoted] = useState(false);
  const [tableTools, setTableTools] = useState("");
  const track = (state: EditorState) => {
    setQuoted(Boolean(selectedQuote(state)));
    setTableTools(availableTableActions(state));
  };
  const openLink = () => {
    const pos = view.current?.state.selection.$from;
    setUrl(pos ? (link.isInSet(pos.marks())?.attrs.href ?? "") : "");
  };

  useLayoutEffect(() => {
    latest.current = props;
  });
  useLayoutEffect(() => {
    const initial = latest.current;
    source.current = initial.value;
    const editor = new EditorView(host.current!, {
      state: editorState(initial.value, openLink),
      clipboardParser: pasteParser,
      handleTextInput(view, _from, _to, text) {
        if (view.state.selection.$from.sameParent(view.state.selection.$to)) return false;
        const tr = replaceCells(view.state, new Slice(Fragment.from(schema.text(text)), 0, 0));
        if (tr) view.dispatch(tr.scrollIntoView());
        return Boolean(tr);
      },
      handleDrop(view, event, slice, moved) {
        const { state } = view;
        const at = view.posAtCoords({ left: event.clientX, top: event.clientY });
        const target = at && state.doc.resolve(at.pos);
        if (!target || target.depth < 3 || target.node(-2).type !== schema.nodes.table)
          return false;
        if (moved && replaceCells(state)) return true;
        const tr = moved ? state.tr.deleteSelection() : state.tr;
        view.dispatch(tr.insert(tr.mapping.map(at.pos), inline(slice.content)));
        return true;
      },
      handlePaste(view, event, slice) {
        const cells = replaceCells(view.state, slice);
        if (cells) {
          view.dispatch(cells.scrollIntoView());
          return true;
        }
        const text = event.clipboardData?.getData("text/plain");
        if (
          !text?.includes("|") ||
          !text.includes("\n") ||
          view.state.selection.$from.parent.type.spec.code
        )
          return false;
        const doc = markdownParser.parse(text);
        if (!doc.content.content.some((node) => node.type === schema.nodes.table)) return false;
        view.dispatch(
          view.state.tr.replaceSelection(new Slice(doc.content, 0, 0)).scrollIntoView(),
        );
        return true;
      },
      decorations(state) {
        const players: Decoration[] = [];
        state.doc.descendants((node, pos) => {
          if (node.type !== paragraph) return;
          const text = node.firstChild;
          if (
            node.childCount === 1 &&
            text?.isText &&
            text.marks.every((mark) => mark.type === link)
          ) {
            const src = youtubeEmbedUrl(
              link.isInSet(text.marks)?.attrs.href ?? text.textContent.trim(),
            );
            if (src)
              players.push(
                Decoration.widget(
                  pos + node.nodeSize - 1,
                  () => {
                    const frame = document.createElement("iframe");
                    frame.src = src;
                    frame.title = "YouTube";
                    frame.loading = "lazy";
                    frame.referrerPolicy = "strict-origin-when-cross-origin";
                    frame.allowFullscreen = true;
                    frame.className = "block aspect-video w-full border-0";
                    return frame;
                  },
                  { key: src, ignoreSelection: true },
                ),
              );
          }
          return false;
        });
        return DecorationSet.create(state.doc, players);
      },
      dispatchTransaction(this: EditorView, tr) {
        if (tr.getMeta("uiEvent") === "cut") tr = replaceCells(this.state) ?? tr;
        this.updateState(this.state.apply(tr));
        track(this.state);
        if (tr.docChanged) {
          source.current = markdownSerializer.serialize(this.state.doc);
          latest.current.onEdit(source.current);
        }
      },
    });
    view.current = editor;
    track(editor.state);
    return () => {
      editor.destroy();
      view.current = null;
    };
  }, []);
  useLayoutEffect(() => {
    const editor = view.current;
    if (!editor) return;
    if (source.current !== props.value) {
      source.current = props.value;
      editor.updateState(editorState(props.value, openLink));
      track(editor.state);
      setUrl(null);
    }
    const attributes: Record<string, string> = {
      id: props.id,
      role: "textbox",
      "aria-multiline": "true",
      "aria-labelledby": props.id + "-label",
      class: "cms-markdown-body",
      "aria-readonly": String(Boolean(props.disabled)),
    };
    for (const key of [
      "aria-invalid",
      "aria-required",
      "aria-describedby",
      "aria-errormessage",
    ] as const)
      if (props[key] !== undefined) attributes[key] = String(props[key]);
    editor.setProps({ attributes, editable: () => !props.disabled });
  }, [
    props.value,
    props.id,
    props.disabled,
    props["aria-invalid"],
    props["aria-required"],
    props["aria-describedby"],
    props["aria-errormessage"],
  ]);

  const safeUrl = webAddress(url);
  function applyLink() {
    const editor = view.current;
    if (!editor || !safeUrl || props.disabled) return;
    const { from, to } = editor.state.selection;
    const tr = closeHistory(editor.state.tr);
    if (from === to) tr.insertText(safeUrl, from);
    tr.addMark(from, from === to ? from + safeUrl.length : to, link.create({ href: safeUrl }));
    editor.dispatch(tr);
    setUrl(null);
    editor.focus();
  }
  function runCommand(command: Command) {
    const editor = view.current;
    if (!editor) return;
    editor.dispatch(closeHistory(editor.state.tr));
    command(editor.state, editor.dispatch, editor);
    editor.focus();
  }
  return (
    <div className="@container min-w-0 border border-input bg-[var(--ovr-control)] focus-within:border-ring focus-within:ring-1 focus-within:ring-ring">
      <div
        role="toolbar"
        aria-label={t("Markdown formatting")}
        className="flex flex-wrap items-center gap-0.5 border-b bg-muted p-1 max-md:[&>button]:flex-1 @max-[330px]:[&>button]:flex-[1_0_22%]"
      >
        <TooltipProvider delay={300}>
          {commands.map(({ Icon, label, run }) => (
            <FormattingButton
              key={label}
              disabled={props.disabled}
              label={t(label)}
              pressed={run === toggleQuote ? quoted : undefined}
              onClick={() => runCommand(run)}
            >
              <Icon />
            </FormattingButton>
          ))}
          <FormattingButton disabled={props.disabled} label={t("Insert link")} onClick={openLink}>
            <LinkIcon />
          </FormattingButton>
        </TooltipProvider>
      </div>
      {tableTools && (
        <div
          role="toolbar"
          aria-label={t("Table")}
          className="flex flex-wrap items-center gap-1 border-b p-1"
        >
          {tableActions.map((action) => (
            <Button
              key={action}
              type="button"
              size="sm"
              variant="ghost"
              disabled={props.disabled || !tableTools.split(",").includes(action)}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => runCommand(editTable(action))}
            >
              {t(tableLabels[action])}
            </Button>
          ))}
        </div>
      )}
      {url !== null && (
        <div className="flex items-center gap-2 border-b p-2">
          <Input
            autoFocus
            aria-label={t("Link URL")}
            placeholder="https://"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                applyLink();
              }
              if (e.key === "Escape") {
                e.preventDefault();
                setUrl(null);
                view.current?.focus();
              }
            }}
          />
          <Button type="button" size="sm" disabled={!safeUrl || props.disabled} onClick={applyLink}>
            {t("Apply")}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setUrl(null);
              view.current?.focus();
            }}
          >
            {t("Cancel")}
          </Button>
        </div>
      )}
      <div ref={host} />
    </div>
  );
}
