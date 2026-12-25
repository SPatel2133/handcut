# Third test: the rewritten matcher. Written before anyone here saw the recordings, Dec 25, 2026

**Why.** The second test failed, 23 of 40. Handcut compared words and not meaning. It has been rewritten since: it compares meaning with a small open
word table (`src/meaning.js`), reads numbers in every form, follows the order of the script, and judges by length and content whether a
take is complete. That was done with the recordings of the first and second test, so those can't show whether it works.

**The recordings.** Five new ones, 50 script lines. Same brief as the second test, word for word, traps included, other topics. Two are written by
Gemini, three by a Claude Sonnet session. None of the authors saw the matcher or the other recordings. They were made while the matcher was being
rewritten, and kept outside the project. The builder has seen only how many takes and traps they have. Avatars: `default-male` three times,
`default-female` twice. They go the app's way: a small copy, uploaded, read by `iris.5.gaze`, then `findClips` and `createProject`. The code is frozen in the
commit that adds this file.

**It passes if all three hold, over the five recordings**
1. The right take is kept for at least **85%** of the lines: 43 of 50.
2. Of the lines that are wrong, at least **two in three** are marked or visibly empty.
3. At most **one in four** right lines is marked for nothing. (New: the second test marked half of them.)

"Right" means what it meant before: the last take in which the whole line was signed. Also reported: shared words, and pauses only.

Run once. The result goes below, pass or fail, and into the README.
