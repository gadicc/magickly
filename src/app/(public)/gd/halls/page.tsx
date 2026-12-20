import EditOutlined from "@mui/icons-material/EditOutlined";
import { Button, Container, Typography } from "@mui/material";
import UiText from "@/i18n/UiText";
import { PageBreadcrumbs } from "@/seo/Breadcrumbs";
import { pageMetadata } from "@/seo/metadata";
import GradeNote from "../../../gd/halls/GradeNote";
import HallIndex from "../../../gd/halls/HallIndex";
import HallsText from "../../../gd/halls/HallsText";
import styles from "../../../gd/halls/hallIndex.module.css";
import TempleHallTabs from "../../../gd/halls/TempleHallTabs";

export const metadata = pageMetadata("/gd/halls");

/**
 * `/gd/halls`: the temple halls' index (plan 062's amendment, sheet A1):
 * every hall linking to its page, grouped by grade, and the editor one
 * link away. Server-rendered and static: the temple tabs (plan 069) are a
 * client island that renders only this content on the server, as the
 * Standard tab, and adds tabs only for a signed-in member.
 */
export default function HallsPage() {
  return (
    <>
      <PageBreadcrumbs path="/gd/halls" />
      <Container maxWidth="lg" sx={{ px: 2, py: 3 }}>
        <TempleHallTabs>
          <div className={styles.intro}>
            {/* The app bar's "Temple Halls" is the page's h1, as on the
            site's other named pages. */}
            <Typography variant="h5" component="h2" sx={{ mb: 1 }}>
              Golden Dawn temple halls
            </Typography>
            <Typography variant="body2" sx={{ mb: 2 }}>
              Floor plans of the fourteen halls of the Outer Order’s grades and
              the Portal, drawn from Regardie’s layouts with our own art. Each
              hall has a page showing where every officer stands, with its
              sources and the plan to download under CC BY 4.0: free to use,
              even commercially, with credit to Magick.ly. It’s a Creative
              Commons licence, like Wikipedia’s.
            </Typography>
            <Typography variant="body2" sx={{ mb: 2 }}>
              <GradeNote />
            </Typography>
            <div className={styles.editor}>
              <Button
                variant="outlined"
                href="/gd/halls/editor"
                startIcon={<EditOutlined />}
              >
                Open the editor
              </Button>
              <Button variant="outlined" href="/vr/temples">
                <UiText>{/*i18n*/ "Visit the halls in VR"}</UiText>
              </Button>
              <Typography variant="body2" color="textSecondary">
                Start from any hall, change it, then export it or share a link.
              </Typography>
            </div>
          </div>
          <HallIndex />
          <Typography variant="body2" color="textSecondary">
            East is at the top of every plan and North on the left.
          </Typography>
        </TempleHallTabs>
      </Container>
      <HallsText />
    </>
  );
}
