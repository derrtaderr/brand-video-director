# Sound design: cue list to mastered bus

`scripts/sfx.mjs` turns a cue list (`[{sound, t, gainDb}]`) and a measured library into one bus WAV. Pure logic is in `sfx-core.mjs`.

## Cue vocabulary
- **click** on cursor clicks
- **toggle** on switches
- **tick** on landings and state flips (counters, list items settling)
- **whoosh** on scene transitions
- **scan** and **power** on 3D mechanism moments
- **success** on a primary action completing
- **count** on count-ups
- **chime** on the wordmark
- **typing** under text entry

## Default gains (from the reference mix)
Range -13 to -24 dB, applied after each cue is peak-normalised to 0 dBFS. Primary clicks -13/-14, secondary clicks -19, toggle/success -15/-16, chime -16, ticks -15 to -22, whoosh -22, scan/power -24, count -20, typing -20/-22. Gains above -10 dB are rejected.

## Levels
The bus peaks around -13 dBFS (reference: -13.4). Master the final mix at -14 LUFS / -1.5 dBTP.

## Library
`sfx.mjs generate --names click,toggle --key-file <f> --out <lib>` calls ElevenLabs sound-generation (key from ELEVENLABS_API_KEY or the key file, never in code), measures each peak, regenerates once if the peak is below -20 dBFS (near-silent output), and records peaks in `<lib>/library.json`. A short tick is derived from a measured-good click or toggle when generation returns near-silence: `sfx.mjs derive --from toggle --name tick --lib <lib>` (trim 0.22 s, pitch x1.25).

## Mix
`sfx.mjs mix --cues sfx.json --lib <lib> --duration 44.5 --out sfx-bus.wav`. First stdout line is `SFX <out>: PASS|FAIL`. Cues outside 0..duration or naming an unknown sound fail before ffmpeg runs.
