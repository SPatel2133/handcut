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
