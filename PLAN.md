# Handcut: edit signed video like a page of text

**One sentence.** People who talk can cut a video by deleting words from its transcript. Handcut gives that to people who sign.

**Who.** Anyone who signs on camera: creators, teachers, students, deaf organisations, translators.

**What it does.** You film your script in one go, mistakes and all. Sign-Speak reads the signing. Handcut turns the footage into a page:
one row per line of your script, each row showing the real clip. Retakes are grouped and the last complete one is kept. False starts and
side talk are left out, and can be put back. Reorder a line and the video follows. Sign one line again and it drops into place. Export the
video with captions in **your** words.

**Three rules that decide every question**
1. **The AI finds, it never speaks.** Its reading is only used to find footage. It never becomes a caption unless the author accepts it, and
   nothing here ever makes a signer say something they did not sign.
2. **Never lose footage.** Everything left out is visible, with the reason, and one click away.
3. **The signing is the content.** Video is large, hands are never covered (captions go *below* the picture by default), nothing depends on sound.

**Why "just type it" is no answer.** They do type: the script. Typing doesn't cut footage.

## What is proven (proof/PROOF.md)
Matching takes to lines works on avatar footage although the reading has mistakes. On real people the hands rest less clearly: only 66% of rests
were found (`../evidence/real-signers-rests.md`). So cuts must not depend on finding a rest: take the boundary from the reader's times, then
move it to the quietest moment within half a second.

## Shape
A static page, plain JavaScript modules, no build step, no framework, no CDN. A small Node server (no packages) holds the API key for reading
new footage. Without the server, the page still works fully on the built-in sample. Chrome first; say clearly what a browser lacks.

```
index.html  style.css  app.js        the page                         (UI builder)
src/project.js                       the document: pure state         (engine builder)
src/cuts.js  src/takes.js  src/motion.js                              (engine builder)
src/read.js  src/record.js  server.mjs  src/export.js                 (footage builder)
sample/footage.mp4  sample/sample.json                                (already made)
test/*.test.mjs                      `npm test` runs all              (each builder: own tests)
```
`proof/` is frozen. Do not edit anything in it, nor change what `src/motion.js` and `src/takes.js` return for the proof
(`node proof/score.mjs proof/dev proof/test-1 proof/test-3 proof/test-5` must still say 100%).

## Contracts (change them only by telling the lead)

```js
// src/cuts.js
findClips({ motion /* number[] from motion.js change() */, fps, seconds, segments /* [{start,end,text}] from the reader */ })
  -> [{ start, end, text, sure /* false when a cut had no clearly quiet moment */ }]     // in time order, not overlapping

// src/takes.js   (exists: arrange(script: string[], clips) -> { takes: [{...clip, line /* -1 = none */, cover, fit, sure}], kept: number[] })
guessScript(clips) -> string[]     // no script given: one line per thing that was signed, retakes and false starts folded together

// src/project.js   every action returns a NEW project; nothing is mutated
createProject({ name, script: string[] | null, sourceId, seconds, clips }) -> project
project = { version: 1, name, scripted: boolean,
  sources: [{ id, name, seconds }],
  takes:   [{ id, sourceId, start, end, read, lineId | null, complete: boolean, sure: boolean }],
  lines:   [{ id, text, takeId | null, accepted: boolean /* false = the text is still the AI's reading */ }] }   // order of the finished video
setText(p, lineId, text)  chooseTake(p, lineId, takeId)  moveLine(p, lineId, toIndex)  removeLine(p, lineId)
addLine(p, toIndex, text)  putBack(p, takeId, toIndex) /* a left-out take becomes its own line */
trim(p, takeId, start, end)  splitTake(p, takeId, atSeconds)  addTakes(p, lineId, sourceId, seconds, clips) /* signed again: best new take is kept */
leftOut(p) -> [{ take, why: "unfinished" | "earlier take" | "not in the script" | "line removed" }]
lengths(p) -> { filmed, cut }       // seconds
toClips(p) -> [{ sourceId, start, end, caption }]      // lines with a take, in order; caption is "" while not accepted
problems(p) -> [{ lineId, kind: "no take" | "unfinished" | "unsure" | "caption not checked" }]
createHistory(p) -> { now(), do(fn), undo(), redo(), canUndo(), canRedo() }
save(p) -> string,  load(string) -> project (throws a readable error on a bad file)

// src/read.js   (browser)
measure(file, { onProgress, signal }) -> { motion, fps, seconds, width, height }           // on this computer, nothing is sent
readSigning(file, { onProgress(stage, share), signal }) -> segments                        // makes a small copy (at most 720 high), sends it to ./api/read
canRead() -> Promise<boolean>        // is the server there, and does it have a key?

// src/record.js   (browser)
openCamera(videoElement) -> { record({ seconds of countdown }) -> { stop() -> Promise<File> }, close() }

// server.mjs   127.0.0.1 only. The key comes from SIGN_SPEAK_API_KEY or ~/.config/sign-speak/env, is never logged, never sent to the page.
GET  /api/ready        -> { reader: true | false }
POST /api/read         (video bytes, at most 500 MB) -> { id }
GET  /api/read/:id     -> { status: "working" | "done" | "failed", segments?, error? }
DELETE /api/read/:id   -> stops the job and deletes the uploaded copy at Sign-Speak. The copy is also deleted when reading is done.

// src/export.js  (exists, one file) becomes
exportVideo(files /* Map sourceId -> File|Blob, or one File */, clips /* from toClips */, { captions: "below" | "burned" | "none", onProgress, signal }) -> Blob
toSRT(clips)  toVTT(clips)
```

`sample/sample.json` = `{ name, script, seconds, fps, motion, segments, note }`, made from `proof/dev`.

## Terms we must keep
- Sign-Speak must approve in writing any public page that collects people's signing. So the public page runs the sample only; reading your own
  footage works when you run Handcut on your own computer with your own key.
- Whoever uploads promises that everybody in the video agreed. Say so in one line before the first upload.
- The sample's signer is an AI avatar. Always labelled. We never claim that deaf people tested or approved this.

## Code style
Short, plain, readable. Few comments, only the why. No dead code, no TODOs, no invented numbers in the interface.
