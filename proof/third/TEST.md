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

---

# Result, Dec 25, 2026, scored once with the frozen version (commit 6d43a0b): picking passed, warning failed

| Bar, set before | Needed | Got |
|---|---|---|
| 1. The right take is kept | 43 of 50 | **43 of 50** (86%), passed, with nothing to spare |
| 2. Wrong lines that are marked or visibly empty | 5 of 7 | **3 of 7**, failed |
| 3. Right lines marked for nothing | 10 of 43 at most | **11 of 43**, failed |

The rivals on the same readings: counting shared words 28 of 50, pauses only 11 of 50. By recording: 8, 8, 10, 9 and 8 of 10. Every miss is in
[result.txt](result.txt).

**So it needed all three, and the test as a whole is not passed.** Handcut now finds the right take far more often than it did, and it does not reliably
know when it is wrong. We did not change the warnings and score again: that would be fitting them to this test.

**The seven misses**
- Twice a try that was given up near its end was kept (b8, e10). The reader finished the sentence by itself, so the words give no sign.
- Three times a line signed again later, in very different words, was not recognised as that line (a2, d4, e2). The take that was kept instead is a
  complete, earlier one.
- Twice a take was kept that belongs to another line or is side talk (a8, b6). Both were marked.
