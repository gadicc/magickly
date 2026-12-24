/** Shared ownership identity for the normal V2 editor and its upgrade coordinator.
 * Keep these bytes stable: separate operation storage does not create another
 * writer namespace. Callers validate the account/ritual scope before acquisition.
 */
export function ritualEditorWriterNameV2(
  draftNamespace: string,
  ownerId: string,
  ritualId: string,
): string {
  return (
    "magickli:ritual-editor-v2:" +
    JSON.stringify([draftNamespace, ownerId, ritualId])
  );
}
