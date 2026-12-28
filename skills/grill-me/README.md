# grill-me for Codex

[Matt Pocock's `grill-me`](https://github.com/mattpocock/skills/blob/main/skills/productivity/grilling/SKILL.md) asks independent questions in rounds. I wanted my first answer to shape the second question.

**Every decision gets a picker.** The recommendation comes first. Most answers take a click or a keystroke. When none of the options fit, write your own.

```text
$grill-me I'm adding account deletion. What could go wrong?
```

> **Codex** What happens if the person deleting their account owns a workspace with 12 other members?
>
> 1. Require an ownership transfer first. **(Recommended)**
> 2. Block deletion until the workspace is empty.
> 3. Write your own answer.
>
> **You** There's a backup owner. Promote them automatically.
>
> **Codex** What if the backup owner has already left the team?

Now Codex can check whether removing a member also clears their backup role.

Codex reads the project first and pauses work while you answer. Change your mind and it revisits only the decisions that depended on that answer.

The final plan shows what comes first and what can run in parallel. Coding starts only after you approve it in a mode that allows edits.

## Install

You'll need Git and Node.js 20+. For saves across sessions, use **Node.js 22.13+** with built-in SQLite. No Python or separate `grilling` skill required.

For **one project**, run this in a terminal inside the repo.

```sh
npx github:prince-sernine/Gilbert install grill-me
```

For **every project**, run this instead.

```sh
npx github:prince-sernine/Gilbert install grill-me --global
```

In the Codex CLI or IDE extension, type `$`, select the skill and describe your plan. If the skill doesn't appear, restart Codex and check `/skills`.

### Already have grill-me?

If Gilbert finds a different copy, it shows the path and your options. Choose a number or press **Enter** to cancel.

| Choice | What happens | Use in Codex |
| --- | --- | --- |
| Back up and switch | Gilbert saves the entire original folder, including your edits, then installs in its place. | `$grill-me` |
| Keep both | Your original stays put. Gilbert gets its own command. | `$gilbert-grill-me` |

Gilbert only offers to switch a direct Codex install in the scope you chose. A project install leaves your global copy alone. Shared and linked skills stay put.

To keep both without a prompt, add `--alongside` to either command. Use `$gilbert-grill-me` in place of `$grill-me` throughout this guide.

## Using the picker

The third choice above is Codex's built-in custom reply. Its label varies by client. If the picker supports multiple selections, you can choose several options together.

| Where | How to answer |
| --- | --- |
| IDE extension | Click a choice or type in the card. |
| CLI, Default mode | A number can submit immediately. Choose **Other** to type. |
| CLI, Plan mode | Use the arrow keys and **Enter**. To type, choose **None of the above**, press **Tab** and add a note. |

**Lost the card?** In the CLI, **Ctrl+]** can hide it without submitting. Press **Shift+Left** to expand it or use the shortcut shown. If the turn ended, resume below. If Codex can't open a picker, the interview pauses. Try Plan mode.

## Pick up where you left off

Send `skip` to defer a decision, `pause` to keep your place or `cancel` to end the interview. After a pause or cutoff, open the same workspace and run this in Codex.

```text
$grill-me resume
```

With local saves enabled, Gilbert marks the newest interview before the first question. A late reply in an older chat can't change which interview resumes.

- **Still deciding?** Codex restores the saved question and choices in their original order.
- **Already answered?** Codex continues from your reply.
- **Missing or uncertain save?** Codex checks the chat. If it's still unclear, it asks where you left off before showing any saved question.

Resuming never approves a plan.

### Skip local saves

Put `--no-save` immediately after the skill name **in Codex**.

```text
$grill-me --no-save I'm adding account deletion. What could go wrong?
```

Gilbert skips local checkpoint reads and writes for this interview. To continue, use `$grill-me --no-save resume` in the same chat. Existing saves and Codex's own chat history are unaffected.

You can still discuss a "chat only" feature. If Codex can't tell whether you mean the feature or your save preference, it asks before accessing checkpoints.

## Questions

### Does waiting use tokens?

No. The idle wait uses zero tokens. With [asynchronous cards](https://github.com/openai/codex/issues/49146), Codex may use tokens to renew the wait every 30 minutes. Your reply wakes it early. Silence never selects an answer.

### Does it work in the Codex desktop app?

It should. [OpenAI supports standalone skills on desktop](https://learn.chatgpt.com/docs/build-skills). I've tested the picker in the CLI and IDE extension, but I haven't run a full interview in the desktop app yet.

Open a local project and look for `grill-me` in **Skills**. If you hit a snag, let me know where you got stuck.

### Why Codex only?

[Claude Code's question picker](https://code.claude.com/docs/en/tools-reference#askuserquestion-tool-behavior) already waits for your answer by default. [Antigravity has `/grill-me` built in](https://antigravity.google/docs/commands/grill-me/).

I was paying for Codex, and its picker kept disappearing. I wanted it to stay open and the agent to wait for my answer.

I welcome ports. Show that work pauses with the picker open, a custom reply changes the next question and a restart preserves the choices.

<details>
<summary>What gets saved and where?</summary>

Gilbert stores the workspace path, goal, summaries, questions, choices and replies in a temporary SQLite database outside your repo. Keep secrets out of your answers. Cancelling or completing an interview removes its checkpoint. Your system can clear temporary files.

If SQLite or write access is unavailable, recovery depends on the conversation.

</details>

<details>
<summary>How do I switch back or uninstall?</summary>

Move Gilbert's folder out of the path printed as **Target**. To restore your original, move the folder printed as **Original saved** back to that exact path. Restart Codex.

Lost the installer output? Look for `.gilbert-backup-*` beside the `skills` directory. Each backup contains the original `grill-me` folder. If you kept both, remove only `gilbert-grill-me`.

</details>

<details>
<summary>Where does it install? What flags can I use?</summary>

| Installer option | Effect |
| --- | --- |
| `--project` (default) | Install in `.codex/skills` at the Git root, or in the current directory outside Git. |
| `--global` or `-g` | Install in `$CODEX_HOME/skills`, normally `~/.codex/skills`. |
| `--alongside` | Install as `gilbert-grill-me`. |
| `--dry-run` | Preview the destination and check for conflicts. |
| `--agent codex` | Optional check for scripts. Other targets stop before installation and print the Codex command. |
| `--no-motion` or `--no-color` | Disable animation or color. The installer also respects `NO_MOTION` and `NO_COLOR`. |

Running `npx github:prince-sernine/Gilbert` alone or with `--skill grill-me` still works. Reinstalling a matching copy leaves it alone.

</details>

<details>
<summary>How do I test a local checkout?</summary>

Run `node bin/gilbert.mjs install grill-me --dry-run` for a preview. Run `npm test` with Node.js 22.13+ and Git for the installer and SQLite tests. Tests use disposable projects and profiles.

</details>
