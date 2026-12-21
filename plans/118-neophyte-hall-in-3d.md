# 118 · Walk through the Neophyte hall

13 December 2026 · First study model, subject to a Quest 3 walkthrough.

## What the room represents

The public [Neophyte preset](../packages/magick-components/src/gd/hall/presets/neophyte.ts)
and the hall editor use the same layout engine. The preset follows
[Regardie, 1938, vol. 2, p. 11](https://archive.org/details/IsraelRegardie-TheGoldenDawn-Vol2-1938/page/n3/mode/1up).
Compare [p. 12](https://archive.org/details/IsraelRegardie-TheGoldenDawn-Vol2-1938/page/n4/mode/1up)
and the earlier [Equinox I.2, pp. 141–142](https://100thmonkeypress.com/biblio/acrowley/books/equinox_1_2_1909/equinox_v1_2_text.pdf#page=151).
The earlier text places the door behind the Hiereus. We keep the offset
west door in the site's drawing. Golden Dawn Toronto's
[balcony photograph](https://www.flickr.com/photos/64024873@N04/5890520235/in/photostream/)
and [Neophyte setting](https://www.flickr.com/photos/64024873@N04/5891085284/in/photostream/)
give modern comparisons for pools of light and open floor space. All
geometry, patterns and textures here are our own.

A measured original London room remains unverified. The later Whare Ra
estimates of [about 1,500 square feet](https://nzgd.blog/wp-content/uploads/2025/02/the-magic-of-havelock-north.pdf#page=3)
and [1,200 to 1,500 square feet](https://avalonlibrary.net/ebooks/Pat%20Zalewski%20-%20Secret%20Inner%20Order%20Rituals%20of%20the%20Golden%20Dawn.pdf#page=12)
are area comparisons only. Neither establishes a length or width for this
layout. The smallest, default and largest trials use 0.45, 0.50 and 0.65 m
per square, giving 7.2 × 9, 8 × 10 and 10.4 × 13 m with the dais. The
landing is extra. One world unit is one metre. From the centre, east is
−Z, north is −X, up is +Y.

## Decisions and boundaries

- The owner chose the Neophyte plan, Quest 3, officers at all authored
  stations and both ceremonial and study lighting.
  Start in study light. Changing any of these controls leaves the source,
  2D artwork, share links and export intact.
- On the public page the server resolves a compact scene. In the editor
  use the same adapter on the last valid drawing. The first version
  needed one west door. See [all fourteen layouts](#all-fourteen-layouts--18-december)
  below for current support and the measured limits.
- The floor pattern, drapery, 3.2 m ceiling, 15 cm risers, 50 cm double
  cube width, 1.58 m screen eye height and 22 cm clearance radius are
  trial values. Dais figures ignore text-label offsets. The east banner
  foot rests on the step. Altar items stay on their host. The Keryx
  and Sentinel stand to one side of the passage. The eleven figures
  mark positions. Clothing, faces, poses and seated stations need review.
- The shared viewer keeps one canvas through full screen, Back, model
  and light changes. It draws on demand outside VR. Floor picks and
  controller rays share the same landing rules. In VR use the tracked
  eye height, local floor and snap turns around the head. Physical
  tracking stays one to one. Collision checks govern simulated moves,
  not actual head movement. The room has no live tracking of people.
- The owner approved separate measured limits. The first production
  measurement gave 192.0 KiB for the tablet and 154.7 KiB for the hall.
  Each pays for every shared dependency in its lazy group. Keep the
  tablet at 200 KiB and 2,650 shared plus tablet lines. Allow 165 KiB
  and 1,250 additional hall lines (1,167 measured after review).
  Shared UI, loaders, probes and tests follow the prior exclusions.
  Run `node scripts/three-probes/count-lines.mjs` and the production
  check. The flat pages must still load no scene code or three.js.

## Station and control revision · 13 December

The owner wants to see where everyone begins. Each officer in the source
is always present. Adding an officer to a custom hall adds a figure.
Removing one removes the corresponding figure and collision volume.
Keep the plan as the editable record. Only the standard group with the
black and white pillars four squares either side of the Hegemon on the
same row uses the physical reach rule. Centring the pair on that station
leaves 1.60 m between shaft surfaces, or 1.90 m between axes, at every
scale. This is a reach trial requested by the owner. Recheck it with
outstretched hands on Quest. A changed grouping uses authored coordinates.
The reach and diameter live in `room.ts`, separately from the floor scales.
A 22 cm walker radius left just 2.5 cm of lateral tolerance on each
side of the Hegemon. Allow a 17 cm radius beside people and pillar
bases, giving 12.5 cm of tolerance for the simulated walk. No tracking
input is scaled or steered to fit the gap.

The pillar designs are new study drawings in contrasting inks. The black
shaft shows three tiers of witnesses, the balance and the audience before
Osiris (125). The white shaft shows the horizon lions, heron, eye and cow
(17). See [Enyedi, pp. 76–77, DOI 10.15774/PPKE.BTK.2020.012](https://btk.ppke.hu/storage/tinymce/uploads/old/uploads/articles/7429/file/Enyedi_Tam%C3%A1s_disszert%C3%A1ci%C3%B3%281%29.pdf#page=82)
on the assignment, the five registers and the latitude in Z.1. Compare
[Regardie, The Complete Golden Dawn System of Magic, pillar table](https://scriptaetveritas.com.br/wp-content/uploads/2016/04/ISRAEL_REGARDIE_COMPLETE_GOLDEN_DAWN_SYSTEM_OF_MAGIC.pdf#page=180),
[the British Museum’s Ani fragment](https://artsandculture.google.com/asset/papyrus-from-the-book-of-the-dead-of-ani/FQHmq_Q18F0OrA?hl=en)
and the [1890 Ani facsimile, chapter 17](https://upload.wikimedia.org/wikipedia/commons/8/81/The_Book_of_the_dead%3B_facsimile_of_the_papyrus_of_Ani_in_the_British_Museum._Printed_by_order_of_the_trustees_%28IA_gri_33125009545621%29.pdf#page=45).
These are vignettes. The selection, spacing and repetition
around each cylinder are artistic choices. Verify the exact exemplar and
any intervening hieroglyphic text with the owner before claiming a match
to [Toronto](https://www.flickr.com/photos/64024873@N04/5891083746/in/photostream/).

**Pillar check and redraw, 21 December 2026.** Codex compared the
original drawings with the 1890 facsimile captions and the descriptions
in Budge's 1895 edition. Both describe the same papyrus. The links to
Budge below give the scan pages indexed by the transcriptions of
[III](https://theemeraldtablet.com/books/budge-book-of-the-dead-1895/plate-3/),
[IV](https://theemeraldtablet.com/books/budge-book-of-the-dead-1895/plate-4/)
and [VII–X](https://theemeraldtablet.com/books/budge-book-of-the-dead-1895/plates-7-10/).
We used the transcriptions. This checks the subjects of the pictures.
There is no continuous hieroglyphic text on either model to verify sign by sign.

- [Black shaft](../public/hall-art/black.svg). Three rows of four judges,
  the heart and feather on the balance, then Horus leading Ani before
  Osiris. This follows [Enyedi's five-register account,
  pp. 76–77](https://disszertacio.ppke.hu/id/eprint/193/1/BTK_DD_2020_enyedi.pdf#page=82).
  The [1890 Ani facsimile, plate 3 caption](https://upload.wikimedia.org/wikipedia/commons/8/81/The_Book_of_the_dead%3B_facsimile_of_the_papyrus_of_Ani_in_the_British_Museum._Printed_by_order_of_the_trustees_%28IA_gri_33125009545621%29.pdf#page=25)
  groups twelve judges above the weighing. Our first drawing repeated
  one figure and left the scales unattended. We now vary the headdresses
  and show Anubis at the balance, a baboon on the beam, Thoth recording
  the result and Ammit beside him. Compare [Budge, pp. 255–256](https://archive.org/details/TheBookOfTheDead-Budge-1895/page/n416)
  and the [British Museum's description](https://artsandculture.google.com/asset/papyrus-from-the-book-of-the-dead-of-ani/UgHfZBaRoZAhvg?hl=en).
  The headgear helps distinguish silhouettes. It does not identify all
  twelve in order. [Plate 4](https://upload.wikimedia.org/wikipedia/commons/8/81/The_Book_of_the_dead%3B_facsimile_of_the_papyrus_of_Ani_in_the_British_Museum._Printed_by_order_of_the_trustees_%28IA_gri_33125009545621%29.pdf#page=29)
  shows Horus bringing Ani to Osiris. We replaced the solitary petitioner
  with the pair holding hands and gave Osiris his own throne and crook
  ([Budge, p. 259](https://archive.org/details/TheBookOfTheDead-Budge-1895/page/n420)).
  We omit the second, kneeling Ani and the attendants behind the throne.
  Compare the smaller scenes within [chapter 125, plate 32](https://upload.wikimedia.org/wikipedia/commons/8/81/The_Book_of_the_dead%3B_facsimile_of_the_papyrus_of_Ani_in_the_British_Museum._Printed_by_order_of_the_trustees_%28IA_gri_33125009545621%29.pdf#page=141).
  The twelve judges belong to the weighing scene. We have left out the
  separate tribunal in the declaration of innocence.
- [White shaft](../public/hall-art/white.svg). Ani's chapter 17 places
  the horizon lions and heron on [plate 7](https://upload.wikimedia.org/wikipedia/commons/8/81/The_Book_of_the_dead%3B_facsimile_of_the_papyrus_of_Ani_in_the_British_Museum._Printed_by_order_of_the_trustees_%28IA_gri_33125009545621%29.pdf#page=41)
  and the eye and cow on [plate 8](https://upload.wikimedia.org/wikipedia/commons/8/81/The_Book_of_the_dead%3B_facsimile_of_the_papyrus_of_Ani_in_the_British_Museum._Printed_by_order_of_the_trustees_%28IA_gri_33125009545621%29.pdf#page=45).
  Compare [Current Research in Egyptology 2024, figures 10 and 11](https://www.archaeopress.com/Archaeopress/download/9781805831136#page=346).
  We moved the eye from first to third among these four scenes. The
  lions flank the rising sun beneath the sky. The heron faces a vase
  and lotus. The cow now reclines with a disk between her horns, a
  collar and a flail. Compare [Budge, plates VII–X](https://archive.org/details/TheBookOfTheDead-Budge-1895/page/n437).
  Our separate lotus border is ornamental. This is a selection from
  a longer sequence.
- [Nick Farrell's discussion](https://www.nickfarrell.it/the-golden-dawn-pillars/)
  assigns the judgement to chapter 21. That number conflicts with
  Enyedi, the chapter 125 scene above and [UCL's spell 21](https://www.ucl.ac.uk/museums-static/digitalegypt/literature/religious/bd21.html)
  about regaining speech. Retain 125. We cannot tell what caused the
  discrepancy. A claim about a particular Order's pillars would still
  require an identified exemplar with photographs of the whole wrap.

For the robe colours and most collars we followed the
[modern Neophyte list, opening equipment](https://www.tarrdaniel.com/documents/Thelemagick/gd/publication/english/Ritual_Neophyte.html).
It gives green for the Imperator’s collar. We used scarlet following
the project’s reading of [Regardie, 1939, vol. 3, pp. 82–84](https://archive.org/details/IsraelRegardie-TheGoldenDawn-Vol3-1939/page/n75/mode/1up)
and white for the Hierophant per [pp. 88–90](https://archive.org/details/IsraelRegardie-TheGoldenDawn-Vol3-1939/page/n81/mode/1up).
The reason for the difference remains open. [Lamen](../packages/magick-components/src/gd/Lamen.tsx)
records the badge ring conventions, which remain distinct from the cloth
collars. Regenerate all eleven textures with
`node --import tsx scripts/hallLamens.mts`. The owner's
[pin](https://www.pinterest.com/pin/golden-dawn--367184175851060406/)
is a visual lead only. Its metadata describes five robe colours. The
illustrator and original publication remain to be checked.

In both viewers, arm a keyboard move on keydown and step once on release
within 150 ms. For a longer hold glide from rest with no discrete step.
Keep the 300 ms touch and mouse button threshold. Blur and mode changes
cancel pending steps. The contract lives with the shared orbit controls.

## Regalia study · 13 December

Use the station in the resolved hall to choose a pose. The five figures
on the dais and the Hiereus on the western platform sit. The other five
stand. Moving a dais officer to the floor in the editor removes the chair.
Keep the same lamen, clothing and equipment when changing pose.

The office list in [Regardie, Neophyte ritual, p. 117](https://s3.us-west-1.wasabisys.com/luminist/EB/R/Regardie%20-%20The%20Complete%20Golden%20Dawn.pdf#page=132)
and the [earlier 1909 description, pp. 141–142](https://100thmonkeypress.com/biblio/acrowley/books/equinox_1_2_1909/equinox_v1_2_text.pdf#page=151)
give a starting point for the three principal mantles and the lesser
offices. For details we compared the following passages in Z.1, using
the printed pagination of vol. 3 of the 1939 edition.

- [pp. 83–85](https://archive.org/details/IsraelRegardie-TheGoldenDawn-Vol3-1939/page/n76/mode/1up)
  give the Chiefs' white crosses and triangles, complementary stripes
  and the optional emblems for the Praemonstrator and Cancellarius.
  [p. 85](https://archive.org/details/IsraelRegardie-TheGoldenDawn-Vol3-1939/page/n78/mode/1up)
  describes black and white for the Officers generally. The
  [modern costume list](https://www.tarrdaniel.com/documents/Thelemagick/gd/publication/english/Ritual_Neophyte.html)
  distinguishes the current Hierophant in red and white from the Past
  Hierophant in plain red and the Hegemon in white. The model uses those
  distinctions. The origin of this variation remains open.
- [pp. 88–90](https://archive.org/details/IsraelRegardie-TheGoldenDawn-Vol3-1939/page/n81/mode/1up)
  describe the Hierophant's white cross and crown. The Past Hierophant
  follows the modern list for the red robe and white collar. The 14 December pass below supersedes our
  first choice of the same crown for both.
- [pp. 92–96](https://archive.org/details/IsraelRegardie-TheGoldenDawn-Vol3-1939/page/n85/mode/1up)
  distinguish the white cross on black in the West from the red cross
  on white at the pillars. The Hegemon's mitre has two separate faces.
- [pp. 96–98](https://archive.org/details/IsraelRegardie-TheGoldenDawn-Vol3-1939/page/n89/mode/1up)
  distinguish the three lesser officers by their black collars and
  lamens. We modelled the Keryx with a lamp and wand, the Stolistes
  with a cup and the Dadouchos with a suspended censer. The Imperator,
  Hiereus and Sentinel have empty hands in this study.

The carved faces, hand positions, folds, edging, belt, miniature
proportions and chair design are artistic decisions. Review them alongside
the source conventions. The figures are static. A future articulated rig
will need separate hands, moveable equipment and a transition between poses.

[The profiles](../src/app/gd/halls/_three/vestments.json) are original
geometry. A ring gives height, half-width, half-depth and optionally
lateral offset, forward offset and fold amplitude in millimetres.
Successive rings form a band. Fabrics come from the
[role palette](../src/app/gd/halls/_three/dress.ts). The same mesh is
instanced for copies of an office in the same pose. Keep these assets
in the lazy hall group. The two banner textures use the previous canvas
coordinates in SVG, loaded with the other hall art on demand.

## Inspecting a station and studying an office · 13 December

In the overview, click or tap an officer or the altar to frame it.
The camera turns toward the officer's face and orbits around the torso.
The altar gets a steeper view to see the top. The 1.45 m floor for the
unfocused camera keeps a zoom toward the ground above the table. A
selected object supplies a raised pivot and allows a closer look. Reset
restores the fitted room. Walking and the tablets retain their controls.

The English and Hebrew editions at `/gd/officers` and `/he/gd/officers`
share a roster, a portrait and a profile. The URL fragment selects an
office, for example `#keryx`. The index and Neophyte hall link here.
Each entry gives the station in the unedited preset. The hall and gallery
use the same mesh profiles, palette and lamen artwork. Choosing an item
of dress in the profile brings that part of the figure into view. The
gallery does not edit the hall. The list and profile stay usable without
WebGL. The Hebrew edition follows the site's noindex policy.

For the [office profiles](../src/app/gd/officers/offices.ts) I compared
the [opening in our source](../src/doc/0=0.pug#L204-L258) with the
[modern Neophyte opening](https://www.tarrdaniel.com/documents/Thelemagick/gd/publication/english/Ritual_Neophyte.html).
The [Equinox installation](https://www.tarrdaniel.com/documents/Thelemagick/gd/publication/english/Ritual_Equinox.html)
distinguishes governance, teaching and administration. Do not infer
extra Neophyte movements from that ceremony. For the visible stations
compare [Hermeticulture's Z.1 concordance](https://www.hermeticulture.org/hermetic-audio-glossary/golden-dawn/coptic-names-of-the-godforms/)
with [Regardie IV, p. 315](https://archive.org/details/IsraelRegardie-TheGoldenDawn-Vol4-1940/page/n307/mode/1up).
The latter only covers some officers. It distinguishes the Hierophant
on the throne from the Hierophant away from it. The study keeps both
forms, using the spelling Aroueris from the table for Haroueris. The
test compares the overlaps to the project's independent reading in
[the godforms data](../packages/magick-data/src/gd/godForms.json5).
The Keryx's association with Anubis of the East does not place the
Keryx in the east of the room.

The Keryx has two user-started movement studies. Walk and turn takes
short steps out, turns, returns and faces forward again. Sit and rise
uses a demonstration chair. Neither sequence claims to be part of the
ceremony. The procedural pose uses timed foot contacts, weight shift,
head lead, sleeve motion and a folding skirt, driven from rest geometry.
The movement is local to the study, with no automatic playback. It is
a first test of motion under the robe. Before applying it to another
office, check each hand and implement for collisions and test the
seated transition with that garment. Next, map one reviewed path to
the actual floor, starting with a silent Keryx walk.

The owner approved a separate budget. The first production officer group
measured 167.8 KiB gzipped including shared modules. Allow 175 KiB and
475 lines under `src/app/gd/officers/_three` (460 measured after review).
Keep the existing hall and pyramid ceilings unchanged. The tests exercise
the shared-chunk accounting and continuous stance. The production browser
probes cover the four screen widths, both themes and languages, the
eleven roles, model close-ups, pause, resume, full screen and idle frames.

## Worn lamens and dress · 14 December

The [texture generator](../scripts/wornLamen.tsx) now separates the
lamens on the figures from the role badges in plan 061, decision 9.
The floor plans and ritual icons keep their identifying rims. The
officer study shows the worn design at every size. Regenerate the
textures with `node --import tsx scripts/hallLamens.mts`.

I checked the page numbers against the 1939 scan's OCR and read the
arrows on [Regardie III, Diagram 25, p. 113](https://archive.org/details/IsraelRegardie-TheGoldenDawn-Vol3-1939/page/n105/mode/1up)
directly. The later [Diagram 25, PDF p. 369](https://s3.us-west-1.wasabisys.com/luminist/EB/R/Regardie%20-%20The%20Complete%20Golden%20Dawn.pdf#page=369)
repeats the same seven offices. It is a second printing of the evidence.
Only the facts inform the new geometry. No part of the plate is reproduced.

- The red arrows on the left pick out the Hierophant's rim and cross.
  The arrow on the right points to the Hiereus's collar above the disc.
  His triangle and border remain white on black. The Hegemon's border
  is black, on a white field. Compare [the Hierophant, p. 90](https://archive.org/details/IsraelRegardie-TheGoldenDawn-Vol3-1939/page/n82/mode/1up),
  [the Hiereus, p. 93](https://archive.org/details/IsraelRegardie-TheGoldenDawn-Vol3-1939/page/n85/mode/1up)
  and [the Hegemon, p. 96](https://archive.org/details/IsraelRegardie-TheGoldenDawn-Vol3-1939/page/n88/mode/1up).
  We construct the two crosses from six squares. Only the Hierophant's
  pattern has the small circle at the crossing.
- [The Imperator, p. 83](https://archive.org/details/IsraelRegardie-TheGoldenDawn-Vol3-1939/page/n75/mode/1up)
  shares the Hierophant's colours. [The other Chiefs, p. 84](https://archive.org/details/IsraelRegardie-TheGoldenDawn-Vol3-1939/page/n76/mode/1up)
  have the same design in blue on orange and yellow on purple.
  Matching their rims to the cross follows the analogy with Diagram 25
  and the Ciceros, pp. 96–97, cited in [the badge notes](../packages/magick-components/src/gd/Lamen.tsx).
  The plate itself shows none of the Chiefs.
- [Past Hierophant, p. 85](https://archive.org/details/IsraelRegardie-TheGoldenDawn-Vol3-1939/page/n77/mode/1up)
  distinguishes a small jewel from a full collar lamen. The immediate
  predecessor may carry a sceptre. The [later text, PDF p. 350](https://s3.us-west-1.wasabisys.com/luminist/EB/R/Regardie%20-%20The%20Complete%20Golden%20Dawn.pdf#page=350)
  preserves that option. The [modern equipment list](https://www.tarrdaniel.com/documents/Thelemagick/gd/publication/english/Ritual_Neophyte.html)
  includes a sceptre. We follow the owner's preference for empty hands,
  retain the modern white collar and plain red nemyss and give this
  officer a 75 mm jewel in place of the 135 mm lamen. Those diameters
  are our illustration. The change applies even if the editor moves
  the station off the dais.
- [Keryx and Stolistes, p. 97](https://archive.org/details/IsraelRegardie-TheGoldenDawn-Vol3-1939/page/n89/mode/1up)
  and [Dadouchos, p. 98](https://archive.org/details/IsraelRegardie-TheGoldenDawn-Vol3-1939/page/n90/mode/1up)
  agree with the motifs on the plate. Our caduceus, cup, fylfot and
  Sentinel's eye remain stylised, in white on black with a white rim.
  The Hebrew office label uses the owner's two transliterations.
- The modern list supplies the gold shoes of the five eastern officers
  and red shoes elsewhere. These belong to the office independently of
  pose and trim. Free hands rest open. We have no specific prescription
  for their position, the lining, fastenings or decorative edging.
  Crossed sashes mentioned on p. 85 and the exact cut of the mantles
  still need a separate check against the costume plates. The Hiereus,
  Imperator and Sentinel are shown empty-handed in this edition.

## Mantles, sashes and stage costume · 14 December

This pass supersedes the empty hands and pending sash check above. The
model and the hall use the same wardrobe. The Past Hierophant still
wears a smaller jewel and has both hands free. The Sentinel has a short
stage prop and the Hiereus and Imperator share a longer one. These are
original, rounded costume silhouettes, fixed to the figures. Their sizes,
colours and placement are staging choices for this illustration.

- Codex compared the scan text of [Z.1, Regardie III, p. 85](https://archive.org/details/IsraelRegardie-TheGoldenDawn-Vol3-1939/page/n77/mode/1up)
  with the [later printing, PDF p. 350](https://s3.us-west-1.wasabisys.com/luminist/EB/R/Regardie%20-%20The%20Complete%20Golden%20Dawn.pdf#page=350).
  Both give the black sash from the wearer's left shoulder, the white
  from the right, white mantle cords and tassels, and white gowns for
  the Chiefs or their substitutes. The later printing repeats the
  earlier account and serves as a check on the reading.
- Crossed sashes indicate the wearer's standing in the Order. Z.1 seats
  Second Order members in the east when possible. The editorial note
  signed G.W. in the [later edition, PDF p. 132](https://s3.us-west-1.wasabisys.com/luminist/EB/R/Regardie%20-%20The%20Complete%20Golden%20Dawn.pdf#page=132)
  distinguishes the gown under the cloak by Order. The [modern list](https://www.tarrdaniel.com/documents/Thelemagick/gd/publication/english/Ritual_Neophyte.html)
  uses robe colours for the distinctive outer layer. It gives no
  individual grades. We model the five eastern offices in the preset
  with white gowns and crossed sashes, the others with black gowns and
  one black sash. This is an assumption about these wearers. Moving
  a station or changing pose leaves its costume intact.
- Codex visually checked [Diagram 23, p. 111](https://archive.org/details/IsraelRegardie-TheGoldenDawn-Vol3-1939/page/n103/mode/1up)
  for the open front, neck tie and cross on the wearer's left, and
  [Diagram 24, p. 112](https://archive.org/details/IsraelRegardie-TheGoldenDawn-Vol3-1939/page/n104/mode/1up)
  for the sash and headcloth. We omit individual grade insignia, keep
  the modern headcloth variants and leave the lining unspecified.
  The ties, folds and borders are modelled by eye. The study's Sashes
  link frames the chest and waist in either pose.

## Seniority in the officer study · 14 December

The roster, initial selection and pager share the owner's study order.
We put the three Chiefs first, then the Hierophant and Past Hierophant,
Hiereus, Hegemon, Stolistes, Dadouchos, Keryx and Sentinel. This is an
editorial choice about the offices. Neither the seniority of individual
members nor the order in a particular ceremony follows from the roster.

Codex compared the [opening](../src/doc/0=0.pug#L283-L292),
[reverse procession](../src/doc/0=0.pug#L996-L1003) and
[Repast](../src/doc/0=0.pug#L1036-L1098) with the OCR of the Aries
Press scans, checking the leaf numbers against the scan's page data.

- [Z.1, III, p. 82](https://archive.org/details/IsraelRegardie-TheGoldenDawn-Vol3-1939/page/n74/mode/1up)
  names Imperator, Praemonstrator and Cancellarius in that order.
  [II, p. 14](https://archive.org/details/IsraelRegardie-TheGoldenDawn-Vol2-1938/page/n6/mode/1up)
  lists the three principal officers, then names the Keryx (Kerux)
  before Stolistes and Dadouchos among the lesser officers.
- In [II, p. 17](https://archive.org/details/IsraelRegardie-TheGoldenDawn-Vol2-1938/page/n9/mode/1up)
  the Keryx leads and the Sentinel brings up the rear. In the
  [reverse procession, p. 40](https://archive.org/details/IsraelRegardie-TheGoldenDawn-Vol2-1938/page/n32/mode/1up)
  the Neophyte follows the Hegemon and the Sentinel again comes last.
- At the Mystic Repast the [Hierophant begins on p. 41](https://archive.org/details/IsraelRegardie-TheGoldenDawn-Vol2-1938/page/n33/mode/1up).
  [Page 42](https://archive.org/details/IsraelRegardie-TheGoldenDawn-Vol2-1938/page/n35/mode/1up)
  follows an inserted plate. It gives Praemonstrator, Imperator,
  Cancellarius, Past Hierophant, Hiereus, Hegemon, Stolistes and
  Dadouchos. The Keryx follows the members. No separate turn is
  specified for the Sentinel. Our ritual agrees. The
  [modern Thelemagick text](https://www.tarrdaniel.com/documents/Thelemagick/gd/publication/english/Ritual_Neophyte.html)
  puts Cancellarius before Imperator and includes the Sentinel after
  Dadouchos. The reason for the variation is uncertain. Neither
  sequence establishes a universal hierarchy.

## Officer pages, sharing and altar details · 14 December

Each of the eleven officers has a static page under `/gd/officers/<slug>`.
The roster links to the pages. The index keeps the
Imperator as the first model and compares all stations and godforms in
seniority order. A shared layout keeps the canvas alive while
the URL, text, breadcrumbs and sharing image change. The original hash links
on the index still work, including `#pastHierophant`. The Hebrew editions
follow the site's deferred indexing policy. English site search includes
the station, duties, godform and regalia as well as Kerux and Phylax.

The social cards use our own models. The Hiereus, Hierophant and Hegemon
stand together for the group portrait. The individual poses follow their
stations. The hall has views facing east in study light and west in
ceremonial light (with exposure lifted for the still), plus the altar.
The sitemap links the full WebPs. The diagram keeps its existing files,
credit and licence. To refresh the fifteen stills (941,500 bytes together),
run `pnpm data:build`, then
`node --import tsx scripts/neophyte-stills/capture.mjs` in the repository
root with Chromium available as for the 3D probes. Inspect the renders and
commit the WebPs and `scripts/neophyte-stills/stills.json` together. The
test checks the inputs and output hashes without rendering on CI.

The altar follows the Neophyte preset and `src/doc/0=0.pug` (lines 71–77
and 113–114). The model keeps a separate salt bowl beside the paten as
on the plan. The rose lies across the eastern edge with its bloom at the
left, two leaves and two thorns, following the original 2D `roseArt` in
`packages/magick-components/src/gd/hall/art/altarItems.tsx`. The trial
footprint is 25 × 7.5 cm. The placement keeps the stem and the bloom
within the altar and lets both ends touch its surface.
The shape of the red lamp, crystal and petal arrangements,
scoring on the loaf, metalwork, colours and dimensions are artistic choices.
The editor and public hall share one indexed geometry per kind in each
scene, at the existing positions. Only the hall line limit changed, with
Gadi's approval. It is 1,525 lines for 1,501 measured. The production hall
chunks measured 164.8 KiB gzipped within the existing 165 KiB limit.

## Earlier virtual temples · 14 December

The [Neophyte Hall acknowledgements](https://magick.ly/gd/halls/neophyte#earlier-virtual-temples)
and [site credits](https://magick.ly/about#credits) recognise two independent projects.
Keep these acknowledgements separate from the evidence for the floor
plan. We link to the projects. All art and code for our hall are our own.

- Keep Silence's [Virtual Temple: Order of the Golden Dawn](https://store.steampowered.com/app/653970/Virtual_Temple_Order_of_the_Golden_Dawn/)
  (2017) offers a voiced initiation from multiple viewpoints. The
  [opening](https://www.youtube.com/watch?v=C5eArLZq-Ns) has a
  [free demo](https://asicath.itch.io/virtual-temple-neophyte). Its
  [public script](https://github.com/asicath/vr-temple-public/blob/f293cd35174922ed9c8d98ee8c91e29f133faf7e/Assets/temple/golden%20dawn/NeophyteRitual.cs#L166-L200)
  is a precedent for sequencing speech and movement.
- [The Golden Dawn Experience](https://indreams.me/dream/mSfMVsbxBGr)
  (2020) [credits Omlette777](https://indreams.me/dream/mSfMVsbxBGr/credits)
  in Dreams. The [Doc Solomon’s demonstration with Aaron Leitch](https://youtu.be/a8T0dodOu8c?t=515)
  prompted the idea of an optional astral view for study here.

## All fourteen layouts · 18 December

The first two additions are [Zelator 1 and 2](../packages/magick-components/src/gd/hall/presets/zelator.ts).
The same code handles both Theoricus layouts, three Practicus, four
Philosophus and two Portal layouts. Keep station evidence and qualification
in the [preset sources](../packages/magick-components/src/gd/hall/presets/).
In particular, the reference for the north wall of Zelator 2 does not
establish the rest of its layout. The [Portal presets](../packages/magick-components/src/gd/hall/presets/portal.ts)
explain the ordering of the two diagrams. This work adds illustrations,
with no new claims about historical dimensions or placements.

### From a diagram to a scene

Each public page and the editor pass the same resolved layout to the same
viewer. There are no per-grade scene files. The resolution keeps each
object's path, parent, physical anchor, wall row and art variant. A
letter outside a wall hangs high on that wall. A letter on the floor
lies flat. A free vessel gets a plinth and an altar item stays with its
host. An officer faces the primary altar unless the station determines
the facing. Positions, poses, framing, plinths and orientations are
interpretations. The three Neophyte metre scales are unchanged.

The five layouts with a west door have a landing. The other nine have
a closed west wall. The viewer looks for space to start and take a step
just inside it. The Portal veil is translucent and visitors can pass
through it to examine the small altar. The collision tests cover routes
from the west to every altar at all three scales. The same physical
model supplies picking, screen walking and WebXR teleportation.

Custom layouts still need at most 64 objects and either no marked door
or a single west door. A blocked start disables walking. An unmodelled
object or unavailable panel variant leaves an explicitly incomplete
overview and the full diagram. Only the generated art catalogue can
supply panel URLs. Icon scale is useful for signs and symbols. It does
not give people or tools their physical sizes. Arbitrary nesting, colour
overrides on the meshes and collision-free placement in a user's own
layout are outside this pass.

### Art and maintenance

- The table has twelve loaves and a geometric inlay. The lights follow
  the existing candlestick drawing with seven outer flames and one in
  the middle. The tabletop inscriptions and full paintings for the two
  title-only boards are still open. Markers retain the source labels.
- The five Portal badges use the project's [lamen art](../packages/magick-components/src/gd/Lamen.tsx)
  without its collar ring. The Adepts' plain robes and open hands are
  provisional. The officer study continues to cover the Neophyte offices.
- Regenerate panels with `node --import tsx scripts/hall-panels/build.mts`.
  This draws original components with the hall export fonts. The tests
  compare every regenerated file and variant. Forty-eight lossless
  textures total 227 KiB across the catalogue. Only the ones a scene
  needs load, on opening it. Neither these nor the 3D chunks are in
  the service worker's precache. Recheck the Neophyte stills after model
  or catalogue changes, as above.
- Gadi approved adjusting only the measured hall limits. The 3D hall
  code measures 2,300 lines under the existing rule. Its production JS,
  including shared dependencies, measures 170.03 KiB gzipped. Set the
  ceilings to 2,300 lines and 171 KiB. The tablet and officer limits
  stay unchanged. Run the Chromium probes in `scripts/three-probes` and
  repeat the scale and tracking checks on Quest 3.

### Inlay, Eden boards and Portal dress · 18 December

This pass replaces the temporary details above in the 3D views. The
[Portal dress note](118-portal-dress.md) gives the three Adepts their
station dress and implements and records the Hegemon's headcloth.
The flat plans, editor and image exports now share the same vector
illustrations as the 3D boards. The existing board kinds retain their
two-by-three footprint. The texture builder uses the shared hall art
registry at 640 × 960, with the same typefaces as the exports.

**Zelator 2.** For the twelve loaves and the sign groups compare
[Regardie II, p. 60](https://archive.org/details/IsraelRegardie-TheGoldenDawn-Vol2-1938/page/n54/mode/1up)
and [p. 61](https://archive.org/details/IsraelRegardie-TheGoldenDawn-Vol2-1938/page/n55/mode/1up)
with the [Zelator text](../src/doc/1=10.pug#L615-L629).
The actual inscriptions, sign order and four kerubs come straight from
[TableOfShewbread](../packages/magick-components/src/gd/TableOfShewbread.tsx).
Keep the top of that drawing towards the east as in the plan. Render
the full figure inside the twelve raised plates, so each loaf has its
own sector and none covers a name. The owner chose gold on dark blue.
The type, colouring and 506 mm span are choices for reading at close
range. The build supplies the Hebrew point, zodiac and kerub fallback
fonts. They add nothing to the viewer download.

**Practicus 3 and Philosophus 4.** Codex compared the 1938 scan OCR
with the grade lecture in a later printing and a modern adaptation.
The [two original illustrations](../packages/magick-components/src/gd/hall/art/eden.tsx)
share a frame so a reader can follow the change from one to the other.

- [Regardie II, p. 113](https://archive.org/details/IsraelRegardie-TheGoldenDawn-Vol2-1938/page/n107/mode/1up),
  [p. 114](https://archive.org/details/IsraelRegardie-TheGoldenDawn-Vol2-1938/page/n108/mode/1up)
  and [p. 115](https://archive.org/details/IsraelRegardie-TheGoldenDawn-Vol2-1938/page/n109/mode/1up)
  inform the Mother, sun, moon, twelve stars, four branches of the
  river, Adam and Eve, the supported pillars and the dragon below.
- [P. 146](https://archive.org/details/IsraelRegardie-TheGoldenDawn-Vol2-1938/page/n140/mode/1up)
  starts the ascent with seven heads and ten horns, then describes a
  further adverse Sephirah at Daath. [P. 147](https://archive.org/details/IsraelRegardie-TheGoldenDawn-Vol2-1938/page/n141/mode/1up)
  supplies the Name and the flashing sword.
  [Regardie, Llewellyn printing, Book One, p. 76, original pp. 150–151](https://s3.us-west-1.wasabisys.com/luminist/EB/R/Regardie%20-%20The%20Complete%20Golden%20Dawn.pdf#page=91)
  explicitly counts eight heads and eleven horns at the end. The
  [Ciceros' adaptation, p. 510](https://kobayashi-dxn.s3.eu-west-2.amazonaws.com/Golden%20Dawn/cicero-%20secrets%20of%20the%20golden%20dawn%20temple/Cicero_-_Self_Initiation_into_%282%29.pdf#page=185)
  also adds the head. We read these as stages of the same account.
  The second board shows the final state, including the eighth head.
- These are schematic studies. The compositions, dress, colours and
  leaning pillars are our interpretation. The heads and horns omit
  the names of the kings and dukes. The captions keep the existing
  English board titles.

The catalogue now has 49 textures (463,858 bytes) shared by presets
and the editor. The three new drawings load only in scenes that use
them. Hall code measures 2,293 lines and 170.46 KiB of production
JavaScript gzipped. The ceilings are unchanged.

## Acceptance and next passes

1. In `/gd/halls/neophyte` choose **Explore in 3D**, then **Walk inside**.
   Try both lights at each scale. Approach the altar, pass
   between the pillars, turn from the dais and return through the door.
   Move the altar in the editor and repeat. Check the west landing, the
   seven items and whether there is space for the candidate and escort.
2. On Quest 3 open the same page in a secure context, choose **Enter VR**
   and grant access. Use the trigger over a marked destination and the
   stick for 30° turns. Verify floor, initial heading, seated height,
   exit and re-entry, tracking recovery, legibility and sustained frame
   time on hardware. Browser probes and mocked session tests cannot
   establish these. Review scale and placement before detailed art.
3. Put regalia first in the art pass, alongside the Quest size trial.
   For each office verify robe cut and lining, nemyss, collar, lamen
   size and how the implements are carried or set down. Start with the
   Hegemon between the pillars and the Keryx at the entrance. Review
   seated and standing poses and check clearance before duplicating a rig.
   Compare the wraps against a page-by-page reference. Then give
   furniture stable pivots, mounting points and collision footprints,
   then test the Keryx in the hall and add a candidate and optional
   observers. Compare art at actual viewing sizes before choosing it.
4. Later, add reviewed, versioned cues linked to ritual source. Trace
   one journey in 2D, rehearse silently in 3D, test pause, seek and
   replay, then expand to coordinated movement. Keep inferred directions
   distinct from written directions. Require human review for ambiguity,
   pronunciation and sung or vibrated delivery. Only then consider cached,
   approved voices via AI Gateway, captions, effects and ambience.
5. **Astral visualisations** (planned). Start with a still layer that
   works without playback. Select one invisible station to see its
   godform, its relation to the hall and a short explanation. Anchor it
   to the edited layout. Check that moving the station moves the layer
   and that switching it off restores the plain hall in either light.

   Then follow one circumambulation in the Neophyte opening. Show the
   route and the circulation of light independently, so a reader can
   compare the physical movement with the visualisation. Reuse the
   reviewed cues from step 4 for pause, seek and replay. Later, add
   correspondences for individual stations and objects, and pentagram
   and hexagram tracings where the selected ritual calls for them.

   Give each layer a page citation, distinguish written directions from
   our interpretation of form, colour and timing, and have a practitioner
   review it. Keep differing traditions selectable. Default to off.
   Offer still steps for reduced motion. Never move the viewer's head
   or flash the field of view. Check legibility, frame time and comfort
   on a phone and Quest 3 before enabling animated layers there.
