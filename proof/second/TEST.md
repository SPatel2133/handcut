# Second test: another author, nastier recordings. Written before any of it existed, Dec 25, 2026

**Why.** The first test was easy: simple word counting does nearly as well on it. A comparison with winners of another competition put our
evidence below theirs for that reason.

**What is new**
- Written by another AI (Gemini, not Claude), which has not seen the matcher or the first recordings.
- Traps on purpose: tries given up near the end of a line, pairs of lines that differ in one word, long sentences of 14 to 20 words, lines
  signed again much later, wordings far from the script, side talk that uses words from the script, names and numbers.
- One signer that was in no earlier test (`v2-subject-3`), besides the two known ones.
- Everything goes the app's way: a small copy, uploaded, read by `iris.5.gaze`, then `findClips` and `createProject`. The code is frozen in the commit
  that adds this file.

**Right** means what it meant before: the last take in which the whole line was signed. Where takes begin and end comes from the movement of the
avatar's hands, counted from the footage. If the count differs from the number of takes, that recording is looked at by eye, and this is reported.

**It passes if both hold, over all four recordings**
1. The right take is kept for at least **85%** of the lines.
2. Of the lines that are wrong, at least **two in three** are marked or visibly empty.

Also reported, without a bar: right lines marked for nothing, simple word counting on the same readings, and pauses only.

Run once. The result goes below, pass or fail, and into the README.

---

# Result: FAILED. Dec 25, 2026, scored once with the frozen version (commit 96ab5ff)

| Bar, set before | Needed | Got |
|---|---|---|
| 1. The right take is kept | 34 of 40 (85%) | **23 of 40** (58%), failed |
| 2. Wrong lines that are marked or visibly empty | two in three | 13 of 17, passed |

Right lines marked for nothing: 13 of 23, far too many. The rivals on the same readings: counting shared words 19 of 40, pauses only 9 of 40.
By recording: 7, 7, 3 and 6 of 10. Every line is in [result.txt](result.txt).

**Why it failed**
- **Other words, same meaning.** "Building rent and electricity take up almost half of our yearly income" was signed as "nearly fifty percent of all money
  coming in pays for our lease and power bills". Handcut compares words, not meaning, so eight lines got no take at all. That matters beyond this
  test: ASL is not English, so what comes back from a real signer will hardly ever have the words of the script.
- **Tries given up near the end** were taken for complete ones four times.
- The first test hid both. Its wordings stayed close to the script, and its false starts were short.
