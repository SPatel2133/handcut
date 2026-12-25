# Does the rest finder work on real signers? Dec 25, 2026

The measuring ran on this machine, and no video was uploaded to Sign-Speak. To mark the rests, an AI session (Claude) was shown still pictures from the
videos, so those pictures did go to Anthropic. The only downloads were the videos themselves, the MediaPipe
package (npm) and its hand model. Videos are in `a temporary folder`, outside the project, not committed.
Nobody was identified beyond the credited name.

## Videos (55 s part of each)

| id | title | link | licence | author / credit | part used | signer & setting |
|---|---|---|---|---|---|---|
| campy | (ASL) - Campylobacter 2011 | https://commons.wikimedia.org/wiki/File:(ASL)_-_Campylobacter_2011.webm | Public domain | USDAFoodSafety | 10-65 s | man, then woman (scene cut at ~14.5 s), burned-in captions, hands often below frame |
| ecoli | (ASL) - What is E. coli | https://commons.wikimedia.org/wiki/File:(ASL)_-_What_is_E._coli.webm | Public domain | USDAFoodSafety | 80-135 s | woman, kitchen, captions |
| microwave | (ASL) Microwaving Convenience Foods USDA | https://commons.wikimedia.org/wiki/File:(ASL)_Microwaving_Convenience_Foods_USDA.webm | Public domain | USDAFoodSafety | 10-65 s | woman, kitchen, captions |
| cdc_parents | ASL Video Series- Parents Supporting Children | https://commons.wikimedia.org/wiki/File:ASL_Video_Series-_Parents_Supporting_Children.webm | Public domain | Centers for Disease Control and Prevention | 20-75 s | woman, plain teal wall, hands clasp at waist between phrases |
| deafculture | Deaf culture intro | https://commons.wikimedia.org/wiki/File:Deaf_culture_intro.webm | CC BY 3.0 | Tyler Hetu | 5-60 s | man, black background |
| literacy | Literacy and arts 3 | https://commons.wikimedia.org/wiki/File:Literacy_and_arts_3.webm | CC BY 3.0 | Tyler Hetu (Tylerhetu21) | 5-60 s | man, blue wall, a few dissolve/cut transitions |
| mirjam | Even voorstellen - Mirjam Stolk (Dutch Sign Language, not ASL) | https://commons.wikimedia.org/wiki/File:Even_voorstellen_-_Mirjam_Stolk.webm | CC BY 3.0 | Mirjam Stolk | 20-75 s | woman, plain wall, hands often held at the belly |

Checked and dropped: "Sign Me Up!" (Millie Alexandra) turned out to be animation, not a person. `campy` and `ecoli` are the same signer's series.
Also found, not used: Pro-Tactile ASL (CC BY 3.0, 390 s, DeafBlind tactile signing), the Biden White House ASL streams (public domain, very large).

## What was judged by eye, and what was not

- "Real rests" are **my reading of contact sheets** (4 pictures a second, 144 px wide, 10 columns x 6 rows = 15 s a sheet). Hands down, clasped, or
  held still for a beat. Times are good to about +-0.5 s. This is a single, coarse judge, not a labelled test set. 32 rests were marked in 7 videos.
- I marked only rests I could clearly see. A detection that matches none of them is **not proven false**; it may be a real rest I did not mark.
  So "confirmed" below is a floor for precision, and recall is more trustworthy than precision.
- A detection "matches" if it overlaps an eye-marked rest widened by 0.4 s.
- Nobody deaf reviewed any of this. The USDA captions helped show phrase ends, but I did not use them as labels.

## Methods compared

- **motion.js** (frozen, unchanged): `rests(motionOf(video))`, as in `proof/motion.mjs`.
- **hands.js** (new, `proof/hands.js`): MediaPipe Tasks Vision hand landmarker (CPU, headless Chrome, 10 frames a second, 640 px wide). Activity per frame
  = how far the palm points moved (in hand-sizes); no hand seen = quiet, except a gap of up to 0.3 s between moving stretches (detector dropout).
  Fixed limit 0.25, at least 0.4 s.

## Per-video tables (eye-marked rests vs. what each method found)

Times in seconds from the start of the 55 s part. "hit" = eye-marked rest the method found.

### campy (8 eye-marked)
| | motion.js | hands.js |
|---|---|---|
| found | 17 | 19 |
| match an eye rest | 8 | 8 |
| eye rests found | 8 of 8 | 8 of 8 |
| rests found that I did not mark | 9 (e.g. 1.2-1.9, 4.3-4.7, 21.97-22.5, 33.7-34.2, 36.3-37.6, 44.3-45.5, 48.4-49.9) | 11 (same places) |
Notes: includes the hands-down moment right at the scene cut (14-15 s). Many of the extra rests are short holds with the hands at chest height.

### ecoli (4)
| | motion.js | hands.js |
|---|---|---|
| found | 4 (24.2-25.2, 29.0-29.7, 33.0-33.5, 42.3-42.7) | 11 |
| match | 0 | 0 |
| eye rests found | 0 of 4 | 0 of 4 |
Notes: **fails.** The signer holds her hands clasped low at 2.5-4, 20, 31, 37.5 s but neither method sees them (clasped hands read as slow motion with jitter; captions fading in and out add picture change). What both found are mid-sentence holds.

### microwave (2)
| | motion.js | hands.js |
|---|---|---|
| found | 2 (23.8-24.5, 25.1-25.4) | 3 (18.3-19.2, 43.7-44.2, 46.9-47.3) |
| match | 0 | 2 |
| eye rests found | 0 of 2 | 2 of 2 |
Notes: the one video where hands.js is clearly better. The signer almost never lowers her hands, so rests are rare; motion.js's two rests are not at the places I saw. 

### cdc_parents (5)
| | motion.js | hands.js |
|---|---|---|
| found | 4 (4.9-5.7, 22.6-23.2, 42.6-43.0, 52.6-52.9) | 3 (22.1-23.2, 42.4-43.1, 51.9-52.9) |
| match | 4 | 3 |
| eye rests found | 4 of 5 | 3 of 5 |
Notes: cleanest real footage. Both miss 12.5-13 (a short clasp); motion.js's 4.9-5.7 is near 6.0-6.6, probably a slightly early hit.

### deafculture (6)
| | motion.js | hands.js |
|---|---|---|
| found | 4 | 5 |
| match | 3 | 3 |
| eye rests found | 3 of 6 | 3 of 6 |
Notes: both find 8.1-8.7, 30.7-31.1, 37.6-38.3. Both miss 13.7-14.3, 20-20.5, 52.5-53 (short, arms hanging). motion.js false: 45.4-45.7. hands.js extra: 18.8-19.2, 32.4-32.8.

### literacy (3)
| | motion.js | hands.js |
|---|---|---|
| found | 13 | 13 |
| match | 3 | 3 |
| eye rests found | 2 of 3 | 2 of 3 |
Notes: both miss the clasp at 18.0-19.2 (hands detected but jittering). 13 rests in 55 s means many are mid-sign holds ("false rests"): 9.4-10.8, 31.9-33.9 and 36.9-39.5 are runs of short rests in a stretch I read as continuous signing. The picture also dissolves at ~31 s.

### mirjam, Dutch Sign Language (4)
| | motion.js | hands.js |
|---|---|---|
| found | 6 | 8 |
| match | 5 | 5 |
| eye rests found | 4 of 4 | 4 of 4 |
Notes: good. Extra detections like 19.8-20.3 look like holds inside a sign; 16.7-17.2 and 35.5-36.1 are uncertain.

## Totals (7 videos, 32 eye-marked rests)

| | motion.js | hands.js (limit 0.25) |
|---|---|---|
| rests found | 50 | 62 |
| found rests matching an eye-marked one (floor for precision) | 23 (46%) | 24 (39%) |
| eye-marked rests found (recall) | **21 of 32 (66%)** | **22 of 32 (69%)** (26 of 32 at limit 0.35, but 79 rests found) |
| videos where it finds none of the marked rests | 2 of 7 (ecoli, microwave) | 1 of 7 (ecoli) |

**Quietest moment near a wanted cut.** For each eye-marked rest I took a wanted cut 0.6 s before or after its middle (64 tries), and asked for the
quietest moment within +-0.5 s. Landing inside the rest: leaving the cut where it was 15 of 64 (23%); quietest by motion.js's signal 41 of 64 (64%);
quietest by hands 44 of 64 (69%). This is the more useful number, but it only tests rests I could see, with an artificial error.

## What I conclude

1. **motion.js works partly on real signers**: it finds about two thirds of the clear rests, but fewer than half of what it reports is
   confirmed, and it finds none at all on a signer who clasps her hands low (ecoli) or never drops them (microwave).
2. **The avatar assumption does not carry over.** Real signers pause with the hands clasped, held at the belly, or lowered only partly. Those pauses are
   short (0.4-1.2 s) and not much quieter than the many small holds inside a sign. A fixed "quiet for 0.3 s" rule therefore gives lots of false rests
   (literacy: 13 in 55 s, campy: 17) and misses some real ones.
3. **Picture change is also moved by things that are not the hands**: burned-in captions fading, scene cuts and dissolves (campy 14 s, literacy 31 s), head nods and sway.
4. **Hand landmarks fix some of that, not most.** hands.js ignores captions, cuts and head movement, and rescued microwave. It is not clearly better overall
   (recall 69% vs 66%). Landmarks jitter on clasped hands (finger tips overlap), which is why clasps are missed; using only palm points helped a little.
5. **Recommended method**: do not look for rests. Take the boundary from somewhere else (the reader's own times, or a script line break) and
   cut at the quietest moment of the hands within about half a second of it (`quietestNear` in `proof/hands.js`). On the test above that was
   69% against 23% for cutting at the guessed time. Keep a confidence value: when the quiet moment is not much quieter than the median, flag the cut
   for the editor instead of making it. Use hand landmarks when a browser can run them (about 0.07 s per frame on CPU here), else picture change on a crop of the lower half of the frame, so that head and caption changes count less (this fallback was not tried).
6. **Not tested**: the claim that the cut lands between signs, and any bar like the PROOF.md ones, because there is no labelled data of sign boundaries on real footage. This needs a deaf signer to mark sentence ends on 3-4 of these clips.
