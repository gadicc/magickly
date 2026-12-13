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

- The owner chose the Neophyte plan, Quest 3, a furnished room with no
  people initially, optional officers, ceremonial and study lighting.
  Start in study light. Changing any of these controls leaves the source,
  2D artwork, share links and export intact.
- On the public page the server resolves a compact scene. In the editor
  use the same adapter on the last valid drawing. The preview currently
  needs one west door and at most 64 objects. Walking also requires a
  clear starting point and supported objects. Other grades, arbitrary
  nested hosts and arbitrary edits are outside this first pass.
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

## Acceptance and next passes

1. In `/gd/halls/neophyte` choose **Explore in 3D**, then **Walk inside**.
   Try both lights and occupants at each scale. Approach the altar, pass
   between the pillars, turn from the dais and return through the door.
   Move the altar in the editor and repeat. Check the west landing, the
   seven items and whether there is space for the candidate and escort.
2. On Quest 3 open the same page in a secure context, choose **Enter VR**
   and grant access. Use the trigger over a marked destination and the
   stick for 30° turns. Verify floor, initial heading, seated height,
   exit and re-entry, tracking recovery, legibility and sustained frame
   time on hardware. Browser probes and mocked session tests cannot
   establish these. Review scale and placement before detailed art.
3. Review original models against the plan and modern examples. Give
   furniture stable pivots, mounting points and collision footprints,
   then add seated and standing officers, a candidate and optional
   observers. Compare art at actual viewing sizes before choosing it.
4. Later, add reviewed, versioned cues linked to ritual source. Trace
   one journey in 2D, rehearse silently in 3D, test pause, seek and
   replay, then expand to coordinated movement. Keep inferred directions
   distinct from written directions. Require human review for ambiguity,
   pronunciation and sung or vibrated delivery. Only then consider cached,
   approved voices via AI Gateway, captions, effects and ambience.
