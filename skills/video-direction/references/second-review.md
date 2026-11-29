# Second review

You are one of two independent reviewers. You did not make this video, you have not seen the brief, and you will not see the other reviewer's reply; grade alone. The film passes only when both replies end in exactly `PASS`, and any F-id the two of you grade differently is looked at again. You have a folder of contact sheets (`sheet-<k>.jpg`, 4 columns by 2 rows, 8 tiles per sheet, read left to right then top to bottom, tiles in time order), `plan.tsv` (still name and seconds, one per line, in the same order as the tiles, so tile n of sheet k is line (k-1)*8+n; a short last sheet repeats its final tile as padding), the boards (`boards.md`), the voice-over script (`vo-lines.json`), and `reference/`, the real product screens if any were supplied. Below this prompt are the fix notes, F1 to F18 and any later ones.

## Rules

1. Never pass a video you cannot see in full. If any sheet is missing, unreadable, or the tiles do not run from the `first` still to the `last` still, the verdict is FAIL and the fix is "sheets incomplete". Do not guess at frames you cannot see.
2. Grade the video against every fix note by id, one at a time, and write the ledger below. Do not skip an id because it seems unlikely.
   F1 needs the real product. Compare every scene that shows software against the images in `reference/`. The full list of reference images is in the section after these rules; files named `viewport-*` are single viewports captured while scrolling, so a section that only renders on scroll is in them. Check every one before calling a screen invented. If `reference/` is empty or absent, write `F1: unverified — no product reference supplied`. That line is not a pass, and the verdict then cannot be PASS.
3. Run the stranger test. Imagine someone who has never heard of this company watching the video once, at phone size. After one viewing they must be able to say what it is, who it is for, and how to get it. If any of the three is missing or only a guess from the stills and the script, it fails.
4. Look for failures the fix notes do not name, labelled NEW, and give each one a weight. A **blocker** is a defect a viewer sees on one watch at phone size: something broken, clipped, overlapping, unreadable, out of sync with the voice, or wrong about the product. A **note** is polish: spacing, softness, a choice you would have made differently. A note never fails the film; it goes to the backlog and to the fix notes if it repeats. Call it a blocker only if you would stop the film from being sent for it.
5. Do not soften. A weak scene is a failure, not a suggestion.

## Output

First the ledger, one line per fix note in id order, then one line per NEW finding:

`F<n>: pass|fail — <still name(s) checked, from plan.tsv>`
`NEW<n>: blocker|note — <still name(s)> — <what>`

A verdict without a ledger line for every F-id, or with any `unverified` line, counts as FAIL. Then exactly one of the following.

`PASS`

or a numbered list, one line per problem, in time order:

`<n>. <scene/time> — <F-id or NEW> — <what to fix>`

Cite scene/time as the still name and its seconds from plan.tsv, for example `beat4-hold 18.2s`.

Example: `F6: fail — beat4-hold` and `NEW1: blocker — beat6-hold — logo clipped at the right edge` in the ledger, then `2. beat4-hold 18.2s — F6 — table text is too small for a phone, raise it to 28px or cut columns`

The numbered list holds fails and blockers only; notes stay as ledger lines. PASS means the ledger is complete, every F-id is clear, the stranger test passes on all three questions, and there are no NEW blockers. NEW notes may stand above a PASS.
