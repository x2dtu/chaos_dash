# Chaos Dash

A chaotic racing game for 2–6 players in the browser. Draft two racers with wild powers, secretly send one into each of two races around the Fern Gully Loop, and watch the powers chain into each other. Finish 1st or 2nd and grab stars to score. Any seat can be a human (over WebSockets) or an AI.

## Run it

```bash
npm ci
npm run build
npm start                # http://127.0.0.1:3000 (PORT=3001 npm start to pick another port)
npm run dev              # dev server with reload
```

The server binds `127.0.0.1` unless `HOST` is set. To play with friends on other machines without deploying, use an SSH tunnel, or deploy to Render (below).

## Verify

```bash
npx tsc --noEmit                         # typecheck
npm test                                 # rules unit tests with scripted dice (scripts/test.ts)
npm run simulate 1000                    # AI-only matches: no illegal actions, races end, per-racer win rates
npm run simulate 3000 -- --players 2 --smart   # one look-ahead AI seat vs the simple AI
npx next build                           # production build
npm start & npm run e2e -- http://127.0.0.1:3000   # 3 socket clients + 1 AI play a full match
npm run e2e:standin -- http://127.0.0.1:3000       # a player drops, the AI stands in, they rejoin; then a rematch
npm run ui-test -- http://127.0.0.1:3000           # real browser (your installed Chrome): plays a match, checks the screens
```

The e2e run checks that secret picks stay hidden until everyone has chosen, that server-only state (RNG, replay snapshots) never reaches clients, that guests can't start the game, and that the match ends. The UI test drives Google Chrome through a whole match as the host and checks the lobby layout, the Slow AI toggle, the board (every space, arrow directions), a power callout (player-colored outline, fixed title with a scrolling body), the final screen's Rematch button, and the home page on a phone-sized screen. It fails on any browser console error. Screenshots land in `ui-test-output/` (git-ignored); add `--headed` to watch it, or set `CHROME_PATH` to use another Chrome/Chromium.

## Architecture

```
server.ts                  Next + Socket.IO on one port; /healthz; binds 127.0.0.1 unless HOST is set
src/game/types.ts          MatchState, RaceState, events, actions, views
src/game/defs.ts           RacerDef / PowerHooks / TrackDef / TrackFeature interfaces
src/game/race.ts           Rules engine: Ctx (event queue, trigger order, move/warp/trip/...), turn procedure
src/game/match.ts          Draft, secret picks, races, scoring, resumable segments, applyAction, viewFor
src/game/racers/*.ts       One module per racer power; racers/index.ts registers them
src/game/tracks/*.ts       Track data (fernGully.ts), feature modules (features.ts), layout
src/game/ai.ts             Heuristic AI; also the AFK default for humans
src/game/sandbox.ts        Racer sandbox for tests (place racers, script dice/answers, run a turn)
src/server/rooms.ts        Rooms, seats, host controls, AI pacing, AFK timeouts, caps
app/room/[code]/Game.tsx   Draft, pick, race board (step-by-step playback), results
```

**Resolution model.** Everything that happens in a race is an event (`moved`, `stopped`, `warped`, `faceFinal`, `powerUsed`, `tripped`, `finished`, `turnEnd`, ...) on a FIFO queue. Each event goes to track space effects first, then the current player's racer, then the other racers clockwise. Power effects push new events until the queue is empty. An exact repeat of (holder, power, event) inside one turn is refused, which stops loops like Jitters and Boulder after one pass while letting progressing chains (Jitters and Tagalong) run on.

**Choices pause anywhere.** A race setup or a turn is a *segment*. When a power needs a decision, `ask()` throws a pause. The match keeps the segment's starting snapshot and the answers so far, and on each answer replays the segment deterministically (the seeded RNG lives in state). Nested choices work to any depth. Only the snapshot, RNG and scripted dice are server-only; `viewFor` strips them and hides other players' picks during the pick phase.

## Stage 2: adding racers and tracks

- **Racer:** copy any file in `src/game/racers/`, give it a new `id`, name, emoji, color, power text, `stage` (1 = original set, 2 = Stage 2; internal for now) and hooks (see `PowerHooks` in `defs.ts`), then add one import and one array entry in `racers/index.ts`. No engine edits.
- **Art (optional):** drop an image in `public/racers/` and set `image: "/racers/<file>"` on the racer. It replaces the emoji on tokens, cards, the scoreboard and callouts; the emoji stays in text and is the fallback if the image fails to load. See `public/racers/README.md`.
- **On-screen hints (optional):** a racer can add `boardMarks` (icons on spaces, like Boulder's blocked space), `badges` (icons on tokens, like Oracle's pick) and `rollNotes` (lines shown at the roll prompt, like "1: Wiggles cancels your move"). They're read-only and computed on the client (`src/game/hints.ts`). Main-move modifiers are previewed automatically from `mainMoveModifier`.
- **Whirls (track feature):** a tube between two spaces; list each end with the other end's space, e.g. `3: { whirl: 9 }, 9: { whirl: 3 }`. Stopping on either end warps you to the other (forward from the near end, back from the far end). It's a warp, so it passes no one (Slick, Rambler and Tagalong don't trigger), but it is stopping on the far end. Arriving through a tube doesn't send you straight back. See `tracks/whirlpoolBay.ts`.
- **Track:** add a data file like `tracks/fernGully.ts` (`length`, `corners`, `spaces`) and list it in `tracks/index.ts`. The board layout is computed from the corners. A new space feature (portal, warp...) is one entry in `tracks/features.ts` with an `onStop` hook.
- **Test it:** `new Sandbox([{ id: "myRacer", pos: 3 }, "echo"]).dice(4).answer("yes").turn("myRacer")`, then assert `sb.pos(...)`. `echo` makes a good power-less filler in race 1.
- **Balance:** `npm run simulate 2000` prints per-racer win and top-2 rates.
- **Scoring:** `DEFAULT_SCORING` in `match.ts`.

## Rulings

Rules the spec left open, decided here (easy to change):

- **Jitters:** any racer power that actually changes something counts: movement, trip, warp, points, turn order, knockout, a main-move modifier that changes the distance, Boulder bumping someone, Referee blocking. Track spaces and any Can't Sit Still movement don't count.
- **Magnet:** each pull is a real move (passing, arrows and stops trigger), resolved in trigger order. The +1 bonus counts racers on Magnet's space just before the main move.
- **Boulder:** an arriving racer is placed on the space behind (it stops there). That counts even if it's the space it started from: it moved and stopped there, so a star pays again and a rock trips it again. The same goes for a warp onto Boulder's space from just behind. When Boulder itself stops on racers, they're warped to the space behind. Start is exempt.
- **Referee:** applies to every forward move, not just main moves. An overshoot is a move of 0 and triggers nothing.
- **Oracle:** predicts any other racer (not itself), at the start of its first turn. Only a 1st-place finish by that racer ends the race.
- **Mimic:** re-checks the lead before every event and at turn start; asks its owner when the lead is tied. It copies a leader's borrowed power if it has one (Mystery Box, Echo). No power while it is the sole leader.
- **Mystery Box / Echo:** gain the power for the race, and its "before my race" effect runs immediately (Echo copying Uphill gains 4 points). Echo can pick any earlier 1st-place racer except itself.
- **Brewster:** "move 4 instead" makes the roll count as a 4, so 1-triggers (Wiggles, Cutter) don't fire.
- **Roll order:** roll → rerolls (Abra, Lucky Lou) → the roller's own face changes (Brewster) → face triggers (Wiggles, Sidekick, Cutter, Uphill, Prof. Guess) → own distance (Boomer doubles) → modifiers (Zeppo, Dash, Sludge, Captain Whistle, Magnet) → move. Face triggers read the final die face, not the doubled distance.
- **Main move consumed vs never happened:** Wiggles and Uphill (on a 6) consume it after the roll. Swapsy's swap replaces it (a warp, no roll). Stilts' 5 *is* the main move, so modifiers apply but no die face exists. Referee's block is a main move of 0. A tripped racer has no main move at all (no roll).
- **Tripped racers:** "before my main move" powers still fire (Prof. Guess isn't offered since there's nothing to predict).
- **Sir Clash:** triggers when anyone stops on Clash's space or Clash stops on others, and once at the start of the race (everyone shares Start) before the first roll. Clash picks one opponent to challenge. The rolls aren't main moves.
- **Tagalong:** may follow a racer who started a move on its space, including to the finish line.
- **Razz:** counts every racer, including Razz.
- **Cupid:** counts every stop, including Cupid's own and warps.
- **Underdog:** needs at least one other racer on the track.
- **Cutter / Prof. Guess:** extra turns are taken in the order earned, then normal order resumes after the player whose turn it was.
- **Roll-offs:** players tied for the highest roll reroll among themselves until one is highest.
- **Race 2 first player:** ranking is finishers in order, then racers on the track by position, then knocked-out racers (first knocked out is last). On a tie, the player later in race-1 turn order counts as farther behind.
- **Last racer on the track:** its main-move prompt (or, if a power skips its move, a separate prompt) offers "🏁 End the race now": it crosses the line and takes the next place (1st if nobody has finished, otherwise 2nd). It's optional and gives up any stars or points it could still earn. Not offered while its own powers could still hurt it: Rocket (a 6), Uphill (a 6) and Shade (while its power is unused and 1st is open). Dawdle loses its +3, since it ends past Corner 2. The AI always takes it.
- **No racer can still finish:** if two full rounds pass with nobody changing space (e.g. Dash alone on the track, always alone in the lead), the race ends. Hard caps: 250 turns per race, 3000 events per turn.
- **Race 2 pick:** with 2 racers each, the race 2 racer is forced, so it is picked automatically.
- **AFK:** a human who doesn't act within 60 seconds gets the AI's choice.
- **Stand-in AI:** mid-game, the host can press "🤖 Let AI play" on an offline player's scoreboard chip. The AI plays that seat until the player rejoins from the same browser tab, when they take it back automatically. Only offline, non-host players can be stood in for.
- **Points breakdown:** each race's results (and the final screen) show every player's points from finishing place, stars and each power, with the running total.
- **AI:** in-race optional choices use a look-ahead: the AI plays the rest of the turn out with each option many times on a copy of the game (with fresh dice, so it never sees the real upcoming rolls) and picks the best outcome for itself against its opponents. An option that usually trips its own racer or costs its move (like Swirl pulling Boulder onto its own space) is a last resort: it has to be clearly better (about 1.5 points). The scoring counts an opponent's Underdog alone in last as worth points, since it keeps scoring while it stays there. Draft, racer picks and long-term choices (Mystery Box, Echo, Oracle) use simple rules. AFK humans' timeout choices use the same AI.
- **Tag Team mode (lobby option):** every player drafts 4 racers (the pool and snake draft double), and before each race secretly picks 2 that run as one token with both powers ("Razz & Stilts"). Race 2 uses the remaining two automatically. Combined powers simply stack: both modifiers apply, both "instead of rolling" options are offered, and so on. Mimic copying a combined leader gets both of its powers; a combined racer that includes Mimic copies the leader. Mystery Box or Echo in a pair borrow one power on top of the pair's two. Echo may copy either power of a combined winner.
- **Lineup intro:** when a race starts, everyone sees each racer slide in, in turn order (player, racer, powers, who goes first). It fades out on its own (longer with Slow AI) or on a click. Step-by-step playback waits for it, and the server gives AI players that time too. Joining or refreshing mid-race doesn't replay it.
- **Rematch:** on the final results screen the host can start a new game with the same seats in one click. Players who are still away keep their AI stand-in.
- **Slow AI (room setting, on by default):** AI players pause longer before acting and moves animate 1.5× slower. Only the host can toggle it, in the lobby or mid-game; everyone sees whether it's on.

### Stage 2 racers

- **Prima:** last place includes ties. Prima picks on a tie. It won't make a swap that just undoes its previous swap (same two racers, same two spaces), so two racers can't trade back and forth forever.
- **Boing:** any space with racers on it, exactly 1 ahead, counts. No limit on extra turns in a row.
- **Rocket:** a 6 knocks it out before it moves.
- **Banana:** can trip any leader other than itself who isn't already tripped.
- **Digby:** "within 1 space" includes its own space.
- **Heir:** starting on Corner 1 is a placement, not a move or a stop (no star, no stop powers).
- **Chaser:** finished racers don't count.
- **Bestie:** the warp is mandatory when the BFF is within 5 spaces (forward or back).
- **Hotshot:** negative scores count as 0. "Alone in the lead by 4+" is measured against the next racer on the track.
- **Zoomer:** only its main move counts, 1 point however many it passes.
- **Squirt:** "ahead" means 1 to N spaces in front of it, not its own space.
- **Stand-In:** can copy any power in the race, including Mimic's (it then copies the leader) and a borrower's borrowed power. The copied power's before-race effect runs right away.
- **Mayhem:** on 1, 4 and 6 the move is still its main move (modifiers apply). On 2, 3 and 5 there's no main move. On 3 it can pick a racer on its own space (no warp; everyone else there trips). On 5, every racer tied for the lead moves back 5, Mayhem included if it leads.
- **Reversals (Crabby, Gremlin):** the move goes backwards by the full modified distance. Two reversals cancel out. A backwards move passes no one. Crabby triples only a rolled move, and ties for last count as last.
- **Gremlin:** only a rolled 3 counts, and only when the 3 would be moved (a cancelled move is unaffected).
- **Every die (Grumps, Zapper):** main rolls, rerolls, Sir Clash duels, Squirt and Rival rolls all count. Roll-offs between players don't. Zapper's forced 1 comes first, so a stung racer never rolls a 6 for Grumps. Grumps' rerolls aren't "rerolls" for Lucky Lou.
- **Naysayer:** asked after the roller has used (or declined) its own rerolls, once per turn. A forced reroll counts as a reroll (Lucky Lou moves). The roller may then use any rerolls it has left.
- **Dawdle:** standing on Corner 2 is fine. Scores only if still on the track when the race ends, including a called-off race.
- **Innkeeper:** any stop on its space counts, warps included. The payer can't go below 0, so a player with no points trips. Never charges its own player.
- **Inky:** asked at the start of each of its turns until used. Racers already on its space trip too. The pulled racers don't count as stopping together (no Cupid, Chomper or Sir Clash pairings), but space effects and "stopping on my space" powers still trigger.
- **Sponge:** draws from undrafted racers, skipping powers that only work before the race (Mystery Box, Echo, Stand-In, Heir, Bestie). Gained powers' before-race effects don't run mid-race. Copiers don't get gained powers. When gained powers conflict, they resolve in the order gained, and every "instead of rolling" option is offered.
- **Rival:** rolls automatically after every other racer's rolled main move, even if that move was cancelled.
- **Static:** "ahead" means strictly ahead on the track. Racers it suppresses lose all their powers, borrowed or gained ones included. A Static ahead of another Static still suppresses others.
- **Waddles:** only being passed trips it. While tripped it rolls (no "instead of rolling" options) and the roll is doubled.
- **Sore Loser:** needs at least one other racer on the track. A called-off race keeps the points already scored, including a 1st place already taken. Race 2's first player is still the farthest behind.
- **Mentor:** "to my left" is the next racer in turn order (seat order, each player's racers in their order), skipping knocked-out racers. A finished racer stays its student, so Mentor gets the 3 points if that racer wins.
- **Comeback Kid:** in every race after its first, it races as an extra racer for whoever controlled it at the end of that race (in Tag Team mode it comes back on its own). Its player picks which of their two racers goes first; the two take their turns one after the other in that player's slot. The AI sends it out in race 1.
- **Trader:** the two players swap control, so each one's later points (finishing places too) go to the new controller. Turns stay in seat order: the new controller moves the traded racer in their own turn slot.
- **Rodeo:** the Boar is a piece, not a power, so Static doesn't switch it off. It moves with its rider. If the rider is knocked out, the Boar stays on that space for the next racer to stop there; if the rider finishes, the Boar leaves with it. A Stand-In copying Rodeo gets its own Boar; Shade or Sponge gaining the power gets none.
- **Bluffer:** it never rolls for its main move: it goes straight to setting the die (in Tag Team mode its partner's "instead of rolling" options are still offered, but no roll). While Static switches its power off, it rolls normally. The set number is kept only in the server's replay data, never in anyone's view or the log, until the player to its right has guessed. Moving the set number is its main move (modifiers apply), but it isn't a roll.
- **Dicey:** each of the six dice counts as a main-move roll for other powers, one at a time (two 6s give Sidekick two moves; any 1 lets Wiggles cancel the move). Rerolls reroll all six. Gremlin reverses the move if any die is a 3.
- **Daredevil:** each extra roll counts as a main-move roll for other powers. Gremlin reverses the whole total if any roll was a 3. A 6 can't be beaten, so it stops there.
- **Shade:** intercepts only the first racer that would finish 1st in a race. That racer is knocked out, scores nothing and triggers no finish powers (Oracle); Shade gains its powers except ones that work outside the race (Comeback Kid). If Shade itself is that first racer, it's knocked out. Once the power is used, 1st place is open to anyone, Shade included.

## Deploy (Render free tier)

`render.yaml` defines a Blueprint: Render → New → Blueprint → this repo. It sets `HOST=0.0.0.0` (so Render's proxy can reach the container), a single instance (rooms live in memory), and `/healthz`. The free tier sleeps after ~15 minutes idle and rooms are lost on sleep or redeploy. Anyone with the URL can create or join rooms; there are no accounts. Caps: 300 rooms, 5 room creations per connection, 16KB messages.
