import { pageMetadata } from "@/seo/metadata";
import Tiles from "@/ui/Tiles";
import EnochianText from "../../enochian/EnochianText";
import { TILE_IMAGES } from "../../enochian/tiles/images";

export const metadata = pageMetadata("/enochian");

// Each tile's drawing is our own, made ahead of time from the site's data
// (src/app/enochian/tiles/art.tsx, `pnpm enochian:tiles`); decorative
// beside its title.
const tiles = [
  {
    images: TILE_IMAGES.oration,
    title: "Oration to God",
    to: "/enochian/oration",
  },
  {
    images: TILE_IMAGES.keys,
    title: "Keys / Calls",
    to: "/enochian/keys",
  },
  {
    images: TILE_IMAGES.learn,
    title: "Learn",
    to: "/study?tags=enochian",
  },
  {
    images: TILE_IMAGES.dictionary,
    title: "Dictionary",
    to: "/enochian/dictionary",
  },
  {
    images: TILE_IMAGES.translator,
    title: "Translator",
    to: "/enochian/translate",
  },
  {
    images: TILE_IMAGES.tablets,
    title: "Tablets",
    to: "/enochian/tablets",
  },
];

function Enochian() {
  return (
    <>
      <Tiles tiles={tiles} />
      <EnochianText />
    </>
  );
}

export default Enochian;
