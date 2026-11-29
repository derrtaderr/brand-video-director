# Sound design: cue list to mastered bus

`scripts/sfx.mjs` turns a cue list (`[{sound, t, gainDb}]`) and a measured library into one bus WAV. Pure logic is in `sfx-core.mjs`.

## The palette (a ~45 s explainer)
6-9 sounds in all (`sfx.mjs mix` warns outside 6-9 per 45 s, scaled to the runtime). Sound goes
on motion (a click landing, a scene changing, a settle), never on every graphic. Every tonal
sound is generated in the music's key. Never plain sine beeps.
- **tick** (3-4): soft-attack UI ticks pitched to the key, on clicks and state changes landing
- **whoosh** (1-2): airy whooshes, on scene changes only
- **swell** (1): one tuned pad swell into the 3D beat
- **bloom** (1): one soft low bloom at the payoff
- **chime** (1): a two-note rising chime (root then fifth, from the motif) on the logo

Older libraries may hold click, toggle and scan; they still mix, but new pieces generate the palette.

## Default gains
Applied after each cue is peak-normalised to 0 dBFS. Ticks -15 to -20, whoosh -22, swell -20,
bloom -18, chime -16. Gains above -10 dB are rejected. `mix.mjs` then sets the whole bus so its
peaks sit 8 dB under the VO peaks (6-10 is the range), so these are the balance inside the bus.

## Levels
The bus peaks around -13 dBFS (reference: -13.4). Master the final mix at -14 LUFS / -1.5 dBTP.

## Library
`sfx.mjs generate --names tick,whoosh,swell,bloom,chime --key "D major" --key-file <f> --out <lib>`
calls ElevenLabs sound-generation (key from ELEVENLABS_API_KEY or the key file, never in code)
with the palette prompts, each carrying the music key. A palette sound without `--key` is refused.
Each result is measured twice: its peak (below -20 dBFS is near-silent) and its loudest 400 ms
(EBU momentary; below -40 LUFS is near-silent even when one stray sample passes the peak). A
near-silent result is regenerated once, then recorded `usable: false` and refused by `mix`. A
short tick can be derived from a measured-good sound: `sfx.mjs derive --from <sound> --name tick
--lib <lib>` (trim 0.22 s, pitch x1.25).

## Mix
`sfx.mjs mix --cues sfx.json --lib <lib> --duration 44.5 --out sfx-bus.wav`. First stdout line is `SFX <out>: PASS|FAIL`. Cues outside 0..duration or naming an unknown sound fail before ffmpeg runs.
