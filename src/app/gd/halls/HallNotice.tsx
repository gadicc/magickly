import UiRichText from "@/i18n/UiRichText";
import UiText from "@/i18n/UiText";
import styles from "./preview.module.css";

export const reportUrl = "https://github.com/gadicc/magickly/issues/new";

export default function HallNotice({ report }: { report?: string }) {
  return (
    <>
      {report && (
        <div role="status" className={styles.notice}>
          <UiText
            message={
              /*i18n*/ "Controller diagnostics stay on this page. Copy only what you want to share in your GitHub issue."
            }
          />
          <pre
            style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}
            dir="ltr"
          >
            {report}
          </pre>
        </div>
      )}
      <p className={styles.notice}>
        <UiRichText
          message={
            /*i18n*/ "These best-effort reconstructions await expert review — <0>report an issue</0>. Edit the 2D floor plans or create your own in the <1>Hall Editor</1>."
          }
          components={{
            0: <a href={reportUrl} target="_blank" rel="noreferrer" />,
            1: <a href="/gd/halls/editor" />,
          }}
        />
      </p>
    </>
  );
}
