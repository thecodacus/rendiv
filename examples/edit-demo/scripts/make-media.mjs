// Makes the sound and video files of this example. Needs ffmpeg.
// The voice is a stand-in: one hum per syllable, at the times written next to it.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const RATE = 44100;
const pub = new URL('../public/', import.meta.url).pathname;
const temp = mkdtempSync(join(tmpdir(), 'edit-demo-'));

function saveSound(name, seconds, sample) {
  const count = Math.round(seconds * RATE);
  const wav = Buffer.alloc(44 + count * 2);
  wav.write('RIFF', 0); wav.writeUInt32LE(36 + count * 2, 4); wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(RATE, 24); wav.writeUInt32LE(RATE * 2, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
  wav.write('data', 36); wav.writeUInt32LE(count * 2, 40);
  for (let i = 0; i < count; i++) wav.writeInt16LE(Math.round(Math.max(-1, Math.min(1, sample(i / RATE))) * 32000), 44 + i * 2);
  const file = join(temp, 'sound.wav');
  writeFileSync(file, wav);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', file, '-b:a', '96k', join(pub, name)]);
}

const syllables = (word) => Math.max(1, (word.toLowerCase().replace(/e\b/, '').match(/[aeiouy]+/g) ?? []).length);

function saveVoice(name, text) {
  let t = 0.2;
  const hums = [];
  const words = text.split(' ').map((word, w) => {
    const start = t;
    for (let i = 0; i < syllables(word); i++) {
      hums.push({ start: t, end: t + 0.17, pitch: 120 + 25 * Math.sin(w * 1.7 + i) });
      t += 0.18;
    }
    const end = t;
    t += /[.]$/.test(word) ? 0.55 : /,$/.test(word) ? 0.3 : 0.07;
    return { word, start: +start.toFixed(3), end: +end.toFixed(3) };
  });
  saveSound(`voice/${name}.mp3`, t, (s) => {
    const hum = hums.find((h) => s >= h.start && s < h.end);
    if (!hum) return 0;
    const shape = Math.sin(((s - hum.start) / (hum.end - hum.start)) * Math.PI) ** 0.6;
    const wave = [1, 0.6, 0.45, 0.2, 0.12].reduce((sum, a, i) => sum + a * Math.sin(2 * Math.PI * hum.pitch * (i + 1) * s), 0);
    return shape * wave * 0.22;
  });
  writeFileSync(join(pub, `voice/${name}.json`), `${JSON.stringify({ segments: [{ words }] }, null, 1)}\n`);
}

saveVoice('intro', 'A day on the Moon is long. Very long. From one sunrise to the next, it takes more than twenty nine of our days.');
saveVoice('why', 'That is because the Moon turns only once on every trip around the Earth. So from here, we always see the same side.');

saveSound('sounds/pop.mp3', 0.18, (t) => Math.sin(2 * Math.PI * (900 - 2600 * t) * t) * Math.exp(-t * 32) * 0.8);
let last = 0;
saveSound('sounds/whoosh.mp3', 0.5, (t) => {
  last += (Math.random() * 2 - 1 - last) * (0.03 + 0.25 * Math.sin((t / 0.5) * Math.PI));
  return last * Math.sin((t / 0.5) * Math.PI) ** 2 * 1.1;
});
const chords = [[110, 164.8, 220, 277.2], [98, 146.8, 196, 246.9], [130.8, 196, 261.6, 329.6], [98, 146.8, 220, 293.7]];
saveSound('sounds/music.mp3', 20, (t) => {
  const chord = chords[Math.floor(t / 5) % 4];
  const swell = Math.min(1, (t % 5) / 1.2, (5 - (t % 5)) / 0.6);
  return chord.reduce((sum, f, i) => sum + Math.sin(2 * Math.PI * f * t + i) + 0.5 * Math.sin(2 * Math.PI * f * 1.003 * t), 0) * 0.07 * swell;
});

// The phases of the Moon in eight seconds.
const ball = 'st(0,(X-W/2)/150);st(1,(Y-H/2)/150);st(2,1-ld(0)*ld(0)-ld(1)*ld(1));'
  + 'if(gt(ld(2),0),24+200*max(0,ld(0)*sin(2*PI*T/8)-sqrt(ld(2))*cos(2*PI*T/8))*(0.85+0.15*sin(ld(0)*9+3*ld(1))*cos(ld(1)*7)),16)';
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=black:s=640x360:r=30:d=8',
  '-vf', `geq=lum='${ball}':cb=128:cr=128,scale=1280:720`, '-c:v', 'libx264', '-crf', '24', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', join(pub, 'footage/phases.mp4')]);

rmSync(temp, { recursive: true });
