# Boards — {{slug}}

Placeholder boards for `templates/explainer-16x9/index.html`. This is the table the motion
critic was run against when the template was verified; copy it to
`video-work/<slug>/boards.md` and rewrite the Content column for your piece. Keep the rule
names unless you also change the stamps (`data-rule`) and tweens in the composition, and run
the coverage rule against your ledger before you keep them (it needs two names the brand's
last two videos did not use).

Rows 3 and 7 are an example placement for 3D. Your piece's visual concept (`concept.md`,
SKILL.md stage 1b) decides whether there is any 3D, where it goes and what it shows; move or
delete those rows to match it.

Runtime 44.5s, 1920×1080, 30fps. VO placed at the caption offsets; captions burned in.

| # | Start | Role | Content | Camera | Entrance | State change | Transition out |
|---|---|---|---|---|---|---|---|
| 1 | 0.0s | setup | [ui] Headline "{{Your system is a step behind.}}" held outside the camera; a data card with five rows; a clock in the bar flips once. VO 0.35s. | coordinate-target-zoom | press-release-spring | discrete-text-sequence | push-slide |
| 2 | 3.95s | turn | [ui] The old way: a system card whose load meter climbs (one `--load` tween) while each row's value flips past its threshold; beside it a job card types two commands. VO 4.5s. | multi-phase-camera | press-release-spring | control-target-sync | blur-crossfade |
| 3 | 9.2s | mechanism | 3D clip (assets/PLACEHOLDER-3d-a.mp4, 9.4s) under four 2D labels that come and go one at a time. Dip through the canvas in and out. VO 9.5s. | camera-journey | depth-of-field-blur | none | crossfade |
| 4 | 18.5s | step 1 → therefore | [ui] App shell: the cursor picks an option (it turns on), three items check, one setting toggles and its value flips. VO 18.9s. | camera-cursor-tracking | grid-card-assemble | cursor-ui-demo | push-slide |
| 5 | 25.85s | step 3 → therefore | [ui] The cursor presses the button (it morphs to Running), rows flip to Live, three targets land, one proof line. VO 26.2s. | coordinate-target-zoom | press-release-spring | cta-morph-press | zoom-through |
| 6 | 32.4s | evidence | Slammed claim and contrast; supporting tiles are texture, the hero tile's number counts up. VO 32.7s. | coordinate-target-zoom | kinetic-beat-slam | dataviz-countup | crossfade |
| 7 | 35.5s | resolve (payoff) | 3D clip (assets/PLACEHOLDER-3d-b.mp4, 4.5s), camera pulls back; a four-label legend assembles from depth. VO 35.8s. | zoom-out-workspace-reveal | depth-scatter-assemble | none | blur-crossfade |
| 8 | 39.6s | thesis | Brand shapes, wordmark assembles, one line, CTA and URL. Animates from 40.0s, after beat 7 has left. Holds to 44.5s. | multi-phase-camera | logo-assemble-lockup | none | cut |

**Story spine.** setup BUT (the old way hurts) THEREFORE (the mechanism, 3D) THEREFORE
(step 1 and 2) THEREFORE (step 3, it runs) evidence THEREFORE (it runs on its own) → thesis.

**Data notes.** Every value in the template is placeholder UI state, not a claim. Replace
each with a number from the brand's own material or note it here as illustrative.
