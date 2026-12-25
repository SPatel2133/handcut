# Handcut

**Edit signed video by its words.** Film your script in one go, mistakes and all. Handcut looks for each line in the footage, keeps
what it takes for the last complete take, and leaves every other take one click away. You check, change what you like, and export the video, captioned in
your own words.

![Handcut with a recipe signed in ASL: eight script lines, each with its clip, and a strip showing which parts of the footage were kept](media/handcut.png)

**[Try it](https://spatel2133.github.io/handcut/)** in Chrome, or **[watch the film](https://youtu.be/CY3lUjW5-qU)** (2:20, no sound, captioned). Eleven sample recordings are built in. No account, no key. Or run it yourself. There is
nothing to install but Node 22:

```
npm start
```

## Why

People who talk can cut a video by deleting words from its transcript. Descript, Premiere and CapCut do that, and cut the pauses too. All
of it listens for a voice. Signed footage has none, so people who sign do this by hand.

> "Auto-captions work well for spoken language, so hearing people have it easier, but for us Deafies, it's a time-consuming, manual process."
> [A deaf creator on r/deaf](https://www.reddit.com/r/deaf/comments/1j5c23q/deaf_content_creators_easier_way_to_add_closed/)

> "10 minute video takes an hour to caption." [Someone who does it for a living](https://www.reddit.com/r/deaf/comments/1ym5a5h/looking_for_a_deafhoh_video_editor_or_someone/)

> "Sign language, in my opinion, is the most unforgiving language to edit." [Toj Mora, Deaf film editor](https://cinemontage.org/now-hear-this-how-toj-mora-and-other-deaf-editors-are-giving-hollywood-a-new-lens/)

A team of mostly deaf and hard of hearing researchers [estimated it](https://arxiv.org/html/2505.01030v1) for one 15-minute video: 2.5 person-hours to film
clean ASL, and an hour to line up the captions.

**Couldn't they just type?** They do. The script is typed. Typing doesn't cut footage.

## What you can do

- **Film in one go.** False starts, repeats and "wait, my dog jumped up" are meant to be left out. Nothing is deleted: every left-out part is listed with
  the reason, one click from coming back.
- **Edit like a page.** Each line of the script is a row with its own clip. Move a row and the video follows. Pick another take. Sign one line
  again and it drops into place.
- **Captions are yours.** They come from your script, timed by the same step that finds the clips, and by default sit below the picture, off the
  hands. The machine's reading is shown apart, in grey, as a guess. It never becomes a caption unless you accept it.
- **No script?** Then the lines come from what was read, with repeats folded together, and wait for you to correct them. It finds the
  right number of lines on five of our six easy recordings. On the four hard ones it finds 10 to 15 where there are 11 (side remarks count as lines).
- **Export** an MP4, SRT or VTT. Cutting happens on your own computer, exact to one frame.

## Does it work?

On recordings of AI avatars, mostly. We tested it three times, each time on recordings the builder had not seen, with the pass marks set first and one try each.
In every test, "right" means that the last complete take of a line was kept. The scores are from the day each test was new.

| Test | Right take kept | Needed | Counting shared words | Pauses only |
|---|---|---|---|---|
| 1. Easy: wordings close to the script | **52 of 52** | 45 | 48 | 29 |
| 2. Hard: written by another AI to trip it up | **23 of 40, failed** | 34 | 19 | 9 |
| 3. Hard again: new recordings, after a rewrite | **43 of 50** | 43 | 28 | 11 |

The matching from before the rewrite gets 28 of 50 on the third test. Today's matching gets 51 of 52 on the first and 39 of 40 on the second, but those
two were used to improve it, so only the third says how good it is.

**The first test was too easy, and the second showed it.** Handcut compared words. But nobody signs a script word for word, and ASL isn't English: "Building
rent and electricity take up almost half of our yearly income" was signed as "Nearly fifty percent of all money coming in each season pays for our lease and
power bills". So we rewrote the matching. It now compares meaning, reads numbers in any form and follows the order of the script.
That has a price: when we shuffle the lines of the scripts, it gets 85% right, where the old matching got nearly all.

**The third test passed on takes and failed on warnings.** Handcut should mark the lines it may have got wrong. It marked 3 of the 7 wrong ones (we had asked
for 5), and 11 of the 43 right ones (we had allowed 10). So look through the takes yourself. They are all there, one click away, and about one line in seven needs it.

In the first test, 101 of 101 cuts fell while the hands were down. Going through the footage by eye is the honest rival, and it works:
[an AI session](proof/by-eye/HOW.md) got 28 of 30 lines right that way, in almost the time the footage takes to play, without making a cut or a
caption. Handcut does the first pass: in [three runs](proof/speed.json), 1 minute 48 of new footage was cut and captioned about 70 seconds after it was dropped in,
most of that waiting for the reading. It doesn't claim to see more than a person who signs.

The reading can be badly wrong and still do its job. "Hand in your story on Friday before the lunch bell" was read as "Thank you for your story about your cousin
before he was deaf", and that is still closer to its own line than to any other. **The AI finds footage. It never speaks for the signer.**

Check it yourself: `npm run proof` scores the recordings of all three tests with today's code, in a second, and needs only Node. (The first test's cuts:
`npm run proof:cuts`, which needs ffmpeg. The scores of the day are in the files below.) The recordings of all three tests but the second are samples in the page, raw
footage and mistakes included. The rules, results and misses: [first](proof/PROOF.md), [second](proof/second/TEST.md), [third](proof/third/TEST.md). A session whose
only job was to break the matching wrote [STRESS.md](proof/stress/STRESS.md).

## Limits: what we don't know, and what it gets wrong

- **No deaf person has tried Handcut yet.** This matters more than any number above.
- **It doesn't always know when it is wrong.** See the third test above.
- **It has only read avatars.** They sign clearly and drop their hands between lines, and the avatar and the reader come from the same company. People
  will be read less well. In an earlier test of ours, with longer and freer sentences, only
  [14 of 60 readings](proof/LONG-SENTENCES.md) were good enough to act on.
- **Real hands rest less clearly.** In [seven public videos of real signers](proof/REAL-SIGNERS.md) (six in ASL, one in Dutch Sign Language), an AI session marked
  32 rests by eye, and only 21 of them were found. (It was shown still pictures. The videos
  were not sent to Sign-Speak.) So
  Handcut looks for the quietest moment near the reader's boundary, and marks cuts with no clearly quiet moment.
- **People name captions first.** Those we found complain about captions and hand work. Nobody we found said that picking takes is their main problem.
- **A cut can be clean and still wrong.** Facial expression, eye gaze and flow across a cut need a signer's eye. Handcut does the first pass, and you decide.
- **It starts from written English.** Many people compose in ASL and never write a script. Without one Handcut is rougher, see above.
- ASL and English only, as long as the reader is.

## Use your own footage

The public page only has the samples, because Sign-Speak must approve any public page that collects signing. On your own computer, with
your own [Sign-Speak key](https://docs.sign-speak.com):

```
git clone https://github.com/SPatel2133/handcut && cd handcut
SIGN_SPEAK_API_KEY=... npm start        # Node 22, nothing to install, then open http://127.0.0.1:4321
```

A small copy of the footage goes to Sign-Speak to be read and is deleted there afterwards. Everybody in the video has to agree to that. The key
stays in the server and never reaches the page.

## How it works

1. **Read.** Sign-Speak's `iris.5.gaze` turns the footage into short pieces of English with times.
2. **Cut.** Each boundary moves to the moment nearby when the hands are quietest ([src/cuts.js](src/cuts.js)).
3. **Match.** Each piece is compared with every script line, by meaning, spelling and numbers ([src/words.js](src/words.js)). Then all pieces are placed at
   once, along the path through the script that fits best as a whole: people repeat a line, go on, and sometimes go back ([src/takes.js](src/takes.js)).
4. **Keep** the last complete take of each line. People stop when they are happy with it. Whether a take is *good* is for the signer to judge.
5. **Export** in the browser with WebCodecs ([src/export.js](src/export.js)).

Plain JavaScript, no framework, no build step. It uses one library, [mediabunny](https://mediabunny.dev) (MPL-2.0), which reads and writes MP4, and one table of word
meanings, [potion-base-8M](https://huggingface.co/minishlab/potion-base-8M) (MIT), shrunk from 30 MB to 4 MB. Matching happens in the page. Nothing but the footage goes to Sign-Speak.

`npm test` runs the tests. They need Chrome and ffmpeg.

## Made for Sign-Speak's IRIS 5 Hackathon

Everything here was made for it, from Dec 24, 2026. Sign-Speak also made the sample footage: `slg.3.md` signs the messy scripts. Written with AI coding
agents (Claude), with Gemini as project manager. MIT licence.
