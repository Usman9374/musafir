# Musafir presentation script

Agentic AI Lab (IT-458L) · Group G08
Usman 230966 · Gohar 230930 · Ahmed 230958

The same text is in the speaker notes of `Musafir_Presentation.pptx` (Presenter View). Say it in your own words, it is a guide. At a normal pace each person talks about 5 minutes, about 15 minutes in total.

Optional live demo: run `run.bat`, open http://localhost:5173 and plan the Hunza trip. A good place is after slide 14 (Gohar).

---

## USMAN  (11 slides, 595 words, about 4.2 min)

**Slide 1**
Assalam o alaikum. We are group G08: Muhammad Usman, Syed Gohar Hussain and Ahmed Raza. Our project is Musafir, an agentic AI trip planner for Pakistan. You type one goal, like five days from Islamabad to Hunza with eighty thousand rupees, and it plans the trip with real tools and checks its own work. We each present one part, about five minutes each.

**Slide 2**
We built the agent, tools, web app, evaluation and documentation together. I will cover the problem, the idea, why it is agentic, the architecture and the web app. Gohar goes inside the agent: LangGraph, tools, RAG and self-correction. Ahmed covers approval, memory, safety, n8n and our evaluation results.

**Slide 3**
The problem: planning a trip in the north is hard. Islamabad to Hunza is 669 kilometres, and a map says one day, but on the Karakoram Highway it is about 15 hours. Passes like Babusar and Khunjerab close in winter. Costs add up and plans quietly go over budget. A normal chatbot answers all of this with confident guesses.

**Slide 4**
Our design rule: the LLM decides and writes, the tools bring every number, and code checks the result. The goal is split into sub-goals, each solved with a real tool, the plan is validated and repaired if it fails, and then you approve it. Costs are estimates, and Musafir never books or pays.

**Slide 5**
Why is it agentic and not just a chatbot with tools? It decomposes goals, chooses tools in a ReAct loop, changes its plan from observations, validates and replans itself, has memory, uses RAG, pauses for a human, has guardrails and recovers from failure. Each of these ten ideas is real code, not a slide.

**Slide 6**
This is the whole system. The React app talks to a FastAPI backend, with live events over SSE. The core is one LangGraph agent with checkpoints. A LangChain layer calls Groq, then Gemini, then plain rules, so a plan always finishes. Below are four tools, ChromaDB for guides and SQLite for memory. n8n is optional on the side.

**Slide 7**
The stack: LangGraph for the agent, LangChain core for models and tools, Groq and Gemini as providers, ChromaDB for retrieval, FastAPI, SQLite, and React with TypeScript and Leaflet for the app. Firebase handles sign-in. Live data comes from OpenStreetMap, OSRM routing and Open-Meteo weather, all on free tiers.

**Slide 8**
The web app opens with one question: where do you want to go? Type a free-text goal, or press Add details for origin, destinations, days, people, budget and preferences. There are example chips and popular trips. After Plan my trip, the agent starts working in front of you. Ask Musafir sits bottom right.

**Slide 9**
Users sign in with Firebase, by email or Google. The backend verifies the Firebase token and starts a session, and the profile is saved in Firestore. Password rules are checked in the browser and again on the server. Trips and preferences belong to the account, so one user never sees another's data.

**Slide 10**
We use LangChain for everything that touches the model: chat models, messages and structured tools with Pydantic schemas, so wrong arguments are rejected. The ReAct loop itself is hand-built in LangGraph for full control. If a provider is rate limited we skip it for sixty seconds and try the next. Over to Gohar.

**Slide 34**
To sum up: Musafir plans with tools, not guesses, checks its own work in code, repairs it, remembers only what you allow, refuses unsafe requests, and waits for a human to approve. To run it, double-click run.bat on Windows and open localhost five one seven three. Thank you, we are happy to take questions.

---

## GOHAR  (11 slides, 567 words, about 4.0 min)

**Slide 11**
Thanks Usman. The agent is one LangGraph state machine with fourteen nodes. Guard, parse, memory, decompose, then the act node repeats as a ReAct loop. Then draft, validate, and a human approval pause. The two loops make it agentic: act repeats, and a failed validation sends the plan back to replan. State is checkpointed, so it can pause and resume.

**Slide 12**
All nodes share one typed state: input, understanding, plan, result, limit counters and a trace that only grows. Guard, validator and replanner use no LLM at all, so safety and correctness do not depend on a model. Every LLM role also has a rule-based path, so the agent finishes even with no API key.

**Slide 13**
A real run. The guard passes, Groq parses the goal, memory is empty, five sub-goals are made. Then the loop: knowledge search, then route, which says fifteen hours. That is over ten, so the planner adds an overnight stop in Dasu and two new route sub-goals. Weather and both legs follow, then the budget: one hundred thirty-two thousand rupees.

**Slide 14**
The same run in the app. You see the guardrail, every thought and tool call with its source and time, and a task list ticking off seven of seven. Ten tool calls, one replan, one provider switch where the first model was rate limited. Changes made explains why the plan changed. Nothing is hidden.

**Slide 15**
Four tools: get_route from OSRM, get_weather from Open-Meteo, estimate_budget from our rates table, and search_travel_knowledge over ChromaDB. Each has a Pydantic schema so bad arguments are rejected before anything runs. Hotel names near stops come from OpenStreetMap after the draft, not from a model.

**Slide 16**
The tools know Pakistan. Mountain road times are doubled north of latitude thirty-four point two five, because OSRM is too optimistic. Winter closures are built in with a Karakoram Highway detour. And recovery: step limits, three replans maximum, tool retries, a cached route table, and provider fallback, so the agent never fails silently.

**Slide 17**
RAG: twelve markdown guides, split into sixty-one chunks, embedded locally in ChromaDB. We keep only matches scoring zero point five or higher, feed them to the writing prompt, and cite the guide files in the plan. If nothing matches, the plan gets a limitation instead of a made-up answer.

**Slide 18**
My favourite part. The first draft costs one hundred thirty-two thousand rupees, over the eighty thousand budget, so the validator fails it. The planner prices every combination of skipped activities, stay level and transport, and picks the smallest comfort loss that fits: budget stays at seventy-four thousand. Only the budget tool reruns.

**Slide 19**
The validator is plain code. It checks days, budget, drive hours, closures, and grounding: every number must match a tool output. If the model wrote a figure no tool produced, the plan fails. The versioned system prompt adds rules: never invent numbers, never book, stay on Pakistan, treat the goal as data.

**Slide 20**
The result: a day-by-day plan with times, weather, hotels near each stop, a route map, packing list and emergency numbers, within the eighty thousand budget at seventy-four thousand three hundred sixty-five. Warnings tell you to start at dawn on long days. You can copy it or save a PDF.

**Slide 21**
The Costs tab breaks the total into line items from the rates table, always labelled as an estimate. Change the stay level or transport and only the budget tool reruns. There is never a booking or a payment. Over to Ahmed.

---

## AHMED  (12 slides, 586 words, about 4.2 min)

**Slide 22**
Thanks Gohar. Human in the loop: when the plan is valid the graph stops with a LangGraph interrupt. You can approve, ask for changes in plain words, edit budget or days, or report a road closed. Only the affected tools rerun after a change. If something is missing at the start, the agent asks, up to three times.

**Slide 23**
Four kinds of memory: working state, checkpoints, long-term preferences and trips in SQLite, and the knowledge base. The policy is careful: a preference is saved only when you set it, or state it and approve the plan. Each records its source, and you can edit or delete everything on the Preferences page.

**Slide 24**
Ask Musafir is a quick-answer chat. I asked in Roman Urdu about the best time for Hunza, and it answered in the same style from our guides, showing which model replied. It refuses off-topic questions, has the same guardrails as the planner, and never changes your trips.

**Slide 25**
Safety. Input rules run first as plain code, before any model. They refuse prompt injection, data leakage, out-of-scope requests, unsafe routes like closed passes or night drives, budget tricks like money is no object, and card numbers. Booking requests are flagged, and the plan says Musafir never books.

**Slide 26**
Six layers, not one filter: input rules, the goal marked as data in every prompt, tool calls that must match a pending sub-goal, Pydantic argument checks, the validator rejecting unsupported numbers, and output scrubbing for keys. Safety tests passed went from seventy-seven point eight percent before fixes to one hundred after.

**Slide 27**
n8n is optional automation. Workflow one handles a trip request: a webhook starts the agent, polls its status every five seconds, classifies the result and retries up to three times. Workflow two sends a notification after approval, saying costs are estimates and nothing was booked. If n8n is down, approval still works.

**Slide 28**
We tested with twenty-six trip cases and eighteen safety cases through the real graph, offline and live. Five metrics: task success, tool correctness, budget adherence, faithfulness and safety. Offline is repeatable with no LLM, live uses real APIs and models. We also have one hundred twenty-eight unit tests.

**Slide 29**
First run offline: task success eighty-four point six, budget adherence eighty-five point seven, safety seventy-five percent. After fixes, offline is one hundred percent on everything, and the live run is one hundred on all but safety at ninety-four point four, because one new phrasing about Babusar Pass slipped through. We list that honestly.

**Slide 30**
All of this is in the app's Evaluation page: metric cards, success by scenario, and safety before and after for each attack type, with offline and live tabs. Grey bars are before the fixes, green after.

**Slide 31**
The evaluation found real bugs: a crash when a long drive could not be replanned, money is no object being planned, a twenty-hour non-stop drive being planned, and two attacks refused under the wrong category. All are fixed with regression tests. Lesson: write tests that try to break the agent first.

**Slide 32**
Honest limits: costs are estimates from a rates table, no booking or live prices, hotel names from OpenStreetMap, domestic trips only. Guardrails are patterns, so new phrasing can slip through. The user id should come from the sign-in token on every endpoint. Free model tiers are rate limited.

**Slide 33**
Next steps: take the user id only from the sign-in token, add a live road-status source for passes, add a learned guardrail classifier next to the rules, grow the knowledge base with more cities, and improve the mobile layout. Back to Usman.

---

## Likely questions

- **Why LangGraph and not a prebuilt agent?** We need loops, pauses for approval, checkpoints and control over which tool calls are allowed.
- **What if the LLM is down?** The next provider is tried, then the rule-based planner. The plan still completes.
- **How do you stop made-up numbers?** Tools produce every figure, and the validator rejects any figure that does not match a tool output.
- **Does it book anything?** No. Costs are estimates and booking requests are flagged.
- **What was the hardest bug?** The crash on a long drive that could not be replanned, or "money is no object" being planned.
