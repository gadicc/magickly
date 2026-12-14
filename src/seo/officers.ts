import { type Office, offices } from "@/app/gd/officers/offices";
import {
  officeAlt,
  officeDescription,
  officerPath,
  officeTitle,
  portrait,
  slugOf,
} from "@/app/gd/officers/stills";
import { socialCardImage } from "./cards";
import { seoMetadata } from "./metadata";
export function officeFor(slug: string) {
  return offices.find((o) => slugOf(o.role) === slug);
}
export function officerParams() {
  return offices.map((o) => ({ slug: slugOf(o.role) }));
}

export function officerPage(o: Office) {
  return {
    path: officerPath(o.role),
    title: officeTitle.replace("{name}", o.name),
    description: officeDescription
      .replace("{name}", o.name)
      .replace("{godform}", o.godform),
  };
}

export function officerMetadata(o: Office) {
  const page = officerPage(o);
  const data = seoMetadata(page.path, page);
  const alt = officeAlt.replace("{name}", o.name).replace("{robe}", o.robe);
  return {
    ...data,
    openGraph: {
      ...data.openGraph,
      images: [
        socialCardImage(page.path, page.title),
        { url: portrait(o.role), width: 1056, height: 1224, alt },
      ],
    },
  };
}
