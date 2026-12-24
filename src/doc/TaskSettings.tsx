"use client";

import DeleteOutline from "@mui/icons-material/DeleteOutlineOutlined";
import SettingsOutlined from "@mui/icons-material/SettingsOutlined";
import Alert from "@mui/material/Alert";
import Autocomplete, { createFilterOptions } from "@mui/material/Autocomplete";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Divider from "@mui/material/Divider";
import IconButton from "@mui/material/IconButton";
import MenuItem from "@mui/material/MenuItem";
import Popover from "@mui/material/Popover";
import TextField from "@mui/material/TextField";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import Typography from "@mui/material/Typography";
import type { Editor } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import type { Node } from "@tiptap/pm/model";
import { useEditorState } from "@tiptap/react";
import React from "react";
import EditorFeedback from "@/i18n/EditorFeedback";
import { useUiLanguage } from "@/i18n/LocaleProvider";
import UiText from "@/i18n/UiText";
import { editorRoleLabel } from "./editorRoleLabel";
import styles from "./ritualBlocks/editing.module.css";
import { roles } from "./ritualBlocks/roles";
import { RITUAL_SETTINGS_CHANGE } from "./ritualEditorHistory";
import { ritualRoleCatalog } from "./ritualRoleCatalog";
import type { RitualRoleAssignment } from "./ritualRoles";
import {
  canonicalRole,
  parseRoleAssignment,
  printRoleAssignment,
  roleAliases,
} from "./ritualRoles";
import { deleteRitualTask } from "./ritualTaskCommands";
import { validateRitualSemantic } from "./semantic";

function findTask(editor: Editor, id: string) {
  let result: { node: Node; pos: number } | undefined;
  editor.state.doc.descendants((node, pos) => {
    if (node.attrs.tag === "task" && node.attrs.id === id) {
      result = { node, pos };
      return false;
    }
  });
  return result;
}

function SettingsForm({
  editor,
  taskId,
  onClose,
}: {
  editor: Editor;
  taskId: string;
  onClose(): void;
}) {
  const { t, locale } = useUiLanguage();

  const [baseline] = React.useState(() => {
    const task = findTask(editor, taskId);
    return {
      role: String(task?.node.attrs.attrs?.role ?? ""),
      mode: task?.node.attrs.attrs?.do === true ? "do" : "say",
    };
  });
  const [mode, setMode] = React.useState(baseline.mode);
  const [assignment, setAssignment] = React.useState<RitualRoleAssignment>(
    () => parseRoleAssignment(baseline.role) ?? { basis: "roles", roles: [] },
  );
  const [roleChanged, setRoleChanged] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const catalog = React.useMemo(
    () => ritualRoleCatalog(editor, assignment),
    [editor, assignment],
  );
  const roleName = (value: string) =>
    catalog.get(canonicalRole(value)) ?? value;
  const options = [...catalog.keys()].sort((a, b) =>
    roleName(a).localeCompare(roleName(b)),
  );
  const filterRoles = createFilterOptions<string>({
    stringify: (value) =>
      [
        value,
        roleName(value),
        ...Object.keys(roleAliases).filter(
          (alias) => canonicalRole(alias) === canonicalRole(value),
        ),
      ].join(" "),
  });
  const presentations = Object.fromEntries(
    [...catalog].map(([key, name]) => [key, { name }]),
  );
  const changeAssignment = (next: RitualRoleAssignment) => {
    setAssignment(next);
    setRoleChanged(true);
    setError(null);
  };
  const apply = (event: React.FormEvent) => {
    event.preventDefault();
    if (!editor.isEditable || editor.isDestroyed) return;
    const current = findTask(editor, taskId);
    if (
      !current ||
      current.node.attrs.attrs.role !== baseline.role ||
      (current.node.attrs.attrs.do === true ? "do" : "say") !== baseline.mode
    ) {
      setError(/*i18n*/ "This task changed. Close and reopen its settings.");
      return;
    }
    const role = roleChanged ? printRoleAssignment(assignment) : baseline.role;
    const parsed = parseRoleAssignment(role);
    if (
      !parsed ||
      (roleChanged &&
        (parsed.basis !== assignment.basis || assignment.roles.includes("all")))
    ) {
      setError(
        /*i18n*/ "Choose at least one role. Custom role keys use letters and numbers and begin with a letter; use Everyone for the reserved key all.",
      );
      return;
    }
    const attrs = { ...current.node.attrs.attrs };
    delete attrs.say;
    delete attrs.do;
    attrs[mode] = true;
    attrs.role = role;
    const errors = validateRitualSemantic({
      format: "magickli-ritual",
      version: 1,
      nodes: [
        { kind: "element", id: taskId, tag: "task", attrs, children: [] },
      ],
    });
    if (errors.length) {
      setError(errors[0]);
      return;
    }
    if (role !== baseline.role || mode !== baseline.mode) {
      // A settings change is its own undo step, even immediately after typing.
      editor.view.dispatch(
        closeHistory(editor.state.tr)
          .setMeta(RITUAL_SETTINGS_CHANGE, true)
          .setNodeMarkup(current.pos, undefined, {
            ...current.node.attrs,
            attrs,
          }),
      );
      editor.view.dispatch(
        closeHistory(editor.state.tr).setMeta("addToHistory", false),
      );
    }
    onClose();
  };
  return (
    <Box
      component="form"
      onSubmit={apply}
      sx={{ p: 2, display: "grid", gap: 2 }}
    >
      <Typography component="h2" variant="subtitle1" sx={{ fontWeight: 600 }}>
        <UiText message={/*i18n*/ "Task settings"} />
      </Typography>
      <ToggleButtonGroup
        value={mode}
        exclusive
        onChange={(_event, value) => {
          if (value) setMode(value);
        }}
        aria-label={t(/*i18n*/ "Task type")}
        size="small"
        fullWidth
      >
        <ToggleButton value="say">
          <UiText message={/*i18n*/ "Say / Speech"} />
        </ToggleButton>
        <ToggleButton value="do">
          <UiText message={/*i18n*/ "Do / Action"} />
        </ToggleButton>
      </ToggleButtonGroup>
      <TextField
        select
        autoFocus
        label={t(/*i18n*/ "Assigned to")}
        value={assignment.basis}
        onChange={(event) =>
          changeAssignment({
            basis: event.target.value as RitualRoleAssignment["basis"],
            roles:
              assignment.basis !== "roles" && event.target.value !== "roles"
                ? assignment.roles
                : [],
          })
        }
      >
        <MenuItem value="roles">
          <UiText message={/*i18n*/ "Selected roles"} />
        </MenuItem>
        <MenuItem value="all">
          <UiText message={/*i18n*/ "Everyone"} />
        </MenuItem>
        <MenuItem value="officers">
          <UiText message={/*i18n*/ "All officers"} />
        </MenuItem>
      </TextField>
      <Autocomplete
        multiple
        freeSolo
        autoSelect
        disablePortal
        options={options}
        value={assignment.roles}
        filterOptions={filterRoles}
        getOptionLabel={roleName}
        isOptionEqualToValue={(option, value) =>
          canonicalRole(option) === canonicalRole(value)
        }
        onChange={(_event, values) => {
          const seen = new Set<string>();
          changeAssignment({
            ...assignment,
            roles: values
              .map((value) => {
                const input = value.trim();
                // Existing and declared custom keys are case-sensitive source identities.
                if (assignment.roles.includes(input) || options.includes(input))
                  return input;
                const matching = options.find(
                  (option) =>
                    Object.hasOwn(roles, option) &&
                    (option.toLowerCase() === input.toLowerCase() ||
                      roleName(option).toLowerCase() === input.toLowerCase()),
                );
                const alias = Object.keys(roleAliases).find(
                  (key) => key.toLowerCase() === input.toLowerCase(),
                );
                return matching ?? (alias ? canonicalRole(alias) : input);
              })
              .filter((value) => {
                const key = canonicalRole(value);
                if (!value || seen.has(key)) return false;
                seen.add(key);
                return true;
              }),
          });
        }}
        renderInput={(params) => (
          <TextField
            {...params}
            label={
              assignment.basis === "roles"
                ? t(/*i18n*/ "Roles")
                : t(/*i18n*/ "Except (optional)")
            }
            helperText={t(
              /*i18n*/ "Choose roles, or type a custom role and press Enter.",
            )}
          />
        )}
      />
      {assignment.basis === "officers" && (
        <Typography variant="caption">
          <UiText
            message={/*i18n*/ "All officers excludes Candidate and Member."}
          />
        </Typography>
      )}
      <Typography variant="body2" aria-live="polite">
        {editorRoleLabel(
          printRoleAssignment(assignment),
          presentations,
          locale,
          t,
        ) || t(/*i18n*/ "Choose the roles for this task.")}
      </Typography>
      {error && (
        <Alert severity="error">
          <EditorFeedback message={error} />
        </Alert>
      )}
      <Divider />
      <Box sx={{ display: "flex", justifyContent: "space-between", gap: 1 }}>
        <Button
          color="error"
          startIcon={<DeleteOutline />}
          onClick={() => {
            if (deleteRitualTask(editor, taskId)) onClose();
          }}
        >
          <UiText message={/*i18n*/ "Delete task"} />
        </Button>
        <Box sx={{ display: "flex", gap: 1 }}>
          <Button onClick={onClose}>
            <UiText message={/*i18n*/ "Cancel"} />
          </Button>
          <Button type="submit" variant="contained">
            <UiText message={/*i18n*/ "Apply"} />
          </Button>
        </Box>
      </Box>
    </Box>
  );
}

/** One guarded task form shared by a node-view cog and the properties toolbar. */
export function TaskSettingsPopover({
  editor,
  taskId,
  anchor,
  onClose,
  blocked = false,
}: {
  editor: Editor;
  taskId: string;
  anchor: HTMLElement;
  onClose(): void;
  blocked?: boolean;
}) {
  const { t } = useUiLanguage();
  const available = useEditorState({
    editor,
    selector: ({ editor: current }) =>
      current.isEditable && !!findTask(current, taskId),
  });
  React.useEffect(() => {
    if (!available || blocked) onClose();
  }, [available, blocked, onClose]);
  return (
    <Popover
      open={available && !blocked}
      anchorEl={anchor}
      onClose={onClose}
      anchorOrigin={{ vertical: "bottom", horizontal: "left" }}
      sx={{ visibility: !available || blocked ? "hidden" : undefined }}
      slotProps={{
        paper: {
          role: "dialog",
          "aria-label": t(/*i18n*/ "Task settings"),
          sx: { width: 360, maxWidth: "calc(100vw - 32px)", maxHeight: "75vh" },
        },
      }}
    >
      {available && !blocked && (
        <SettingsForm editor={editor} taskId={taskId} onClose={onClose} />
      )}
    </Popover>
  );
}

/** Touch and keyboard users can reach the same card control without hover. */
export function TaskSettingsTrigger({
  editor,
  taskId,
  role,
  editable,
}: {
  editor: Editor;
  taskId: string;
  role: string;
  editable: boolean;
}) {
  const { t, locale } = useUiLanguage();
  const [anchor, setAnchor] = React.useState<HTMLElement | null>(null);
  const close = React.useCallback(() => setAnchor(null), []);
  return (
    <>
      <IconButton
        data-task-settings
        className={styles.taskSettings}
        size="small"
        aria-label={t(/*i18n*/ "Task settings for {roles}", {
          roles: editorRoleLabel(role, roles, locale, t),
        })}
        aria-disabled={!editable || undefined}
        aria-haspopup="dialog"
        aria-expanded={!!anchor}
        onClick={(event) => {
          if (editor.isEditable) setAnchor(event.currentTarget);
        }}
      >
        <SettingsOutlined fontSize="small" />
      </IconButton>
      {anchor && (
        <TaskSettingsPopover
          editor={editor}
          taskId={taskId}
          anchor={anchor}
          onClose={close}
        />
      )}
    </>
  );
}
