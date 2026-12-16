# Racer art

Put racer images here (PNG, SVG, WebP or JPG; square works best, e.g. 256×256 with a transparent background),
then point the racer at it in its module:

```ts
// src/game/racers/brewster.ts
export const brewster: RacerDef = {
  id: "brewster", name: "Brewster", emoji: "🧪", image: "/racers/brewster.png", ...
```

The image replaces the emoji on tokens, cards, the scoreboard, teams and callouts. The emoji is still used inside
text (prompts, the log) and as a fallback if the image fails to load.
