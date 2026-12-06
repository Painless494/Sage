# Engagement content review: from general trivia to TUN's own knowledge

## First, what I could and could not do

I have **no access to any TUN document or record.** The project I was given contains only the bot's code and an empty `data/knowledge/` folder. Your documents live in the bot's database on your server (uploaded with `/knowledge` or synced from Google Docs), which I cannot see. So I have **not written a single TUN fact, date, office, power, treaty or policy**, and I will not: anything I produced would be a guess, and a wrong constitutional "fact" is worse than none.

What I did instead is build the means to turn your real documents into engagement content **on your server, locally, with no AI**, with a person approving every item, and with the source and status of each item recorded and re-checked automatically. Then I improved the general content that remains.

## 1. Review of the existing built-in content

| Activity | Count | What it is | Verdict |
|---|---|---|---|
| Did You Know? | 58 | General facts: history 6, science 8, geography 7, economics 5, language 5, technology 5, psychology 5, military history 6, political systems 6, general 5. Each has a source note. | **Keep as the general layer, now the minority.** Most relevant to alliance life and worth keeping longest: political systems, military history, economics, psychology (groupthink, anchoring, sunk costs), history, technology. **First to switch off:** science (8), geography (7), general (5), language (5). None is about TUN. |
| Brain Challenge | 78 (68 + 10 new) | Riddles 15, maths 13, geography 10, history 8, lateral 7, science 7, logic 5, strategy 5, **economics 3, governance 3, military 2 (new)** | **Keep the logic, riddles, maths and lateral thinking** (they are the "brain" part). General knowledge (geography, history, science: 25) can stay at a low share. **New:** 10 hypothetical scenario puzzles on economics, governance, military and diplomacy. Each is labelled as hypothetical and answerable from the puzzle alone, so none says anything about TUN's real rules. |
| TUN Trivia | 0 | The engine is complete; there are deliberately no built-in questions | **Fill from your documents** (workflow below). This is where the constitution, institutions, policies and history belong. |
| Word of the Day | 72 (46 + 26 new) | Diplomacy 8, political 8, advanced English 10, academic 6, misused 6, foreign phrases 8, **administrative 10, economic 8, military 8 (new)** | **Keep all.** The new words (bylaw, mandate, jurisdiction, precedent, supermajority, abstain, amendment, secretariat, charter, sunset clause; fiscal, solvency, tariff, arbitrage, autarky, liquidity, subsidy, fungible; attrition, deterrence, armistice, belligerent, capitulation, reconnaissance, matériel, garrison) are the working vocabulary of governance, economics and war, taught with alliance-style examples. |
| Jokes | 86 (72 + 14 new) | politics_war 16, alliance 10, diplomacy 10, economics 10, military 10, tech 10, general 12, **tun 8 (new)** | **Keep.** New: 6 Politics & War jokes and 8 affectionate "TUN-flavoured" jokes about constitutions, quorums, amendments, councils, treaties, archives. They are generic institution humour with no dates, figures or claims about how TUN actually works (a test checks they contain no digits), and are easy to switch off one by one. |

Bottom line: the general material was accurate but not what you wanted as the main course. It is now the **supporting layer**, and the module favours your own content automatically.

## 2. How TUN content now takes the lead

- **Own content first.** `own_percent` per activity (Did You Know? 80%, others 70%): when you have your own items, that share of posts comes from them; the rest, general content. `/engage set setting:fact_own_percent value:100` makes it exclusive. `…_general_enabled off` removes general content entirely for an activity. If you have no items of your own, the general content keeps the module alive; if you switch general off and have nothing, it posts nothing rather than inventing anything.
- **Visible in `/engage status`:** per activity, how many items are yours versus general and the current share.
- **More categories** for your own items: facts get tun, constitution, institutions, treaties, military_standards, economy, policy; trivia gets treaties, policy, military_standards, economy as well.

## 3. Accuracy: source, status, history

Every TUN fact and trivia question **must** carry:

1. a **source**: document, section and version (for example "Constitution, Art. IV §2, v3.1");
2. a **status**, one of:
   - **current**: in force now (a provision, policy or standard that applies today);
   - **event**: something that actually took place (a decision, treaty, war, milestone);
   - **historical**: how things used to be, told as history;
   - **superseded**: a provision or policy a later version replaced;
   - **proposed**: put forward but **never formally adopted**;
3. optionally an **as-of** date or version.

The status is shown on the post ("✅ Current · as of v3.1", "📜 Superseded — no longer in force", "⚠️ Proposed — never formally adopted") and, for trivia, while the question is open, so nobody mistakes history for policy. The source is shown with a fact, and at the reveal for a question. Items without a source or status are refused. A built-in general fact is not a TUN claim and shows its own source note instead.

## 4. Building content from your real documents (no AI, you approve everything)

`/engage content draft document:<start typing a title>`

1. It reads the document from the knowledge base and **proposes fact-like sentences**: dates, responsibilities, requirements, votes, terms, treaties, changes. It uses plain rules, not AI. Headings, questions, links and fragments are skipped, and hard-wrapped lines are rejoined.
2. You see each candidate **with its heading and the sentences around it**, and choose **➕ Add as fact**, **❓ Add as trivia**, or **Skip**. A form opens pre-filled (the sentence, the suggested status, the source); you check it and set the status. For trivia you write the question and answer: UNAI proposes, you decide.
3. The item is saved with the document id, the exact passage and a fingerprint of the text.
4. **Older versions are offered too** (type the title and pick "older v1.0 (superseded)"). Archived versions of your documents are exactly where replaced provisions live, so they can be recorded as **superseded** history instead of being lost or presented as current.
5. **Visibility safeguard:** only documents every member can read are offered. A government-only or otherwise restricted document is refused unless you explicitly pass `include_restricted:true`, and the session then warns that what you add will be public.

Suggested sources to work through (you know your archive best): the constitution, current and every older version; doctrine and policy documents; military and economic standards; treaties and diplomatic records; the history archive and resolutions; documentation of your bots and systems. For events that no document describes, add them by hand with `/engage content add` and cite where the record is kept.

## 5. Keeping it true over time

- **Daily audit.** Every item drawn from a document is re-checked once a day (and on demand with `/engage content audit`). If **the passage it was based on has changed or been removed**, or the document was deleted or archived, the item is **switched off automatically** and flagged. Unrelated edits elsewhere in the document are ignored.
- `/engage status` tells you how many items are waiting for a re-check, and `/engage content list` marks them 🔄.
- To bring one back: compare it with the document, edit it if the provision changed (or add the new wording as a new item and mark the old one superseded), then `/engage content switch key:… enabled:on`. Switching it on confirms you re-checked it.
- Items you wrote by hand without a document link are not audited; they keep their source note for you to verify.

## 6. Recommended next steps

1. Run `/engage content draft` on the **current constitution**, then each **older version**, and add a first batch of facts (aim for 40 or more) and 15 to 20 trivia questions. Mark each item's status carefully.
2. Leave `fact_own_percent` at 80, then raise it or switch general facts off once you have a few dozen.
3. Skim the built-in general content once and switch off anything you do not like (`/engage content switch`).
4. Run `/engage status` after the first week to see the mix and any items needing a re-check.
