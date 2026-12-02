# Noxil screen states (designer spec)

Source of truth: `noxil-design-handoff-2b91f8b4.zip` (newest; its files are dated 2026-12-02 00:00 to 00:05). The older `16af4ac9` zip is superseded: it lacks the `cw.js` tool, and its `noxil.css` (37 KB) and `extra.js` are older than the 2b91f8b4 versions (42 KB). Build from 2b91f8b4 only. Colors, radii, type, motion come from `tokens.css`. Layout is logical (RTL safe). Light theme default, dark optional.

## 1. Connector setup screen (full screen, never inline on the card)

Connect on a connector card opens a dedicated screen: back link, connector logo + name, then one centered column (max 560 px). Same header pattern as other pages (`hd`). Fields are the connector's token plus every data field it needs. No guessed defaults: a field starts empty unless the backend returns a value.

| State | What the user sees | Primary button | Notes |
|---|---|---|---|
| Empty | All fields empty, helper text under the token field ("where to find it", 1 link). Status tag: Not connected (grey). | Connect, disabled | Token field is masked, with a show/hide eye. |
| Token entered | Token masked, filled fields get a thin primary border. Unfilled required fields show a quiet "Required" hint, no red yet. | Connect, enabled | Dirty fields only are sent. |
| Verifying | Button shows spinner + "Checking", fields locked. | Disabled | Max 30 s then it becomes Verify fail with a timeout message. |
| Verify fail | Danger banner at the top of the form: plain reason ("Token was rejected", "Cannot reach the service", "Timed out"). The bad field gets a danger border + the same reason under it. Entered values stay. | Try again | Never clear the token silently. |
| Connected | Success banner (mint), status tag Connected, token shown as `••••` + last 4 only, Disconnect (ghost) and Save changes (disabled until edited). Channel connectors add the Enable toggle (channels.enable/disable) below, with the "restart needed" note when the backend says so. | Done | After Connect the toggle is OFF until the user flips it. |

Mobile (under 640 px): single column, buttons full width, banner sticks under the header.

## 2. The five designer-2 screens (density and states)

Density key: card grid gap 14 px, list rows 10 px gap, page max width via `.page-w`. Two column layout (`.two`) collapses to one column under 1000 px, left block first.

| Screen | Density | States to build |
|---|---|---|
| Overview | 4 KPI cards, feature grid card + recent activity card (4 rows). Medium. | Loading (skeleton KPIs), Normal, Gateway down (Gateway card danger, others dimmed, retry button), Empty activity ("Nothing yet today"). KPI numbers must come from the gateway, not the sample values. |
| Fallback | One toggle row, 3 chain rows (number, logo, name, model, up/down), add button, "Switch when" card with 3 toggles. Low. | Off (chain greyed), On, Test running (row-by-row ticks), Test failed on row N (danger tag on that row), Chain of 1 (move buttons disabled). Only 3 Noxil defaults shown from engines.status, no other guessed models. |
| Research | Question bar, brief card (left), plan card + sources card (right). Medium to high. | Idle (empty brief hint), Running (plan step 3 spinner, brief skeleton), Done (brief with numbered citations, sources linked), Failed (danger banner, Retry), No keys set (blocked card pointing to Models). |
| Browser | Live viewport card (left), task, action log, payment note (right). Medium. | Idle (no task, input), Running (cursor + last step spinner), Taken over by user (banner "You are in control", Resume), Done, Blocked site (site not in allowed list, ask to allow). Payment note always visible. |
| Voice | Waveform card, live transcript (left), summary + settings (right). Medium. | Idle (flat wave, Start recording), Recording (animated wave, button becomes Stop, timer), Processing (summary skeleton), Done (summary + actions), Mic permission denied (danger banner with steps). |

All sample text on screen must be replaced with real data or an honest empty state before a build counts. Nothing fake ships.

## 3. Paywall (the $19 tier)
Gating is off by default (`GATING.enabled=false`). Locked cards use `.locked` + lock badge, and the upgrade page uses `.lockpage`. Locked set today: autopilot, research, memory, voice, meetings, sandbox, fallback. The backend free/paid split is not final, so any change goes through the manager.

## 4. Documented deviation: Research
Research is deliberately NOT a standalone page. It opens a chat session with the Deep research plugin panel already open, restyled with the designer-2 research frame (styles.css only). This differs from the design frames in app.html (R.research), which show a separate page. The states in section 2 apply to the panel inside the chat.
