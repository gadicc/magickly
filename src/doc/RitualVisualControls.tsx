"use client";

import ArrowDropDown from "@mui/icons-material/ArrowDropDown";
import FormatBold from "@mui/icons-material/FormatBold";
import FormatItalic from "@mui/icons-material/FormatItalic";
import ImageOutlined from "@mui/icons-material/ImageOutlined";
import InsertLink from "@mui/icons-material/InsertLink";
import Redo from "@mui/icons-material/Redo";
import Tune from "@mui/icons-material/Tune";
import Undo from "@mui/icons-material/Undo";
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  IconButton,
  Menu,
  MenuItem,
  TextField,
  Tooltip,
} from "@mui/material";
import type { Editor, JSONContent } from "@tiptap/core";
import { useEditorState } from "@tiptap/react";
import { HALL_PRESETS, hallPreset } from "magick-components/gd/hall/presets";
import React from "react";
import { formatRitualFileLocator } from "@/files/ritualFileLocator";
import EditorFeedback from "@/i18n/EditorFeedback";
import { useUiLanguage } from "@/i18n/LocaleProvider";
import UiText from "@/i18n/UiText";
import Upload from "@/lib/upload";
import EditorActionButton from "./EditorActionButton";
import {
  caretAfterGdHall,
  gdHallInsertionRange,
  gdHallPresetAtom,
  gdHallPresetGrade,
} from "./gdHallInsert";
import { RitualTaskDeletionNotice } from "./RitualTaskDeletionNotice";
import { createRitualNodeId } from "./ritualNodeIds";
import { ritualRoleCatalog } from "./ritualRoleCatalog";
import { ritualTaskContent } from "./ritualTaskCommands";
import {
  type JsonValue,
  type RitualSemanticNode,
  validateRitualSemantic,
} from "./semantic";
import { TaskSettingsPopover } from "./TaskSettings";

type Kind =
  | "title"
  | "summary"
  | "todo"
  | "var"
  | "declareVar"
  | "a"
  | "img"
  | "task"
  | "gdHall";
type Element = Extract<RitualSemanticNode, { kind: "element" }>;
type Option = { id: string; value: string; label: string };
interface Fields {
  kind: Kind;
  value: string;
  name: string;
  label: string;
  varType: "text" | "select";
  defaultValue: string;
  options: Option[];
  href: string;
  linkText: string;
  alt: string;
}
interface Target {
  pos: number;
  id: string;
  node: JSONContent;
}
const editableTags = new Set<Kind>([
  "title",
  "summary",
  "var",
  "declareVar",
  "a",
  "img",
  "task",
]);
const kindLabels: Record<Kind, string> = {
  title: /*i18n*/ "section title",
  summary: /*i18n*/ "summary",
  todo: /*i18n*/ "to-do",
  var: /*i18n*/ "variable reference",
  declareVar: /*i18n*/ "variable declaration",
  a: /*i18n*/ "link",
  img: /*i18n*/ "image",
  task: /*i18n*/ "task",
  gdHall: /*i18n*/ "temple hall",
};
const freshFields = (kind: Kind): Fields => ({
  kind,
  // A hall's value is the preset it copies.
  value: kind === "gdHall" ? HALL_PRESETS[0].id : "",
  name: "",
  label: "",
  varType: "text",
  defaultValue: "",
  options: [],
  href: "",
  linkText: "",
  alt: "",
});

function selectionTarget(editor: Editor): Target | null {
  const { $from } = editor.state.selection;
  const after = $from.nodeAfter;
  if (after?.isAtom && editableTags.has(after.attrs.tag))
    return { pos: $from.pos, id: after.attrs.id, node: after.toJSON() };
  for (let depth = $from.depth; depth > 0; depth--) {
    const node = $from.node(depth);
    if (editableTags.has(node.attrs.tag))
      return {
        pos: $from.before(depth),
        id: node.attrs.id,
        node: node.toJSON(),
      };
  }
  return null;
}

function fieldsFor(target: Target): Fields {
  const attrs = target.node.attrs?.attrs ?? {};
  const kind = target.node.attrs?.tag as Kind;
  return {
    ...freshFields(kind),
    value: String(attrs.text ?? attrs.summary ?? ""),
    name: String(attrs.name ?? ""),
    label: String(attrs.label ?? ""),
    varType: attrs.varType === "select" ? "select" : "text",
    defaultValue: String(attrs.default ?? ""),
    href: String(attrs.href ?? ""),
    alt: String(attrs.alt ?? ""),
    options: (target.node.attrs?.children ?? [])
      .filter(
        (node: RitualSemanticNode) =>
          node.kind === "element" && node.tag === "option",
      )
      .map((node: Element) => ({
        id: node.id,
        value: String(node.attrs.value ?? ""),
        label: String(node.attrs.label ?? ""),
      })),
  };
}

/** Platform modifier prefix for shortcut hints, such as "Ctrl+" or "⌘". */
export const modifierLabel =
  typeof navigator !== "undefined" && /Mac|iP(hone|ad)/.test(navigator.platform)
    ? "⌘"
    : "Ctrl+";

/** Icon command with a tooltip; `inactive` guards it without disabled styling. */
function ToolButton({
  label,
  shortcut,
  icon,
  pressed,
  disabled,
  inactive,
  inactiveReason,
  onClick,
}: {
  label: string;
  shortcut?: string;
  icon: React.ReactNode;
  pressed?: boolean;
  disabled: boolean;
  inactive: boolean;
  inactiveReason: string;
  onClick(): void;
}) {
  return (
    <Tooltip
      title={
        inactive ? inactiveReason : shortcut ? `${label} (${shortcut})` : label
      }
    >
      {/* A disabled button emits no events, so the tooltip needs a wrapper. */}
      <span>
        <IconButton
          size="small"
          aria-label={label}
          aria-pressed={pressed}
          aria-disabled={disabled || inactive || undefined}
          disabled={disabled}
          color={pressed ? "primary" : "default"}
          disableRipple={inactive}
          onClick={(event) => {
            if (disabled || inactive) {
              event.preventDefault();
              return;
            }
            onClick();
          }}
        >
          {icon}
        </IconButton>
      </span>
    </Tooltip>
  );
}

/** Shared visual author controls; uploads require an already authorized ritual. */
export default function RitualVisualControls({
  editor,
  disabled,
  syncingSource = false,
  waitReason = /*i18n*/ "The visual panel is catching up with ritual source.",
  concealed = false,
  actorId,
  ritualId,
  title,
}: {
  editor: Editor;
  disabled: boolean;
  /** Source owns the document until its debounced parse applies; keep command presentation steady. */
  syncingSource?: boolean;
  /** Why commands are briefly inactive while `syncingSource` is set. */
  waitReason?: string;
  concealed?: boolean;
  /** The signed-in author; image uploads are bound to this actor. */
  actorId: string;
  /** The saved ritual being edited; image uploads attach to it. */
  ritualId: string;
  title?: string;
}) {
  const { t } = useUiLanguage();

  const blocked = disabled || syncingSource;
  const sourceWaitReason = t(waitReason);
  const selected = useEditorState({
    editor,
    selector: ({ editor: current }) => selectionTarget(current),
  });
  const [taskSettings, setTaskSettings] = React.useState<{
    id: string;
    anchor: HTMLElement;
  } | null>(null);
  const closeTaskSettings = React.useCallback(() => setTaskSettings(null), []);
  const marks = useEditorState({
    editor,
    selector: ({ editor: current }) => ({
      bold:
        current.isActive("bold") ||
        current.isActive("ritualSpan", { tag: "b" }),
      italic:
        current.isActive("italic") ||
        current.isActive("ritualSpan", { tag: "i" }),
    }),
  });
  const [roleMenu, setRoleMenu] = React.useState<{
    mode: "say" | "do";
    anchor: HTMLElement;
  } | null>(null);
  const [lastRole, setLastRole] = React.useState<string | null>(null);
  const roleChoices = React.useMemo(() => {
    if (!roleMenu) return [];
    const catalog = ritualRoleCatalog(editor);
    const choices: [string, string][] = [
      ["all", /*i18n*/ "Everyone"],
      ["all-officers", /*i18n*/ "All officers"],
      ...[...catalog].filter(
        ([value]) => value !== "all" && value !== "all-officers",
      ),
    ];
    // The role chosen last comes first: consecutive tasks often share it.
    const last = choices.findIndex(([value]) => value === lastRole);
    if (last > 0) choices.unshift(...choices.splice(last, 1));
    return choices;
  }, [roleMenu, editor, lastRole]);
  const [fields, setFields] = React.useState<Fields | null>(null);
  const [target, setTarget] = React.useState<Target | null>(null);
  const [selection, setSelection] = React.useState<{
    from: number;
    to: number;
    document: string;
  } | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [imageOpen, setImageOpen] = React.useState(false);
  const insertedUploads = React.useRef(new Set<string>());
  const imageAttempt = React.useRef<{
    token: number;
    pos: number;
    document: string;
  } | null>(null);
  const nextImageToken = React.useRef(0);
  const [uploadedImage, setUploadedImage] = React.useState<{
    token: number;
    receipt: Parameters<
      NonNullable<React.ComponentProps<typeof Upload>["onResult"]>
    >[0];
  } | null>(null);
  const mounted = React.useRef(true);
  const activeImageToken = imageAttempt.current?.token;
  React.useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const closeImage = React.useCallback(() => {
    imageAttempt.current = null;
    setUploadedImage(null);
    setImageOpen(false);
  }, []);
  const openImage = () => {
    if (blocked) return;
    imageAttempt.current = {
      token: ++nextImageToken.current,
      pos: editor.state.selection.from,
      document: JSON.stringify(editor.getJSON()),
    };
    setUploadedImage(null);
    setImageOpen(true);
  };
  React.useEffect(() => {
    if (!uploadedImage || blocked) return;
    const attempt = imageAttempt.current;
    const receipt = uploadedImage.receipt;
    if (
      !attempt ||
      attempt.token !== uploadedImage.token ||
      receipt.actorId !== actorId ||
      receipt.ritualId !== ritualId ||
      insertedUploads.current.has(receipt.operationId)
    )
      return;
    if (attempt.document !== JSON.stringify(editor.getJSON())) {
      setError(
        /*i18n*/ "The image is attached, but the ritual changed during upload. Add it from ritual source to choose its position.",
      );
      closeImage();
      return;
    }
    const inserted = editor
      .chain()
      .focus()
      .insertContentAt(attempt.pos, {
        type: "ritualAtom",
        attrs: {
          id: createRitualNodeId(),
          tag: "img",
          attrs: { src: formatRitualFileLocator(receipt), alt: "" },
          children: null,
        },
      })
      .run();
    if (inserted) {
      insertedUploads.current.add(receipt.operationId);
      closeImage();
    } else {
      setError(
        /*i18n*/ "The image is attached but could not be inserted at the selected position.",
      );
      closeImage();
    }
  }, [uploadedImage, blocked, editor, actorId, ritualId, closeImage]);

  const open = (kind: Kind, edit: Target | null = null) => {
    if (blocked) return;
    setTarget(edit);
    const next = edit ? fieldsFor(edit) : freshFields(kind);
    if (kind === "a" && !edit) {
      const { from, to, $from, $to } = editor.state.selection;
      if (!$from.sameParent($to) || !$from.parent.inlineContent) {
        setError(/*i18n*/ "Select text within one paragraph to add a link.");
        return;
      }
      setSelection({ from, to, document: JSON.stringify(editor.getJSON()) });
      next.linkText = editor.state.doc.textBetween(from, to);
    }
    setFields(next);
    setError(null);
  };
  const change = (key: keyof Fields, value: string) => {
    setFields((current) => (current ? { ...current, [key]: value } : null));
    setError(null);
  };

  const insertBlock = (
    tag: "task" | "note",
    mode?: "say" | "do",
    role = "all",
  ) => {
    if (blocked) return;
    const task = tag === "task" ? ritualTaskContent(mode!, role) : null;
    if (tag === "task") {
      if (task) {
        setLastRole(role);
        editor.chain().focus().insertContent(task).run();
      } else
        setError(
          /*i18n*/ "Use a comma-separated role list, all, all-officers, or all-except-roles.",
        );
      return;
    }
    const id = createRitualNodeId();
    const attrs = {};
    if (
      validateRitualSemantic({
        format: "magickli-ritual",
        version: 1,
        nodes: [{ kind: "element", id, tag, attrs, children: [] }],
      }).length
    ) {
      setError(
        /*i18n*/ "Use a comma-separated role list, all, all-officers, or all-except-roles.",
      );
      return;
    }
    editor
      .chain()
      .focus()
      .insertContent({
        type: "ritualBlock",
        attrs: {
          id,
          tag,
          attrs,
        },
        content: [{ type: "paragraph" }],
      })
      .run();
  };

  /**
   * A copy of the chosen preset, after the block holding the cursor at the
   * nearest level where a hall may stand (`gdHallInsertionRange`), with
   * the caret after it: one transaction, so one undo step.
   */
  const insertHall = (id: string) => {
    const preset = hallPreset(id);
    if (!preset) {
      setError(/*i18n*/ "Choose a temple hall.");
      return;
    }
    const { from, to } = gdHallInsertionRange(editor.state);
    const tr = editor.state.tr.replaceWith(
      from,
      to,
      editor.schema.nodeFromJSON(gdHallPresetAtom(preset)),
    );
    caretAfterGdHall(tr, from).scrollIntoView();
    const before = editor.state.doc;
    editor.view.dispatch(tr);
    if (editor.state.doc === before) {
      setError(/*i18n*/ "This structure could not be inserted here.");
      return;
    }
    editor.commands.focus();
    setFields(null);
    setError(null);
  };

  const apply = () => {
    if (!fields || blocked) return;
    if (fields.kind === "gdHall") {
      insertHall(fields.value);
      return;
    }
    const previous = target ? editor.state.doc.nodeAt(target.pos) : null;
    if (target && previous?.attrs.id !== target.id) {
      setError(
        /*i18n*/ "The selected structure changed. Close this dialog and select it again.",
      );
      return;
    }
    const attrs: Record<string, JsonValue> = {
      ...(previous?.attrs.attrs ?? {}),
    };
    let children = previous?.attrs.children as
      | RitualSemanticNode[]
      | null
      | undefined;
    if (fields.kind === "title") {
      if (!fields.value.trim()) {
        setError(/*i18n*/ "Enter a section title.");
        return;
      }
      if (
        previous &&
        (previous.childCount !== 1 ||
          previous.firstChild?.type.name !== "paragraph" ||
          Array.from({ length: previous.firstChild.childCount }, (_, index) =>
            previous.firstChild!.child(index),
          ).some(
            (node) =>
              !node.isText ||
              node.marks.some((mark) => mark.type.name !== "ritualSegment"),
          ))
      ) {
        setError(
          /*i18n*/ "Edit this formatted title in the visual document or ritual source.",
        );
        return;
      }
      attrs.text = fields.value.trim();
    }
    if (fields.kind === "summary") attrs.summary = fields.value.trim();
    if (fields.kind === "var") {
      const name = fields.name.trim() || fields.value.trim();
      if (!/^[A-Za-z0-9_=]+$/.test(name)) {
        setError(
          /*i18n*/ "Use letters, numbers, underscores or equals in a variable name.",
        );
        return;
      }
      attrs.name = name;
    }
    if (fields.kind === "img") attrs.alt = fields.alt;
    if (fields.kind === "a") {
      const href = fields.href.trim();
      if (
        !/^(https?:\/\/|mailto:|\/[^/]|#)/i.test(href) ||
        /[\u0000-\u0020]/.test(href)
      ) {
        setError(
          /*i18n*/ "Use an http, https, mailto, site-relative or fragment link.",
        );
        return;
      }
      attrs.href = href;
    }
    if (fields.kind === "declareVar") {
      if (!/^[A-Za-z0-9_=]+$/.test(fields.name.trim())) {
        setError(
          /*i18n*/ "Use letters, numbers, underscores or equals in a variable name.",
        );
        return;
      }
      attrs.name = fields.name.trim();
      attrs.label = fields.label;
      attrs.varType = fields.varType;
      attrs.default = fields.defaultValue;
      if (fields.varType === "select") {
        if (
          !fields.options.length ||
          new Set(fields.options.map((option) => option.value)).size !==
            fields.options.length ||
          (fields.defaultValue &&
            !fields.options.some(
              (option) => option.value === fields.defaultValue,
            ))
        ) {
          setError(
            /*i18n*/ "Add unique options and choose a default value matching an option.",
          );
          return;
        }
        const oldOptions = new Map(
          (children ?? [])
            .filter(
              (node): node is Element =>
                node.kind === "element" && node.tag === "option",
            )
            .map((node) => [node.id, node]),
        );
        const options: Element[] = fields.options.map((option) => ({
          ...oldOptions.get(option.id),
          kind: "element",
          id: option.id,
          tag: "option",
          attrs: {
            ...oldOptions.get(option.id)?.attrs,
            value: option.value,
            label: option.label,
          },
        }));
        // Preserve unrelated children from imported declarations.
        const byId = new Map(options.map((option) => [option.id, option]));
        const originalIds = new Set(
          (children ?? [])
            .filter((node) => node.kind === "element")
            .map((node) => (node as Element).id),
        );
        children = (children ?? [])
          .flatMap((node) => {
            if (node.kind !== "element" || node.tag !== "option") return [node];
            const updated = byId.get(node.id);
            return updated ? [updated] : [];
          })
          .concat(
            options.filter(
              (option) =>
                option.kind === "element" && !originalIds.has(option.id),
            ),
          );
      }
    }
    const id = target?.id ?? createRitualNodeId();
    const errors = validateRitualSemantic({
      format: "magickli-ritual",
      version: 1,
      nodes: [
        {
          kind: "element",
          id,
          tag: fields.kind,
          attrs,
          ...(children ? { children } : {}),
        },
      ],
    });
    if (errors.length) {
      setError(errors[0]);
      return;
    }
    if (target && previous) {
      let tr = editor.state.tr.setNodeMarkup(target.pos, undefined, {
        ...previous.attrs,
        attrs,
        ...(children ? { children } : {}),
      });
      if (fields.kind === "title") {
        const paragraph = editor.schema.nodes.paragraph.create(
          null,
          editor.schema.text(fields.value.trim()),
        );
        tr = tr.replaceWith(
          target.pos + 1,
          target.pos + previous.nodeSize - 1,
          paragraph,
        );
      }
      editor.view.dispatch(tr);
    } else if (fields.kind === "a") {
      if (!selection || !fields.linkText.trim()) {
        setError(/*i18n*/ "Enter link text.");
        return;
      }
      if (selection.document !== JSON.stringify(editor.getJSON())) {
        setError(
          /*i18n*/ "The selected text changed. Close this dialog and select it again.",
        );
        return;
      }
      const content =
        selection.from !== selection.to
          ? editor.state.doc
              .slice(selection.from, selection.to)
              .content.toJSON()
          : [{ type: "text", text: fields.linkText }];
      if (
        !editor
          .chain()
          .focus()
          .insertContentAt(selection, {
            type: "ritualSpan",
            attrs: { id, tag: "a", attrs },
            content,
          })
          .run()
      ) {
        setError(/*i18n*/ "The link could not be inserted here.");
        return;
      }
    } else {
      const inline = fields.kind === "var";
      const atom = fields.kind === "declareVar";
      const node: JSONContent = {
        type: inline ? "ritualInline" : atom ? "ritualAtom" : "ritualBlock",
        attrs: {
          id,
          tag: fields.kind,
          attrs,
          ...(atom ? { children: children ?? null } : {}),
        },
        ...(!inline && !atom
          ? {
              content: [
                {
                  type: "paragraph",
                  ...(fields.kind === "title"
                    ? { content: [{ type: "text", text: fields.value.trim() }] }
                    : {}),
                },
              ],
            }
          : {}),
      };
      // Readers collect declarations at the root of the ritual.
      const chain = editor.chain().focus();
      const inserted = atom
        ? chain.insertContentAt(editor.state.doc.content.size, node).run()
        : chain.insertContent(node).run();
      if (!inserted) {
        setError(/*i18n*/ "This structure could not be inserted here.");
        return;
      }
    }
    setFields(null);
    setError(null);
  };

  return (
    <>
      <Box
        role="toolbar"
        aria-label={t(/*i18n*/ "Visual editing tools")}
        onKeyDown={(event) => {
          // The toolbar pattern moves between commands with the arrow keys.
          if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
          const buttons = [
            ...event.currentTarget.querySelectorAll<HTMLButtonElement>(
              "button:not(:disabled)",
            ),
          ];
          const index = buttons.indexOf(event.target as HTMLButtonElement);
          if (index < 0) return;
          event.preventDefault();
          const step = event.key === "ArrowRight" ? 1 : -1;
          buttons[(index + step + buttons.length) % buttons.length].focus();
        }}
        sx={{
          display: "flex",
          gap: 0.25,
          flexWrap: "wrap",
          alignItems: "center",
          flex: "none",
          "& > *": { flex: "none" },
          // Phones keep one row and scroll it sideways: height is scarcer.
          "@media (max-width: 800px)": {
            flexWrap: "nowrap",
            overflowX: "auto",
            scrollbarWidth: "thin",
          },
        }}
      >
        {(["say", "do"] as const).map((mode) => (
          <EditorActionButton
            key={mode}
            inactive={syncingSource}
            inactiveReason={sourceWaitReason}
            size="small"
            disabled={disabled}
            aria-haspopup="menu"
            aria-expanded={roleMenu?.mode === mode || undefined}
            endIcon={<ArrowDropDown />}
            onClick={(event) => {
              if (!blocked) setRoleMenu({ mode, anchor: event.currentTarget });
            }}
          >
            {mode === "say" ? t(/*i18n*/ "Speech") : t(/*i18n*/ "Action")}
          </EditorActionButton>
        ))}
        <EditorActionButton
          inactive={syncingSource}
          inactiveReason={sourceWaitReason}
          size="small"
          disabled={disabled}
          onClick={() => insertBlock("note")}
        >
          <UiText message={/*i18n*/ "Note"} />
        </EditorActionButton>
        <EditorActionButton
          inactive={syncingSource}
          inactiveReason={sourceWaitReason}
          size="small"
          disabled={disabled}
          aria-label={t(/*i18n*/ "Insert structure")}
          onClick={() => open("title")}
        >
          <UiText message={/*i18n*/ "Insert…"} />
        </EditorActionButton>
        <Divider orientation="vertical" flexItem sx={{ mx: 0.5 }} />
        <ToolButton
          label={t(/*i18n*/ "Link")}
          icon={<InsertLink fontSize="small" />}
          disabled={disabled}
          inactive={syncingSource}
          inactiveReason={sourceWaitReason}
          onClick={() =>
            open("a", selected?.node.attrs?.tag === "a" ? selected : null)
          }
        />
        <ToolButton
          label={t(/*i18n*/ "Image")}
          icon={<ImageOutlined fontSize="small" />}
          disabled={disabled}
          inactive={syncingSource}
          inactiveReason={sourceWaitReason}
          onClick={openImage}
        />
        <ToolButton
          label={t(/*i18n*/ "Bold")}
          shortcut={`${modifierLabel}B`}
          icon={<FormatBold fontSize="small" />}
          pressed={marks.bold}
          disabled={disabled}
          inactive={syncingSource}
          inactiveReason={sourceWaitReason}
          onClick={() => editor.chain().focus().toggleBold().run()}
        />
        <ToolButton
          label={t(/*i18n*/ "Italic")}
          shortcut={`${modifierLabel}I`}
          icon={<FormatItalic fontSize="small" />}
          pressed={marks.italic}
          disabled={disabled}
          inactive={syncingSource}
          inactiveReason={sourceWaitReason}
          onClick={() => editor.chain().focus().toggleItalic().run()}
        />
        <Divider orientation="vertical" flexItem sx={{ mx: 0.5 }} />
        <ToolButton
          label={t(/*i18n*/ "Undo")}
          shortcut={`${modifierLabel}Z`}
          icon={<Undo fontSize="small" />}
          disabled={disabled}
          inactive={syncingSource}
          inactiveReason={sourceWaitReason}
          onClick={() => editor.chain().focus().undo().run()}
        />
        <ToolButton
          label={t(/*i18n*/ "Redo")}
          shortcut={`${modifierLabel}Shift+Z`}
          icon={<Redo fontSize="small" />}
          disabled={disabled}
          inactive={syncingSource}
          inactiveReason={sourceWaitReason}
          onClick={() => editor.chain().focus().redo().run()}
        />
        <Divider orientation="vertical" flexItem sx={{ mx: 0.5 }} />
        <EditorActionButton
          inactive={syncingSource}
          inactiveReason={sourceWaitReason}
          size="small"
          disabled={disabled || !selected}
          aria-label={t(/*i18n*/ "Edit properties")}
          title={
            selected ? undefined : t(/*i18n*/ "Place the cursor in a structure")
          }
          startIcon={<Tune fontSize="small" />}
          onClick={(event) => {
            if (!selected || blocked) return;
            if (selected.node.attrs?.tag === "task")
              setTaskSettings({ id: selected.id, anchor: event.currentTarget });
            else open(selected.node.attrs?.tag as Kind, selected);
          }}
        >
          <UiText message={/*i18n*/ "Properties"} />
        </EditorActionButton>
      </Box>
      <Menu
        anchorEl={roleMenu?.anchor}
        open={!!roleMenu}
        onClose={() => setRoleMenu(null)}
        slotProps={{
          paper: { sx: { maxHeight: "60vh" } },
          root: { sx: { visibility: concealed ? "hidden" : undefined } },
        }}
      >
        {roleChoices.map(([value, label]) => (
          <MenuItem
            key={value}
            onClick={() => {
              const mode = roleMenu?.mode;
              setRoleMenu(null);
              if (mode) insertBlock("task", mode, value);
            }}
          >
            {value === "all" || value === "all-officers" ? (
              t(label)
            ) : (
              <bdi>{label}</bdi>
            )}
          </MenuItem>
        ))}
      </Menu>
      {error && !fields && (
        <Alert severity="error">
          <EditorFeedback message={error} />
        </Alert>
      )}
      <RitualTaskDeletionNotice editor={editor} blocked={blocked} />
      {taskSettings && (
        <TaskSettingsPopover
          editor={editor}
          taskId={taskSettings.id}
          anchor={taskSettings.anchor}
          onClose={closeTaskSettings}
          blocked={blocked || concealed}
        />
      )}
      <Dialog
        sx={{ visibility: concealed ? "hidden" : undefined }}
        open={!!fields}
        onClose={() => setFields(null)}
        fullWidth
        maxWidth="sm"
        slotProps={{
          paper: {
            component: "form",
            onSubmit: (event: React.FormEvent) => {
              event.preventDefault();
              // React submits through portals: keep this dialog's submit
              // from reaching any form around the editor.
              event.stopPropagation();
              apply();
            },
          },
        }}
      >
        <DialogTitle>
          {t(target ? /*i18n*/ "Edit {kind}" : /*i18n*/ "Insert {kind}", {
            kind: t(kindLabels[fields?.kind ?? "title"]),
          })}
        </DialogTitle>
        {/* MUI zeroes the top padding after a title, clipping outlined labels. */}
        <DialogContent sx={{ display: "grid", gap: 2, "&&": { pt: 1 } }}>
          {!target && fields?.kind !== "a" && (
            <TextField
              autoFocus
              select
              slotProps={{
                select: {
                  MenuProps: {
                    sx: { visibility: concealed ? "hidden" : undefined },
                  },
                },
              }}
              label={t(/*i18n*/ "Structure")}
              value={fields?.kind ?? "title"}
              onChange={(event) => {
                setFields(freshFields(event.target.value as Kind));
                setError(null);
              }}
            >
              <MenuItem value="title">
                <UiText message={/*i18n*/ "Section title"} />
              </MenuItem>
              <MenuItem value="summary">
                <UiText message={/*i18n*/ "Summary"} />
              </MenuItem>
              <MenuItem value="todo">
                <UiText message={/*i18n*/ "To-do"} />
              </MenuItem>
              <MenuItem value="var">
                <UiText message={/*i18n*/ "Variable reference"} />
              </MenuItem>
              <MenuItem value="declareVar">
                <UiText message={/*i18n*/ "Variable declaration"} />
              </MenuItem>
              <MenuItem value="gdHall">
                <UiText message={/*i18n*/ "Temple hall"} />
              </MenuItem>
            </TextField>
          )}
          {fields?.kind === "gdHall" && (
            <TextField
              select
              slotProps={{
                select: {
                  MenuProps: {
                    sx: { visibility: concealed ? "hidden" : undefined },
                  },
                },
              }}
              label={t(/*i18n*/ "Hall")}
              helperText={t(
                /*i18n*/ "A copy of the preset, placed after the current block where a hall may stand",
              )}
              value={fields.value}
              onChange={(event) => change("value", event.target.value)}
            >
              {HALL_PRESETS.map((preset) => (
                <MenuItem key={preset.id} value={preset.id}>
                  {`${preset.title} (${gdHallPresetGrade(preset)})`}
                </MenuItem>
              ))}
            </TextField>
          )}
          {(fields?.kind === "title" ||
            fields?.kind === "summary" ||
            fields?.kind === "var") && (
            <TextField
              autoFocus={!!target}
              label={
                fields.kind === "title"
                  ? t(/*i18n*/ "Section title")
                  : fields.kind === "summary"
                    ? t(/*i18n*/ "Summary heading")
                    : t(/*i18n*/ "Variable name")
              }
              value={
                fields.kind === "var" && target ? fields.name : fields.value
              }
              onChange={(event) =>
                change(
                  fields.kind === "var" && target ? "name" : "value",
                  event.target.value,
                )
              }
            />
          )}
          {fields?.kind === "a" && (
            <>
              <TextField
                autoFocus
                label={t(/*i18n*/ "Link address")}
                value={fields.href}
                onChange={(event) => change("href", event.target.value)}
              />
              {!target && (
                <TextField
                  label={t(/*i18n*/ "Link text")}
                  disabled={selection?.from !== selection?.to}
                  value={fields.linkText}
                  onChange={(event) => change("linkText", event.target.value)}
                />
              )}
            </>
          )}
          {fields?.kind === "img" && (
            <TextField
              autoFocus
              label={t(/*i18n*/ "Image description")}
              value={fields.alt}
              onChange={(event) => change("alt", event.target.value)}
            />
          )}
          {fields?.kind === "declareVar" && (
            <>
              <TextField
                autoFocus={!!target}
                label={t(/*i18n*/ "Variable name")}
                value={fields.name}
                onChange={(event) => change("name", event.target.value)}
              />
              <TextField
                label={t(/*i18n*/ "Variable label")}
                value={fields.label}
                onChange={(event) => change("label", event.target.value)}
              />
              <TextField
                select
                slotProps={{
                  select: {
                    MenuProps: {
                      sx: { visibility: concealed ? "hidden" : undefined },
                    },
                  },
                }}
                label={t(/*i18n*/ "Variable type")}
                value={fields.varType}
                onChange={(event) => change("varType", event.target.value)}
              >
                <MenuItem value="text">
                  <UiText message={/*i18n*/ "Text"} />
                </MenuItem>
                <MenuItem value="select">
                  <UiText message={/*i18n*/ "Choice"} />
                </MenuItem>
              </TextField>
              <TextField
                label={t(/*i18n*/ "Default value")}
                value={fields.defaultValue}
                onChange={(event) => change("defaultValue", event.target.value)}
              />
              {fields.varType === "select" && (
                <>
                  {fields.options.map((option, index) => (
                    <Box
                      key={option.id}
                      sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}
                    >
                      <TextField
                        label={t(/*i18n*/ "Option {number} value", {
                          number: index + 1,
                        })}
                        value={option.value}
                        onChange={(event) =>
                          setFields({
                            ...fields,
                            options: fields.options.map((item) =>
                              item.id === option.id
                                ? { ...item, value: event.target.value }
                                : item,
                            ),
                          })
                        }
                      />
                      <TextField
                        label={t(/*i18n*/ "Option {number} label", {
                          number: index + 1,
                        })}
                        value={option.label}
                        onChange={(event) =>
                          setFields({
                            ...fields,
                            options: fields.options.map((item) =>
                              item.id === option.id
                                ? { ...item, label: event.target.value }
                                : item,
                            ),
                          })
                        }
                      />
                      <Button
                        onClick={() =>
                          setFields({
                            ...fields,
                            options: fields.options.filter(
                              (item) => item.id !== option.id,
                            ),
                          })
                        }
                      >
                        <UiText
                          message={/*i18n*/ "Remove option {number}"}
                          values={{ number: index + 1 }}
                        />
                      </Button>
                    </Box>
                  ))}
                  <Button
                    onClick={() =>
                      setFields({
                        ...fields,
                        options: [
                          ...fields.options,
                          { id: createRitualNodeId(), value: "", label: "" },
                        ],
                      })
                    }
                  >
                    <UiText message={/*i18n*/ "Add option"} />
                  </Button>
                </>
              )}
            </>
          )}
          {error && (
            <Alert severity="error">
              <EditorFeedback message={error} />
            </Alert>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setFields(null)}>
            <UiText message={/*i18n*/ "Cancel"} />
          </Button>
          <EditorActionButton
            type="submit"
            disabled={disabled}
            inactive={syncingSource}
            inactiveReason={sourceWaitReason}
          >
            {target ? t(/*i18n*/ "Apply properties") : t(/*i18n*/ "Insert")}
          </EditorActionButton>
        </DialogActions>
      </Dialog>
      <Dialog
        open={imageOpen}
        onClose={closeImage}
        fullWidth
        maxWidth="sm"
        sx={{ visibility: concealed ? "hidden" : undefined }}
      >
        <DialogTitle>
          <UiText message={/*i18n*/ "Insert image"} />
        </DialogTitle>
        <DialogContent>
          <Upload
            concealed={concealed}
            disabled={blocked}
            expectedActorId={actorId}
            rituals={[
              { id: ritualId, title: title ?? t(/*i18n*/ "Current ritual") },
            ]}
            onResult={(receipt) => {
              if (
                !mounted.current ||
                !activeImageToken ||
                imageAttempt.current?.token !== activeImageToken ||
                receipt.actorId !== actorId ||
                receipt.ritualId !== ritualId ||
                insertedUploads.current.has(receipt.operationId)
              )
                return;
              setUploadedImage({ token: activeImageToken, receipt });
            }}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={closeImage}>
            <UiText message={/*i18n*/ "Close"} />
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
