"use client";
import { useEffect, useState } from "react";
import UiText from "@/i18n/UiText";
import styles from "./ResearchLoginReadiness.module.css";

/** Informational shell only; its state cannot activate a research or model request. */
export function ResearchLoginReadiness({ expiresAt }: { expiresAt: number }) {
  const [expired, setExpired] = useState(() => Date.now() >= expiresAt);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = () => {
      if (timer) clearTimeout(timer);
      const left = expiresAt - Date.now();
      setExpired(left <= 0);
      if (left > 0) timer = setTimeout(check, Math.min(left, 2147483647));
    };
    check();
    document.addEventListener("visibilitychange", check);
    return () => {
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [expiresAt]);
  return (
    <section
      className={styles.notice}
      aria-live="polite"
      data-testid="research-login-readiness"
    >
      {expired ? (
        <p>
          <UiText
            message={
              /*i18n*/ "This login check has expired. Reload the page to check again."
            }
          />
        </p>
      ) : (
        <>
          <h1>
            <UiText message={/*i18n*/ "Private research login verified"} />
          </h1>
          <p>
            <UiText
              message={
                /*i18n*/ "This is a login check. Answers are not enabled."
              }
            />
          </p>
          <p>
            <UiText
              message={
                /*i18n*/ "You can return to the conversation to arrange the answer trial."
              }
            />
          </p>
        </>
      )}
    </section>
  );
}
