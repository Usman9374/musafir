# Musafir presentation script

Agentic AI Lab (IT-458L) · Group G08
Usman 230966 · Gohar 230930 · Ahmed 230958

About 12 minutes. Slide numbers match the deck. Say it in your own words, the lines are a guide. Arrow keys move slides, `F` goes full screen.

Run the live demo (optional) after slide 10: `run.bat` on Windows, then open http://localhost:5173.

---

## USMAN: slides 1 to 5 (about 3 minutes)

**Slide 1, title**
Assalam o alaikum everyone. We are group G08. I am Muhammad Usman, with Syed Gohar Hussain and Ahmed Raza. Our project is Musafir, an agentic AI trip planner for Pakistan.

**Slide 2, team**
All three of us worked on every part: the agent, the tools, the web app, the evaluation and the documentation. Today I will cover the problem and the architecture, Gohar will explain how the agent works, and Ahmed will cover control, safety and results.

**Slide 3, the problem**
Planning a trip in the north is harder than it looks. Islamabad to Hunza is about 669 kilometres, and a map app makes it look like one day. On the Karakoram Highway it is about fifteen hours of driving. Passes like Babusar and Khunjerab close in winter. And costs add up quietly until you are over budget. A normal chatbot just guesses all of this.

**Slide 4, the idea**
Our rule is simple. The LLM decides and writes. The tools bring every number. Code checks the result. You type a goal like "5 days, Islamabad to Hunza, 80,000 rupees". The agent breaks it into sub-goals, calls real tools, checks the plan, and you approve it at the end. All costs are estimates and Musafir never books or pays for anything.

**Slide 5, architecture**
This is the whole system. The React app talks to a FastAPI backend, live updates come over server-sent events. The core is one LangGraph agent. It uses a LangChain layer for the models: Groq first, then Gemini, and if both fail, rule-based planning, so it always finishes. Under the agent there are four tools, ChromaDB for the travel guides, and SQLite for memory and checkpoints. n8n is optional. Now Gohar will explain the agent. *(hand over)*

---

## GOHAR: slides 6 to 10 (about 4 minutes)

**Slide 6, LangGraph**
Thanks Usman. The agent is a LangGraph state machine, not a fixed chain. There is one typed state and 14 nodes. First a guard checks the input, then the goal is parsed, memory is loaded and the goal is split into sub-goals. Then the act node runs the ReAct loop: choose a tool, run it, read the result, repeat. An observation can change the plan, for example a fifteen hour drive adds an overnight stop in Dasu. After drafting, a validator checks the plan in code. If it fails, the planner replans. The graph also pauses and waits for the user, and it saves checkpoints so it can continue even after a restart.

**Slide 7, live activity**
This is a real run. The app shows the agent working: the guardrail passing, each thought, each tool call with its source and time, and the tasks ticking off. Here you can see 10 tool calls, one replan, and one provider switch, where the first model was rate limited and the next one took over. Nothing is hidden.

**Slide 8, tools and RAG**
There are four tools: routes from OSRM, weather from Open-Meteo, a budget estimator, and a search over our travel guides. We added local knowledge, for example mountain road times are doubled because OSRM is too optimistic there, and winter closures are built in. For RAG we split twelve guides into 61 chunks in ChromaDB, keep only good matches, and cite the guide in the plan. Tool arguments are checked with Pydantic before they run.

**Slide 9, self-correction**
This is my favourite part. The first draft with comfortable stays cost 132,115 rupees, over the 80,000 budget. The validator caught it. The planner tried the combinations of skipped activities, stay level and transport, and picked the one with the smallest comfort loss that fits: budget stays, 74,365 rupees. Only the budget tool ran again. The validator also checks days, driving hours, closures, and that every number came from a tool.

**Slide 10, result**
The result is a day-by-day plan with times, weather, hotels near each stop, a map, a packing list and emergency numbers. You can copy it or save it as PDF. *(demo here if time allows)* Ahmed will continue. *(hand over)*

---

## AHMED: slides 11 to 16 (about 4 minutes)

**Slide 11, human in the loop**
Thank you Gohar. Nothing is final until the user approves. The graph stops with a LangGraph interrupt. You can approve, ask for changes like "cheaper" or "we are 3 people", edit budget or days, or report a road closed. Only the affected tools run again. If a destination, days or budget is missing, the agent asks, up to three times.

**Slide 12, memory and Ask Musafir**
We have four kinds of memory: working state, checkpoints, long-term preferences and trips in SQLite, and the knowledge base. A preference is saved only when the user sets it, or states it and approves the plan, and they can edit or delete it. Ask Musafir is a separate chat for quick questions. It understands Roman Urdu, as you can see, refuses off-topic requests and never changes trips.

**Slide 13, guardrails**
Safety rules run first as plain code, before any model. They block prompt injection, data leaks, out-of-scope requests, unsafe routes, budget tricks and card numbers. On top of that the goal is treated as data in every prompt, tool calls must match a pending sub-goal, the validator rejects numbers no tool produced, and output is scrubbed for keys.

**Slide 14, evaluation**
We tested 26 trip cases and 18 safety cases, offline and live. The first run had task success of 84.6 percent, budget adherence 85.7 and safety 75 in our first baseline. We found real bugs, like planning "money is no object" instead of refusing, and fixed them. Now all main metrics are 100 percent, and faithfulness was 100 percent throughout. In the live run safety was 94.4 percent, because one new phrasing got past our rules, and we list that honestly.

**Slide 15, accounts and n8n**
Users sign in with email or Google through Firebase. The backend verifies the token and saves the profile in Firestore, and trips and preferences are stored per account. n8n has two optional workflows, one for trip requests and one for a notification on approval.

**Slide 16, limits and next steps**
Limits: costs are estimates, no booking, no live prices, domestic only, and guardrails are patterns so new phrasing can slip through. Next we want a live road-status source, a learned classifier next to the rules, and ids taken only from the sign-in token. *(hand back)*

---

## USMAN: slide 17 (about 30 seconds)

**Slide 17, close**
To run it, double-click run.bat on Windows and open localhost 5173. The full documentation and the IEEE paper are in the repository. Thank you, we are happy to take questions.

---

## Likely questions

- **Why LangGraph and not a prebuilt agent?** We need loops, pauses for approval, checkpoints and control over which tool calls are allowed. A hand-built graph gives that.
- **What if the LLM is down?** The next provider is tried, then the rule-based planner. The plan still completes.
- **How do you stop made-up numbers?** Tools produce every figure, and the validator rejects any figure that does not match a tool output.
- **Does it book anything?** No. Costs are estimates and booking requests are flagged.
- **What was the hardest bug?** Pick one from the evaluation list: the crash on a long drive that could not be replanned, or "money is no object" being planned.
