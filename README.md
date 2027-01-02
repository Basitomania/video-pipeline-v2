# Video pipeline

Topic in, finished documentary cut out. Built for 30–40 minute videos; short ones use the same steps.
Run every command from this folder.

Setup: `npm ci`, `npm ci --prefix remotion`, `python3 -m venv .venv && .venv/bin/pip install -r requirements.txt`, copy
`.env.example` to `.env` and add your ElevenLabs key. Needs Node 22.18 or newer. Also needs ffmpeg, Blender and Playwright's headless Chrome
(`npx playwright-core install chromium-headless-shell`).

## The Studio (control app)

```bash
npm install --prefix studio     # once
npm run studio                  # builds it when its code changed, then opens http://localhost:4600
```

Runs the same tools as the commands below, on the same project files, so both can be used on one film.

The menu lists a film's pages in the order the work goes: Make, Review, Release. In a narrow window (beside YouTube Studio, say) it sits behind the button at the top left, and the strip is on the Preview only. The Studio answers on this Mac alone, so a phone cannot open it.

- **Overview**: the one thing to do now, what comes after it, and every step in the order the work goes (`tools/lib/next.mjs`; Films shows each film's next step from the same list). What may still change the words comes before the voice: missing pictures, corrections, fact-checks, the news. Once it is recorded, your notes, the corrections and the news come before the render, and the paid checks after it, in one round. A step that is only good sense can be gone past ("Record anyway"). A run that broke off is shown first, with its reason and **Try again**. Also stages, chapters, screen time.
- Make
  - **Script agent**: what it did at each step and why, and every line's journey from draft to film, with what the checks stopped (`tools/lib/agent.mjs`; it only reads). Under each step: what Claude was asked and what it answered (see "What was asked").
  - **Script**: each line beside its facts, its recording, and what to check.
  - **Downloads**: pictures, film, posts and map data waiting for your yes, with licence, source and size.
  - **Storyboard**: every shot; change its picture, words, 3D set or starting word, mark words on a page, choose the part of an archive film, add a shot or take one out, and draft only that shot.
- Review
  - **Preview**: the film or a Short played live from its timeline, before any rendering. It can keep to one chapter (**Preview** beside a chapter on the Overview, or the list under the picture), so a film can be reviewed a chapter at a time.
  - **Editor**: what the editor measured, what it saw in every shot, how it ruled, and what it was asked.
  - **Corrections**: everything that is not right yet (see "When something is wrong"); fixes that no video has yet are listed on top, with the render they wait for; **Check now** there shows when each check last ran and what it costs. **Everything that changed**, at the top, runs all the paid checks that are needed for one price (`tools/script-agent/round.mjs`). A price says so when you still have notes or corrections open: fix them first, and you pay once. You can go ahead all the same.
- Release
  - **Publish**: what has to be right before the upload, then YouTube's own upload screens step by step with what to paste at each, and "Mark as uploaded"; locked until the editor has seen the film (see "5. The editor's check").
  - **Shorts**: one row for each, where it stands (words, your yes, voice, video, editor) and the one next step; hear it with the free test voice, change its words, approve, record, and pick up its file and caption.
  - **Results**: how the film and its Shorts are watched, line by line, once they are up (see "6. Package for upload").
- For every film
  - **Trending**: what people are watching on YouTube this week or this month, and which searches are rising (see "0. Ideas").
  - **Ideas**: what to make next (see "0. Ideas").
  - **Runs**: live logs, stop, run again. A run started in a terminal or by Claude is shown while it goes too, with its output and what it has
    cost; it is stopped where it was started. While an eval runs that way, the Studio does not start the same set again.
  - **Evals**: how good the fact-checker is, run by run, and where you add an error it missed (see "Is Claude's work any good?").
- **The strip** along the bottom is the film: a filled block is a shot rendered as it stands, a hollow one has changed since. Tab stops at it once; the arrow keys, Home and End move from shot to shot.
- **When something is wrong**, press **Something's wrong** in the Preview (or N, also while it plays; `<` and `>` change the speed): the note keeps the shot, the moment
  and a picture of it, for the film and for Shorts. Corrections lists your notes together with what the checks found, and the
  Overview does not say "Ready to upload" while any of it is open for the film. What is left before the upload is one list (the film, Corrections, the news, the editor, the package), which the Overview and Publish both show (`tools/lib/left.mjs`); a check you ticked off is called that, never passed. Fix it on the Storyboard or Script page, or have Claude Code
  do it: `node tools/notes.mjs --project projects/<slug>` lists the open notes, and `--fixed N3 --say "what was changed"`
  asks you to look. A note also asks you to look when its shot changes, even after it was closed. Only you close one. Notes
  are in `projects/<slug>/notes.json`, their pictures in `notes/` (`tools/lib/notes.mjs`).
- **Marking words on a page** (Storyboard, a shot shown as a document): press the first word and the last one on the page itself,
  or type them, then press the spoken word each mark waits for. macOS reads the page the first time. What is marked is also
  what the shot quotes, so the fact-check of what is on screen reads that shot again.
- **A shot more or less**: a new one starts on a word of the narration with a picture the film has, words on a card, or a 3D
  scene. One that would show for under 1.5 seconds is refused, since the film would leave it out. A shot cannot go while
  another shot or a Short uses its picture; it says which. Your changes go back on after a new plan.
- **The part of an archive film**: the whole film plays on its shot; stop where it should begin. The part there was is kept.
- **Record again** (Script page) records a line in the same words, for another reading. It is paid for like any line. The
  recording it had is kept in `audio/.cache/takes/`, and going back to it is free.
- **Money and downloads** need your yes on a quote. The server checks it, not only the page: a quote is good for one
  start, for 15 minutes, and only while what it describes has not changed (`studio/actions.mjs`). Rendering a film or Short that is up to date asks too: it is free, but Publish may lock until the editor has looked at the new file. Your yes is the same
  approval the commands below ask for (see "Your approval").
- **Jobs** run one at a time (`studio/jobs.mjs`). Closing the Studio does not stop the one that is running; waiting ones are
  dropped. Logs are in `projects/<slug>/runs/jobs/`.
- **Leaving a shot or line you have changed** without saving it asks first, whichever way you leave (`studio/web/src/lib/leave.ts`).
- **Edits** (`tools/lib/edit.mjs`) are saved to every file that holds the words, so `--from report` keeps a changed line, and
  noted in `projects/<slug>/edits.jsonl`, so each can be undone.
- **On your phone.** Turn it on under "On your phone" (or start with `--phone`), press "Add a phone" and point the phone's camera at the code. The Studio then also listens on this Mac's own
  Wi-Fi or cable address, and on Tailscale's if you use it (the way to reach it away from home, encrypted); never on another VPN's. A code is good for one phone, five minutes and five tries, and an
  unpaired phone sees nothing but the page to pair on. A phone sees what paid work costs but cannot start it until you allow that phone on the Mac. Finder buttons work on the Mac only. On plain Wi-Fi nothing is
  encrypted, so use it on a network you trust. It is off again when the Studio is closed; the paired phones are remembered (`studio/phone.mjs`, `studio/.phones.json`, never in Git). The Mac has to be awake.
- Otherwise it answers only to this Mac, and it never shows or sends a key. `npm run test:studio -- --project _some-copy` checks
  that, on a copy of a project, while the Studio runs.

## 0. Ideas (Claude API, about $1–2 a search)

```bash
node tools/script-agent/ideas.mjs --estimate                    # the cost, and stop
node tools/script-agent/ideas.mjs                               # from the news; --about "Red Sea" keeps to one subject
node tools/script-agent/ideas.mjs --topic "Suez Crisis, 1956"   # is there news that makes this history worth telling now?
```

Every idea joins a current event to the history that explains it, with sources for both and for the link itself:

| Link | Meaning | In the film |
|---|---|---|
| direct | the same treaty, border, territory or claim is in dispute now | may be told as one story |
| cause | a source says the past helped bring today about | may be told as a cause |
| parallel | they only look alike | the likeness only; the script agent is told never to claim a cause |

One request searches; a second, which cannot search, grades each idea on the evidence. The code has the last word
(`tools/lib/ideas.mjs`): a link with no source, or with one that never came up in the search, counts as a likeness. Best first
means strongest link, then how long the news will last. **Make this film** in the Studio fills in topic and angle; nothing is
spent on a script until you approve it. A search that stops after it was paid for is gone on with by the same command, within a day.

**YouTube** is optional and free: add `YOUTUBE_API_KEY` (YouTube Data API v3) to `.env`, and choose searches and channels on the
Ideas page. It shows what is being watched and who has told the story already. YouTube has no general trending list, so this
looks in your niche. Its rules are kept: no score is worked out from its numbers, and what it returns is deleted after 30
days (next time the tool or the Ideas page is opened) and stays out of Git (`projects/_ideas/cache/`). What each search wrote down is kept there too, in `searches/`, also for 30 days. The ideas are in `projects/_ideas/`, with your films.

**Trending** in the Studio shows the most watched new videos of the last 7 or 30 days: in YouTube's News and politics and Education categories, for each of your
searches, and from the channels you follow. YouTube closed its own Trending page in July 2025, and the list it still gives to programs is music, films and games, so this
asks its search for the most watched (`tools/lib/trending.mjs`). Shorts, streams still running, and videos YouTube says are not in English are left out. It is read again when
you open the page and the last reading is over 12 hours old, or when you press Refresh; a reading takes two of your 100 free searches a day for each search and category.
**Rising searches**, on the same page, shows what people type into YouTube and what grows fastest. YouTube gives programs no such list, and Google Trends, which has it, asks
programs not to read its page. So you download the CSV there (Explore, set to YouTube Search) and drop it on the page (`tools/lib/rising.mjs`). Each subject keeps its last list.

**Find its history** takes a title or a search to Ideas, where you can change the words and see the cost first. The same rules hold: no score of our own, and deleted after 30 days.

### Is it still true?

News moves while a film is made. Before recording, and again before uploading:

```bash
node tools/script-agent/news.mjs --project projects/<slug> --estimate    # about $0.50 to $1.20 for a 7-minute film
node tools/script-agent/news.mjs --project projects/<slug>               # check (paid); changes nothing itself
```

It finds what the narration, Shorts, titles and description say about the present and looks it up in recent news. What moved is shown
beside its line in the Studio with words to replace it. An answer holds for the exact words that were read, for a week.
Where it could not find out, or you know better, **Still true** (on Corrections, Script and Publish) keeps your reason and your link
in `news-right.json`. It holds, in later checks too, until the words change or a source says it is no longer so. A line that only lost a
sentence keeps its answer.

## 1. Script (Claude API, about $25–45 for 35 minutes)

```bash
node tools/script-agent/run.mjs --topic "..." --minutes 35 --estimate
node tools/script-agent/run.mjs --topic "..." --minutes 35 --out projects/<slug>
```

Research → fact sheet → outline (chapters), checked for holes → top-up research for gaps → per chapter:
write → fact-check at source → revise and re-check → polish and re-check, then the story check over the whole script,
then a search for real film of the story, then a scene plan per chapter, one continuity read of the whole script (do the setups pay off? repeats? contradictions?), one plan of the special shots over the whole video (3D scenes, archive film, and the picture behind each card),
and a fact-check of everything written on screen.
Everything is saved under `projects/<slug>/chapters/<id>/`, so a stopped run goes on when you give the same command again: only
what is missing is made. `--from <stage>` redoes a stage onward; what it replaces is kept in `stages.before-<time>/`.

**Spending limit.** A run stops before any request that would pass `--max-usd` (by default the top of the estimate). Requests
already running finish and are saved, so going on pays for nothing twice. The limit is for one run. A request's price is only
known when it ends, so the last ones can go over by as much as they cost more than usual.

Read `script.md` before recording: it lists every line the fact-checker rewrote and why, and any
continuity problems with a suggested one-line fix (these are not applied automatically).
To correct a line, change it in the Studio or in `lines.json`. `--from report` rebuilds the other files without any model call.

### Was this line really checked?

A verdict belongs to the words it was given for. When a line changes, by your hand or by the checker's own rewrite, nobody has checked
the new words, and the Script page and Corrections say so (`tools/lib/checked.mjs`). A line that passed on the quotation in the fact
sheet, without its source being opened, is listed too. The checker's own word that it read a source counts only if a page of that
source (or of the same site) was opened in that request, or the page it names as the place where it read the same words instead.

**Every page Claude opens is kept** in `projects/<slug>/runs/pages/` (on this Mac only), and a program looks for each fact's quotation on
it (`tools/lib/pages.mjs`, free). It ignores capitals, punctuation and line breaks, and one changed word, number or date is enough to
fail. So:

- a line whose quotations are all found counts as held against its source, also when the checker lost the page on the way
- a quotation that is not on its page as written, or a page that would not open, is listed on Corrections, and fact by fact on the Agent page
- the fact-checker is told which quotations were found, and opens the others first

A PDF, or a page longer than what reached us, can only be read by Claude: then nothing is claimed. Finding the words does not show that they
mean what the line says. That is still the fact-checker's work.

The checker also hears the script up to the lines it judges, so it does not ask for something the film has just said, and it can name a fact the
line rests on but does not cite. While the script is written that fact is added by itself; later it is a note, and adding it keeps the check.

```bash
node tools/script-agent/lines.mjs --project projects/<slug> --estimate    # which lines need it, and the cost
node tools/script-agent/lines.mjs --project projects/<slug>               # open their sources and compare (paid); changes no line
node tools/script-agent/lines.mjs --project projects/<slug> --right C1-L4 --why "Page 3 of the treaty says it"   # you checked it yourself
```

In the Studio: **Check now** on Corrections, or **Fact-check this line** on the Script page. The answers are in `line-checks.json`. **The
real voice records a line only once its words have passed**, or you have said how you know they are right. The free test voice, another
reading of the same words (`--again`) and films made before the agent kept its checks are not held up.

Free, on every line (`tools/lib/claims.mjs`): numbers, dates, quotations and names its facts do not hold, a line with no fact, and a
disputed or weakly sourced fact told as settled. These rules compare words and do not understand them: a wrong person who is also in
the facts, a reversed meaning or an invented motive passes them, so they do not replace the check above.

### Does it answer its own question?

Every line can be true and the film still leave out how or why. Two checks look for that (`tools/script-agent/story.mjs`,
`tools/lib/story.mjs`); `--no-story` skips them.

- **The outline, before writing.** The central question is broken into the questions a viewer needs answered, and each needs a
  beat and a fact. What has no fact is researched. A beat needs about 70 words, so a crowded chapter loses the ones the answer
  needs least; the log says what was left out, and when the film is too short for its story.
- **The script, before any picture is planned.** A first-time viewer, who gets only the spoken words, says what they are
  still asking. An editor compares that with the facts: told already, known but not told, not known, or left out on purpose. At most
  five gaps that weaken the answer are closed: looked up if need be, written in (the script may grow by a fifth), fact-checked at the
  source. Then it is read once more. What is still missing is listed in `script.md` and on Corrections, for you.

A script that was finished before is never rewritten by this unless you ask with `--from story` (paid; its pictures are planned
again after it). To only see what is missing:

```bash
node tools/script-agent/story.mjs --project projects/<slug> --estimate    # the cost, and stop
node tools/script-agent/story.mjs --project projects/<slug>               # check (paid, about $0.15 for a 7-minute film); changes nothing
```

### Will people stay?

The film can be true and whole and still lose people in the first half minute. The outline now settles that first (`tools/lib/retention.mjs`, and the
channel's `style-guide.md`):

- **The opening** is the strongest scene in the whole story, wherever it falls in time. The question of the film is asked within 30 seconds, with at most
  four dates and figures before it, and the first picture has to be clear on a phone.
- **The cast**: one or two people to follow, and about one name for every two minutes. Anyone else is called by what they are.
- **"Remember that"** is said once in a film, twice at the most. A detail that comes back is named again where it matters. Each chapter is written on
  its own, so it is told what the others already say.
- **The official version** is told first and fairly, and broken by the evidence afterwards; **one pattern** is shown early and met again; **chapters end** on
  what failed or was refused, with the tease growing out of it. The plan names the first two with their facts. Without facts, or with one case only, they
  are left out of the plan. Whether the script tells them in that order is measured; how a chapter ends is not, only asked for.
- **The ending** gives the answer as the last turn of the story. It does not ask the question again or sum up, and its last sentence is 14 words or fewer.
- **Title and thumbnail** are written before the plan, as the promise the film has to keep.

What can be measured is measured for free, and given to the editor who polishes the chapter. What is left is on Corrections and in the script's checks
("Keeps people watching"). It is advice: you can tick it off, and nothing is held up by it. It also shows on films made before; their scripts are not changed.

### Will people keep looking?

The same for the pictures (`tools/lib/viewing.mjs`), from a comparison with ten channels in this field (Dec 2026). The planner is told these numbers, and a
chapter with a long row of things to read is planned once more (one more scene plan, like a chapter that is far off the target mix):

- **The first shot** is a picture, not a page or a card; it is bright enough for a phone (at least 10% of it lit), up for at most 8 seconds, and the place is
  named or shown within 3.
- **Reading**: pages, cards, timelines and org charts, never more than two in a row, and at most about 35% of the film. A film whose own mix asks for more
  may have it.
- **Something new every 8 seconds.** Two things are done by the plan itself: in a single photo that stays longer the camera moves in half way (smoothly: a cut to the same photo reads as showing it twice), and the lines
  under a data card's figure come in as they are said. Shorts are left as they were.
- **Titles** (`titleNotes` in `tools/lib/package.mjs`): "Topic: the rest" is pointed out, and so are titles of which none holds a contradiction.

What is left shows in the script's checks and on Corrections until there is a cut, and in the plan's checks after that. It is advice, like the above.

### Evidence on its real page

What is quoted, and a number that is printed somewhere, is shown on the page it stands on with those words marked, and not as text on
paper or on a dark ground (`tools/lib/evidence.mjs`, since Dec 2026):

- **The planner** asks for a page wherever the narrator quotes something written or the point is a printed number. A card is for spoken words without a
  written record, and for numbers no source prints: worked out, or put together from several sources.
- **What the narrator quotes comes first.** While words in quotation marks are being said, the page they stand on is on screen, even for two or three of them;
  who says it or where is shown before that, for a few seconds. A chapter that leaves quoted words to a photo, a map or a 3D scene is planned once more, with the list of them.
  What is left is on Corrections with the place to look, or with the shot that has the page already. Films on YouTube are left alone.
- **When the preview is updated**, a card whose words or figures stand on a page the film already has gives way to that page. All of them have to be on it, and a few
  words or a number only count on a page of the source they are from. "$10 million" is also found as "ten million dollars". A page you add yourself gets its marks the same way.
  Both are kept with your changes: Undo brings the card back, and it then stays. The on-screen fact-check reads such a shot again.
- **A page that is missing** is listed on Corrections and before you approve the cut, with where to look for it. Until it is there the shot shows the words set in
  type, and says so on screen. Add the page on Downloads, or show something else.

A page takes a card's place, so there is no more to read than before. A page whose words are read out is heard more than read: it does not count for the 35%, only for
the two in a row. Films planned earlier keep the shots they have (their shots have no `page_first`).

### What a film was sent back for

Five things one film was corrected for again and again (Dec 2026). The planner is told each of them, and the checks say what slips through. It is
advice, on Corrections and before you approve the cut; films on YouTube and Shorts are left alone. The checks are free.

| | The planner | The check |
|---|---|---|
| **A new picture each time** (`tools/lib/variety.mjs`) | A face is for the moment the viewer meets a person, and once more at most. Each chapter is told who was met before it, and photos with a known face are the first to be staged in 3D. The photo search does not pick a photo another shot has, unless there is no other | The same photo in two shots, under any file name; more than two photos of one person, or two in a row |
| **Real film for new events** (`recent.mjs`) | The film search is told which lines tell of the last ten years, and looks for those first | Shots of such events when none shows film and nobody looked for any |
| **Country and place together** (`mapview.mjs`) | Where a country claims, threatens or holds a place, it names the country (`map.whole`), and the view is widened by the country's real outline until both are in it | None: a map that needs it and does not name it is for you to see |
| **What is marked is what is said** (`marks.mjs`) | The whole claim is marked, not a name out of it. A chapter whose pages mark other words than are read out is planned once more | Other words marked than are read out; only a name marked; none of the marked words said. What you marked yourself is not held to the last one |
| **An ending that settles it** (`retention.mjs`) | The question of the opening is answered plainly, what the sources leave open comes before that, and the last picture is a new one | The last two lines when they stop at what nobody knows; a last photo that was shown before |

None of them can tell whether a picture is the best one for its words. That is what watching the preview is for, or the paid editor's look.

### Your own changes

Change pictures in the Studio or in `scenes.json`, and lines in the Studio or in `lines.json`. `scenes.plan.json` holds what the
agent planned; the difference is kept in `overrides.json` and goes back on top after every new plan. A change is tied
to the spoken words it was made on, so it finds its shot again when the numbers move. One that has no place left is not
forced on: it is listed with the reason, also on the status page, and tried again on the next plan.

```bash
node tools/overrides.mjs --project projects/<slug>             # your changes, and the ones that did not fit
node tools/overrides.mjs --project projects/<slug> --drop 2    # forget one that did not fit
```

Pictures, film, page scans, Blender clips, picks and credits are stored under their shot's number, so they move to its new one
at the same time (`tools/lib/pictures.mjs`). A shot that now wants another picture starts without one and turns up in the next
search. Shorts follow the shots they borrow; one that is gone is marked `gone:` and fails the Shorts check until you choose
another. The folder from before is kept as `assets.before-<time>/`: delete it when the new plan is right.

### What is on screen

Every number, date, name, label, border and link a shot shows has to rest on facts. The planner names them for each scene
(`fact_ids`), Claude reads each item against them, and a wrong one is corrected in the plan and read again. Words you wrote
yourself are never changed, only reported. The answers (`onscreen.json`) hold for exactly the words that were read, so after
changing pictures, read the changed ones:

```bash
node tools/script-agent/onscreen.mjs --project projects/<slug> --estimate    # what is unread, and the cost
node tools/script-agent/onscreen.mjs --project projects/<slug>               # read it (paid); changes nothing itself
node tools/script-agent/onscreen.mjs --project projects/<slug> --again       # read every shot again, not only what changed
node tools/script-agent/onscreen.mjs --project projects/<slug> --only C1-S3  # read this shot once more, and what is unread
```

The status page also checks, for free, that the numbers on screen are in the facts behind them. Whatever the checker calls wrong is
listed, chapter titles, map titles and words without a number included.

The checker knows the fact sheet, the titles of its sources and the page or post on screen, so it can flag something true that
none of them says. In the Studio, press **This is right** beside the note (on the Overview or the shot itself) and say how you
know. The note goes, your reason is kept in `onscreen-right.json`, and nothing is rendered or paid for again. It holds for
those words only: change them, their line or their facts and the check speaks up again. Undo it on the shot.

The Script page has the same button for what the checks say about a spoken line, such as a number worked out from two dates. Those answers are kept in `script-right.json`.

## Your approval

Paid and final steps refuse to run until you have approved exactly what there is now. Any edit cancels it.

```bash
node tools/approve.mjs --project projects/<slug>             # what is approved, changed or waiting
node tools/approve.mjs script --project projects/<slug>      # before the voice is recorded
node tools/approve.mjs pictures --project projects/<slug>    # before downloading; also: film, posts, maps
node tools/approve.mjs 3d --project projects/<slug>          # each 3D shot, by eye: also before the full-size film
node tools/approve.mjs cut --project projects/<slug>         # before the full-size film
node tools/approve.mjs shorts --project projects/<slug>      # before a Short's voice and video
```

It shows what you are approving, with the checks worth a look, and waits for you to type yes. The Studio's dialogs do the same.
Never asked for: searches, drafts, previews, single chapters or shots, and the free test voice. Kept in
`projects/<slug>/approvals.json` (`tools/lib/approvals.mjs`).

Outputs: `script.md`, `narration.txt`, `lines.json` (lines with chapters), `scenes.json`, `chapters.json`, `facts.json`.

### Real film comes first

Before any shot is planned, the `film` stage looks for real film of the story, so that shots are planned around what exists
(`tools/script-agent/film.mjs`; two requests, $0.20 measured on a 10-minute film; the search itself is free, takes a few minutes and downloads nothing).

1. The model names what a camera plausibly filmed, with the years in which film of it would still be honest to show.
2. The Internet Archive (US National Archives, early Library of Congress films, Prelinger, newsreels) and Wikimedia Commons are searched.
3. The model reads each film's catalogue record and says what it shows, quoting the record.

Then the rules in `tools/lib/archive-film.mjs` decide:

| | |
|---|---|
| Rights | a known public-domain collection, the US National Archives, Prelinger, an open licence, or published more than 95 years ago (free in the US; other countries can differ). An uploader's own claim is not enough |
| Date | the catalogue must give one that can be true: no sound in 1912, no ship that was not built yet, nothing coloured or sharpened by software. If its title names another year, the label gives both |
| What it shows | the quote has to be in the record. Fiction and re-enactments are left out |
| The event itself | only if it was made that year or the next |
| Period film | anything else that fits: used only over general words, and the screen says so with what it really shows ("Period film: canal locks, Gatun, 1912") |

What was found, what was left out and why is in `archive-film.json` and in the Studio (Script agent, Real film). If the archives have less than the
target for film, the other kinds take the time. A story that ends before 1895 is not searched for. A film whose shots were planned
before this stage existed is left alone unless you ask (`--from film`, which plans its pictures again). The Library of
Congress refuses automated searches, so its own site is not searched.

**A busy archive is not an empty one.** Wikimedia Commons often has no time for a search. After two searches without an answer it is
left alone while the other archives are asked, and then asked again with longer and longer pauses, for about five minutes
(`ARCHIVE_WAITS="15,30,60,90,105"`, in seconds). An archive that says it is asked too much is left alone at once. What still has no answer is kept in `archive-film.json` (`waiting`) and is
never reported as "nothing found".

**When its search refuses, its lists are read.** Commons also files film by subject ("Videos of ..."), and those lists often answer when the
search does not. The search words are turned into the names Commons uses (through Wikipedia's redirects), and the lists are read one request every
five seconds (`ARCHIVE_PAUSE`), until Commons asks us to stop. Film that is filed elsewhere is missed this way, so these searches are kept
apart (`listed`), the Studio says so, and `--film-again` tries the search itself once more. If the lists do
not answer either, a subject is left without any film and there is room for more, the run stops before the shot plan:

```bash
node tools/script-agent/run.mjs --topic "..." --out projects/<slug>                             # the same command asks again, then goes on
node tools/script-agent/run.mjs --topic "..." --out projects/<slug> --film-again                # only ask again (free; about $0.10 to read what is new)
node tools/script-agent/run.mjs --topic "..." --out projects/<slug> --from scenes --go-on       # plan the shots without an answer
```

The Studio has the same choices on Overview and under Script agent, Real film. Film that turns up after the shots are planned changes nothing by
itself: `--from target` looks for a place for it.

**Europe's archives** are searched too once `EUROPEANA_API_KEY` is in `.env`. The key is free: make an account on europeana.eu and
request a Personal key under [Manage API keys](https://www.europeana.eu/account/api-keys). A Personal key is for one person's own,
non-production use; for a service or work at scale, Europeana asks for a Project key. Only film marked public domain, CC0, CC BY or CC BY-SA is
asked for, and only where the record names the film file itself. Searches are made in the country's language as well.
Before a file is touched, its host's `robots.txt` is read. Some archives, the Dutch Open Images among them, let you reuse their film but ask
programs not to fetch it: those are found and planned with, and you download them from their page. The film search says where to save each one.

**The US National Archives** are searched for photos and film once `NATIONAL_ARCHIVES_API_KEY` is in `.env` (free: ask `Catalog_API@nara.gov` for a
read-only key; it has 10,000 searches a month). [Their terms](https://www.archives.gov/research/catalog/help/api) ask that nothing the API returns is stored, and their site asks programs to
keep away from its files. So the engine works differently here (`tools/lib/national-archives.mjs`):

- It keeps the number of a record, its address and your pick, and nothing else. Titles, dates and rights are judged while searching and then forgotten.
- Only records marked "Unrestricted" are offered, and only when the date of the record itself fits.
- Downloads in the Studio asks for the title and picture again while the page is open. You pick; the search never picks one for you.
- You save the file from its page yourself, and add it on Downloads (or save it as `assets/<scene>.jpg`, for film `assets/footage/<scene>.src.mp4`).
- The script agent does not search there, because it keeps the record of every film as its proof. Many of their reels are found through the Internet Archive.

`tools/assets/search.mjs --archives` asks only them, and leaves other finds alone. This product uses the National Archives Catalog API but is not endorsed or certified by the
National Archives and Records Administration.

### The visual mix

Set what share of screen time each kind of picture should get, and the scene planner works towards it:

```bash
node tools/mix.mjs --project projects/<slug>                              # target next to what the video has now
node tools/mix.mjs --project projects/<slug> --set "3d=30, photos=20"     # your own; the rest fills in around it
node tools/mix.mjs --project projects/<slug> --set corvid                 # a preset: corvid, balanced, documents
node tools/mix.mjs --default --set balanced                               # for every project without its own
node tools/script-agent/run.mjs --topic "..." --mix "corvid, quotes=5"    # or straight away, for a new video
```

The default, `balanced`, gives quote cards no share of their own: what is quoted is shown on its real page, so documents aim for 19%.
A card may still be used where there is no page to show.

It aims for 8% archive film. **Real film is wanted wherever it exists:** when
the search finds more than the target needs, film may take up to twice its share, out of the other kinds, and when it finds
less, the others take its place. That is room, not a duty: what film does not use goes back to the others. A share you name yourself (`footage=5`) is never raised. Kinds: `3d` (Blender sets and city aerials), `photos`, `maps`, `documents`, `data`, `footage`, `quotes`.
It is an aim, not a quota: the planner is told never to choose a picture that does not show what is being said.

**The plan is held to it, twice.** Each chapter is measured as soon as its shots are planned. One that is far over on pages, maps
or cards (more than 8 percent, and at least two shots) is planned once more, and the plan nearer to the target is kept, unless it
lost a film or a page that is read out (another request, $0.50 for a long chapter, only when needed). After 3D and film are
planned, the `target` stage measures the whole plan and looks at every shot once more for what is missing: 3D, photos, maps,
and any film that has no place yet (one request, about $0.35, estimated). The rules are in `tools/lib/target.mjs`: pictures go only from a kind there is too
much of to one there is too little of, a shot you changed by hand stays, a page stays while it is being read out, and no 3D view is shown twice. What still
misses by 5 percent or more is listed with the reason, and shown to you before the voice is recorded: approving the script or
recording for the first time says how far off the pictures are, so that you can accept it or have them planned again. A film planned before this stage existed is left alone unless you
ask for it (`--from target`).

**3D the story asks for.** The same request names the moments that would be strongest in 3D if anything could be built,
whether or not there is a set: what is in the picture, which real photos, film or records to rebuild it from,
what the facts settle, what would be guessed, and which other films
could use it. It changes nothing by itself. Choose in the Studio (Script agent, Screen time and 3D); your choices are kept in
`projects/<slug>/ideas3d.json`, and this lists them over every film, for building the next set:

```bash
node tools/render3d/wanted.mjs
```

Setting a mix on an existing video changes nothing until its pictures are
planned again (`--from scenes`, or `--from board` for only 3D and film, or `--from target`; paid). Your own changes go back on top, and
the old `scenes.json` is kept as `scenes.before-<time>.json`. With no mix set, pictures follow the narration alone.

## 2. Archive material (free, needs approval)

```bash
node tools/assets/search.mjs --project projects/<slug>             # search only; opens nothing
open projects/<slug>/assets/review.html                            # check the picks
node tools/approve.mjs pictures --project projects/<slug>          # your yes to them
node tools/assets/search.mjs --project projects/<slug> --download
```

Photos: Wikimedia Commons (public domain and open licences only), ranked by how well the title matches
the query and rejected if dated far from the year asked for. Always look at review.html: picks are
usually right, not always.

**When the photo search refuses, the lists are read.** After two searches without an answer Commons' search is left alone, and its lists by
subject are read instead (`tools/assets/lists.mjs`), one request every five seconds (`ARCHIVE_PAUSE`). The names in the search words are
looked up on Wikipedia, so a part of a known name is not followed, nor a name that several people share. A photo from a list has to say more
than half of what was asked for, and `review.html` and the Studio name its list: check there that it is the right person. A list knows less than a
search, so `--fresh --only <scenes>` asks the search again another day. What got no answer at all is marked "not searched yet", never "nothing found".

Documents, in this order: for a US law, the Statutes at Large volume for its year; the archive.org item the research cited (or its recorded scan); Wikisource's
page-by-page transcriptions with their scans (much of the US Statutes at Large, treaties, state papers),
then an Internet Archive search by title. Documents still missing get a second pass: historical papers are
usually reprinted inside larger volumes, so it searches inside the volumes already used for this project,
official compilations on the video's subject ("correspondence", "papers", "diplomatic", "messages",
"treaties" in the title, before 1930), and the most-read pre-1930 books on it, trying 6-word windows of
the quote so a line break cannot hide it. A short quote is lengthened from the cited fact's evidence so
it pins one page. After download, every page is read with macOS's own text recognition
(`tools/assets/ocr.swift`, built on first use) and the quote is located on it (`tools/assets/locate.mjs`),
surviving words broken across lines, margin notes and small misreadings. The highlight is timed to the
words the narrator actually speaks. On screen the page is a sheet of paper tilted on a dark ground, the camera drifting in on
the quoted lines for the whole shot while a yellow marker sweeps each one; the source sits in a black strip at the
top left (`remotion/src/shots/Document.tsx`).

**Archive film.** Scenes with `"visual": "archive_footage"`, or any scene with a `"footage_query"` (and optionally
`"footage_years": [from, to]`), can play real film instead of a still:

```bash
node tools/assets/footage.mjs --project projects/<slug>                       # search; downloads nothing
node tools/approve.mjs film --project projects/<slug>                         # your yes to the picks
node tools/assets/footage.mjs --project projects/<slug> --download [--only C2-S28]
```

A scene planned around film that was found already (`"footage_film"`) is not searched for again. Otherwise the search looks in the
same archives, lists each candidate with its licence, size, length and description in `assets/footage.json`, and says what is
wrong with those whose rights or date do not hold; only one that holds is picked unasked.
Nothing over 400 MB is downloaded. After download it cuts up to 20 seconds from the best stretch inside one shot
(no cuts, no intertitles, most detail and motion, weighted to the first eight seconds) and saves a contact sheet
of the whole film (`assets/footage/<scene>.sheet.jpg`). The automatic pick can be on the wrong subject: check the
sheet, and if needed set `"segment": [start, seconds]` on the scene in `footage.json` and run `--download` again. Every
cut is checked for a title card or black leader in its first three seconds (the part most scenes show), with a
warning to move the segment.
The clip plays in place of the scene's photo, pillarboxed if it is 4:3, in black and white with grain and a slow
push, slowed (to half speed at most) if it is shorter than the scene, tagged with what it shows, and credited in `CREDITS.md`.
Film of today is the exception: with `"modern": true` on its entry in `assets.json` it stays in colour, fills the frame and has no tag, so give the scene a line saying who, where and when.
News footage from broadcasters is not searched: it is copyrighted, and using it is a fair-use call to make by hand.
Two shots of one reel show different parts of it. Every download still waits for your approval, and every cut for a check
of its contact sheet: the catalogue says what is in a reel, not at which minute.

**Social media posts.** A scene with a `"post_url"`, or a quote or document scene whose cited source is a post,
can show the real post: `node tools/assets/social.mjs --project projects/<slug>` lists the posts with
their author and words; after `node tools/approve.mjs posts --project projects/<slug>`, `--capture [--only <scene>]` renders each through
the platform's own public embed (X, Bluesky, Mastodon-style servers) in headless Chrome, screenshots it, finds the
quoted words in it with on-device OCR (text in images too) and saves it as the scene's page, credited
"Post by <name> on <platform>, <date>". It plays as a document shot that opens on the whole post (who, where, when)
and pushes in while the highlighter sweeps the quote. When the narration translates the post, set `"post_quote"` to
the words as posted (e.g. the original Spanish); the sweep is timed to the words the narrator says. Posts are never
recreated. Truth Social refuses automated requests: save a screenshot yourself as `assets/<scene>.post.png` and run
the tool to place the highlight.
An embed also cuts a long post short: for one of those, save your own screenshot the same way and add `"post_own": true` to the
scene, with `"post_by"` when the account only copied the words. Light or dark mode both work.

Not used, because they block or forbid automated access: HathiTrust, the Library of Congress search,
the State Department's FRUS page images, UW-Madison's FRUS collection. Documents found only there show as a
typeset card with the quote, credited "text as published by" the source. Change a pick in
`assets/plan.json`. Credits for the description land in `assets/CREDITS.md`. Pick another picture later and the next download
replaces the file and its credit together, once you approve it.

**Posts planned by the script agent.** For a story that reaches the social media age, the researcher notes up to 6
posts by the people it is about, and only with an address it saw on a page. Each is then checked with the platform's own
public lookup (`tools/lib/posts.mjs`): it must exist, be by that person and say those words, or it is left out. Official
statements are often posted as a picture, which no lookup can read; those are used only if the words are found in the
captured image. A chapter shows at most one post, and until you capture it the scene is a quote card with the same words.

## 3. Voice (ElevenLabs, about $3–6 for 35 minutes)

```bash
node tools/approve.mjs script --project projects/<slug>          # once you have read script.md
node tools/voice/run.mjs --project projects/<slug> --voice <id>  # --max-usd 5 refuses if it would cost more
node tools/voice/run.mjs --project projects/<slug> --voice <id> --again C2-L4    # the same words once more (paid)
node tools/voice/run.mjs --project projects/<slug> --voice <id> --take C2-L4:1   # back to its earlier recording (free)
```

Defaults: normal speed, 0.5s between lines, 1.4s between chapters, pauses inside a line capped at 0.7s. `"pause_after": 2` on a line in `lines.json` leaves
that many seconds after it instead (a page to read, a moment to sink in); running the voice again then costs nothing, as every recording is kept.
Each line is cached, so re-running after an edit pays only for changed lines. `--mock` tests for free.

## 4. Cut (local, free)

```bash
node tools/assemble/remotion.mjs --project projects/<slug> --studio                # scrub in the browser
node tools/assemble/remotion.mjs --project projects/<slug> --chapter C1 --draft    # watch one chapter, half size
node tools/assemble/remotion.mjs --project projects/<slug> --only C2-S14           # watch one shot
node tools/approve.mjs cut --project projects/<slug>                               # your yes to the cut as planned
node tools/assemble/remotion.mjs --project projects/<slug>                         # the whole film: out/<slug>.mp4
```

**Review by chapter, fix by shot.** Every shot is rendered once and kept (`tools/assemble/segments.mjs`, in
`projects/<slug>/cache/`). After a correction, run the same command again: only the shots it touches are rendered (the
shot itself and the next one, which holds its dissolve; a
re-recorded line renews its chapter from there on, not the next chapters). Pieces are joined without re-encoding and
the one mastered mix goes on top, so there is no seam and no step in volume. `--list` shows what would be rendered,
`--fresh` renders the chosen shots anew. Previews go to `out/preview/<slug>/`.
Measured on a film of 6:46 (M4 Pro): whole film 5.6 min from nothing; chapter 1 draft 46 s; one corrected shot 9 s;
the whole film after that correction 30 s with its checks.

Each scene starts on the words it illustrates. The plan (`tools/assemble/plan.mjs`) is written to `remotion/public/<slug>/timeline.json`
with the images, cropped map outlines and the mixed audio, then rendered by the React project in
`remotion/` (one component per shot kind in `remotion/src/shots/`). Shots crossfade; each is lengthened
by the crossfade so every picture still starts on its words. Captions run on the narration's clock.
Remotion is free for individuals; a company of more than 3 people needs its paid licence.

**Period maps.** Maps are drawn for any region from Natural Earth outlines (`tools/maps/world-10m.json` for close-ups,
`world-50m.json` for wide views; rebuild with `node tools/maps/build-world.mjs`). A map with a `year` hides modern
borders and any reservoir made after that year (no Gatún Lake on a 1903 Panama map). The states of the time appear as
labels, and only lines a cited fact describes are drawn (a treaty line through the towns it names, a front, a route);
lines without fact IDs are dropped. No historical-borders dataset is used: the one available is GPL-3.0 and unverified.

**Org charts.** Visual `org_chart` shows who answered to or acted for whom: typed paper boxes on the dark ground,
built level by level, each link drawing down from its parent. A `dashed` link (drawn red, with a `link_label`) marks a
contested, irregular or secret tie; `highlights` light a box red when the narrator says its words. Several top boxes
sit side by side. Spec (`scene.org`): `{ "title", "nodes": [{ "id", "label", "sub", "parent", "link", "link_label" }],
"highlights": [{ "node", "say" }], "fact_ids" }`. The script agent plans them (2 to 10 boxes, up to 4 levels, every
box and link from cited facts; otherwise the scene becomes a data card).

**No chapter cards.** A script is written and checked in chapters, but nobody sees them in the film: no cards and no chapter titles. The music plays
alone for three seconds at the start, over the first shot, and after that the story runs through. The chapters' titles are in the chapter list for
YouTube. A film can ask for them: `--chapter-cards skip-first` opens each chapter but the first on a full-screen black card ("CHAPTER TWO", a gold
rule, the title in a large serif) in a 3-second pause in the narration, where the music's crossfade lands; `all` puts one in front of the first
chapter as well; `none` has no pauses and a banner over each chapter's first shot. To keep a choice for a film, put it in
`projects/<slug>/film.json`: `{ "chapter_cards": "skip-first" }`. Cards were the usual until Dec 2026.

**Credits on screen.** One rule for photos, pages and film (`mustCredit` in `tools/lib/film.mjs`): what is free to use without a
credit (public domain, CC0, a collection given for free use, drawn for the film) shows none and is listed with the video instead,
in full in the package's `sources.txt`. On screen stay the credits that have to be there: a licence that asks for one (CC BY), a
short excerpt of someone's work, a social post (who and when), anything whose rights are not clear, and the makers of the maps.
A page still says what it is (its own title if it has no label), and film what it really shows.

**Photos carry few words.** Most have none: the subtitles carry what is said and the description lists the sources. A photo gets one plain line under it
when a viewer needs it: who a person is, the first time they are seen, and what a picture really shows when it could be taken for the event and is not
("House of Commons, 1961"). The planner is asked for this, the plan is held to it (`tools/lib/labels.mjs`), and the check "Photos carry few words" says
where a film as it stands has more, or the same words twice. A line that you write yourself in the Studio is always shown. Films planned before Dec 2026 keep their words.

**One colour for each side.** The outline lists the 2 to 4 sides of the story and every name each may appear under. The first gets red, then blue,
green and gold, and keeps it on every map (land, dots, arrows, names of empires), card, timeline, chart, the thumbnail and the Shorts
(`tools/lib/sides.mjs`). What belongs to nobody stays plain. To change it, put your own list in `film.json`: `{ "sides": [{ "name": "France",
"countries": ["France"], "also": ["French", "Paris"], "color": "blue" }, ...] }`; an empty list turns it off. A film without a list looks as before,
and is told when a country changes colour from one shot to another. Where a map must tell two countries apart that are nobody's, give its fill a
colour no side has: `"mark": "green"`.

**A dive.** `"dive": { "place": "Saint Helena", "span": 0.7, "say": "a rock in" }` on a map: it holds wide, then goes down in one to two seconds to one of
its `places` and rings it (round the whole island, if it is one; the outline is Natural Earth's, so a very small one is rough, or missing and only
ringed). It needs about 4 seconds in all, and is left out with the reason if there is no time or it would hardly come closer. Such a map is drawn flat.

**Key words.** `"key": { "words": "in perpetuity", "say": "" }` on a document: once the line is marked, these 1 to 4 words come out of the page and fill
the screen. They have to stand in the scene's `quote` or on the page, or they are not shown. It is the same shot, so it adds nothing to the share of
things to read; on more than half of a film's pages it is too much, and the plan says so.

**One map through the film.** Where land changes hands at least three times (counting how it stood at the start), the outline lists those dated
moments, and one map comes back at each of them: it moves on from where the camera last stood, the date strip runs on to the new date, and the land
lights up and takes its new holder's colour as the narrator says so. It takes the place of ordinary maps and needs `sides`.
`tools/lib/onemap.mjs` decides everything on it; a scene only says which moment it shows (`"moment": { "id": "M2", "say": "declared independence" }` in
its `map`), so no scene can speak against another. Yours instead of the outline's goes in `film.json` (`"moments": []` turns it off):
`{ "moments": [{ "id": "M2", "date": "June 1794", "event": "Corsica takes the British king", "center": [9.1, 42.1], "span": 4.5, "places": [{ "name":
"Corsica", "lon": 9.1, "lat": 42.15 }], "holds": [{ "land": ["Corsica"], "side": "Britain" }], "fact_ids": ["F4"] }, ...] }`. `holds` gives only what
changes; who had it before follows from the earlier moments. `land` is a country (today's borders), or a place on the map: an island is coloured whole,
a town by its dot. What is neither is drawn by hand, as `{ "name": "Canal Zone", "strip": {...}, "side": ... }` or `{ "name": "...", "area": [{ "lon",
"lat" }, ...], "side": ... }`. A moment without a year, a fact or a change is left out with the reason; there are 3 to 6. It is always a flat map.
The date and event on the strip are read by the on-screen check; a correction goes into the scene.

**Country fills.** A map's `fills` wash countries in red (the subject) or gold (a second party) as the narrator
names them: `{ "countries": ["Panama"], "label": "", "color": "red", "say": "declared independence", "fact_ids": ["F17"] }`.
Several countries in one fill share a colour and label. Shapes are Natural Earth's (public domain), built once with
`node tools/maps/build-countries.mjs` from `tools/maps/src/ne_*_admin_0_countries.geojson`; they are TODAY's borders,
so on a period map a fill needs `fact_ids` (else plan.mjs drops it) and the script agent fills only states whose
borders then were about the same as today. `"without": [{ "name": "An island", "lon": 10.4, "lat": 50.2 }]` beside `countries` leaves a small island
uncoloured that was not theirs yet. Empires and vanished states get a `regions` label instead.

**Strips.** For a zone along a canal, railway or river, a fill takes a `strip` in place of `countries`:
`{ "strip": { "points": [{ "lon": 10.2, "lat": 50.1 }, ...], "miles": 10 }, "label": "RAILWAY ZONE", "label_at": [10.6, 50.3], "ends": "the zone was given back", "fact_ids": [...] }`.
It is drawn `miles` wide in all along those points. `"without": [{ "name": "A town", "lon": 10.4, "lat": 50.2, "miles": 2 }]` in the strip leaves a place out of it. `ends` works for countries too: at those words the colour goes and a faint
outline stays. The script agent does not plan strips itself; they are put in by hand or by Claude Code.

**3D terrain maps.** A map shot with a span up to 40 degrees is drawn as lit 3D relief (Three.js, the camera
tilting down as it pushes in) when its elevation tiles are on disk; otherwise it falls back to the flat map.
Tiles are AWS Open Data Terrain Tiles, chosen per shot by scale:

```bash
node tools/maps/terrain.mjs --project projects/<slug>          # list the tiles each map shot needs
node tools/maps/terrain.mjs --project projects/<slug> --fetch  # download the missing ones (~0.1 MB each), after approve.mjs maps
```

`--flat-maps` on `plan.mjs` turns terrain off. The shot carries the credit "Elevation: Mapzen / AWS Terrain
Tiles (SRTM, GMTED, ETOPO1)". Reservoirs and lakes are drawn from Natural Earth, period rules included.

**3D city shots.** A scene with `"visual": "city"` is an illustrative aerial of a real street plan in the
"architect's model" style (OpenStreetMap footprints as plain blocks, parks with trees, low sun, haze), the camera
drifting in on a focus point. Its spec, in `scenes.json`:

```json
"city": { "lon": -79.53475, "lat": 8.95246, "radius": 900, "label": "Panama City", "glow": true,
          "date": "3 November 1903", "place": "Panama declares independence", "year": 1903 }
```

`radius` is the metres of street plan needed around the focus (default 1200). A `year` before 1950 caps buildings
at 5 storeys and notes "today's street plan · heights simplified" on screen: the outlines are always today's.
Bridges are left out. The area comes from the public Overpass API (several servers tried in turn), kept with the film in
`projects/<slug>/streets/`, with `index.json` recording what each file covers. A Short uses its film's. `tools/maps/osm/` holds the
one area that comes with the engine:

```bash
node tools/maps/city.mjs --project projects/<slug>          # list each city shot and whether its area is here
node tools/maps/city.mjs --project projects/<slug> --fetch  # download the missing areas (~1-5 MB each), after approve.mjs maps
```

Without its area a city shot falls back to the scene's `map` if it has one, else a title card. The shot carries
the credit "Buildings: © OpenStreetMap contributors" (required by the ODbL licence). The script agent's scenes
stage proposes city shots (about one per chapter at most, for street-level places whose plan survives), usually with
a fallback map; scenes from earlier runs can get one by hand.

**No pinboard.** The board of polaroids and red string is dropped: it is worn out, and no film gets one any more. A film that
was made with it still draws the same (`tools/assemble/board.mjs`), and `board=` in a target mix is refused.

**Pictures behind cards.** One stage over the whole film, after the chapters' scene plans, chooses its 3D scenes, its archive
film and what stands behind each text card. The stage and its file keep their old name: `--from board` (one medium-effort
call, about $0.3 estimated) and `board.json`. `"backdrop": "<scene id>"` names an archive-photo or
document scene, and the card plays over that picture, darkened and drifting, credited like a photo. A card with no
fitting picture stays plain; backdrops can also be set by hand in `scenes.json`.

**Music.** Put tracks in `projects/<slug>/music/` (mp3, wav, m4a, aac, flac or ogg), for example from the
YouTube Audio Library (free, cleared for YouTube; prefer tracks marked "attribution not required", and no vocals).
`plan.mjs` then mixes them under the narration with `tools/assemble/music.py`: each chapter gets the next track in
name order, looped with a crossfade if it is too short, crossfaded into the next chapter's track, faded in and out,
about 10 dB under the speech and ducked a further 12 dB while the narrator talks (about 22 dB under the voice),
so it comes up in the pauses; the master is -14 LUFS. `"volume_db"` in `music.json` turns the whole bed up or down. To choose tracks per chapter, where in a track to start, or a level trim, add
`music/music.json`:

```json
{ "cues": [ { "at": "C1", "file": "Tense Hour.mp3", "offset": 4.0, "gain_db": -2 },
            { "at": "C2", "file": "Slow Burn.mp3" },
            { "at": 300.5, "file": "Resolution.mp3" } ],
  "credits": ["Tense Hour by Artist (YouTube Audio Library)"] }
```

`credits` are written to `music/CREDITS.txt` for the video description. With no music folder the old synthesized
drone plays; `--bgm none` gives narration only.

**3D reconstructions.** A scene with `"visual": "scene3d"` is an illustrative 3D set in the same model style as the
city shots (simple shapes, faceless mannequin figures, warm low light, haze, a slow camera move)
(`remotion/src/shots/Scene3D.tsx`). No label says that it is a reconstruction: the faceless figures do, and one sentence in the video's description. There are eleven sets (table below).

```json
"scene3d": { "set": "chamber", "date": "1914 to 1921", "place": "U.S. Senate",
             "figure": "$25 million", "lines": ["to Colombia", "US Senate: 1921"] }
```

`date` and `place` make the top-left stamp; `figure` and `lines` put a large number lower left, as Corvid lays figures
over a scene. Up to three lines come in one after the other. To bring each in as it is spoken, give `say` the words to wait for,
one per line, or `null` for the usual timing: `"say": ["to Colombia", null]`. Everything written on the shot must come from the
narration. A reconstruction carries no photo credit (a real page on the desk keeps its own).

**The 3D sets.** `tools/render3d/clips.mjs` lists them with the years they suit and their options; the script agent,
the mix and the checks read that list.

| Set | Shows | Options in `scene3d` |
|---|---|---|
| `study` | a desk by lamplight in a book-lined room with a fire, at night | `people` seats two figures, one writing (a signing, a meeting); `shot: "page"` goes close, `paper` lays a scene's real page on it; `room` study/hotel |
| `warship` | white gunboats off a jungle coast, 1875-1925 | `ships` 1-3, `flag` none/american/british/french/russian/dutch |
| `chamber` | the United States Senate in session, 1859-1949, after photographs of its chamber; no other legislature | |
| `commons` | Britain's House of Commons sitting, its chamber as rebuilt in 1950, after photographs; no other parliament | |
| `westminster` | the Houses of Parliament from the Thames at nightfall, the clock tower's dials lit | |
| `street` | a town street, 1840-1930 | `style` european/colonial, `crowd`, `time` |
| `harbour` | a quay with a ship alongside, 1600-1935 | `ship` steam/sail, `ships` 1-3, `crowd`, `time`, `land` temperate/jungle |
| `dig` | a canal or railway cutting, 1860-1914 | `state` working/abandoned, `land` jungle/dry |
| `march` | soldiers marching along a railway through the jungle, 1850-1945 | |
| `town` | a real city from the air, on its own street plan | `lon`, `lat`, `radius`, `year`, `glow` |
| `hotel` | a grand hotel front at night, rising to one lit window, 1870-1935 | |
| `station` | a steam train in at a night platform, one man meeting two, 1850-1935 | |
| `gold` | gold bars, sacks and coins on a strongroom table | |

`crowd` is `none`, `few`, `crowd` (a gathering) or `troops`; `time` is `day` or `night`. For example
`{ "set": "street", "style": "colonial", "crowd": "troops", "date": "3 November 1903", "place": "Colón" }`.

**Sets of your own.** A place or an event rebuilt for one film goes in `projects/_sets/`, with your films and not with the engine (which is
public): `sets.json` lists it, `{ "yard": { "what": "...", "years": [1890, 1910], "only": true, "views": { "gate": "what this camera shows" } } }`,
and `yard.py` beside it draws it, with the engine's `common.py`, `kit.py` and the others to import. From then on it is a set like the rest,
in the script agent, the Studio and the checks. `"from": ["photographs of the yard, 1903"]` says which real photos, film or records it was rebuilt from (see below). `only` says it was built for one story, so other films do not count on it; say in `what`
what it stands for, and that it stands for nothing else. A set that cannot be used is left out, with the reason.

**Rebuilt from real evidence, new to each film** (`tools/lib/real3d.mjs`). The script agent is offered only sets that name what they were rebuilt
from (`from`), and of those only the views that no other film in `projects/` has shown. General sets (a study, a harbour, a marching column) are left for you
to choose by hand; `--stock-sets` offers them all. What else the story wants in 3D comes as an idea with its evidence. The checks name every
3D shot that rests on nothing or was in another film, until you have judged it by eye.

**A town** takes the same spec as a city shot (above), but inside `scene3d`, and stands on the same street plan, which `city.mjs` fetches for it too
(after your yes). The script agent can stage one, and in the Studio you paste its place on the map in Storyboard. A town that does not say
where it is, or whose plan is not here, is not rendered. `year` before 1950 caps the storeys; `glow` lights the square at the focus red. The
shot says "today's street plan" and credits OpenStreetMap, and so does the description.

**A warship flies a flag only when you say whose she is.** `flag` is a navy's ensign, drawn in `flags.py`; without it there is none. Navies whose
ensign carries arms or an eagle (Germany, Italy, Spain) are not in the list, rather than drawn wrong.

**Views.** Every set has two to six cameras, chosen with `view`: study `wide lamp over desk high far`, warship `wide bow
broadside high horizon`, chamber `wide rostrum speaker members high`, commons `wide box questions high`, westminster `wide clock`, street `wide high low side back tower`, harbour
`wide high water cargo across gangway`, dig `wide high floor machine bench rim`, march `wide low high side`, town `wide low high`, hotel `rise street window`, station
`platform meet wide` and gold `push slide top`. The dig has the same cameras in both states,
so one shot can follow the other: the same cutting, years later. Its machines follow photographs of the French works in
Panama (named in `dig.py`), the study follows photographs of private libraries of about 1900 (named in `indoors.py`), and the chamber photographs of the Senate's room of about 1880 and 1901 (named in `chamber.py`); the commons follow photographs of the rebuilt room (named in `commons.py`). Street, harbour, dig and march also take `variant` (1, 2, 3...): another town, port or stretch of line of the
same kind, with other houses, colours, ships, cargo, light and people. The script agent sets both: no view of a set twice
(except, after three minutes, by the other light or with other people), at most two scenes of one set in a row, and the
same place always looks the same.

**3D by length.** A longer video needs more different pictures, so the 3D share follows what the sets can show
(`tools/lib/coverage.mjs`), counting only sets rebuilt from real evidence and views that are still new. Where that is too few, the
share is lowered and the rest of the mix takes the time, rather than repeating, and the script agent asks for that many scenes to be built. `--estimate`, the script agent and
`tools/mix.mjs` all say so before anything is spent. New sets raise it.

A stamp whose year does not suit the set is refused (no gas lamps in 1964, no steamer in 1698). Only the study, warship
and chamber can also be drawn live in the browser, more simply; for any other set the shot shows its stamp on a plain ground until its clip is rendered.
To add a set: a script in `tools/render3d/`, an entry in that list, and its name in `remotion/src/types.ts`.

**Your eye on the 3D.** No program can tell whether a 3D shot is good enough, so the whole, full-size film waits until you have
said so of every one (`tools/lib/looks.mjs`). The Studio's 3D page plays each beside a benchmark: a shot of yours, from any film, that
the others have to live up to ("Use as benchmark"). "Redo" asks what is wrong and puts it on Corrections; "Good" closes that. A draft is
enough to judge by. A yes holds for the finished clip, a reworded stamp and a longer shot, and is asked for again when the set, its camera or its code changes. Drafts, chapters,
single shots and `--no-3d` do not ask, and a Short is approved as a whole. What makes a set good enough: it is plain at once what to look at; something is close to the
camera and haze in the distance; the light comes from one side; something moves; no blank face close up, and no large part of the picture empty
or black. Build it from real photographs, and name them in its script, as `dig.py` does.

**When Blender fails.** A scene whose script stops, or that comes out with frames missing, is named with its reason, its old clip is kept, and the others are still rendered. A
draft goes on without it; the full-size film stops there.

**Draft and finished 3D.** A preview or film first renders the Blender clips it is missing: with `--draft`, half-size
ones (about a minute a shot), kept apart in `assets/render3d/draft/`; otherwise the finished ones (2 to 8 minutes a
shot, about 9 for the dig). `--no-3d` skips that. A clip is redone only when what Blender draws changes (`tools/render3d/clips.mjs`): not for
a reworded stamp or a slightly shorter shot. A film never passes off a draft as finished: the checks name it.

**Cinematic look (default for 3D).** Blender renders get depth haze, bloom, a slight lens fringe and a film grade
(warmer highlights, teal-leaning blacks, less saturation, AgX High Contrast), built in the compositor from the depth
pass (`cinematic()` in `tools/render3d/common.py`; no volumetrics, so no grain). The study and chamber keep a glow round the lamp and the glass ceiling. The overlay adds 2.39:1 letterbox bars, with the
date stamp in the top bar and captions in the bottom one. `"look": "clean"` in a scene3d spec keeps the plain look.

Every set has a Blender script of its name in `tools/render3d/`. They share `common.py` (materials, camera, the film look), `kit.py` (people,
buildings, lamps, water, sky), `flora.py` (jungle, hills, cloud, smoke) and `indoors.py` (people at a desk or on their feet, with faces, hair, collars and
hands; books, carpets, wallpaper, curtains, armchairs, a fire). What Blender gives over drawing live
in the browser: bevelled edges, real materials (wood grain, leather, brass, paper), lamp light with soft shadows and
ambient occlusion, depth of field, and figures fused into smooth single bodies. After `plan.mjs`, run

```bash
node tools/render3d/render.mjs --project projects/<slug>   # per frame on an M4 Pro: study ~2 s, chamber ~1.4 s, warship ~6 s (animated sea)
```

then `plan.mjs` again: it plays `assets/render3d/<scene>.mp4` under the shot's stamp and figure. A scene re-renders only
when its spec, its length, the set's script or a module that script imports changes, so an edit to `common.py` renews every clip. Do not edit one while a render runs.

**Flashing in a new set** has had three causes, each noted where it was fixed. Many lamps overflow Blender's shadow memory: raise `shadow_pool_size` and
coarsen the lamps' shadows (`street.py`). A sea of many kilometres shadows itself: turn its shadow off (`town.py`). A camera far away with a near clip of
centimetres lets the sea show through the land: raise `clip_start` (`town.py`). A single still does not show it; look at a run of frames.

Needs Blender (`brew install --cask blender`).
The script agent's `board` stage proposes reconstructions too: about one scene per two minutes, at most two per
chapter, only on photo or card scenes where one of the sets truly shows the moment (an action such as a
signing, ships sent, a vote, rather than a person, whose portrait stays). It never stages a footage
pick; a page close-up needs a real document scene, else it becomes the wide room. Precedence on one scene: footage, then reconstruction, then a card's photo backdrop.

## 5. The editor's check (about $1 for 10 minutes)

```bash
node tools/script-agent/editor.mjs --project projects/<slug> --measure      # the free part; also done after every full render
node tools/script-agent/editor.mjs --project projects/<slug> --estimate     # what the rest would cost
node tools/script-agent/round.mjs --project projects/<slug> --estimate      # every paid check that is needed now, and the cost; without --estimate it runs them (paid)
node tools/script-agent/editor.mjs --project projects/<slug>                # all of it (paid); --what S1 for a Short, --what draft for the last draft
```

The last look before a film goes out. It changes nothing in the film; it says what it would change, on the Publish page.

- **Measured** (`tools/lib/measure.mjs`): flashes, pictures that stand still, stray sounds between words, lines much louder or quieter than
  the rest, words shown too briefly to read, and the render's own checks. Old film flickers by itself, so flashes in it are not counted, and
  neither is a map rushing down to a place. A short word between two pauses is not a stray sound.
- **Seen by Claude**: three moments of every shot (six of a long one) beside the words said over it: does the picture fit, can the words
  be read, is anything broken? Then the whole film at a glance: repetition, pace, opening, ending. That second look also
  drops what the first got wrong or what is only taste.
- **Your answers**: a *measured fault* goes away only with a new render. A *point to answer* is either turned into a correction or stays as it is, with
  your reason; the editor is told and does not raise it again. A *suggestion* waits for nobody.
- **Fixed is not yet in the video**: a fix changes the plan, and the video only with the next render. Every point, and every note on Corrections, says which: "Not in the
  video yet" or "In the video". It is worked out shot by shot, from what each render showed (`runs/rendered/`), and not from whether a note is closed. After a new
  render, Publish lists what the editor found in the last one until it has looked again.
- **The lock**: until the file that is there now has been looked at and nothing is left to fix or answer, the Studio shows no copy
  buttons on Publish and hands out no files, and the review pages in `out/package/` say why. A new render locks it again; then only the shots that
  look or sound different are paid for. It cannot stop you from uploading the file in `out/` by hand.
- **It cannot hear.** Whether the voice reads well and the music fits is for you to judge.

Reports and answers are in `projects/<slug>/editor.json` (`tools/lib/editor.mjs`).

### What was asked

Every request to Claude is kept word for word with its answer, cost and time, and the line of code that wrote it: in
`projects/<slug>/runs/requests/`, shown in the Studio under each step of the Script agent and on the Editor page (`tools/lib/requests.mjs`).
It holds no key and is in no Git repository. Pictures sent to the editor are kept for its last three checks.

```bash
node tools/script-agent/requests.mjs --project projects/<slug>     # what each step would ask today; free, sends nothing
node tools/script-agent/editor.mjs --project projects/<slug> --only C1-S3,C2-S5   # try the editor's instructions on a few shots, for cents
```

That is for a film made before requests were kept, and for working on the instructions: change one, rebuild, and read the difference
before paying for it. It is made from the film's files as they are now, on a throwaway copy, so it is not exactly what was asked
back then. A step that asks several things in turn shows the first.

## 6. Package for upload (free)

```bash
node tools/package.mjs --project projects/<slug> --open
```

Builds `out/package/<slug>/`: three thumbnails and titles to test against each other, a description with chapters,
sources and credits that fits YouTube's 5,000 characters, tags, and subtitles on the film's own clock. `index.html` is
the page to review it on: the thumbnails as small as people see them, copy buttons, checks and the upload steps.
Nothing is uploaded.

- **In the Studio**, Publish is a checklist in the order YouTube Studio asks. A tick is for what was there when you ticked it: if the description, a thumbnail or
  the subtitles change later, that step says so. Give it the video's link at the end ("Mark as uploaded"; Shorts have the same): the film's page then links to it, the
  captions use its title, and after the upload it lists what changed since. A new render cannot replace the file of a video on YouTube, and it says that too.
  From then on, what is still open about that video is no longer counted as work: Corrections keeps it under "For a new upload", with every note as it was, and
  taking the mark off puts it back.
  Kept in `projects/<slug>/published.json` (`tools/lib/published.mjs`). Nothing talks to YouTube.
- **How it is watched** (the Results page). Drop two downloads from YouTube Studio's Advanced mode there, as the .zip they came in: the report "Audience retention" of one video, and the
  table under "Content", which is about all your videos at once and is shared out to the films they belong to. The page puts the viewing curve on the words that were heard at each moment, and lists the
  lines that lost more people than the lines around them, with what the script check had said about each. It knows a video by the link you gave when you marked it as uploaded, and a curve by the title in the name of its file. With few
  views it says how much one viewer moves the curve, and calls nothing a finding that is less than two of them. The lines are kept with the curve in `projects/<slug>/results.json` (`tools/lib/results.mjs`), so it
  is still read against the film that is up when you change it later. Nothing talks to YouTube.
- **Being found by search.** Each film has a main search phrase: the 2 to 4 words someone who wants the story would type. The script agent picks it in the
  `package` stage, from the searches in your Google Trends lists when they are about the film (the Trending page), else by its own judgement, and the page says which. The third title is
  written for search, with the phrase in its first 30 characters; the other two are written for curiosity; the first lines of the description say it once. On Publish you can
  choose another phrase (kept in `projects/<slug>/search.json`, which a new package leaves alone) and rewrite the first lines, and it shows for free whether the words say the phrase (`tools/lib/search.mjs`).
- **The file for YouTube** has the film's title as its name: `out/package/<slug>/upload/<title>.mp4`, and for a Short `out/package/<slug>/shorts/S1/<title>.mp4`. It is the last render
  under a second name, so it takes no space, and it follows a new render or another title. This is there so that you pick the right file: YouTube is reported to have said that a file's name does not
  matter for being found, and that the title does. Deleting a render from `out/` frees its space only when its name here is gone too (`tools/lib/upload-file.mjs`).
- **The words** are in `projects/<slug>/upload.json`, written by the script agent's `package` stage (a few cents; for
  an existing project: `run.mjs ... --from package`). Every title and thumbnail names the facts it rests on. Edit it by
  hand and run the command again.
- **Thumbnails** (`remotion/src/thumbnail.tsx`) use the film's own pictures in three layouts: `person` (someone lifted
  off their photo by macOS, on this machine: `tools/assets/cutout.swift`), `scene` (a filled map, a 3D scene or a photo)
  and `document` (the real page with its marked words). A `person` whose ground is a map can have `"pins"` in upload.json, 1 to 3 places as that map names them:
  they are circled on a bright map under the words, the person is placed so that no word touches the face, and a torn lower edge stays out of the frame
  (`tools/lib/thumbmap.mjs`; it uses the elevation tiles that are here, else the coastline, and downloads nothing). A is the one to bet on, and shows a face if the film has one. The checks point out more than
  four words, a word its own title already says, and a long word that is slow to read.
- **Chapters**: YouTube shows them only from three stamps up, at least 10 seconds apart. A film with fewer chapters gets
  more stops from `extra_chapters`.
- **Sources and credits**: shortened step by step to fit. Public-domain pictures become one line; posts and licences that
  need credit are always named; when sources do not fit, the most used stay and `sources.txt` holds the full list for
  the first comment.

## 7. Shorts (9:16, for YouTube Shorts, Reels and TikTok)

```bash
node tools/script-agent/shorts.mjs --project projects/<slug> --estimate   # what writing them costs; without --estimate it writes them (paid). --count 4, --method loop
node tools/script-agent/shorts.mjs --project projects/<slug> --id S4 --about "what it tells" --on "March 3, 2027" --estimate   # one more, or one again; the others stay as they are
node tools/shorts.mjs --project projects/<slug> --list                    # check the words, lengths and the voice cost (free)
node tools/shorts.mjs --project projects/<slug> --mock --plan             # hear them in the Studio's Preview with a free test voice, seconds
node tools/shorts.mjs --project projects/<slug> --mock --draft            # the same as video files, half size
node tools/approve.mjs shorts --project projects/<slug>                   # your yes to their words and pictures
node tools/shorts.mjs --project projects/<slug> --voice --open            # real voice (paid), finished videos, review page
node tools/shorts.mjs --project projects/<slug> --thumbnails              # only their thumbnails, seconds (free)
```

A Short is not cut out of the film. Each tells one small story of its own, using only the film's `facts.json`, in a layout
made for a phone. It settles what its first line opens, and leaves the film's own question to the film.

There are two ways to write them. Choose with `--method`, or on the Studio's Shorts page:

| `--method` | What it is | Length | How many |
|---|---|---|---|
| `why` (the usual one) | Something odd that is true, asked as a "why" and answered. Opens on a map, asks its question by the third line, ends on a short dry line, then "Subscribe for the history behind the news." | 60 to 100 s | 6, or 5 if the facts hold no more good stories |
| `loop` (before Dec 2026) | One turning point, whose ending runs back into its first line. No question, no subscribe line | 30 to 45 s | 3 to 5, by the film's length |

`why` comes from what does well in geography Shorts on YouTube, read from public pages in December 2026. The numbers are in
`tools/lib/shorts-methods.mjs`. They are view counts, which do not show how long people watched, so judge it by your own Shorts.
A Short's maps look like the film's. For bright daylight maps instead, give that Short `"maps": "bright"`.
In the `why` way, words on a dark background are the last resort: a real page, photo, film, map or 3D scene goes there instead, and more than one such card in a Short is said.
Each Short keeps the name of its method in `shorts.json` and is checked by that method's rules; one without a name counts as `loop`.
The instructions Claude gets are in `tools/script-agent/shorts-prompts.mjs`.
Without `--id` a run writes the whole set anew (the old one is kept as `shorts.before-<time>.json`); once some are on YouTube, use
`--id` with `--about`. `--on` is the day it goes out, for an anniversary. A picture in `assets.json` whose name starts with the Short's
(`S4-harbour`) is offered to it, and its `"label"` is the line shown on it.

- **The words and pictures** are in `projects/<slug>/shorts.json`, from the script agent (one call writes, a second checks
  every line against the facts) or by hand. A scene with `"from": "C1-S3"` takes that film scene whole: its photo, page,
  map, film or 3D set; whatever the Short's scene says itself wins, so change the Short and not the film. `"picture"` shows a picture the film never does:
  its name in the film's `assets/assets.json`, with a `"visual"`. `"credit"` puts a shorter credit on a page or photo that needs one. `--list` flags a number or quotation that the cited facts do not hold.
- **In the Studio** the Shorts page does all of this. Say there what the film is called on YouTube: every caption sends people to it by that name
  (`title_used` in `upload.json`). An edit is refused when the tool would refuse it, noted in `edits.jsonl`, and can be undone. Only a line that changed is paid for again.
  Where a Short stands is worked out in `tools/lib/shorts-now.mjs`.
- **Each Short is a small project**, `projects/<slug>/shorts/<slug>-S1/`, rebuilt from `shorts.json` every time, so do not
  edit it. Voice, plan, kept shots, 3D and checks work as for a film. A line said as in the film reuses its recording.
- **The tall layout** (`remotion/src/size.ts`, `shots/Tall.tsx`): photos fill the screen, pages open on their marked lines,
  maps and text are larger, 3D is rendered again in 9:16, captions come two or three words at a time, and nothing
  that matters sits where the apps put their buttons. The film's own layout is untouched.
- **Music**: YouTube Audio Library tracks may not be licensed outside YouTube, so such a Short also gets
  `S1.reels-tiktok.mp4`: the same picture and voice over music generated here.
- **Thumbnails** (1080x1920, `S1.thumbnail.jpg`) are a few words over one of the Short's own pictures, made with its final video. The words come from the
  script agent and are checked with the lines; change them and the picture on the Shorts page, under "For the upload", where "Show in Finder" takes you to the file (on a phone: Download). Like the film's, one can show **who and where**: someone cut out
  of a photo in the Short (`person`, `stand`), before a bright map with one to three of its places circled (`pins`), the lit countries lit there too. They are kept
  as `"thumbnail"` in `shorts.json`, and are no part of the video: a change touches neither your yes nor the editor's check. A picture that sits badly is
  moved there by hand (`zoom`, `x`, `y`, `down`, `at`: see `tools/lib/short-thumb.mjs`). Not every YouTube account can add one to a Short.
- **Output**: `out/package/<slug>/shorts/`, with a page to review them, titles and captions. Links in a Short cannot be
  clicked, so set YouTube's "Related video" to the film.

## Status page and run log

```bash
node tools/status.mjs --project projects/<slug> --open      # builds projects/<slug>/runs/status.html
```

Every step writes to one log, `projects/<slug>/runs/events.jsonl` (`tools/lib/runlog.mjs`): when it ran, how long it took,
whether it succeeded, what it cost (Claude and ElevenLabs), each scene it handled, every warning (filed under the
scene it names), every approved download with its licence, and the checks it ran at the end (`tools/lib/checks.mjs`):

| Stage | Checks |
|---|---|
| Script | outputs written, known visual types, every scene tied to a line, lines cite facts, what is on screen rests on facts and was read, your own changes that did not fit |
| Assets | every photo scene has a picture, listed files exist, credits recorded |
| Voice | every line has audio, audio matches the current script, no empty lines, lengths agree |
| Plan | no black gaps, last shot runs to the end, words on screen can be read in time, no more than three pages of text in a row, no dropped scenes, fallbacks and placeholders, 3D rendered in Blender, mix length |
| Render | length matches the timeline, -14 LUFS, peaks under -1 dBFS, no black frames, chapter list |

The status page shows the five stages (done, stale, failed, not run) with time and spend, what needs you (failed
checks, picks not downloaded, 3D drawn live, continuity notes), every scene with a frame from the latest render, its
planned and final visual, picture, credit, line and notes (filter to the ones to look at), and the run history.
Fast checks run each time; the check of the finished video is cached until the file changes (`--recheck`).
Blender and the music mix are logged by the steps that call them (render3d, plan).

## Testing the pipeline

```bash
npm test                 # after changing code, before committing: about two minutes
npm run test:quick       # no rendering: under a minute
npm run test:blender     # also renders one small Blender draft
```

Makes a one-minute test film in a temporary folder with the real tools, from script to upload package. It is free, works
offline and leaves your projects alone: Claude, ElevenLabs and Wikimedia are replaced by stand-ins (`tests/stand-ins.mjs`),
and any other address is refused. The stand-in model makes mistakes on purpose (a wrong fact, a map line with no source, a
1900 warship in 1780, a wrong number on a card), and the test checks that each is caught. It also stops a run at its spending
limit and goes on, tries every guarded step without your approval, and plans again under changes made by hand. Every kind of shot is drawn once and compared with the
picture it should be.

When you change how a shot looks, its comparison fails. Look at `out/selftest/shots.jpg`; if it is what you meant, run
`npm test -- --update` and commit `tests/expected/shots.json` with the change. A new script stage or kind of shot needs
an answer or a scene in `tests/film.mjs`.

It does not test: whether real Claude answers are good, the live archives and social posts (they change, and need the
internet), whether your key works, or how the film sounds.

## Is Claude's work any good?

The tests above use made-up answers, so they say nothing about that. Evals do: cases whose right answer is known beforehand.

```bash
node tools/evals/fact-check.mjs --list                        # the sets
node tools/evals/fact-check.mjs --set <set> --estimate        # what a run costs
node tools/evals/fact-check.mjs --set <set> --context         # copy the script, facts and quotation checks from the film (free)
node tools/evals/fact-check.mjs --set <set> [--repeat 3]      # run it (paid), and compare it with the last run
```

**The fact-checker** gets lines with known errors among lines that are right, with the very instructions and pages it has for a film
(`tools/script-agent/fact-check.mjs`). It is scored on what it catches *and* on what it flags for nothing, each with the range the true
figure is likely in. A comparison names every case that got better or worse, and says when the difference can be chance.

It gets what a film's check gets beside the lines: the script of that chapter, the other facts from the same sources, and whether a
program found each quotation on its page. `--set <set> --context` copies them from the film into the set, for free; a set made by **Add a
missed error** has them already. Do it again after a run: the pages that run opened then count for the quotations. The lines of the eval
stand in the script as they are asked about, and a line that cites a fact the set has wrong is left out, so no answer is given away. A
quotation that was made wrong is reported as not on its page, as it would be in a film. A comparison says when two runs were not shown the same.

**How it got there** is kept too: every tool call in order (the pages it opened, what it searched for, the code it ran), with what came
back or why it failed, tied to the lines that rest on it. The Evals page shows them under **Tool calls**, and warns of a line called wrong
without being confirmed at a source, a page that did not open or was asked for twice, and a check that ran out of pages. A search made from
code comes back locked, so what that code printed cannot be shown. The calls are read from `runs/requests/`, so they are on the Mac that
ran it, and `tools/lib/calls.mjs` says what each one holds. Runs from before 22 December 2026 have only the addresses and the search words.

It also counts how many lines were really checked at their source. A chapter's check may open a page for each source it cites (up to 22),
one at a time. In some cases the research itself is wrong (`sheet`), so the line agrees with it and only the source shows the mistake.

- Change the instructions, run one set, read the cases. When it helped, confirm it once on a set you kept aside. Never write an
  instruction out of a case's own words: that gives the answer away.
- When an error gets past the checker and a person finds it, add it on the Evals page (**Add a missed error**): it goes in among the lines around it. Those are worth most.
- Sets quote your films, so they live with them, in `projects/_evals/fact-check/`, with the results beside them. `tools/lib/evals.mjs` has the format.

## Git and media

This repository is the engine only. Films live in `projects/`, which it ignores; keep them in a private repository of
their own if you want their history (`git init` inside `projects/`). Neither should hold media, so back these up separately:

| Not in git | Getting it back |
|---|---|
| `projects/*/audio/` (narration, and the paid lines in `.cache/`) | from a backup; recording again costs money |
| `projects/*/assets/` (pictures, film, post captures, 3D clips) | from a backup; or download and render again |
| `projects/*/music/` tracks | from a backup; or YouTube Audio Library |
| `projects/*/runs/` (run log and spend) | from a backup |
| `.env` | type the key in again |
| `tools/maps/terrain/` | `node tools/maps/terrain.mjs --project projects/<slug> --fetch` |
| `tools/maps/src/` | Natural Earth GeoJSON (naturalearthdata.com); only needed to rebuild the map files |
| `out/`, `remotion/public/`, `projects/*/cache/` | made again by the tools |

Commit after each approved step (script, pictures, cut), so any version can be brought back. There is no need for
`scenes.before-*.json` copies any more.

## Folders

- `studio/`: the control app (`server.mjs`, `actions.mjs`, `jobs.mjs`, and the page in `web/`)
- `tools/script-agent/`: research and script
- `tools/assets/`: archive search and download
- `tools/voice/`: ElevenLabs narration
- `tools/assemble/`: the shared plan (`plan.mjs`), the evidence board layout (`board.mjs`), the music mix (`music.py`), the shot cache (`segments.mjs`) and the Remotion wrapper (`remotion.mjs`)
- `tools/audio/vendor/`: the backup synthesized music and mixer, from explainer-video (MIT)
- `tools/render3d/`: the 3D sets (a Blender script each, sharing `common.py`, `kit.py`, `flora.py` and `indoors.py`), the list of them (`clips.mjs`) and the renderer (`render.mjs`)
- `tools/lib/`: what the steps share: approvals, spending limit, checks, run log, edits, notes, the editor's lock
- `tools/evals/`: how good the fact-checker is
- `remotion/`: the Remotion project (composition and shot components)
- `tools/maps/`: world outlines (Natural Earth source files in `src/`), elevation tiles (`terrain/`, fetched by `terrain.mjs`), street plans for city shots (`city.mjs`; a film's own are kept in its folder, and `osm/` holds the one that comes with the engine)
- `tests/`: the one-command test (`npm test`)
- `projects/`: your films, not part of this repository (see Git and media)
