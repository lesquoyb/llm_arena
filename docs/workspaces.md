# Workspaces, participant groups and saved profiles

[Documentation index](index.md)

Workspaces organize runs; groups organize participant profiles. Neither grants additional model permissions nor moves the run's source or fight artifacts. Provider protocol and credential details are in [Providers](providers.md).

## Workspaces

Use **Workspaces > New workspace** to separate tests and benchmark campaigns. The sidebar selector scopes Overview, Competitions and Compare results. Participant profiles and provider connections remain shared. Existing competitions start as **Unassigned**; no files are moved or rewritten.

Open a workspace and choose **Add existing competitions** to organize existing runs and saved configurations. Each item belongs to one workspace. Selecting an item from another workspace moves it; unchecking an item already here makes it unassigned. You can also move one run using the workspace button under its name in the run history. The competition editor has a workspace selector; runs launched from a saved configuration inherit its workspace. Moving a configuration later does not move its previous runs. Deleting a workspace only unassigns its members.

The workspace page shows recorded costs, reservations, submission validity, measured tokens, messages and preparation time across its competitions. Resources are summed once per conversation. Missing token measurements remain marked, and reserved money is separate from recorded cost. Exported copies are excluded. These are recorded estimates using configured prices, not provider billing totals.

Performance charts keep different scenarios, engines, preparation settings, rounds and configured opponent pools in separate comparison groups. Reference panels also require matching archived opponent hashes. Tournament matches between versions or repetitions of the same participant are excluded from model scores; self-play diagnostics and preparation fights are excluded too. Model variants with different participant IDs remain distinct. The score is an equal-weight mean of each conversation's completed-fight score (win 1, draw 0.5, loss 0). Engine failures are shown separately. An evolving tournament score measures performance against that pool, not improvement against a constant benchmark.

**Download CSV > Workspace scores** exports the displayed aggregate scores and their comparison group IDs. The other downloads preserve raw match results, strategy results and conversations for the workspace's original competitions, including same-participant fights. Each fight has two side rows in the match CSV. Use the conversation CSV to total costs; costs repeated across result stages must not be added together. Calibration studies remain in their separate workshop. Workspace metadata lives in `.arena/ui/workspaces.json` with other local UI settings.

## Participant groups

In **Participants > Groups**, create groups such as Local, Free APIs or Paid. Select any number of existing profiles for each group. A profile can belong to several groups. Use **Groups** on a profile card to edit its memberships, or the list filter to browse a group. Groups are shared across workspaces, like profiles.

In the competition editor, choose **Add participants from group > Add group**. This adds the group's profiles to the current selection without removing other profiles or creating duplicates. You can add several overlapping groups, clear the selection, and still select individual profiles. Groups organize participant profiles, so two parameter variants of the same model can have different groups.

The selection is copied into the competition configuration when saved. Changing, renaming or deleting a group does not change existing configurations or running competitions. Deleting a profile removes it from groups. Deleting a group keeps all profiles. Group metadata is saved in `.arena/ui/participant-groups.json`; it is not sent to models or added to frozen experiment settings.

## Create directly from a workspace

Use **New benchmark** in the workspace header (or on its card) to create a configuration assigned to that workspace. Saved configurations appear under **Ready to launch** in the workspace, with Edit and Launch actions. **Add existing competitions** only organizes competitions/configurations you already have.

The competition editor keeps the model list in a compact scrollable panel with search and **Selected only**. Filtering does not deselect hidden profiles. The bottom bar shows the selected count and keeps **Review & launch** accessible while editing, including on smaller screens. Saving still makes no model calls.

## Saved providers, labels and report pricing

Set **Display name** when creating or editing a participant to use a shorter label in charts, rankings, and matrices, including existing competitions. The participant ID remains available on the profile and in the run data.

Open **Participants → Chart colors** to set provider defaults and overrides for individual models and references. Use **More → Chart settings** in a competition to apply an override there only. Clear **Custom** to restore the inherited color. References use the difficulty palette by default and can also have individual display names.

Use **More → Recalculate costs** in an existing competition to apply current catalog rates to saved token receipts. The recalculated estimates appear in statistics and CSV exports. Recorded charges and spending limits are kept. Use **Restore original estimates** to remove the catalog rates.

In Participants, open **Providers & bulk add**. Save a named protocol, endpoint and API key environment variable. A key entered here stays in server memory until shutdown; set the named variable in the repository-root `.env` file to reuse it after restarting. Copy `.env.example` to get started.

Choose **OpenAI** for the official API: LLM arena picks the address and switches between Chat Completions and Responses as required by the model. The **API key environment variable** field holds a name such as `ARENA_OPENAI_KEY`; the **API key** field holds the actual secret. A key pasted in the interface overrides the environment value until the server restarts. Choose **OpenAI-compatible** for a third-party or local server, and supply its full endpoint and a separate credential binding. The connection settings are saved in `.arena/ui/providers.json`, without the key.

Choose a saved provider, load its models, select the models to add, and enter each model's input/output prices in USD per million tokens (0 for free/local models). Each participant gets its own editable ID and pricing. Anthropic also requires an output token maximum. Creation validates the entire selection before saving; existing participant IDs are never overwritten. Loading models does not generate text or establish that a listed model supports tools.

For individual models or parameter variants, choose **Add participant**, then a **Saved provider**. Adjust the model, reasoning settings and prices as usual. Participants copy the connection settings at creation. Editing or deleting a saved provider does not modify existing participants or frozen competitions.
