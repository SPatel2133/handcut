# Handcut

**Edit signed video by its words.** Film your script in one go, mistakes and all. Handcut finds each line you signed, keeps the last complete
take, marks what it isn't sure of, and leaves every other take one click away. Then it exports the video, captioned in your own words.

![Handcut with a recipe signed in ASL: eight script lines, each with its clip, and a strip showing which parts of the footage were kept](media/handcut.png)

**[Try it](https://spatel2133.github.io/handcut/)** in Chrome. Six sample recordings are built in. No account, no key. Or run it yourself. There is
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

- **Film in one go.** False starts, repeats and "wait, my dog jumped up" are left out. Nothing is deleted: every left-out part is listed with
  the reason, one click from coming back.
- **Edit like a page.** Each line of the script is a row with its own clip. Move a row and the video follows. Pick another take. Sign one line
  again and it drops into place.
- **Captions are yours.** They come from your script, timed by the same step that finds the clips, and by default sit below the picture, off the
  hands. The machine's reading is shown apart, in grey, as a guess. It never becomes a caption unless you accept it.
- **No script?** Then the lines come from what was read, with repeats folded together, and wait for you to correct them. This is rougher: on four
  recordings it found 9, 12, 12 and 13 lines where there were 9, 11, 12 and 12 (side remarks counted as lines).
- **Export** an MP4, SRT or VTT. Cutting happens on your own computer, exact to one frame.

## Does it work?

On recordings of an AI avatar, yes. We had one session write five messy recordings that the builder had not seen (52 lines, 86 takes), set
the pass marks first, and ran it once.

| | Needed | Got |
|---|---|---|
| The last complete take is kept | 45 of 52 lines | **52 of 52** |
| The same, with the footage read a second time | | 51 of 52 |
| The same, if you only look at pauses | | 29 of 52 |
| The same, [by eye](proof/by-eye/HOW.md) from still pictures, on three of the five | | 28 of 30 |
| Cuts that fall while the hands are down | 91 of 101 | **101 of 101** |

**Readings vary.** The second time, one line got an earlier take, and Handcut marked that line as worth checking.

Going through the footage by eye is the honest rival, and it works. It took another AI session almost as long as the footage itself, without making a
single cut or caption. Handcut takes that work away: while we filmed the demo, 1 minute 48 of new footage
was cut and captioned 73 seconds after it was dropped in, most of that waiting for the reading. It doesn't claim to see more than a person who signs.

**Don't read too much into 52 of 52.** The footage is clean. Simply counting shared words gets 57 of 60 lines on it (these five recordings and
the one it was built with), where Handcut gets 60. A session whose only job was to break the matching added reading mistakes on purpose: with
about 46% of the words read wrong, Handcut still gets 81% of the lines, and it goes down from there. It then marks about three quarters of its wrong picks as worth checking. Before that
session it marked almost none. The price: it also marks about one right line in ten when the reading is that poor. And with a poor reader it is only a
few points better than counting shared words. All of it is in [proof/stress/STRESS.md](proof/stress/STRESS.md).

The reading was often wrong here too. "Hand in your story on Friday before the lunch bell" was read as "Thank you for your story about your cousin
before he was deaf". That is still closer to its own line than to any other, and Handcut needs no more. **The AI finds footage. It never
speaks for the signer.**

Check it yourself, it takes seconds: `npm run proof` (needs [ffmpeg](https://ffmpeg.org)), and `npm run proof:again` for the second reading (needs nothing). The recordings are also in the page, raw footage included. The rules, the result and its limits are
in [proof/PROOF.md](proof/PROOF.md).

## Limits: what we don't know, and what it gets wrong

- **No deaf person has tried Handcut yet.** This matters more than any number above.
- **It has only read avatars.** They sign clearly and drop their hands between lines, and the avatar and the reader come from the same company. People
  will be read less well. In an earlier test of ours, with longer and freer sentences, only
  [14 of 60 readings](proof/LONG-SENTENCES.md) were good enough to act on.
- **Real hands rest less clearly.** In [seven public videos of real signers](proof/REAL-SIGNERS.md) (six in ASL, one in Dutch Sign Language), an AI session marked
  32 rests by eye, and only 21 of them were found. (It was shown still pictures. The videos
  were not sent to Sign-Speak.) So
  Handcut looks for the quietest moment near the reader's boundary, and marks the cuts it isn't sure of.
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
3. **Match.** Each piece is compared with every script line. Rare words count more, and the share of a line that was signed tells a false start from a
   whole take ([src/takes.js](src/takes.js)).
4. **Keep** the last complete take of each line. People stop when they are happy with it. Whether a take is *good* is for the signer to judge.
5. **Export** in the browser with WebCodecs ([src/export.js](src/export.js)).

Plain JavaScript, no framework, no build step. The one library is [mediabunny](https://mediabunny.dev) (MPL-2.0), which reads and writes MP4.

`npm test` runs the tests. They need Chrome and ffmpeg.

## Made for Sign-Speak's IRIS 5 Hackathon

Everything here was made for it, from Dec 24, 2026. Sign-Speak also made the sample footage: `slg.3.md` signs the messy scripts. Written with AI coding
agents (Claude), with Gemini as project manager. MIT licence.
