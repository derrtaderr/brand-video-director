# Style ledger

One row per shipped video — the memory that keeps a brand's videos from repeating
themselves. `/brand-init` scaffolds this into your project root as `style-ledger.md`,
beside `motion-brand.md`; setting up by hand, copy it there yourself. Either way it is
what stops every Launch Film looking like the last one.

**How the process uses it:**

- At **stage 2 (style direction)** the skill reads the recent rows for the style it is
  about to use — checking for staleness (has this style shipped three times running with
  the same signature move?) and rotating the variant axes so the new piece moves along an
  axis the last one didn't. A capability listed under "New capabilities tried" that has
  never appeared is a candidate to try next.
- At **QC (stage 6)**, after the render passes, append one row for the piece just shipped.

Append as you ship. Delete this guidance block once you've read it (`/brand-init` strips
it when scaffolding).

| Date | Video | Tier | Style | Audio | Camera | Hero techniques | New capabilities tried | Destinations | Perf note | Rules used |
|---|---|---|---|---|---|---|---|---|---|---|
| | | | | | | | | | | |

**Column definitions:**

- **Date** — ship date (`YYYY-MM-DD`).
- **Video** — the piece's slug (its `video-work/<slug>/` folder name).
- **Tier** — importance tier you produced it at (flagship / routine / test). Flagship
  pieces earn the A/B styleframe gate and more iteration; tests are throwaways.
- **Style** — which archetype from the roster (Launch Film, Mechanism Explainer, Kinetic
  Essay, Announcement Card, Content Hero, Roundup).
- **Audio** — silent / bed / VO / music (matches the render's actual audio mode).
- **Camera** — the camera moves used (push-in, pull-back reveal, drift, target-zoom), or
  `none` for a held-camera piece.
- **Hero techniques** — the signature moves and notable craft in this piece; what made it
  work.
- **New capabilities tried** — anything used for the first time here (a new transition, a
  new audio path, a first camera move). This column is how the next piece knows what is
  already proven and what is still untried.
- **Destinations** — where it shipped (the rows from your delivery matrix).
- **Perf note** — the QC or performance read after it went out; a one-line gut check, not
  a report.
- **Rules used** — the union of the piece's four choreography column names (Camera,
  Entrance, State change, Transition out; excluding `hold`, `none` and `cut`) and the
  stamped `data-rule` names, comma-separated, deduplicated. Stage 3b reads the last two
  rows here and must choose at least two names that do not appear in them, so the brand
  works its way through the motion library instead of repeating four moves.

## Observations

<!-- Standing notes the style pick should weigh: what's proven, what's still untried, any
palette/lint quirks to treat as noise, styles never shipped yet. Add lines as patterns
emerge. Empty until you have something worth carrying forward. -->

## Capability watch

<!-- The rendering capabilities baselined (version, registry item count) and what to
re-check each retro. Empty until your first ship. -->
