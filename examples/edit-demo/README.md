# Edit demo

A small video cut with an edit file: two sections, a few React shots, a video clip, an image, a voice and sounds.

```bash
pnpm install
pnpm build
cd examples/edit-demo
pnpm studio
```

The Studio opens in the Edit room. What you do there is saved in `src/edit/*.edit.json`, one line per clip.
`git checkout src/edit` brings the first version back.

Every shot is one file in `src/shots`. Double-click a clip to open its shot, where you can ask Claude Code for a change,
edit the code or change its props. A second take of `DayCounter.tsx` is `DayCounter.take2.tsx`.

Try **Captions** beside the zoom, and "Comes in with" in the settings of a clip.

The voice is a stand-in made of hums. `pnpm make-media` makes all sounds and the video clip again (needs ffmpeg).
