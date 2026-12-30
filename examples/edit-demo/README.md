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

The voice is a stand-in made of hums. `pnpm make-media` makes all sounds and the video clip again (needs ffmpeg).
