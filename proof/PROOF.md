# Can signed footage be edited by its words? Written before the test ran, Dec 25, 2026

**The idea.** Hearing people cut video by editing a transcript: retakes and dead air are found for them. That needs a voice.
This does it for signing: Sign-Speak reads the footage, each line of the script gets its best take, and cuts fall where the hands rest.

**What could kill it.** The project manager's strongest attack: bad readings pick the wrong take, or cuts land in the middle of a sign.
Then it is slower than doing it by hand.

**Footage.** Five recordings, 52 script lines, 86 takes: false starts, repeats, talk that is not in the script, and a line
signed again later. Written by a separate Sonnet session. The builder has seen its counts, not the lines. Four Sign-Speak avatars
sign them (`default-male` twice, `default-female`, `v2-subject-1`, `v2-subject-2`), each recording in one go. `iris.5.gaze` reads them.
The matcher (`src/takes.js`, `src/motion.js`) was written with one trial recording (`proof/dev`) and is frozen in this commit.

**The right answer** for a line is the last take in which all of it was signed. Where takes really begin and end is worked out
separately from the tool: by how far each picture is from the avatar's neutral pose, not by movement.

**It passes if all of these hold, over the five together**
1. The right take is kept for at least 85% of the lines.
2. That is at least 25 points better than an editor that only sees pauses (it keeps the longest stretches, in order).
3. At least 90% of the cuts fall while the hands are down.
4. No more than 5 of the 52 lines end up with an unfinished take or talk that is not in the script.

Run once. Also reported, without a bar: cutting at the reader's own times, and the same with grain and sway added to the picture.

**What it can't show.** Avatars drop their hands fully between lines and sign clearly. People don't always. A pass means the
method works on clean footage, not that it works for every signer. Nobody deaf has tried it.


---

# Result: passed. Dec 25, 2026, scored with the frozen version (commit 9214a19)

| Bar, set before | Needed | Got |
|---|---|---|
| 1. The right take is kept | 85% | **52 of 52** (100%) |
| 2. Better than an editor that only sees pauses | +25 points | **+44 points** (it gets 29 of 52) |
| 3. Cuts with the hands down | 90% | **101 of 101** |
| 4. Lines that end up with an unfinished take or side talk | 5 at most | **0** |

Without a bar: cutting at the reader's own times instead would put only 38 of 103 cuts where the hands are down. With grain and sway added to the
picture: 52 of 52 lines, 99 of 99 cuts. (With the small copies in this repository instead of the original footage: 50 of 52 and 97 of 97.)

**The reading was often wrong, and it did not matter.** "Thank you for your story about your cousin before he was deaf" was still the
closest thing to its own line of the script. "We all went to the concert" was the coast. A phone number and several names came out wrong.

## How far to trust this
- **Avatars, not people.** The signer and the reader come from the same company, so the reader may find this signer easy. Hands drop
  fully between takes. Expect less with people. On seven public videos of real signers, checked by eye and without sending them anywhere,
  only 66% of the rests were found. The app therefore no longer needs rests (`src/cuts.js`), but that has not been tested on people either.
- **Two signers, not four.** `v2-subject-1` is a newer version of `default-male`, and `v2-subject-2` of `default-female`. We found that
  in Sign-Speak's documentation after writing the plan above.
- **Two recordings came late.** Their files were 363 and 501 MB and the download stalled, so three were scored first. Nothing was changed in
  between: all five numbers here come from the frozen commit.
- **Doing it by eye works too.** Afterwards, a separate AI session that was not told the answers looked at still pictures of three of the recordings and
  picked the right take for 28 of 30 lines, in 279 seconds for 321 seconds of footage. Pauses alone are a weak rival, and a person who signs
  would do well. What Handcut saves is the going through, the cutting and the captions.
- 86 takes, all written by one AI session. Nobody deaf has tried it.

## Read a second time
While filming the demo, a fresh reading of recording 4 gave line 5 an earlier take. So all five were read again, from the small copies the page uses, and
scored with the app's own code (`npm run proof:again`): **51 of 52**. The miss is line 7 of recording 2: "You lose a point if you hand it in late" was
kept instead of the later "If you turn it in late, you'll lose points". The app marked it: "you signed again after it". One right line was marked for nothing.
This was not planned before the test, so it has no pass mark.
