# Stress test of the matching, Dec 25, 2026

`node proof/stress/run.mjs` prints all the tables, about 40 s, no API. `SRC=folder` runs them on another copy of `src/`.
**The tables below are from that session, about the matching as it was then.** It was rewritten the same night, after the second test
failed. With today's code (the script prints it all): 97% right as read, 92% at 37% word errors, 86% at 46%, 76% at 62%. Of the wrong clips shown,
about 80% to 90% are marked here. On new recordings it was only 3 of 7 (../third/TEST.md), so don't trust the higher number.
Six recordings (`dev`, `test-1` to `test-5`, 60 lines), 20 fixed seeds per level, the app's own path (`findClips`, `createProject`, `problems`).

## In short

- **The 60 of 60 is real but easy.** 52 of 52 on the five test recordings, 8 of 8 on `dev`.
- **It drops under 85% at about 45% word errors** (the recordings start at 26%).
- **The app doesn't know when it picks the wrong take.** With clear pauses, 0 to 14% of wrong clips are flagged up to strength 0.4.
  With no clear pause, every line is flagged, so the flag says nothing.
- A small patch raises that to about 70 to 80%. It changes flags only, never which take is kept.

## What is misleading about 52 of 52

- Plain word overlap, with no weights or fuzzy words, gets 57 of 60 (95%). The pass bar compared only against pauses (33 of 60).
  Most of the score is the footage being easy, not the matcher being clever.
- 27 of the 60 lines had only one take, so there was nothing to choose. Retaken lines: 33 of 33.
- `proof/score.mjs` scores `stretches` (rests), but the app cuts with `findClips`. Through the app's path it is also 60 of 60.
- Not cheating: shuffled readings 7%, empty readings 0%, another script 2%, script lines in random order 99%.
  Order alone, even knowing where every take starts, gets 53%.

## A poor reader

Strength p applies all faults at once: names and numbers p, words dropped or swapped p/2, half sentences lost p/2, nonsense p/3,
whole segments lost p/5, false start merged with retake p/2, takes split p/4, times moved by up to p seconds.
"Clean" means the right take with nothing of another take in it. Word errors are against what was signed.

| p | word errors | app | clean | plain overlap | pauses only |
|---|---|---|---|---|---|
| 0 | 26% | 100% | 100% | 95% | 55% |
| 0.05 | 32% | 95% | 94% | 91% | 55% |
| 0.1 | 37% | 90% | 87% | 88% | 55% |
| 0.15 | 41% | 87% | 81% | 84% | 55% |
| 0.2 | 46% | **81%** | 74% | 79% | 55% |
| 0.3 | 55% | 74% | 64% | 72% | 55% |
| 0.4 | 62% | 67% | 55% | 61% | 55% |
| 0.6 | 73% | 52% | 39% | 49% | 55% |
| 0.8 | 81% | 39% | 26% | 32% | 55% |

With the motion buried in noise (no clear pause) the app column is the same, and pauses only falls to 7%.
The app is only a few points better than plain overlap at every level.

One fault at a time (app, right takes):

| fault | 0.1 | 0.2 | 0.3 | 0.5 | 0.7 |
|---|---|---|---|---|---|
| whole segment lost | 91% | 81% | 71% | 52% | 31% |
| segment read as nonsense | 91% | 82% | 74% | 52% | 32% |
| wrong words | 95% | 93% | 87% | 75% | 56% |
| words dropped | 96% | 94% | 89% | 82% | 72% |
| half a sentence lost | 97% | 95% | 94% | 89% | 87% |
| false start merged with retake | 99% | 98% | 97% | 96% | 94% |
| one take split in two | 100% | 99% | 99% | 97% | 97% |
| names and numbers | 100% | 100% | 99% | 99% | 98% |
| times moved (seconds) | 100% | 100% | 100% | 100% | 100% |

Losing whole sentences is what hurts: under 85% once about one segment in six is unusable. In an earlier test, with longer and
freer sentences signed by an avatar, only 14 of 60 readings were usable. At anything near that rate this method does not work, and nobody has
measured the rate for real people here.

## Does the app know?

`take.sure` only says the cuts fell in quiet moments. The matcher's own margin is thrown away in `project.js` (it was a weak signal
anyway). `unfinished` can't fire on a fresh project, because the kept take always passes the same 80% rule.
A line left with no take is visible. The danger is a wrong clip shown with no mark.

With the patch: a new flag, "Check this take: you signed again after it". It fires when a stretch at least 60% as long as the kept take
comes later and was not used (read as the same line, or placed nowhere before the next line starts).

| p | wrong clips shown | flagged before → after | right lines flagged before → after |
|---|---|---|---|
| 0 | 0 | - | 7% → 7% |
| 0.05 | 43 | 2% → 81% | 7% → 9% |
| 0.1 | 86 | 0% → 81% | 9% → 13% |
| 0.2 | 146 | 6% → 73% | 12% → 20% |
| 0.3 | 185 | 14% → 70% | 15% → 26% |
| 0.6 | 249 | 24% → 70% | 22% → 43% |

Not used for tuning (`test-3` to `test-5`, seeds 101 to 120; the 60% and the rule were chosen on `dev`, `test-1`, `test-2`):

| p | wrong clips shown | flagged before → after | right lines flagged before → after |
|---|---|---|---|
| 0.1 | 36 | 6% → 97% | 6% → 9% |
| 0.2 | 61 | 8% → 82% | 8% → 14% |
| 0.3 | 110 | 12% → 81% | 10% → 19% |

New cases written before the patch was run (`cases-heldout.json`): wrong picks flagged went from 0 of 4 to 3 of 4. The missed one is a
retake the reader never heard, which the case builder made very short. **Cost:** in the case with long side talk after good takes, all
3 right lines are flagged.

The patch is in the app now. The proof still says 100%. It does not fix the "Check this cut" flag covering every line when there is no clear
pause.

## Harder scripts (`cases.json`, synthetic, no reader faults added)

| case | right | what goes wrong |
|---|---|---|
| near-identical lines, one word misread | 2 of 4 | "salt" read as "sugar": line 1 gets the salt take, **silently** |
| near-identical lines, read well | 3 of 3 | |
| same line twice on purpose | 4 of 4 | |
| very short lines | 4 of 6 | "Let's begin" read "Start now", "Goodbye" read "Bye": left empty |
| wording changed a lot | 0 of 4 | all left empty (visible) |
| two lines, no pause | 4 of 4 | all flagged "check this cut" |
| two lines, no pause, one segment | 1 of 4 | lines lost; line 3 shows both sentences, **silently** |
| retakes out of order | 2 of 4 | a later retake read slightly worse loses to the old one; silent before, flagged after |
| last try abandoned near the end | 2 of 3 | the abandoned take is kept, **silently**, also after the patch |
| 40 lines | 40 of 40 | |

The patch was not held out from these: the rule also looks at later takes of the same line anywhere, chosen with the
out-of-order case in view.

## Limits

The faults are made up, not measured from a poor reader, and the footage is still avatars. Nobody deaf has tried it.
