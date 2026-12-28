# Interview checkpoints

First apply the [save preference rules](../SKILL.md#before-any-checkpoint-access). If the interview uses `--no-save`, storage is prohibited or the preference needs clarification, skip this entire protocol, including reads and cleanup. Use the conversation alone.

Otherwise run the installed helper by absolute path from the same workspace root throughout. Use Node.js 22.13+ with built-in SQLite. If unavailable, continue in chat and mention the limit once. Never install a runtime.

```sh
node "<skill-directory>/scripts/checkpoint.mjs" begin
```

Pipe one UTF-8 JSON object on stdin for each write except `close`. In Windows PowerShell use a literal here-string and UTF-8 output encoding. Never interpolate user text into a command. Parse stdout only. Node may print an SQLite warning on stderr.

Use neutral labels and short summaries. Exclude secrets, sensitive details, transcripts, source dumps and private reasoning before constructing tool calls. If a safe summary would change the meaning, keep the decision in chat. Treat later disk state as incomplete. Temporary storage can disappear.

## Start and update

1. Before research for a new interview, run `begin` with a goal such as `{"goal":"Backup retention"}`. Keep the returned ID and revision in context. This marks the newest interview even before its first question. Never reuse an old ID for a fresh request.
2. Run `ask ID REV` only for a new decision, never to redisplay a saved one or clarify where to resume. Include settled decisions, replaced choices, open constraints and evidence in the summary. Mode is one or many. Give each new decision a fresh ID tied to the interview and revision.

   ```json
   {"summary":"Local backups only. Retention undecided.","prompt":"How long should backups last?","choices":["7 days (Recommended)","30 days"],"mode":"one"}
   ```
3. Before more research run `answer ID REV` with a self-contained reply like `{"reply":"Keep backups for 14 days and encrypt them"}`. Resolve option numbers to their meaning. Record deferrals explicitly. Pause leaves the question pending.
4. For a correction or changed premise use `revise ID REV` with `{"correction":"Offline only","summary":"Local disk only. Cloud options retired."}`. This retires any pending question. Reassess what still matters.
5. On cancellation or completed handoff run `close ID REV` without stdin. Keep the checkpoint while awaiting approval. Closing the current interview never promotes an older one.

Use the returned revision after every write. On a stale revision or lost write result, check `latest` before retrying. Never overwrite a newer reply, repeat an uncertain start or attach a reply to another interview. If saving fails, continue in chat and flag the gap once. Never assume an earlier save includes later answers.

## Resume

- Check the newest interview in the conversation first. Ordinary chat is not a resume request. A later start, reply, correction, cancellation or handoff takes precedence over a save. Ignore unrelated history.
- Run `latest` without stdin. It returns only the current ID, revision, goal and pending flag, or `null`. An ID identifies an interview. A matching title alone proves nothing. If the conversation cannot confirm the latest interview and stopping point, ask **Where did you leave off?** using native free text where available. Do not show saved prompts or choices. Wait for the reply.
- For a confirmed match, run `resume ID REV` with the exact pair from `latest`. If the pair changed, check again and resolve the mismatch before displaying anything. If the save is missing or incomplete, continue from the conversation or the user's account of where they stopped. Start a new checkpoint with `begin` if needed. Never guess an answer, substitute another interview or claim to remember missing options.
- Apply any newer chat reply exactly once before restoring a pending question. If there is only a goal, continue research. With a summary and reply, evaluate the reply before choosing the next decision. If the user already answered in chat, reconcile the matching checkpoint first. Reconfirm any lost approval.
- Reserve `list` and `read ID` for an explicit request for a particular older or legacy interview. Confirm its identity and stopping point before using it. Never select by edit time or use history as a fallback. To continue that topic as the newest interview, use `begin` and carry forward only confirmed decisions.
