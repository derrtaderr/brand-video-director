# Fix notes

Every failure a real piece shipped with once, written so a reviewer who has only stills can see it. Each note is an id, what it looks like in a frame, and where to look. When a new failure is found and fixed, add the next id here in the same commit as the fix. The second review grades every video against all of them.

## F1. Interface scenes are not the real product
Looks like: generic cards, tables and buttons in the brand's colours, with invented labels. A viewer who has used the product would not recognise one screen. Look at: every scene that shows software. Compare against the scraped product screenshots or the product's own UI.

## F2. A 3D shot shows a claim without its subject in frame
Looks like: the caption or voice says "production never feels it" and the frame shows only the surrounding scene, the thing the claim is about is cropped out or hidden behind something. Look at: each 3D clip's in, mid and out stills. The subject of the sentence must be visible in at least the mid still.

## F3. The same object changes shape between beats
Looks like: the warehouse is a puzzle cube in one beat and a flat platform in another. Look at: compare every recurring object across the sheets. Same silhouette, same colour, same scale, or it reads as two different things.

## F4. A shared class breaks another scene
Looks like: one scene's button, label or row sits far from where it should, the closing call-to-action pushed to the far left or off centre, because a class name reused across scenes (the `.url` case) picked up another scene's rules. Look at: the last scene and any scene whose layout looks unlike its neighbours.

## F5. The opening is small and dim, and no idea lands in the first second
Looks like: the first and beat-1 stills show a small, low-contrast object on a dark field, mostly empty, with no readable claim. Look at: the `first` and `beat1-in` stills. If you cannot say what the video is about from them, it fails.

## F6. UI text is unreadable at phone size
Looks like: table cells, labels and captions that are legible only when a tile is enlarged. At 480px wide tiles, if a word needs squinting it will not survive a phone. Look at: every interface scene's hold still.

## F7. A caption covers content
Looks like: caption text sitting on top of the last table row, a number or a face, most often during a zoom or push-in. Look at: any still with a caption, check that the content behind and under it is still complete.

## F8. Muddy double exposure into a 3D clip
Looks like: the overlap-mid still shows a 3D clip half faded in under text or a layout that is itself mid-fade, two things blended into a grey smear. Look at: every `-to-<n>-mid` still and each `video-*-in` still.

## F9. A floating object with nothing happening
Looks like: one block drifting in empty space with no label, no neighbour and no change from still to still. If the in, hold and out stills of a beat show the same object in the same place for more than 2 seconds of voice, it is dead air. Look at: three consecutive stills of one beat.

## F10. An empty half-frame
Looks like: content packed into the top or one side while the other half is blank background, most often the proof scene with the bottom half empty. Look at: the hold still of every scene. Half the frame doing nothing fails unless the emptiness is plainly the point.

## F11. A heading crowds or touches a card
Looks like: the scene's headline or a section heading sitting on, under or within a finger's width of a card, panel or table edge, so the two read as one cramped block. Look at: every hold still with a heading above or beside a card. The gap between the heading's box and any card must be at least 40px at 1920 wide.

## F12. A caption repeats the on-screen text word for word
Looks like: the caption at the bottom says exactly what the headline or a label in the frame already says, so the viewer reads the same line twice. Look at: every still with a caption. Compare its words to the largest text in the frame; a verbatim repeat fails, a caption that adds to the screen passes.

## F13. The cursor stays on the thing it clicked
Looks like: the pointer parked on top of the button or label it just pressed, hiding the word that changed, in the still after the click. Look at: the stills after each click ring. The cursor has moved away or faded and the clicked label is fully readable.

## F14. The end lockup sits off centre
Looks like: the closing wordmark, line and address stacked toward the top or bottom of the last frame, more empty space above than below (or the reverse). Look at: the `last` still and the final beat's hold. The lockup's block is vertically centred in the frame.

## F15. The 3D world says a different outcome than the UI
Looks like: the UI scene shows one item blocked and another allowed, and the 3D beat shows the opposite, a different count, or every item passing. Look at: each 3D clip's hold still beside the UI scene that sets up the same outcome. Which item is stopped, which goes through and how many must match.

## F16. The buyer is named more than once, or not at all
Looks like: "for security teams" in the headline, again in a caption and again in the close, or no beat that says who this is for. Look at: every caption and headline across the sheets, and the VO script. The buyer appears once, in one clear place.

## F17. The closing address cannot be read or is not offered as where to go
Looks like: a small grey URL in a corner of the last frame, illegible at 480px tile width, or a URL shown with nothing that says to go there. Look at: the `last` still and the final beat's hold, with the VO's last line. The address is readable at phone size and is said or shown as the place to go.

## F18. The one thing a beat is about is too small
Looks like: the number, word or object the beat exists to show rendered as body text inside a busier layout, so the eye lands on something else first. Look at: every hold still. The beat's subject is at least 40px tall at 1920 wide and is the largest or most contrasting thing in the frame.
