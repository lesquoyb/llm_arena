# Compare two groups of competitions

[Documentation index](index.md)

`arena compare` answers one question: did the competitions of one group produce better strategies than those of another group? A typical use is several evolutionary competitions with crossover against several standard ones. One competition is one observation, whatever its number of fights.

The [local interface](ui.md#compare-two-groups-of-benchmarks) does all of this under **Compare > Two groups of benchmarks**. This page describes the command line and defines the results, which are the same in both.

The comparison has four stages. Only `chase --run` can call a model.

| Stage | What it does |
| --- | --- |
| `prepare` | Chooses the champion of every competition, freezes it and freezes the pool of all strategies written in both groups |
| `fight` | Plays champions against evaluation opponents, against the pool and against each other, then fits Elo ratings |
| `chase` | Prepares one competition per decided duel, where the loser improves its own code until it beats the frozen winner |
| `report` | Rebuilds `report.md` and `results.json` from finished stages |

```bash
python -m arena compare prepare comparison.json --out runs/crossover-comparison
python -m arena compare fight runs/crossover-comparison --parallel-fights 8
python -m arena compare chase runs/crossover-comparison
python -m arena compare chase runs/crossover-comparison --run --parallel 4
python -m arena compare report runs/crossover-comparison
```

`fight` and `chase --run` resume when the same command is repeated. `chase` without `--run` writes the configurations and shows the maximum number of conversations. The interface also lists comparisons prepared on the command line, as long as they are inside its run directory.

## Specification

Paths are relative to the JSON file.

```json
{
  "name": "Crossover against standard improvement",
  "groups": {
    "with": ["runs/with-1", "runs/with-2", "runs/with-3", "runs/with-4", "runs/with-5"],
    "without": ["runs/without-1", "runs/without-2", "runs/without-3", "runs/without-4", "runs/without-5"]
  },
  "pool_seeds": {"first": 100001, "count": 20},
  "duel_seeds": {"first": 200001, "count": 500},
  "evaluation": {
    "opponents": [{"id": "human-weapon", "path": "examples/strategies/human-weapon"}],
    "seeds": {"first": 300001, "count": 20}
  },
  "chase": {
    "model": {"id": "chaser", "provider": "mock", "profile": "repair-and-submit"},
    "max_conversations": 10,
    "practice": 6,
    "held_out": 30,
    "practice_seeds": {"first": 400001, "count": 5},
    "held_out_seeds": {"first": 500001, "count": 20},
    "confirmation_seeds": {"first": 600001, "count": 500}
  }
}
```

| Field | Meaning |
| --- | --- |
| `groups` | Two named lists of finished competitions with the same scenario. A name has up to 40 characters, starts with a letter or a digit and has no vertical bar. A positive lead or difference favors the first group |
| `paired` | Optional, default false. True when both lists follow the same order and each pair shares its Round 1 strategies |
| `through_round` | Optional object, for example `{"with": 5, "without": 3}`. Ignores later rounds |
| `pool_seeds`, `duel_seeds` | Each seed is played on both sides, so 500 seeds give 1,000 fights per duel |
| `draw_margin` | Default 0.05: a duel from 45% to 55% is a draw |
| `evaluation` | Optional opponents that never played in the compared competitions: a source folder in `path`, or the `strategy` object of a [saved participant](configuration.md#participant-objects) |
| `chase.model` | One [participant](configuration.md#participant-objects) with the neutral ID `chaser`. A paid model also needs `chase.spending` with `allow_paid_calls: true`; its total ceiling applies to each chase separately |
| `chase.win_score`, `chase.max_loss` | Defaults 0.55 and 0.03 |
| `chase.practice`, `chase.held_out` | Number of pool strategies the chaser can study, and number it never meets. By default up to 6 and up to 30, half from each group, depending on the size of the pool |
| `chase.budget_per_session`, `chase.parallel_fights`, `chase.sampling_seed` | Optional; defaults are no limit, 2 and 1 |

## Definitions

**Champion.** The valid strategy with the best score on the selection panel, among all strategies written in the competition. Ties go to the earliest round, then to the session name, and the report marks them. Provided opponents never become champions. A strategy carried through evolutionary selection counts once, for the conversation that wrote it.

**Pool.** Every distinct submitted strategy of both groups. Champions meet all of them except those of their own competition.

**Elo.** A Bradley-Terry model fitted to all pool fights at once, with a draw worth half a win. The order of fights has no influence. One virtual draw against an average strategy keeps perfect scores finite. Values have no meaning outside their pool, and an Elo cannot represent a cycle where A beats B, B beats C and C beats A. Its interval resamples combat seeds and covers fight luck only, not differences between competitions.

**Pool score.** The mean score per opponent, averaged inside each group and then between both groups. Neither group weighs more because it wrote more strategies.

**Comparison test.** A permutation test over competitions, never over fights. It permutes group labels, or the two members of each pair with `paired`. It is exact up to 200,000 arrangements and sampled above.

## How long to beat

Each decided duel gives one chase. The loser's code becomes Round 1 without a model call. Each following round is one conversation that improves it. The chaser sees its fights and the opponents it met, never the source of the winner.

A version succeeds when both conditions hold:

- its score against the winner is above `win_score`, on fights with seeds that no earlier round used;
- its score against the held-out strategies is at most `max_loss` below that of the starting version.

The chase stops at the first success or after `max_conversations`. The prompt states both conditions and the scores measured against the target. It never lists held-out opponents or their results.

The lead is the number of conversations with a sign: positive if the winner came from the first group, zero for a draw. A failed chase keeps its whole cost and counts as the maximum in the mean lead, although more conversations would have been needed. `conversations_per_win` divides all conversations, failures included, by the number of successes. The interval of the mean lead resamples champions, because duels of the same champion are not independent.

This number mixes strength and predictability: a strong strategy that always acts the same way can be easy to counter. Read it with the Elo and the evaluation score.

## Give both groups the same Round 1

```bash
python -m arena experiment run configs/block-1-start.json --out runs/block-1-start
python -m arena experiment start-from configs/with.json --run runs/block-1-start --out configs/block-1-with.json
python -m arena experiment start-from configs/without.json --run runs/block-1-start --out configs/block-1-without.json
```

`start-from` copies the Round 1 strategies of a competition into another configuration as `initial_strategies`. Model IDs, repetitions and scenario must match. Every later round starts with a fresh history anyway, so Round 2 receives the same information as in a normal competition. The shared conversations are not counted in the new competitions: add their cost to both groups.

## Use the parts separately

```bash
python -m arena extract runs/with-1 runs/without-1 --select champion --through-round 3 --seeds 1001-1020 --out benchmarks/round-3
python -m arena tournament benchmarks/round-3/manifest.json --out runs/round-3 --parallel-fights 8
python -m arena elo runs/round-3 --out runs/round-3-elo
```

`extract` selects `champion`, `last` or `all`. `last` is the final population, including strategies carried through selection. `index.json` records the origin, score and cost of each strategy. A [manifest](configuration.md#source-only-tournament) can list `pairs` to play only chosen match-ups.
