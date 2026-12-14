# "My profile" did nothing: a page button click also tapped the character under it

**Problem.** After slice 4 added a Friends button, Menu → My profile stopped opening the account sheet, with no console error.

**Approach.**
1. Call `NV.account.me()` directly: it works, so the click path was the issue, not the sheet.
2. Patch `HTMLElement.prototype.hidden`'s setter in the test page and log a stack trace whenever `#acct` is hidden. The second hide came from `openCard` ← `scene.js` sprite `pointerdown`.
3. Cause: the taller menu put the My profile button right over the player's own character. Phaser still gets the pointer event for a press on a DOM button lying over the canvas, so the sprite opened its card, and `openCard` closes all sheets.
4. Fix: in both Phaser pointer handlers, ignore events whose `ptr.event.target !== this.game.canvas`.
5. A second, older race found the same day: the page joins the city as a spectator on load. If Play is pressed before that join finishes, both connections live, and `S.room` ends up pointing at the spectator. Fix: a join counter. A join overtaken by a newer one leaves its own room and returns null.

**Judgment calls.**
- I didn't move the menu to dodge the character: any layout can line up with some sprite.
- The join race wasn't in the task, but it double-delivered every broadcast (two shower toasts), so it was fixed rather than listed.

**Reusable rule.**
- In a canvas game with HTML overlays, every canvas pointer handler checks `event.target === canvas`.
- Any async "replace the connection" call carries a sequence number and drops results it was overtaken on.
