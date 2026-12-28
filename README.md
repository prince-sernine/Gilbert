# Gilbert

![Gilbert winks under his top hat as a card spins beside his name](docs/gilbert.gif)

Gilbert is my arsenal of tools for everyday tech problems. When I get tired of working around something, I build a fix and share it here.

## grill-me for Codex

**Plan a feature in Codex one question at a time.** Pick an answer with a click or a number. Codex waits for you before it does any more work.

Here's what happened when I used [Matt Pocock's `grill-me`](https://github.com/mattpocock/skills/blob/main/skills/productivity/grill-me/SKILL.md) in Codex.

1. **No question picker.** Codex listed the options in chat. I had to type my choices back.
2. **The picker disappeared.** When I asked for it, the card would flash on screen and vanish as soon as Codex stopped streaming.
3. **Codex kept working while I answered the questions.** By the time I hit Submit, it had already spent tokens on an approach my answer ruled out. Then it spent more starting over.
4. **The next question was already out of date.** One custom answer could make the rest of the list irrelevant.
5. **A cutoff cost me my place.** I spent more tokens asking again, and sometimes the best option didn't come back.

### What I changed

Codex reads the project first so it can skip questions the code already answers. **Every decision gets its own native picker**, with the recommendation first. The card stays open while you think.

Pick an option or write your own. Your reply determines what Codex checks and asks next. You approve the plan before any code changes.

If the session cuts out, `$grill-me resume` can bring back the saved question with its choices in the same order.

[See how one custom answer changes the interview](skills/grill-me/README.md)

### Try it

You'll need Git and Node.js 20+. Use **Node.js 22.13+** to save your place across sessions. No Python or separate `grilling` skill required.

Run this in your project's terminal. Add `--global` to use it in every project.

```sh
npx github:prince-sernine/Gilbert install grill-me
```

Already have `$grill-me`? Gilbert can back up a direct Codex install and switch. Add `--alongside` to keep both and use `$gilbert-grill-me` instead.

Then try this in the Codex CLI or IDE extension.

```text
$grill-me I'm adding account deletion. What could go wrong?
```

[MIT License](LICENSE)
