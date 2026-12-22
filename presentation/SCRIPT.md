# Musafir presentation script (12 slides)

Order: Usman, Gohar, Ahmed, Usman, Gohar, Ahmed. Two slides each turn. Same text is in the speaker notes. About 4 minutes in total.

---

## USMAN  (slides 1-2)

**Slide 1**
Assalam o alaikum, we are group G08: Usman, Gohar and Ahmed. Our project is Musafir, an agentic AI trip planner for Pakistan. You type one goal, like five days from Islamabad to Hunza for eighty thousand rupees, and it plans the trip with real tools and checks its own work.

**Slide 2**
The problem is that a chatbot guesses. On a map Islamabad to Hunza looks like one day, but on the Karakoram Highway it is about fifteen hours, passes close in winter, and costs creep over budget. Our idea: the LLM decides and writes, tools bring every number, and code checks the result. Costs are estimates and Musafir never books or pays. Gohar will show how it works.

---

## GOHAR  (slides 3-4)

**Slide 3**
Thanks Usman. The agent is a LangGraph state machine. It checks safety, parses the goal, splits it into sub-goals, then the act step repeats: choose a tool, run it, read the result. What it learns changes the plan, for example a fifteen hour drive adds an overnight stop. After drafting, code validates the plan, and if it fails the agent replans, three tries at most.

**Slide 4**
This is the live view in the app. You can see every thought, every tool call with its source and time, and the task list ticking off. This run made ten tool calls, one replan, and one provider switch, where the first model was rate limited and the next one answered. Nothing is hidden. Ahmed will show the result.

---

## AHMED  (slides 5-6)

**Slide 5**
Thanks Gohar. The first draft cost one hundred thirty-two thousand rupees, over our eighty thousand budget. The validator caught it, the planner switched to budget stays, and the final plan is seventy-four thousand. Then you decide: approve it, ask for changes, or report a road closed. Nothing is final until you say so.

**Slide 6**
Safety runs as plain code before any model sees the text. It refuses prompt injection, data leaks, unsafe routes like closed passes or night mountain drives, and budget tricks like money is no object. Our safety tests went from seventy-seven point eight percent to one hundred after fixes. Back to Usman for the architecture.

---

## USMAN  (slides 7-8)

**Slide 7**
Here is the whole system. A React web app talks to a FastAPI backend with live events. The core is one LangGraph agent with checkpoints. It calls Groq first, then Gemini, then plain rules, so a plan always finishes. Below are four tools, ChromaDB for travel guides and SQLite for memory. n8n automation is optional.

**Slide 8**
The app: sign in with Firebase by email or Google, plan a trip from one sentence, and use Ask Musafir for quick questions, even in Roman Urdu. Now Gohar will go deeper on the tools.

---

## GOHAR  (slides 9-10)

**Slide 9**
There are four tools: routes from OSRM with a mountain-road time correction, weather from Open-Meteo, a budget estimator, and a search over our twelve travel guides using RAG in ChromaDB. Every number comes from a tool, and the guide text is cited in the plan. If nothing matches, the plan says so instead of inventing an answer.

**Slide 10**
The validator is plain code. It checks the days, the budget, daily driving hours, closed passes, and that every figure came from a tool. If a check fails, the planner picks one fix, like a cheaper stay or a flight for a very long drive, and reruns only what changed. After three tries it returns the best partial plan. Over to Ahmed.

---

## AHMED  (slides 11-12)

**Slide 11**
We tested with twenty-six trip cases and eighteen attack cases. The first run had task success of eighty-four point six percent; after fixing the bugs it found, all main metrics are one hundred percent. Live safety is ninety-four point four, because one new phrasing slipped through. We also have one hundred twenty-eight unit tests.

**Slide 12**
Honest limits: costs are estimates, no booking, domestic trips only, guardrails are patterns so new phrasing can slip through, and free model tiers get rate limited. To run it, double-click run.bat on Windows. Thank you, we are happy to take questions.

---
