/** Isolate explicitly English authored labels while controls keep the UI locale. */
export function ritualAuthoredText(text: string | null, contentLocale?: "en") {
  return contentLocale === "en" && text ? (
    <bdi lang="en" dir="ltr">
      {text}
    </bdi>
  ) : (
    text
  );
}
