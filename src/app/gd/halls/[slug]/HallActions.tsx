"use client";
import EditOutlined from "@mui/icons-material/EditOutlined";
import GroupsOutlined from "@mui/icons-material/GroupsOutlined";
import Button from "@mui/material/Button";
import NextLink from "next/link";
import ExportControls from "@/export/ExportControls";
import { useUiLanguage } from "@/i18n/LocaleProvider";
import type { HallFile } from "@/seo/halls";
import styles from "./hallPage.module.css";

export default function HallActions({
  slug,
  officers,
  files,
}: {
  slug: string;
  officers: boolean;
  files: { svg: HallFile; png: HallFile };
}) {
  const { t } = useUiLanguage();
  return (
    <div className={styles.actions}>
      <div className={styles.destinations}>
        <Button
          variant="contained"
          disableElevation
          component={NextLink}
          startIcon={<EditOutlined />}
          href={`/gd/halls/editor#preset=${slug}`}
        >
          {t(/*i18n*/ "Open in the editor")}
        </Button>
        {officers && (
          <Button
            variant="contained"
            disableElevation
            component={NextLink}
            startIcon={<GroupsOutlined />}
            href="/gd/officers"
          >
            {t(/*i18n*/ "Study the officers")}
          </Button>
        )}
      </div>
      <ExportControls files={files} />
    </div>
  );
}
