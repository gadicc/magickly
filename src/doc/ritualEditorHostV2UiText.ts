/** Complete presentation messages; ritual prose never passes through Lingui. */
export const ritualEditorHostV2UiText = {
  heading: /*i18n*/ "Ritual editor",
  opening: /*i18n*/ "Opening ritual editor…",
  title: /*i18n*/ "Ritual title",
  source: /*i18n*/ "Ritual source",
  visual: /*i18n*/ "Ritual visual editor",
  save: /*i18n*/ "Save ritual",
  retry: /*i18n*/ "Retry pending save",
  export: /*i18n*/ "Export recovery",
  switchVisual: /*i18n*/ "Switch to Visual",
  switchSource: /*i18n*/ "Switch to Source",
  convertAddress: /*i18n*/ "Convert selected address",
  addressRefused:
    /*i18n*/ "Select one complete supported address with a matching ritual default.",
  addressNotReady:
    /*i18n*/ "Finish the current edit and try converting the address again.",
  cancelSwitch: /*i18n*/ "Cancel view switch",
  restart: /*i18n*/ "Restart source checker",
  restartHelp:
    /*i18n*/ "Restarting the source checker keeps your source and IDs and resets source Undo history.",
  discard: /*i18n*/ "Discard local draft",
  discardConfirm:
    /*i18n*/ "Discard this draft on this device? Export it first to keep a copy. The saved ritual will stay unchanged.",
  discardPending:
    /*i18n*/ "Discard this draft and its rejected save request on this device? Export them first to keep a copy. This cannot undo a save on the server.",
  discardFailed:
    /*i18n*/ "The draft could not be discarded safely. Export your work and reload to check the latest copy.",
  pending:
    /*i18n*/ "A previous save is unresolved. Retry sends the exact same request; newer edits remain in your draft.",
  checking:
    /*i18n*/ "The preview shows the last valid ritual while the source is being checked.",
  invalidSource:
    /*i18n*/ "The preview shows the last valid ritual while the source has errors.",
  unavailableSource:
    /*i18n*/ "The preview shows the last valid ritual while the source checker is unavailable.",
  lag: /*i18n*/ "Your latest changes are not preserved locally yet. Keep this editor open until they are saved, or export your work.",
  visualPreview:
    /*i18n*/ "The preview shows the last valid ritual because the current visual edit is not ready to read.",
  invalidSave:
    /*i18n*/ "The ritual could not be saved. Check the current edit and title before trying again.",
  busySave:
    /*i18n*/ "The editor is not ready to save. Finish the current edit and try again.",
  saved: /*i18n*/ "Ritual saved.",
  savedOlder:
    /*i18n*/ "The requested version was saved. Newer edits remain in this editor.",
  switchRefused:
    /*i18n*/ "The visual view could not be opened. Your source remains available.",
  reverseRefused:
    /*i18n*/ "The source view could not be opened. Your visual edit remains available.",
  reverseRecreated:
    /*i18n*/ "The visual edit was recovered after the view switch stopped. Your latest changes are kept; visual Undo history has been reset.",
  recreated:
    /*i18n*/ "The source was recovered after the view switch stopped. Your latest text is kept; source Undo history has been reset.",
  cleanup:
    /*i18n*/ "The editor could not finish switching views. Export your work before reopening it.",
  exportFailed:
    /*i18n*/ "The recovery download could not start. Keep this editor open and copy your work. Unsupported recovery data may require a compatible editor.",
  departureFailed:
    /*i18n*/ "Your latest work could not be preserved locally. Keep this editor open and export your work before leaving.",
  captureFailed:
    /*i18n*/ "The latest editor input could not be captured. Keep the editor open and copy or export your work before reopening it.",
  allowLeaving: /*i18n*/ "I have copied or exported my work; allow leaving",
  leavingAllowed:
    /*i18n*/ "You can leave this editor. Further edits will be protected again.",
  construction:
    /*i18n*/ "The editor could not open. Your saved ritual and local recovery data have been kept.",
} as const;

/** Safe Core diagnostics have complete user-facing explanations. */
export const ritualEditorHostV2Notices = {
  "upgrade-operation":
    /*i18n*/ "Upgrade recovery needs review before editing can continue. Your saved ritual and local work are kept.",
  handoff:
    /*i18n*/ "The editor could not finish checking upgrade recovery. Your saved ritual and local work are kept.",
  unsupported:
    /*i18n*/ "This draft uses unsupported recovery information. Export it before opening it in a compatible editor.",
  "surface-conflict":
    /*i18n*/ "This draft includes conflicting source and visual recovery. Export your work before reconciling the two versions.",
  "base-conflict":
    /*i18n*/ "The saved ritual and this draft have different revisions. Export your work before reconciling them.",
  projection:
    /*i18n*/ "The ritual could not be restored without changing it. Your recovery information is retained for export.",
  parser:
    /*i18n*/ "The source checker could not start. Your recovery information is retained for export.",
  "draft-limit":
    /*i18n*/ "This input exceeds local draft limits. Keep the editor open and export your work.",
  "local-write":
    /*i18n*/ "Your latest work could not be preserved locally. Keep the editor open and export your work.",
  ownership:
    /*i18n*/ "This editor cannot write local drafts. Another editor may own this ritual, or exclusive browser locks may be unavailable.",
  "save-rejected":
    /*i18n*/ "The save was rejected. Export your work before reconciling the request and the saved ritual.",
} as const;
