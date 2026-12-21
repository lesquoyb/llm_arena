# Scenarios, rosters and equipment

[Documentation index](index.md)

A scenario is frozen with each experiment and resolved into a concrete match scenario for each pair and seed. UI presets are starting configurations, not separate engines. The low-level CLI defaults and offline examples deliberately use smaller teams and shorter fights than the default UI preset.

See the [configuration reference](configuration.md#scenario) for JSON fields, [realistic stat rules](realistic-stats.md) for capital calculations, and the [engine audit](engine-audit.md) for adapter changes.

## Scenario presets and character sheets

New competitions start with **Simple duel**: one level-300 leek per side, up to 1,000 turns, no chips, and four direct-damage weapons (pistol, magnum, rifle, rhino). These weapons have no poison, persistent effects or passive effects and use single-cell areas with unrestricted launch directions. The legal 1,680 capital is fully allocated: 700 strength, 570 life, 150 AP, 120 MP and 140 cores. The resulting build has 2,957 HP, 600 strength, 14 AP, 6 MP and 5 cores. Life and strength cannot both be maximized independently within the same capital budget. Saved configurations and the short offline demonstration retain their own settings.

The roster uses character tabs. Each card has a name, level, prominent final stats, remaining capital, stat sliders and independent weapon/chip selectors. Sliders and numeric fields change **final stats**, not capital. The engine's tier costs determine the allocation; the tooltip gives the next attainable increase and its price. The range shows what that stat can reach at this level if all capital were assigned to it. The shared remaining-capital meter identifies overspending, which is rejected on save. Equipment capacity and level checks use each individual member's build. Both sides receive the same default roster; participant-selected teams can still choose different builds under the shared rules.

**Dream team · saved preset** loads a fixed local roster. Selecting it never contacts LeekWars. The bundled file is `data/presets/dream-team.json`; a manual refresh/import creates a local override in `.arena/ui/dream-team-preset.json`. Every competition freezes its own copy, so refreshing never changes an existing run.

The one-time development fetch and the optional **Refetch current top farmer** button use the current public active farmer talent ranking, not the ranking of teams/compositions. The first farmer is looked up dynamically. Four public leeks are selected by talent, then level and ID if ties need resolving. The ranking entry and selected IDs are recorded in the imported snapshot; the fetcher does not hardcode a farmer. Fewer than four public leeks causes an explicit error. The farmer endpoint wraps its profile in `farmer`; the importer unwraps it.

The snapshot preserves real levels (including 301), published final stats, item IDs and item order. Imports use free stats because public totals can include components. Published final totals are preserved unchanged. Public component templates and alteration deltas are retained without applying bonuses a second time. Checking Realistic stats validates exact capital, component charge/capacity, levels and equipment while keeping all final totals. A failed validation keeps the free build unchanged and explains the mismatch. These are public builds, not private combat scripts. Missing stats, private loadouts, non-player chips or unsupported equipment abort the import and retain the old preset. The original payload, date, ranking entry, selected IDs and hash are saved.

To populate the bundled preset once during development, run where the public Leek Wars API is reachable:

```sh
python scripts/import_dream_team.py --save-preset
```

An existing snapshot can be frozen without another request:

```sh
python scripts/import_dream_team.py --snapshot dream-team-public.json --save-preset
```

Commit the resulting data file. **Refresh or replace the saved Dream team** in the UI permits an explicit refresh or a pasted JSON snapshot for a local override. The bundled file contains a frozen public snapshot of Pink, CoLeek, Veggy and Zombizou, including component instances and alteration deltas. It works offline and passes realistic validation without changing the published totals.

When **Participants choose teams and equipment** is selected, the character editor and competition equipment restrictions disappear. Every LLM chooses 1–4 members, individual levels (1–301), names, scripts, capital, equipment and component alterations under official game rules. There is no imposed character stat allocation or equipment allowlist. Every submitted member must declare its own level and capital; omitted components mean none. The internal fixed reference roster is used only as the preparation opponent, not as the build for submitted teams.

**LLM builds its team** is the third preset. Each participant chooses 1–4 leeks, with independently chosen levels from 1 to 301 and an explicit capital allocation for each member. It chooses names, scripts, weapons and chips. Capital follows each chosen level (1,780 at level 301); RAM controls chip slots and level controls weapon slots. Non-player items remain forbidden. This realistic builder supports base stats plus capital, with components and validated alteration charge/capacity. The visible default roster supplies fixed reference opponents; it is not forced onto participant submissions.

The LLM receives two read-only tools, available through native APIs and MCP:

- `preview_build({level, capital, components?, member_index?})` returns final stats, remaining capital, equipment slots and the cost of the next stat increases.
- `validate_team({members})` checks the complete draft and reports errors. Scripts need not exist yet; missing entrypoints are reported separately.

It then writes the scripts, calls `configure_team` to save the validated build, and uses `analyze`/`test` against the real engine. `configure_team`, test and submission repeat validation, so skipping a preview cannot bypass the rules. No inherited capital or raw-stat overrides are accepted in this preset.

Matches above 64 turns use LLM arena's documented engine build extension: `engine/leekscript.init.gradle` compiles a source overlay with a 1,000-turn event ceiling and finalizes draws at the requested scenario limit. The pinned upstream checkout stays unchanged. Rebuild the engine after updating this version; existing runs remain viewable but cannot be resumed under a different engine identity.

## Summons and runtime identifiers

The engine supports summon chips and their LeekScript callbacks. In Matches, summons appear at the successful creation event, with shorter bulb-shaped markers and their own health cards. Their turns, movement, damage and deaths are replayed. Rewinding before creation hides them again. This remains a schematic replay; inspect raw events for effects without animations. See the [runnable example](../examples/showcase/README.md).

Equipment selectors use generator runtime IDs: weapons use the raw catalog's `item` field, while chips use its object keys. Replay weapon/chip actions use `template` IDs, translated to names in the event list. Earlier UI versions used weapon catalog keys in the selectors and could equip a different weapon or none. Reselect weapons in affected saved configurations before rerunning them. The original default weapon ID 37 remains the pistol. Historical results are retained.

Realistic equipment capacity is per leek: 2 weapons below level 100, 3 from 100, 4 from 200, and one chip per RAM point. The stat preview shows this capacity. The participant equipment caps are additional competition restrictions, not substitutes for these limits. Default equipment must fit every default member; participant-selected equipment uses each member's own resulting RAM.

Boss/internal chips (411–419, 425) and summon-only abilities (444–447) are excluded from player loadouts in every mode, including free mode. They are hidden from selectors and the model-facing chips catalog. Existing configurations using them must be edited before launching again; they cannot bypass validation by setting an allowlist or using participant-selected teams. The upstream data remains intact so native summons and historical replay labels continue to work.
