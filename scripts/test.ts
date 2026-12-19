// Rules unit tests with scripted dice. Run: npm test
import assert from "node:assert/strict";
import { answerPending } from "../src/game/ai";
import { computeHints } from "../src/game/hints";
import { isRepeatCallout } from "../src/game/pacing";
import { smartChoice } from "../src/game/smart";
import { advance, applyAction, createMatch, pointsBreakdown, resumeSegment, runSegment, viewFor } from "../src/game/match";
import { RACERS, ROSTER_IDS } from "../src/game/racers";
import { Sandbox } from "../src/game/sandbox";
import { Ctx } from "../src/game/race";
import { TRACKS } from "../src/game/tracks";

// Racer tests run on a fixed test track, so redesigning the real boards doesn't break them.
TRACKS["test-track"] = {
  id: "test-track",
  name: "Test Track",
  length: 30,
  corners: [11, 15],
  spaces: {
    1: { star: true },
    5: { arrow: 2 },
    8: { trip: true },
    11: { corner: 1 },
    13: { star: true },
    15: { corner: 2 },
    17: { arrow: 3 },
    19: { trip: true },
    21: { arrow: -3 },
    23: { arrow: 1 },
    25: { star: true },
    27: { trip: true },
  },
};
Sandbox.defaultTrack = "test-track";

const tests: [string, () => void][] = [];
const test = (name: string, fn: () => void) => tests.push([name, fn]);
const yes = () => "yes";

// ---------- core rules ----------
test("main move, star point, arrows chain", () => {
  const sb = new Sandbox(["echo", "referee"]).dice(1);
  sb.turn("echo"); // space 1 is a star
  assert.equal(sb.pos("echo"), 1);
  assert.equal(sb.score("echo"), 1);
  const sb2 = new Sandbox([{ id: "echo", pos: 2 }, "referee"]).dice(3);
  sb2.turn("echo"); // 5 is an arrow +2 → 7
  assert.equal(sb2.pos("echo"), 7);
  const sb3 = new Sandbox([{ id: "echo", pos: 18 }, "referee"]).dice(3);
  sb3.turn("echo"); // 21 arrow −3 → 18
  assert.equal(sb3.pos("echo"), 18);
});
test("trip space: skip next main move, then clear", () => {
  const sb = new Sandbox([{ id: "echo", pos: 6 }, "referee"]).dice(2, 4);
  sb.turn("echo");
  assert.equal(sb.pos("echo"), 8);
  assert.equal(sb.r("echo").tripped, true);
  sb.turn("echo");
  assert.equal(sb.pos("echo"), 8, "skipped the main move");
  assert.equal(sb.r("echo").tripped, false);
  assert.equal(sb.s.script.length, 1, "no dice rolled while tripped");
});
test("finishing: 1st and 2nd score, race ends at 2nd", () => {
  const sb = new Sandbox([{ id: "echo", pos: 28 }, { id: "abra", pos: 29 }, "hopper"]).dice(3, 1);
  sb.turn("echo");
  assert.equal(sb.r("echo").place, 1);
  assert.equal(sb.score("echo"), 4);
  assert.equal(sb.over, false);
  sb.turn("abra");
  assert.equal(sb.r("abra").place, 2);
  assert.equal(sb.score("abra"), 2);
  assert.equal(sb.over, true);
});
test("race 2 scoring is 6/3", () => {
  const sb = new Sandbox([{ id: "echo", pos: 29 }, "referee"], { raceIndex: 1 }).dice(1);
  sb.turn("echo");
  assert.equal(sb.score("echo"), 6);
});
test("moves never go back past Start", () => {
  const sb = new Sandbox([{ id: "rambler", pos: 0 }, { id: "echo", pos: 1 }]).dice(3);
  sb.turn("rambler"); // passes echo at 1 → echo −2 clamps to 0
  assert.equal(sb.pos("echo"), 0);
});

test("Fern Gully Loop layout: rocks, arrows and stars", () => {
  const fg = { trackId: "fern-gully" };
  const at = (start: number, roll: number) => {
    const sb = new Sandbox([{ id: "echo", pos: start }, "referee"], fg).dice(roll);
    sb.turn("echo");
    return sb;
  };
  assert.equal(at(0, 1).score("echo"), 1, "1 is a star");
  assert.equal(at(0, 5).r("echo").tripped, true, "5 is a rock");
  assert.equal(at(4, 3).pos("echo"), 10, "7 is +3");
  assert.equal(at(9, 2).pos("echo"), 12, "11 is +1 (and Corner 1)");
  assert.equal(at(10, 3).score("echo"), 1, "13 is a star");
  assert.equal(at(12, 3).r("echo").tripped, false, "15 is plain (Corner 2)");
  assert.equal(at(14, 2).pos("echo"), 12, "16 is −4");
  assert.equal(at(14, 3).r("echo").tripped, true, "17 is a rock");
  assert.equal(at(20, 3).pos("echo"), 25, "23 is +2");
  assert.equal(at(20, 4).pos("echo"), 22, "24 is −2");
  assert.equal(at(22, 4).r("echo").tripped, true, "26 is a rock");
  assert.equal(at(20, 2).pos("echo"), 22, "22 is plain now");
  assert.equal(at(5, 3).r("echo").tripped, false, "8 is plain now");
});

test("every track: arrows and whirls stay on the board; whirls pair up both ways", () => {
  for (const t of Object.values(TRACKS)) {
    for (const [sp, f] of Object.entries(t.spaces)) {
      const i = Number(sp);
      assert.ok(i > 0 && i < t.length, `${t.id}: feature on space ${i} is off the board`);
      if ("arrow" in f) {
        const to = i + Number(f.arrow);
        assert.ok(to >= 0 && to < t.length, `${t.id}: arrow on ${i} leads off the board`);
      }
      if ("whirl" in f) {
        const to = Number(f.whirl);
        assert.ok(to > 0 && to < t.length && to !== i, `${t.id}: whirl on ${i} leads to ${to}`);
        assert.equal(Number(t.spaces[to]?.whirl), i, `${t.id}: whirl ${i}→${to} has no matching end on ${to}`);
      }
    }
  }
});

const wb = { trackId: "whirlpool-bay" };
test("whirl: stopping on the near end warps you forward to the far end", () => {
  const sb = new Sandbox(["echo", "referee"], wb).dice(3);
  sb.turn("echo");
  assert.equal(sb.pos("echo"), 9);
});
test("whirl: stopping on the far end warps you back to the near end, once (no bouncing)", () => {
  const sb = new Sandbox([{ id: "echo", pos: 7 }, "referee"], wb).dice(2);
  sb.turn("echo");
  assert.equal(sb.pos("echo"), 3);
  assert.equal(sb.s.log.filter((l) => l.text.includes("rides the whirl")).length, 1);
});
test("whirl: riding it is a warp, so it passes no one (Slick, Rambler don't trigger)", () => {
  const sb = new Sandbox([{ id: "echo", pos: 12 }, { id: "slick", pos: 19 }], wb).dice(3);
  sb.turn("echo"); // 12 → 15, whirl to 21, "over" Slick at 19
  assert.equal(sb.pos("echo"), 21);
  assert.equal(sb.r("echo").tripped, false, "Slick's Oil Spill needs a real pass");
  const sb2 = new Sandbox([{ id: "rambler", pos: 12 }, { id: "echo", pos: 20 }], wb).dice(3);
  sb2.turn("rambler");
  assert.equal(sb2.pos("rambler"), 21);
  assert.equal(sb2.pos("echo"), 20, "Rambler's Headbutt needs a real pass");
});
test("whirl: arriving through a whirl is stopping on that space (Old Bramble trips you)", () => {
  const sb = new Sandbox([{ id: "echo", pos: 12 }, { id: "bramble", pos: 21 }], wb).dice(3);
  sb.turn("echo");
  assert.equal(sb.pos("echo"), 21);
  assert.equal(sb.r("echo").tripped, true);
});
test("Whirlpool Bay: 14 ↔ 18 and 15 ↔ 21; the −2 arrow on 17 drops you into the 15 tube", () => {
  const at = (start: number, roll: number) => {
    const sb = new Sandbox([{ id: "echo", pos: start }, "referee"], wb).dice(roll);
    sb.turn("echo");
    return sb.pos("echo");
  };
  assert.equal(at(12, 2), 18, "14 → 18");
  assert.equal(at(16, 2), 14, "18 → back to 14");
  assert.equal(at(12, 3), 21, "15 → 21");
  assert.equal(at(20, 1), 15, "21 → back to 15");
  assert.equal(at(16, 1), 21, "17 is −2 → 15, then the tube to 21");
});
test("whirl: the tube is a track effect, not a power (Jitters doesn't move)", () => {
  const sb = new Sandbox([{ id: "echo", pos: 0 }, { id: "jitters", pos: 10 }], wb).dice(3);
  sb.turn("echo");
  assert.equal(sb.pos("echo"), 9);
  assert.equal(sb.pos("jitters"), 10);
});

// ---------- one test per racer ----------
test("Brewster: 1 or 2 may become 4", () => {
  const sb = new Sandbox(["brewster", "echo"]).dice(2).answer("roll", "yes");
  sb.turn("brewster");
  assert.equal(sb.pos("brewster"), 4);
  const sb2 = new Sandbox(["brewster", "echo"]).dice(3);
  sb2.turn("brewster");
  assert.equal(sb2.asked.filter((p) => p.tag === "brewster").length, 0, "no prompt on a 3");
});
test("Old Bramble: stopping on my space trips; my stopping trips them", () => {
  const sb = new Sandbox([{ id: "bramble", pos: 10 }, { id: "echo", pos: 7 }]).dice(3);
  sb.turn("echo");
  assert.equal(sb.r("echo").tripped, true);
  const sb2 = new Sandbox([{ id: "bramble", pos: 7 }, { id: "echo", pos: 10 }]).dice(3);
  sb2.turn("bramble");
  assert.equal(sb2.r("echo").tripped, true);
  assert.equal(sb2.r("bramble").tripped, false);
});
test("Slick: passers trip", () => {
  const sb = new Sandbox([{ id: "slick", pos: 10 }, { id: "echo", pos: 9 }]).dice(2);
  sb.turn("echo");
  assert.equal(sb.pos("echo"), 11);
  assert.equal(sb.r("echo").tripped, true);
});
test("Zeppo: +3 before Corner 2, −1 on/after", () => {
  const sb = new Sandbox([{ id: "zeppo", pos: 12 }, "echo"]).dice(1);
  sb.turn("zeppo");
  assert.equal(sb.pos("zeppo"), 16);
  const sb2 = new Sandbox([{ id: "zeppo", pos: 15 }, "echo"]).dice(1);
  sb2.turn("zeppo");
  assert.equal(sb2.pos("zeppo"), 15, "1 − 1 = 0: no move");
});
test("Rambler: passed racers move −2", () => {
  const sb = new Sandbox([{ id: "rambler", pos: 9 }, { id: "echo", pos: 10 }]).dice(2);
  sb.turn("rambler");
  assert.equal(sb.pos("echo"), 8);
  assert.equal(sb.r("echo").tripped, true, "landed on the trip space at 8");
});
test("Pep: last place moves 2, then Pep moves 1", () => {
  const sb = new Sandbox([{ id: "pep", pos: 3 }, { id: "echo", pos: 0 }, { id: "referee", pos: 6 }]).dice(3).answer("yes");
  sb.turn("pep");
  assert.equal(sb.pos("echo"), 2);
  assert.equal(sb.pos("pep"), 7);
});
test("Captain Whistle: +1 to everyone on my space", () => {
  const sb = new Sandbox([{ id: "whistle", pos: 9 }, { id: "echo", pos: 9 }]).dice(1, 1);
  sb.turn("echo");
  assert.equal(sb.pos("echo"), 11);
  sb.turn("whistle");
  assert.equal(sb.pos("whistle"), 11);
});
test("Mimic: copies the leader, switches, no power when sole leader", () => {
  const sb = new Sandbox([{ id: "mimic", pos: 3 }, { id: "dash", pos: 10 }, "echo"]).dice(1);
  sb.turn("mimic");
  assert.equal(sb.pos("mimic"), 6, "1 + Dash's +2");
  const sb2 = new Sandbox(["mimic", { id: "stilts", pos: 4 }, "echo"]).answer("alt:stilts:5");
  sb2.turn("mimic");
  assert.equal(sb2.pos("mimic"), 7, "Stilts' 5, then arrow +2");
  assert.equal(sb2.r("mimic").copyOf, null, "now the sole leader: no power");
});
test("Mimic: picks when the lead is tied", () => {
  const sb = new Sandbox(["mimic", { id: "dash", pos: 10 }, { id: "sludge", pos: 10 }]).answer("sludge", "roll").dice(2);
  sb.turn("mimic");
  assert.ok(sb.asked.some((p) => p.tag === "mimic"));
  assert.equal(sb.r("mimic").copyOf, "sludge");
  assert.equal(sb.pos("mimic"), 1, "2 − 1 from the real Sludge; Mimic's copy only slows others");
});
test("Mimic: asked again when a racer ties the leader it's already copying", () => {
  // Mimic copies Dash (sole leader at 10). Echo then moves onto 10: Mimic must be asked to pick.
  const sb = new Sandbox(["mimic", { id: "dash", pos: 10 }, { id: "echo", pos: 7 }]).dice(3).answer("roll", "echo");
  sb.s.race!.racers.mimic.copyOf = "dash";
  sb.turn("echo");
  assert.equal(sb.pos("echo"), 10);
  const asks = sb.asked.filter((p) => p.tag === "mimic");
  assert.equal(asks.length, 1, "prompted once for the new tie");
  assert.deepEqual(asks[0].options.map((o) => o.id), ["dash", "echo"], "current copy listed first");
  assert.equal(sb.r("mimic").copyOf, "echo");
});
test("Lucky Lou: anyone may reroll once; Lou moves 1 when another does", () => {
  const sb = new Sandbox(["lou", { id: "echo", pos: 10 }]).dice(1, 3).answer("roll", "reroll:lou:lou");
  sb.turn("echo");
  assert.equal(sb.pos("echo"), 13);
  assert.equal(sb.pos("lou"), 1);
  assert.equal(sb.asked.filter((p) => p.tag === "reroll").length, 1, "only once per turn");
});
test("Sir Clash: challenge, higher roll moves 2, Clash wins ties", () => {
  const sb = new Sandbox([{ id: "clash", pos: 10 }, { id: "echo", pos: 7 }]).dice(3, 4, 4).answer("roll", "echo");
  sb.turn("echo");
  assert.equal(sb.pos("clash"), 12);
  assert.equal(sb.pos("echo"), 10);
});
test("Sir Clash: may duel on Start before the first roll", () => {
  const sb = new Sandbox(["clash", "echo", "referee"]).dice(2, 5).answer("referee");
  sb.setup();
  const ask = sb.asked.find((p) => p.tag === "clash")!;
  assert.deepEqual(ask.options.map((o) => o.id), ["skip", "echo", "referee"], "anyone on Start can be challenged");
  assert.equal(sb.pos("referee"), 2, "Referee rolled higher and moves 2");
  assert.equal(sb.pos("clash"), 0);
  assert.equal(sb.s.race!.turnCount, 0, "before anyone's turn");
});
test("Mystery Box: draws 3 unused racers and gains one's power", () => {
  const sb = new Sandbox(["mysterybox", "echo"]);
  sb.setup();
  const p = sb.asked.find((q) => q.tag === "mysterybox")!;
  assert.equal(p.options.length, 3);
  for (const o of p.options) assert.ok(!["mysterybox", "echo"].includes(o.id));
  assert.equal(sb.r("mysterybox").extra, p.options[0].id);
});
test("Swapsy: swap instead of rolling", () => {
  const sb = new Sandbox(["swapsy", { id: "echo", pos: 10 }]).answer("alt:swapsy:echo");
  sb.turn("swapsy");
  assert.equal(sb.pos("swapsy"), 10);
  assert.equal(sb.pos("echo"), 0);
});
test("Prof. Guess: right prediction → another turn right after", () => {
  const sb = new Sandbox(["guess", "echo"]).dice(3, 1).answer("3");
  sb.turn("guess");
  assert.deepEqual(sb.s.race!.extraTurns, ["guess"]);
  sb.turn();
  assert.equal(sb.s.race!.current, "guess");
  assert.equal(sb.pos("guess"), 4);
});
test("Sludge: others −1", () => {
  const sb = new Sandbox(["sludge", { id: "echo", pos: 9 }]).dice(3, 3);
  sb.turn("echo");
  assert.equal(sb.pos("echo"), 11);
  sb.turn("sludge");
  assert.equal(sb.pos("sludge"), 3);
});
test("Dash: +2, but skips when starting alone in the lead", () => {
  const sb = new Sandbox([{ id: "dash", pos: 10 }, "echo"]).dice(4);
  sb.turn("dash");
  assert.equal(sb.pos("dash"), 10);
  const sb2 = new Sandbox(["dash", { id: "echo", pos: 10 }]).dice(1);
  sb2.turn("dash");
  assert.equal(sb2.pos("dash"), 3);
});
test("Razz: a racer ending within 1 of their start → Razz moves 2", () => {
  const sb = new Sandbox(["razz", { id: "echo", pos: 10, tripped: true }]);
  sb.turn("echo");
  assert.equal(sb.pos("razz"), 2);
});
test("Boulder: arrivals are put just behind; Boulder shoves others back", () => {
  const sb = new Sandbox([{ id: "boulder", pos: 10 }, { id: "echo", pos: 7 }]).dice(3);
  sb.turn("echo");
  assert.equal(sb.pos("echo"), 9);
  const sb2 = new Sandbox([{ id: "boulder", pos: 7 }, { id: "echo", pos: 10 }]).dice(3);
  sb2.turn("boulder");
  assert.equal(sb2.pos("boulder"), 10);
  assert.equal(sb2.pos("echo"), 9);
});
test("Boulder: put back on its starting space still counts as moving and stopping there (a star pays again)", () => {
  const sb = new Sandbox([{ id: "echo", pos: 13 }, { id: "boulder", pos: 14 }]).dice(1);
  sb.turn("echo");
  assert.equal(sb.pos("echo"), 13);
  assert.equal(sb.score("echo"), 1, "stopped on the star at 13 again");
  const rock = new Sandbox([{ id: "echo", pos: 8 }, { id: "boulder", pos: 9 }]).dice(1).turn("echo");
  assert.equal(rock.r("echo").tripped, true, "a rock trips it again");
  const warp = new Sandbox([{ id: "swirl", pos: 13 }, { id: "boulder", pos: 14 }, { id: "echo", pos: 13 }]);
  const c = new Ctx(warp.s, []);
  assert.equal(c.warp("echo", 14), true, "a warp onto Boulder from just behind stops there too");
});
test("Swirl: warp a racer to my space", () => {
  const sb = new Sandbox([{ id: "swirl", pos: 3 }, { id: "echo", pos: 12 }]).dice(1).answer("echo");
  sb.turn("swirl");
  assert.equal(sb.pos("echo"), 3);
  assert.equal(sb.pos("swirl"), 4);
});
test("Wiggles: another racer's 1 is cancelled; Wiggles moves 1", () => {
  const sb = new Sandbox(["wiggles", { id: "echo", pos: 10 }]).dice(1);
  sb.turn("echo");
  assert.equal(sb.pos("echo"), 10);
  assert.equal(sb.pos("wiggles"), 1);
});
test("Sidekick: another racer's 6 → I move 2 first", () => {
  const sb = new Sandbox(["sidekick", { id: "echo", pos: 3 }]).dice(6);
  sb.turn("echo");
  assert.equal(sb.pos("sidekick"), 2);
  assert.equal(sb.pos("echo"), 9);
  const moves = sb.s.log.filter((l) => /moves/.test(l.text)).map((l) => l.text);
  assert.match(moves[0], /Sidekick/, "Sidekick moves before Echo");
});
test("Hopper: occupied spaces don't count", () => {
  const sb = new Sandbox(["hopper", { id: "echo", pos: 1 }, { id: "referee", pos: 3 }]).dice(2);
  sb.turn("hopper");
  assert.equal(sb.pos("hopper"), 4, "skips 1 and 3; counts 2 and 4");
});
test("Stilts: move 5 instead of rolling", () => {
  const sb = new Sandbox(["stilts", "echo"]).answer("alt:stilts:5");
  sb.turn("stilts");
  assert.equal(sb.pos("stilts"), 7, "5 is an arrow +2");
});
test("Underdog: alone in last → +1 point", () => {
  const sb = new Sandbox(["underdog", { id: "echo", pos: 4 }]).dice(3);
  sb.turn("underdog");
  assert.equal(sb.score("underdog"), 1);
  const sb2 = new Sandbox(["underdog", "echo"]).dice(3);
  sb2.turn("underdog");
  assert.equal(sb2.score("underdog"), 0, "tied for last: not alone");
});
test("Abra: up to two rerolls; rerolls trigger nothing", () => {
  const sb = new Sandbox(["abra", "wiggles", "cutter"]).dice(1, 1, 4).answer("roll", "reroll:abra:abra", "reroll:abra:abra");
  sb.turn("abra");
  assert.equal(sb.pos("abra"), 4);
  assert.equal(sb.pos("wiggles"), 0, "the replaced 1s never happened");
  assert.deepEqual(sb.s.race!.extraTurns, []);
});
test("Oracle: predicted winner finishes 1st → race ends, Oracle 2nd", () => {
  const sb = new Sandbox(["oracle", { id: "echo", pos: 27 }, "referee"]).dice(1, 3).answer("echo");
  sb.turn("oracle");
  sb.turn("echo");
  assert.equal(sb.r("echo").place, 1);
  assert.equal(sb.r("oracle").place, 2);
  assert.equal(sb.over, true);
});
test("Chomper: exactly one other racer on my stop → knocked out", () => {
  const sb = new Sandbox([{ id: "chomper", pos: 7 }, { id: "echo", pos: 10 }]).dice(3);
  sb.turn("chomper");
  assert.equal(sb.r("echo").status, "out");
  const sb2 = new Sandbox([{ id: "chomper", pos: 7 }, { id: "echo", pos: 10 }, { id: "referee", pos: 10 }]).dice(3);
  sb2.turn("chomper");
  assert.equal(sb2.r("echo").status, "track", "two others: no gulp");
});
test("Magnet: pull everyone 1 toward me, +1 per racer on my space", () => {
  const sb = new Sandbox([{ id: "magnet", pos: 10 }, { id: "echo", pos: 8 }, { id: "referee", pos: 11 }]).dice(1);
  sb.turn("magnet");
  assert.equal(sb.pos("echo"), 9);
  assert.equal(sb.pos("referee"), 10);
  assert.equal(sb.pos("magnet"), 12, "1 + 1 for Referee");
});
test("Boomer: double and trip", () => {
  const sb = new Sandbox(["boomer", "echo"]).dice(3).answer("roll", "yes");
  sb.turn("boomer");
  assert.equal(sb.pos("boomer"), 6);
  assert.equal(sb.r("boomer").tripped, true);
});
test("Cupid: any stop with exactly one other → Cupid moves 2", () => {
  const sb = new Sandbox(["cupid", { id: "echo", pos: 7 }, { id: "referee", pos: 10 }]).dice(3);
  sb.turn("echo");
  assert.equal(sb.pos("cupid"), 2);
});
test("Jitters: another racer's power takes effect → move 1", () => {
  const sb = new Sandbox(["jitters", "sludge", { id: "echo", pos: 9 }]).dice(3);
  sb.turn("echo");
  assert.equal(sb.pos("echo"), 11);
  assert.equal(sb.pos("jitters"), 1);
});
test("Uphill: +4 before the race; a 6 sends me to Start for −1", () => {
  const sb = new Sandbox([{ id: "uphill", pos: 10 }, "echo"]).dice(6);
  sb.setup();
  assert.equal(sb.score("uphill"), 4);
  sb.turn("uphill");
  assert.equal(sb.pos("uphill"), 0);
  assert.equal(sb.score("uphill"), 3);
});
test("Cutter: any 1 → Cutter takes the next turn", () => {
  const sb = new Sandbox(["cutter", { id: "echo", pos: 10 }, "referee"]).dice(1, 2);
  sb.turn("echo");
  assert.equal(sb.pos("echo"), 11);
  sb.turn();
  assert.equal(sb.s.race!.current, "cutter");
});
test("Referee: others finish only on an exact count", () => {
  const sb = new Sandbox(["referee", { id: "echo", pos: 28 }]).dice(3, 2);
  sb.turn("echo");
  assert.equal(sb.pos("echo"), 28);
  sb.turn("echo");
  assert.equal(sb.r("echo").place, 1);
});
test("Tagalong: follow a racer that leaves my space", () => {
  const sb = new Sandbox([{ id: "tagalong", pos: 4 }, { id: "echo", pos: 4 }]).dice(3).answer("roll", "yes");
  sb.turn("echo");
  assert.equal(sb.pos("tagalong"), 7);
});
test("Crasher: warp to a space with exactly 2 racers", () => {
  const sb = new Sandbox(["crasher", { id: "echo", pos: 12 }, { id: "referee", pos: 12 }]).dice(1).answer("12");
  sb.turn("crasher");
  assert.equal(sb.pos("crasher"), 13);
});
test("Echo: borrow an earlier winner's power in race 2", () => {
  const results = [{ index: 0, places: [{ racer: "stilts", owner: 1, place: 1, out: false, pos: 30 }], points: [], winners: ["stilts"], farthestBehind: 0 }];
  const sb = new Sandbox(["echo", "referee"], { raceIndex: 1, results }).answer("stilts");
  sb.setup();
  assert.equal(sb.r("echo").extra, "stilts");
  const sb2 = new Sandbox(["echo", "referee"]);
  sb2.setup();
  assert.equal(sb2.asked.length, 0, "race 1: no power");
});

// ---------- interactions ----------
test("Slick + Jitters + Cupid: one move, a chain of triggers", () => {
  const sb = new Sandbox([{ id: "echo", pos: 9 }, { id: "slick", pos: 10 }, { id: "cupid", pos: 20 }, { id: "jitters", pos: 0 }, { id: "referee", pos: 12 }]).dice(3);
  sb.turn("echo");
  assert.equal(sb.pos("echo"), 12);
  assert.equal(sb.r("echo").tripped, true, "Slick trips the passer");
  assert.equal(sb.pos("cupid"), 22, "Echo stopped with exactly one other: Cupid +2");
  assert.equal(sb.pos("jitters"), 2, "Jitters +1 for Slick's trip and +1 for Cupid's move");
});
test("Boulder + Jitters loop runs once, then stops", () => {
  const sb = new Sandbox([{ id: "echo", pos: 0 }, { id: "boulder", pos: 12 }, { id: "jitters", pos: 11 }, { id: "sludge", pos: 0 }]).dice(4);
  sb.turn("echo");
  assert.equal(sb.pos("jitters"), 11);
  assert.match(sb.logText(), /Jitters moves \+1 \(11 → 12\)\nBoulder's Big Presence: Jitters is bumped back to space 11/);
  assert.equal(sb.s.race!.turn, null, "the turn finished");
});
test("Jitters + Tagalong keep moving forward together (not a loop)", () => {
  const sb = new Sandbox([{ id: "echo", pos: 10 }, { id: "sludge", pos: 0 }, { id: "jitters", pos: 22 }, { id: "tagalong", pos: 22 }]).dice(4);
  sb.policy = (p) => (p.tag === "tagalong" ? "yes" : undefined);
  sb.turn("echo");
  assert.ok(sb.pos("jitters") > 23, `jitters advanced (at ${sb.pos("jitters")})`);
  assert.ok(sb.over || sb.pos("tagalong") >= 23, "tagalong kept following");
});
test("Referee at the finish: overshoot counts as moving 0 (no triggers)", () => {
  const sb = new Sandbox([{ id: "echo", pos: 29 }, { id: "referee", pos: 0 }, "razz"]).dice(2);
  sb.turn("echo");
  assert.equal(sb.pos("echo"), 29);
  assert.equal(sb.pos("razz"), 2, "Echo ended within 1 of its start: Razz +2");
});
test("Hopper still passes the racers it hops (Slick trips it)", () => {
  const sb = new Sandbox(["hopper", { id: "slick", pos: 1 }]).dice(1);
  sb.turn("hopper");
  assert.equal(sb.pos("hopper"), 2);
  assert.equal(sb.r("hopper").tripped, true);
});
test("Warp is stopping: Swirl pulling onto Chomper's space gulps", () => {
  const sb = new Sandbox([{ id: "swirl", pos: 6 }, { id: "chomper", pos: 6 }, { id: "echo", pos: 20 }]).answer("echo");
  sb.policy = (p) => (p.tag === "roll" ? "roll" : undefined);
  sb.dice(1);
  sb.turn("swirl");
  // Echo warps to 6 and stops with Swirl and Chomper: two others there, so Chomper's Gulp doesn't fire for Echo's stop.
  assert.equal(sb.r("echo").status, "track");
  assert.equal(sb.pos("echo"), 6);
});

// ---------- on-screen hints ----------
test("hints: board marks, token badges, and roll notes", () => {
  const sb = new Sandbox([
    { id: "echo", pos: 20 },
    { id: "boulder", pos: 10 },
    { id: "sludge", pos: 3 },
    { id: "wiggles", pos: 0 },
    { id: "magnet", pos: 12 },
    { id: "oracle", pos: 1 },
    { id: "referee", pos: 25 },
  ]);
  sb.r("oracle").mem.oracle = "echo";
  sb.setNext("echo");
  runSegment(sb.s, "turn"); // pauses on Echo's roll prompt
  assert.equal(sb.s.pending?.tag, "roll");
  const h = computeHints(viewFor(sb.s, 0));
  assert.ok(h.marks[10]?.some((m) => m.icon === "⛰️"), "Boulder's space is marked");
  assert.ok(h.badges.echo?.some((b) => b.icon === "🔮"), "Oracle's pick is badged");
  assert.ok(h.badges.echo?.some((b) => b.icon === "🧲−1"), "Magnet will pull Echo back");
  assert.ok(h.badges.sludge?.some((b) => b.icon === "🧲+1"), "Magnet will pull Sludge forward");
  assert.ok(h.rollNotes.some((n) => /−1 Sticky Floor/.test(n)), `modifier preview: ${h.rollNotes.join(" | ")}`);
  assert.ok(h.rollNotes.some((n) => /^1: Wiggles/.test(n)));
  assert.ok(h.rollNotes.some((n) => /exactly 10/.test(n)), "Referee: Echo needs exactly 10");
});
test("hints follow the animation snapshot, not live state", () => {
  const sb = new Sandbox([{ id: "boulder", pos: 10 }, "echo"]);
  const h = computeHints(viewFor(sb.s, 0), { boulder: 4, echo: 0 }, []);
  assert.ok(h.marks[4]?.length && !h.marks[10], "mark drawn where Boulder is on screen");
});

test("pacing: repeated callouts of the same power in one turn are marked as repeats", () => {
  const sb = new Sandbox([{ id: "pep", pos: 3 }, "echo", "referee", "abra"]).dice(1).answer("yes");
  sb.turn("pep");
  const log = sb.s.log;
  const pepIdx = log.map((l, k) => (l.power?.power === "pep" ? k : -1)).filter((k) => k >= 0);
  assert.ok(pepIdx.length >= 3, "Pep Talk moved several racers");
  assert.equal(isRepeatCallout(log, pepIdx[0]), false, "first callout plays at full length");
  for (const k of pepIdx.slice(1)) assert.equal(isRepeatCallout(log, k), true);
});
test("pacing: a run of only 2 (Sir Clash's challenge + the winner's move) plays in full", () => {
  const sb = new Sandbox([{ id: "clash", pos: 10 }, { id: "echo", pos: 7 }]).dice(3, 4, 2).answer("roll", "echo");
  sb.turn("echo");
  const idx = sb.s.log.map((l, k) => (l.power?.power === "clash" ? k : -1)).filter((k) => k >= 0);
  assert.equal(idx.length, 2);
  for (const k of idx) assert.equal(isRepeatCallout(sb.s.log, k), false);
});

test("points breakdown: place, stars and powers per player", () => {
  const sb = new Sandbox([{ id: "uphill", pos: 28 }, { id: "underdog", pos: 0 }, { id: "echo", pos: 10 }]).dice(1, 3, 3);
  sb.setup(); // Uphill +4 before the race
  sb.turn("uphill"); // 28 + 1 = 29, no points
  sb.turn("underdog"); // alone in last: +1; rolls 3 → 3
  sb.turn("echo"); // 10 + 3 = 13: star +1
  sb.dice(1);
  sb.turn("uphill"); // finishes 1st: +4
  const b = pointsBreakdown(sb.s, 0);
  assert.deepEqual(b[0], { player: 0, place: 4, stars: 0, powers: [{ power: "uphill", n: 4 }], total: 8 });
  assert.deepEqual(b[1], { player: 1, place: 0, stars: 0, powers: [{ power: "underdog", n: 1 }], total: 1 });
  assert.deepEqual(b[2], { player: 2, place: 0, stars: 1, powers: [], total: 1 });
  for (const x of b) assert.equal(x.total, sb.s.scores[x.player], "breakdown adds up to the score");
});

// ---------- look-ahead AI ----------
const fg = { trackId: "fern-gully" };
test("smart AI: Stilts rolls instead of striding 5 onto the rock at 5", () => {
  const sb = new Sandbox(["stilts", "echo"], fg);
  sb.setNext("stilts");
  runSegment(sb.s, "turn");
  assert.deepEqual(sb.s.pending?.options.map((o) => o.id), ["roll", "alt:stilts:5"]);
  const c = smartChoice(sb.s, 0, 200)!;
  assert.equal(c.heuristic, "alt:stilts:5", "the old rule always took the 5");
  assert.equal(c.option, "roll", JSON.stringify(c.values));
});
test("smart AI: keeps a bad roll rather than let Lucky Lou step onto a star", () => {
  const sb = new Sandbox([{ id: "echo", pos: 20 }, { id: "lou", pos: 12 }], fg).dice(2);
  sb.setNext("echo");
  runSegment(sb.s, "turn");
  resumeSegment(sb.s, "roll");
  assert.equal(sb.s.pending?.tag, "reroll");
  const c = smartChoice(sb.s, 0, 200)!;
  assert.equal(c.heuristic, "reroll:lou:lou", "the old rule rerolls a 2");
  assert.equal(c.option, "keep", JSON.stringify(c.values));
});
test("smart AI: rerolls a decent roll to make Lucky Lou step onto a rock", () => {
  const sb = new Sandbox([{ id: "echo", pos: 2 }, { id: "lou", pos: 16 }], fg).dice(4);
  sb.setNext("echo");
  runSegment(sb.s, "turn");
  resumeSegment(sb.s, "roll");
  const c = smartChoice(sb.s, 0, 200)!;
  assert.equal(c.heuristic, "keep", "the old rule keeps a 4");
  assert.equal(c.option, "reroll:lou:lou", JSON.stringify(c.values));
});
test("smart AI: Swirl doesn't pull Boulder onto itself (shoving itself onto a rock) unless Boulder is about to win", () => {
  const ask = (racers: any[], raceIndex = 0, scores?: number[]) => {
    const sb = new Sandbox(racers, { trackId: "fern-gully", raceIndex }).setNext("swirl");
    if (scores) sb.s.scores = scores;
    runSegment(sb.s, "turn");
    return smartChoice(sb.s, sb.s.pending!.player, 60)!.option;
  };
  assert.notEqual(ask([{ id: "swirl", pos: 6 }, { id: "boulder", pos: 14 }, { id: "echo", pos: 9 }]), "boulder");
  assert.equal(ask([{ id: "swirl", pos: 6 }, { id: "boulder", pos: 27 }, { id: "echo", pos: 9 }], 1), "boulder", "last resort");
  // Underdog alone in last, its player leading: pulling it past Echo stops its points.
  assert.equal(ask([{ id: "swirl", pos: 6 }, { id: "underdog", pos: 2 }, { id: "echo", pos: 3 }, { id: "abra", pos: 7 }], 0, [2, 6, 1, 1]), "underdog");
});
test("smart AI: look-ahead never changes the real game", () => {
  const sb = new Sandbox([{ id: "echo", pos: 2 }, { id: "lou", pos: 16 }], fg).dice(4);
  sb.setNext("echo");
  runSegment(sb.s, "turn");
  resumeSegment(sb.s, "roll");
  const before = JSON.stringify(sb.s);
  smartChoice(sb.s, 0, 50);
  assert.equal(JSON.stringify(sb.s), before);
});

// ---------- Tag Team mode (two racers combined) ----------
test("Tag Team: a combined racer has both powers (Stilts' 5 and Razz's Ha-Ha!)", () => {
  const sb = new Sandbox([{ id: "stilts", partner: "razz" }, { id: "echo", pos: 10, tripped: true }]);
  sb.turn("echo"); // Echo skips its main move, ends within 1 of its start: Razz's Ha-Ha! moves the pair +2
  assert.equal(sb.pos("stilts"), 2);
  assert.match(sb.logText(), /Stilts & Razz's Ha-Ha!/);
  sb.answer("alt:stilts:5");
  sb.turn("stilts");
  assert.ok(sb.asked.some((p) => p.tag === "roll" && p.options.some((o) => o.id === "alt:stilts:5")), "Long Strides offered");
  assert.equal(sb.pos("stilts"), 7, "2 + 5");
});
test("Tag Team: both powers' modifiers stack (Dash's +2 and Zeppo's +3)", () => {
  const sb = new Sandbox([{ id: "dash", partner: "zeppo" }, { id: "echo", pos: 10 }]).dice(1);
  sb.turn("dash");
  assert.equal(sb.pos("dash"), 6);
});
test("Tag Team: Mimic copying a combined leader gets both powers", () => {
  const sb = new Sandbox(["mimic", { id: "dash", partner: "sludge", pos: 10 }, "echo"]).dice(3);
  sb.turn("mimic"); // 3 + 2 (copied Showboat) − 1 (the real Sludge slows Mimic)
  assert.equal(sb.r("mimic").copyOf, "dash");
  assert.equal(sb.pos("mimic"), 4);
  assert.match(sb.logText(), /now copies Dash & Sludge's Showboat \+ Sticky Floor/);
});
test("Tag Team: Echo can copy either power of a combined winner", () => {
  const results = [
    { index: 0, places: [{ racer: "stilts", partner: "razz", owner: 1, place: 1, out: false, pos: 30 }], points: [], winners: ["stilts"], farthestBehind: 0 },
  ];
  const sb = new Sandbox(["echo", "referee"], { raceIndex: 1, results }).answer("razz");
  sb.setup();
  const ask = sb.asked.find((p) => p.tag === "echo")!;
  assert.deepEqual(ask.options.map((o) => o.id), ["skip", "stilts", "razz"]);
  assert.equal(sb.r("echo").extra, "razz");
});
test("Tag Team match: draft 4 each, pick 2 secretly, they race as one token; race 2 picks itself", () => {
  const players = ["A", "B", "C"].map((name) => ({ name, kind: "human" as const }));
  const s = createMatch(players, { trackId: "fern-gully", races: 2, duo: true }, 21);
  assert.equal(s.draft.revealed.length, 12);
  assert.equal(s.draft.order.length, 12);
  for (const p of s.draft.order) applyAction(s, p, { type: "draft", racer: s.draft.revealed.find((id) => !s.draft.hands.flat().includes(id))! });
  assert.ok(s.draft.hands.every((h) => h.length === 4));
  assert.equal(applyAction(s, 0, { type: "pick", racers: [s.draft.hands[0][0]] }), "Pick 2 different racers.");
  assert.equal(applyAction(s, 0, { type: "pick", racers: [s.draft.hands[0][0], s.draft.hands[0][0]] }), "Pick 2 different racers.");
  assert.equal(applyAction(s, 0, { type: "pick", racers: [s.draft.hands[0][0], s.draft.hands[1][0]] }), "You can't pick that racer.");
  for (let p = 0; p < 3; p++) assert.equal(applyAction(s, p, { type: "pick", racers: s.draft.hands[p].slice(0, 2) }), null);
  assert.equal(s.phase, "race");
  const tokens = Object.values(s.race!.racers);
  assert.equal(tokens.length, 3, "one token per player");
  for (const t of tokens) assert.equal(t.partner, s.draft.hands[t.owner][1]);
  // Race 2: each player has exactly 2 racers left, so they're picked automatically.
  s.race!.over = true;
  s.pending = null;
  s.seg = null;
  advance(s);
  s.ready = [true, true, true];
  applyAction(s, 0, { type: "ready" });
  assert.equal(s.phase, "race");
  for (const t of Object.values(s.race!.racers)) assert.deepEqual([t.id, t.partner], s.draft.hands[t.owner].slice(2));
});

// ---------- match flow ----------
test("draft: snake order, everyone ends with 2 racers", () => {
  const players = ["A", "B", "C"].map((name) => ({ name, kind: "human" as const }));
  const s = createMatch(players, { trackId: "fern-gully", races: 2 }, 7);
  assert.equal(s.draft.revealed.length, 6);
  const o = s.draft.order;
  assert.deepEqual(o.slice(3), o.slice(0, 3).reverse());
  for (const p of o) assert.equal(applyAction(s, p, { type: "draft", racer: s.draft.revealed.find((id) => !s.draft.hands.flat().includes(id))! }), null);
  assert.ok(s.draft.hands.every((h) => h.length === 2));
  assert.equal(s.phase, "pick");
});
test("secret picks stay hidden until everyone has chosen", () => {
  const players = ["A", "B", "C"].map((name) => ({ name, kind: "human" as const }));
  const s = createMatch(players, { trackId: "fern-gully", races: 2 }, 9);
  for (const p of s.draft.order) applyAction(s, p, { type: "draft", racer: s.draft.revealed.find((id) => !s.draft.hands.flat().includes(id))! });
  applyAction(s, 0, { type: "pick", racers: [s.draft.hands[0][0]] });
  const v1 = viewFor(s, 1);
  assert.equal(v1.picks[0], "hidden");
  assert.deepEqual(viewFor(s, 0).picks[0], [s.draft.hands[0][0]]);
  assert.ok(!JSON.stringify(v1).includes('"rng"'));
  assert.equal(applyAction(s, 0, { type: "pick", racers: [s.draft.hands[0][1]] }), "You already picked.");
  applyAction(s, 1, { type: "pick", racers: [s.draft.hands[1][0]] });
  applyAction(s, 2, { type: "pick", racers: [s.draft.hands[2][0]] });
  assert.equal(s.phase, "race");
  assert.ok(viewFor(s, 1).picks.every((p) => p && p !== "hidden"));
});
test("race 2: farthest-behind player goes first", () => {
  const players = ["A", "B", "C"].map((name) => ({ name, kind: "human" as const }));
  const s = createMatch(players, { trackId: "fern-gully", races: 2 }, 11);
  s.results.push({ index: 0, places: [], points: [], winners: [], farthestBehind: 2 });
  s.draft.hands = [["echo", "referee"], ["abra", "hopper"], ["slick", "dash"]];
  s.used = [["echo"], ["abra"], ["slick"]];
  s.phase = "results";
  s.ready = [false, true, true];
  applyAction(s, 0, { type: "ready" });
  assert.equal(s.phase, "race");
  assert.equal(s.race!.order[0], 2);
});

// ---------- Stage 2 racers ----------
test("Prima: in last, swaps with the leader; otherwise with last place", () => {
  const sb = new Sandbox([{ id: "prima", pos: 0 }, { id: "echo", pos: 10 }, { id: "abra", pos: 4 }]).dice(2);
  sb.turn("prima");
  assert.equal(sb.pos("echo"), 0);
  assert.equal(sb.pos("prima"), 12);
  const sb2 = new Sandbox([{ id: "prima", pos: 6 }, { id: "echo", pos: 2 }, { id: "abra", pos: 10 }]).dice(1);
  sb2.turn("prima");
  assert.equal(sb2.pos("echo"), 6);
  assert.equal(sb2.pos("prima"), 3);
  // Never just undoes its own last swap (two racers trading two spaces forever).
  const sb3 = new Sandbox([{ id: "prima", pos: 8 }, { id: "echo", pos: 19 }]);
  sb3.turn("prima"); // last → swaps to 19 (rock), echo to 8 (rock); Prima tripped
  assert.equal(sb3.pos("prima"), 19);
  sb3.dice(2).turn("echo").turn("prima");
  assert.equal(sb3.pos("echo"), 8, "doesn't swap straight back");
  assert.equal(sb3.pos("prima"), 21 - 3, "rolls instead (19 + 2 = 21, arrow −3)");
});
test("Boing: ending 1 behind a racer → another turn", () => {
  const sb = new Sandbox([{ id: "boing", pos: 0 }, { id: "echo", pos: 4 }]).dice(3);
  sb.turn("boing");
  assert.deepEqual(sb.s.race!.extraTurns, ["boing"]);
  const sb2 = new Sandbox([{ id: "boing", pos: 0 }, { id: "echo", pos: 4 }]).dice(2);
  sb2.turn("boing");
  assert.deepEqual(sb2.s.race!.extraTurns, []);
});
test("Rocket: +3; a 6 blows it up before moving", () => {
  const sb = new Sandbox([{ id: "rocket", pos: 10 }, "echo"]).dice(2);
  sb.turn("rocket");
  assert.equal(sb.pos("rocket"), 15);
  const sb2 = new Sandbox([{ id: "rocket", pos: 10 }, "echo"]).dice(6);
  sb2.turn("rocket");
  assert.equal(sb2.r("rocket").status, "out");
  assert.equal(sb2.pos("rocket"), 10);
});
test("Banana: may trip the leader at the start of its turn", () => {
  const sb = new Sandbox([{ id: "banana", pos: 0 }, { id: "echo", pos: 9 }]).answer("echo").dice(2);
  sb.turn("banana");
  assert.equal(sb.r("echo").tripped, true);
  assert.equal(sb.pos("banana"), 2, "still makes its main move");
});
test("Digby: move 6 instead of rolling only with nobody within 1 space", () => {
  const sb = new Sandbox([{ id: "digby", pos: 0 }, { id: "echo", pos: 4 }]).answer("alt:digby:6");
  sb.turn("digby");
  assert.equal(sb.pos("digby"), 6);
  const sb2 = new Sandbox([{ id: "digby", pos: 3 }, { id: "echo", pos: 4 }]).dice(1);
  sb2.turn("digby");
  assert.equal(sb2.asked[0].options.length, 1, "no tunnel option next to a racer");
});
test("Heir: starts the race on Corner 1 (placement, not a stop)", () => {
  const sb = new Sandbox(["heir", "echo"]).setup();
  assert.equal(sb.pos("heir"), 11);
  assert.equal(sb.pos("echo"), 0);
});
test("Chaser: +1 per on-track racer ahead", () => {
  const sb = new Sandbox([{ id: "chaser", pos: 0 }, { id: "echo", pos: 6 }, { id: "abra", pos: 9 }]).dice(1);
  sb.turn("chaser");
  assert.equal(sb.pos("chaser"), 3);
});
test("Bestie: picks a BFF; starting within 5 of them warps there", () => {
  const sb = new Sandbox([{ id: "bestie", pos: 4 }, { id: "echo", pos: 9 }]).setup().dice(1);
  assert.equal(sb.r("bestie").mem.bestie, "echo");
  sb.turn("bestie");
  assert.equal(sb.pos("bestie"), 10);
  const sb2 = new Sandbox([{ id: "bestie", pos: 2 }, { id: "echo", pos: 9 }]).setup().dice(1);
  sb2.turn("bestie");
  assert.equal(sb2.pos("bestie"), 3, "7 away: no warp");
});
test("AI: Bestie doesn't pick a BFF whose space hurts on arrival (Boulder, Old Bramble, Innkeeper)", () => {
  for (let k = 0; k < 20; k++) {
    const sb = new Sandbox(["bestie", "boulder", "bramble", "innkeeper", "echo"]);
    sb.policy = (p) => (p.tag === "bestie" ? answerPending(viewFor(sb.s, p.player)) : undefined);
    sb.setup();
    assert.equal(sb.r("bestie").mem.bestie, "echo");
  }
});
test("Hotshot: +1 per point; 4+ alone in the lead at turn start → knocked out", () => {
  const sb = new Sandbox([{ id: "hotshot", pos: 9 }, { id: "echo", pos: 8 }]).dice(2);
  sb.s.scores[0] = 3;
  sb.turn("hotshot");
  assert.equal(sb.pos("hotshot"), 14);
  const sb2 = new Sandbox([{ id: "hotshot", pos: 10 }, { id: "echo", pos: 6 }]).dice(2);
  sb2.turn("hotshot");
  assert.equal(sb2.r("hotshot").status, "out");
});
test("Zoomer: 1 point when its main move passes anyone (once)", () => {
  const sb = new Sandbox([{ id: "zoomer", pos: 0 }, { id: "echo", pos: 2 }, { id: "abra", pos: 1 }]).dice(3);
  sb.turn("zoomer");
  assert.equal(sb.score("zoomer"), 1);
});
test("Pounce: may warp just behind the next racer ahead, then rolls", () => {
  const sb = new Sandbox([{ id: "pounce", pos: 0 }, { id: "echo", pos: 10 }]).answer("yes").dice(1);
  sb.turn("pounce");
  assert.equal(sb.pos("pounce"), 10);
});
test("Squirt: end of turn, roll; trips everyone within that many spaces ahead", () => {
  const sb = new Sandbox([{ id: "squirt", pos: 0 }, { id: "echo", pos: 4 }, { id: "abra", pos: 9 }]).dice(2, 3);
  sb.turn("squirt");
  assert.equal(sb.r("echo").tripped, true);
  assert.equal(sb.r("abra").tripped, false);
});
test("Stand-In: copies a racer's power in this race", () => {
  const sb = new Sandbox(["standin", "stilts"]).setup();
  assert.equal(sb.r("standin").extra, "stilts");
  sb.answer("alt:stilts:5").turn("standin");
  assert.equal(sb.pos("standin"), 7);
});
test("Mayhem: each face does its own thing", () => {
  const one = new Sandbox([{ id: "mayhem", pos: 0 }, "echo"]).dice(1).turn("mayhem");
  assert.equal(one.pos("mayhem"), 7, "1: move 7");
  const two = new Sandbox([{ id: "mayhem", pos: 6 }, { id: "echo", pos: 0 }, { id: "abra", pos: 0 }]).dice(2).turn("mayhem");
  assert.deepEqual([two.pos("mayhem"), two.pos("echo"), two.pos("abra")], [6, 6, 6], "2: last place warps over together");
  const three = new Sandbox([{ id: "mayhem", pos: 0 }, { id: "echo", pos: 9 }, { id: "abra", pos: 9 }]).dice(3).answer("roll", "9").turn("mayhem");
  assert.equal(three.pos("mayhem"), 9);
  assert.ok(three.r("echo").tripped && three.r("abra").tripped, "3: everyone there trips");
  const four = new Sandbox([{ id: "mayhem", pos: 0 }, "echo"]).dice(4).turn("mayhem");
  assert.equal(four.pos("mayhem"), 4);
  assert.deepEqual(four.s.race!.extraTurns, ["mayhem"], "4: another turn");
  const five = new Sandbox([{ id: "mayhem", pos: 0 }, { id: "echo", pos: 12 }]).dice(5).turn("mayhem");
  assert.equal(five.pos("echo"), 7, "5: the leader moves back 5");
  assert.equal(five.pos("mayhem"), 0);
  const ownSpace = new Sandbox([{ id: "mayhem", pos: 4 }, { id: "echo", pos: 4 }, { id: "abra", pos: 9 }]).dice(3).answer("roll", "4").turn("mayhem");
  assert.equal(ownSpace.pos("mayhem"), 4);
  assert.ok(ownSpace.r("echo").tripped && !ownSpace.r("abra").tripped, "3: a racer on its own space can be the target");
  const selfLead = new Sandbox([{ id: "mayhem", pos: 12 }, { id: "echo", pos: 3 }]).dice(5).turn("mayhem");
  assert.equal(selfLead.pos("mayhem"), 7, "5: leading itself, Mayhem moves back 5");
  const tied = new Sandbox([{ id: "mayhem", pos: 0 }, { id: "echo", pos: 12 }, { id: "abra", pos: 12 }]).dice(5).turn("mayhem");
  assert.deepEqual([tied.pos("echo"), tied.pos("abra")], [7, 7], "5: all tied leaders move back");
  const six = new Sandbox([{ id: "mayhem", pos: 0 }, { id: "echo", pos: 2 }]).dice(6).turn("mayhem");
  assert.equal(six.pos("mayhem"), 6);
  assert.equal(six.r("echo").tripped, true, "6: passed racers trip");
});

test("Howler: a 1 or 2 turns it into the Big Bad before moving; it knocks out racers it passes", () => {
  const sb = new Sandbox([{ id: "howler", pos: 0 }, { id: "echo", pos: 1 }, { id: "abra", pos: 7 }]).dice(2);
  sb.turn("howler");
  assert.equal(sb.r("echo").status, "out");
  sb.dice(6).turn("howler");
  assert.equal(sb.r("abra").status, "out", "stays the Big Bad");
  const sb2 = new Sandbox([{ id: "howler", pos: 0 }, { id: "echo", pos: 1 }]).dice(3).turn("howler");
  assert.equal(sb2.r("echo").status, "track");
});
test("Crabby: tripled in last, backwards otherwise; Gremlin's reversal cancels it out", () => {
  assert.equal(new Sandbox([{ id: "crabby", pos: 0 }, { id: "echo", pos: 3 }]).dice(2).turn("crabby").pos("crabby"), 6);
  assert.equal(new Sandbox([{ id: "crabby", pos: 10 }, { id: "echo", pos: 3 }]).dice(3).turn("crabby").pos("crabby"), 7);
  assert.equal(new Sandbox([{ id: "crabby", pos: 10 }, { id: "gremlin", pos: 0 }]).dice(3).turn("crabby").pos("crabby"), 13, "two reversals: forward");
});
test("Naysayer: forces a racer ahead to reroll once per turn", () => {
  const sb = new Sandbox([{ id: "naysayer", pos: 0 }, { id: "echo", pos: 6 }]).dice(5, 1).answer("roll", "yes");
  sb.turn("echo");
  assert.equal(sb.pos("echo"), 7);
  assert.equal(sb.asked.filter((p) => p.tag === "naysayer").length, 1);
  const sb2 = new Sandbox([{ id: "naysayer", pos: 6 }, { id: "echo", pos: 0 }]).dice(5).turn("echo");
  assert.equal(sb2.asked.filter((p) => p.tag === "naysayer").length, 0, "only racers ahead of it");
});
test("Dawdle: −1; 3 points at race end if not past Corner 2", () => {
  const sb = new Sandbox([{ id: "dawdle", pos: 0 }, "echo"]).dice(3).turn("dawdle");
  assert.equal(sb.pos("dawdle"), 2);
  sb.s.race!.over = true;
  advance(sb.s);
  assert.equal(sb.s.results[0].points[0].powers[0]?.n, 3);
  const sb2 = new Sandbox([{ id: "dawdle", pos: 16 }, "echo"]);
  sb2.s.race!.over = true;
  advance(sb2.s);
  assert.equal(sb2.s.scores[0], 0);
});
test("Innkeeper: stopping on its space pays 1 point, or trips with none", () => {
  const sb = new Sandbox([{ id: "innkeeper", pos: 4 }, { id: "echo", pos: 0 }]).dice(4);
  sb.s.scores[1] = 2;
  sb.turn("echo");
  assert.deepEqual(sb.s.scores, [1, 1]);
  const sb2 = new Sandbox([{ id: "innkeeper", pos: 4 }, { id: "echo", pos: 0 }]).dice(4).turn("echo");
  assert.deepEqual(sb2.s.scores, [0, 0]);
  assert.equal(sb2.r("echo").tripped, true);
});
test("Inky: once per race, pulls everyone to its space and trips them (not stopping together)", () => {
  const sb = new Sandbox([{ id: "inky", pos: 2 }, { id: "echo", pos: 10 }, { id: "cupid", pos: 20 }]).answer("yes").dice(1);
  sb.turn("inky");
  assert.deepEqual([sb.pos("echo"), sb.pos("cupid")], [2, 2]);
  assert.ok(sb.r("echo").tripped && sb.r("cupid").tripped);
  assert.equal(sb.pos("inky"), 3);
  sb.dice(1).turn("inky");
  assert.equal(sb.asked.filter((p) => p.tag === "inky").length, 1, "once per race");
});
test("Inky's pull respects Boulder: pulled onto a Boulder holder's space, racers land just behind", () => {
  const sb = new Sandbox([{ id: "inky", pos: 10, extra: "boulder" }, { id: "echo", pos: 3 }, { id: "abra", pos: 20 }]).answer("yes").dice(1);
  sb.turn("inky");
  assert.deepEqual([sb.pos("echo"), sb.pos("abra")], [9, 9]);
  assert.ok(sb.r("echo").tripped && sb.r("abra").tripped, "still tripped");
});
test("Gremlin: another racer's 3 moves it backwards the full amount", () => {
  assert.equal(new Sandbox([{ id: "gremlin", pos: 0 }, { id: "echo", pos: 10 }]).dice(3).turn("echo").pos("echo"), 7);
  assert.equal(new Sandbox([{ id: "gremlin", pos: 0 }, { id: "zeppo", pos: 10 }]).dice(3).turn("zeppo").pos("zeppo"), 4, "3 + Zeppo's 3 = 6 back");
  assert.equal(new Sandbox([{ id: "gremlin", pos: 10 }, "echo"]).dice(3).turn("gremlin").pos("gremlin"), 13, "not its own");
});
test("Sponge: a 1 or 2 soaks up a random unused power, and they stack", () => {
  const sb = new Sandbox([{ id: "sponge", pos: 0 }, { id: "echo", pos: 20 }]).dice(1);
  sb.turn("sponge");
  assert.equal(sb.r("sponge").gained?.length, 1);
  sb.setNext("sponge").policy = (p) => (p.tag === "roll" ? "roll" : undefined);
  sb.dice(2).turn("sponge");
  assert.equal(new Set(sb.r("sponge").gained).size, 2);
  const lent = new Sandbox([{ id: "sponge", pos: 0 }, "echo"]);
  lent.r("sponge").gained = ["zeppo"];
  assert.deepEqual(new Ctx(lent.s, []).lentPowers("sponge"), ["sponge"], "copiers don't get added powers");
});
test("Rival: rolls after another racer's main move; a match moves it that much", () => {
  const sb = new Sandbox([{ id: "rival", pos: 0 }, { id: "echo", pos: 0 }]).dice(4, 4).turn("echo");
  assert.deepEqual([sb.pos("echo"), sb.pos("rival")], [4, 4]);
  const sb2 = new Sandbox([{ id: "rival", pos: 0 }, { id: "echo", pos: 0 }]).dice(4, 2).turn("echo");
  assert.equal(sb2.pos("rival"), 0);
});
test("Static: racers ahead have no powers and −1; passing it switches the power off at once", () => {
  assert.equal(new Sandbox([{ id: "static", pos: 0 }, { id: "zeppo", pos: 9 }]).dice(2).turn("zeppo").pos("zeppo"), 10, "no Tailwind, −1");
  const sb = new Sandbox([{ id: "zeppo", pos: 0 }, { id: "static", pos: 3 }]).dice(4).turn("zeppo");
  assert.equal(sb.pos("zeppo"), 7, "behind: +3, no −1");
  assert.deepEqual(new Ctx(sb.s, []).powersOf("zeppo"), [], "ahead now: no powers");
});
test("Grumps: every 6 is rerolled and Grumps moves 1", () => {
  const sb = new Sandbox([{ id: "grumps", pos: 0 }, { id: "echo", pos: 10 }]).dice(6, 6, 2).turn("echo");
  assert.equal(sb.pos("echo"), 12);
  assert.equal(sb.pos("grumps"), 2);
});
test("Waddles: trips when passed; tripped, it rolls doubled instead of skipping", () => {
  const sb = new Sandbox([{ id: "waddles", pos: 2 }, { id: "echo", pos: 0 }]).dice(3).turn("echo");
  assert.equal(sb.r("waddles").tripped, true);
  sb.dice(2).turn("waddles");
  assert.equal(sb.pos("waddles"), 6);
  assert.equal(sb.r("waddles").tripped, false);
});
test("Sore Loser: everyone 5+ ahead at its turn start → race called off, +3", () => {
  const sb = new Sandbox([{ id: "soreloser", pos: 0 }, { id: "echo", pos: 5 }, { id: "abra", pos: 7 }]).turn("soreloser");
  assert.equal(sb.over, true);
  assert.equal(sb.score("soreloser"), 3);
  advance(sb.s);
  assert.equal(sb.s.results[0].cancelled, true);
  assert.deepEqual(sb.s.results[0].winners, []);
  const sb2 = new Sandbox([{ id: "soreloser", pos: 0 }, { id: "echo", pos: 5 }, { id: "abra", pos: 4 }]).dice(1).turn("soreloser");
  assert.equal(sb2.over, false);
});
test("Mentor: the next player's racer gets +2; its win gives Mentor 3 points", () => {
  assert.equal(new Sandbox([{ id: "mentor", pos: 0 }, { id: "echo", pos: 0 }]).dice(1).turn("echo").pos("echo"), 3);
  const sb = new Sandbox([{ id: "mentor", pos: 0 }, { id: "echo", pos: 27 }, "abra"]).dice(1).turn("echo");
  assert.equal(sb.r("echo").place, 1);
  assert.equal(sb.score("mentor"), 3);
  assert.equal(new Sandbox([{ id: "mentor", pos: 0 }, "echo", { id: "abra", pos: 0 }]).dice(1).turn("abra").pos("abra"), 1, "only the racer to its left");
});
test("Zapper: racers within 1 space roll a 1 on every roll", () => {
  assert.equal(new Sandbox([{ id: "zapper", pos: 0 }, { id: "echo", pos: 1 }]).dice(5).turn("echo").pos("echo"), 2);
  assert.equal(new Sandbox([{ id: "zapper", pos: 0 }, { id: "echo", pos: 2 }]).dice(5).turn("echo").pos("echo"), 7);
});

test("Shade: the first racer to finish 1st is knocked out instead (once); Shade takes its power", () => {
  const sb = new Sandbox([{ id: "shade", pos: 0 }, { id: "stilts", pos: 26 }, { id: "abra", pos: 29 }]).answer("alt:stilts:5").turn("stilts");
  assert.equal(sb.r("stilts").status, "out");
  assert.equal(sb.s.race!.finishers.length, 0);
  assert.deepEqual(sb.r("shade").gained, ["stilts"]);
  assert.equal(sb.score("stilts"), 0);
  sb.dice(1).turn("abra");
  assert.equal(sb.r("abra").place, 1, "only once per race");
  const self = new Sandbox([{ id: "shade", pos: 29 }, "echo"]).dice(1).turn("shade");
  assert.equal(self.r("shade").status, "out", "Shade finishing 1st while its power is active is knocked out");
  const after = new Sandbox([{ id: "shade", pos: 26 }, { id: "stilts", pos: 26 }, "echo"]).answer("alt:stilts:5").turn("stilts");
  after.dice(5).turn("shade");
  assert.equal(after.r("shade").place, 1, "power used: Shade can win 1st");
});
test("Rodeo: starts on the Boar (+2); a racer stopping on its space takes it", () => {
  const sb = new Sandbox([{ id: "rodeo", pos: 3 }, { id: "echo", pos: 0 }]).setup();
  sb.dice(3).turn("echo");
  assert.equal(sb.s.race!.boars![0].rider, "echo");
  sb.dice(1).turn("echo");
  assert.equal(sb.pos("echo"), 6, "3 + 1 + Boar 2");
  sb.dice(1).turn("rodeo");
  assert.equal(sb.pos("rodeo"), 4, "no Boar any more");
});
test("Rodeo + Zapper: a stung rider rolls a 1 but the Boar still adds 2 (moves 3)", () => {
  const sb = new Sandbox([{ id: "rodeo", pos: 4 }, { id: "zapper", pos: 5 }]).setup().dice(6);
  sb.turn("rodeo");
  assert.match(sb.logText(), /Zapper's Sting: Rodeo's 6 becomes a 1/);
  assert.equal(sb.pos("rodeo"), 7);
});
test("Bluffer: secretly sets the die; a right guess from the player to its right stops it", () => {
  const sb = new Sandbox([{ id: "bluffer", pos: 0 }, { id: "echo", pos: 0 }, { id: "abra", pos: 0 }]).answer("4", "2").turn("bluffer");
  assert.equal(sb.pos("bluffer"), 4);
  assert.equal(sb.asked.find((p) => p.tag === "bluffGuess")!.player, 2, "the player to its right guesses");
  const caught = new Sandbox([{ id: "bluffer", pos: 0 }, "echo"]).answer("4", "4").turn("bluffer");
  assert.equal(caught.pos("bluffer"), 0);
  assert.ok(!sb.asked.some((p) => p.options.some((o) => o.id === "roll")), "Bluffer is never offered a roll");
  const duo = new Sandbox([{ id: "bluffer", partner: "stilts", pos: 0 }, "echo"]).answer("alt:stilts:5").turn("bluffer");
  assert.deepEqual(duo.asked[0].options.map((o) => o.id), ["alt:bluffer:set", "alt:stilts:5"], "Tag Team: other alternatives, but still no roll");
  // The set number never reaches the guesser before the guess.
  const s = new Sandbox([{ id: "bluffer", pos: 0 }, "echo"]).setNext("bluffer").s;
  runSegment(s, "turn");
  assert.equal(s.pending?.tag, "bluffer", "no roll prompt: straight to setting the die");
  resumeSegment(s, "5");
  assert.equal(s.pending?.tag, "bluffGuess");
  const view = viewFor(s, 1);
  assert.ok(!("seg" in view));
  assert.ok(view.log.every((l) => !/\b5\b/.test(l.text)), "no log line shows the number");
  assert.ok(!JSON.stringify(view.race).includes("5\""), "nothing in race state either");
});
test("Dicey: six dice, moves by a number rolled twice; each die counts for other powers", () => {
  assert.equal(new Sandbox([{ id: "dicey", pos: 0 }, "echo"]).dice(1, 2, 3, 6, 6, 4).turn("dicey").pos("dicey"), 6);
  assert.equal(new Sandbox([{ id: "dicey", pos: 0 }, "echo"]).dice(1, 2, 3, 4, 5, 6).turn("dicey").pos("dicey"), 0, "no pair, no move");
  const side = new Sandbox([{ id: "dicey", pos: 0 }, { id: "sidekick", pos: 0 }]).dice(6, 6, 1, 2, 4, 4).answer("roll", "4").turn("dicey");
  assert.equal(side.pos("sidekick"), 4, "two 6s: Sidekick moves 2 twice");
  assert.equal(side.pos("dicey"), 4);
  assert.equal(new Sandbox([{ id: "dicey", pos: 10 }, { id: "gremlin", pos: 0 }]).dice(1, 3, 5, 5, 6, 4).turn("dicey").pos("dicey"), 7, "any 3: Gremlin sends it back 5 (to 5, then the +2 arrow)");
});
test("Daredevil: keep rolling higher and add; a roll that isn't higher wipes out the move", () => {
  assert.equal(new Sandbox([{ id: "daredevil", pos: 0 }, "echo"]).dice(2, 4).answer("roll", "yes", "no").turn("daredevil").pos("daredevil"), 6);
  assert.equal(new Sandbox([{ id: "daredevil", pos: 0 }, "echo"]).dice(4, 3).answer("roll", "yes").turn("daredevil").pos("daredevil"), 0);
  assert.equal(new Sandbox([{ id: "daredevil", pos: 10 }, { id: "gremlin", pos: 0 }]).dice(1, 3).answer("roll", "yes", "no").turn("daredevil").pos("daredevil"), 6, "a 3 among the rolls: the whole 4 goes back");
});
test("Trader: ends its turn within 1 space → may swap which players control the two racers", () => {
  const sb = new Sandbox([{ id: "trader", pos: 0 }, { id: "echo", pos: 3 }]).dice(2).answer("roll", "echo").turn("trader");
  assert.equal(sb.r("trader").owner, 1);
  assert.equal(sb.r("echo").owner, 0);
  sb.dice(1).turn();
  assert.equal(sb.s.race!.current, "trader", "player 2 now moves Trader on their turn");
});
test("several tokens per player: each takes its turn in the player's order, then the next player", () => {
  const sb = new Sandbox(["echo", "abra", "hopper"]);
  sb.r("abra").owner = 0;
  sb.r("abra").seq = 1;
  sb.r("hopper").owner = 1;
  const seen: string[] = [];
  for (let k = 0; k < 4; k++) seen.push(sb.dice(1).turn().s.race!.current!);
  assert.deepEqual(seen, ["echo", "abra", "hopper", "echo"]);
});
test("Comeback Kid: after its first race it races again as an extra racer; its player sets the order", () => {
  const players = ["A", "B"].map((name) => ({ name, kind: "human" as const }));
  const s = createMatch(players, { trackId: "fern-gully", races: 2 }, 5);
  s.results.push({ index: 0, places: [{ racer: "comebackkid", owner: 0, place: 1, out: false, pos: 30 }], points: [], winners: ["comebackkid"], farthestBehind: 1 });
  s.draft.hands = [["comebackkid", "echo"], ["abra", "hopper"]];
  s.used = [["comebackkid"], ["abra"]];
  s.phase = "results";
  s.ready = [true, false];
  applyAction(s, 1, { type: "ready" });
  assert.equal(s.race!.racers.comebackkid?.owner, 0);
  assert.equal(s.pending?.tag, "tokenOrder");
  applyAction(s, 0, { type: "answer", option: "comebackkid" });
  assert.equal(s.race!.racers.comebackkid.seq, 0);
  assert.equal(s.race!.racers.echo.seq, 1);
});

test("last racer on the track may end the race and take the next place, unless its powers could still hurt it", () => {
  const second = new Sandbox([{ id: "echo", pos: 4 }, "abra", "hopper"]);
  second.r("abra").status = "finished";
  second.r("abra").place = 1;
  second.s.race!.finishers = ["abra"];
  second.r("hopper").status = "out";
  second.answer("finishNow").turn("echo");
  assert.equal(second.r("echo").place, 2);
  assert.equal(second.over, true);
  assert.equal(second.score("echo"), 2);
  const first = new Sandbox([{ id: "echo", pos: 4 }, "abra"]);
  first.r("abra").status = "out";
  first.answer("finishNow").turn("echo");
  assert.equal(first.r("echo").place, 1, "nobody finished yet: takes 1st");
  const offered = (id: string, used?: boolean) => {
    const sb = new Sandbox([{ id, pos: 4 }, "abra"]);
    sb.r("abra").status = "out";
    if (used) sb.r(id).mem[id] = "x";
    sb.dice(1).turn(id);
    return sb.asked.some((p) => p.options.some((o) => o.id === "finishNow"));
  };
  assert.equal(offered("rocket"), false, "Rocket could blow up");
  assert.equal(offered("uphill"), false, "Uphill could slide back");
  assert.equal(offered("shade"), false, "Shade would be knocked out reaching 1st");
  assert.equal(offered("shade", true), true, "Shade with its power used is safe");
  const dash = new Sandbox([{ id: "dash", pos: 4 }, "abra"]);
  dash.r("abra").status = "out";
  dash.answer("finishNow").turn("dash");
  assert.equal(dash.r("dash").place, 1, "Dash alone skips its move but can still end the race");
  const two = new Sandbox([{ id: "echo", pos: 4 }, "abra"]).dice(1).turn("echo");
  assert.ok(!two.asked.some((p) => p.options.some((o) => o.id === "finishNow")), "not while two racers are on the track");
});
test("every racer is registered with a unique id", () => {
  assert.equal(ROSTER_IDS.length, 72);
  assert.equal(new Set(ROSTER_IDS).size, 72);
  const byStage = (n: number) => ROSTER_IDS.filter((id) => RACERS[id].stage === n).length;
  assert.deepEqual([byStage(1), byStage(2)], [36, 36], "36 racers from each set");
});

let failed = 0;
for (const [name, fn] of tests) {
  try {
    fn();
    console.log(`  ✓ ${name}`);
  } catch (e) {
    failed++;
    console.log(`  ✗ ${name}\n    ${(e as Error).message.split("\n").join("\n    ")}`);
  }
}
console.log(`\n${tests.length - failed}/${tests.length} passed`);
if (failed) process.exit(1);
