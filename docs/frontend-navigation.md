# Frontend screen and navigation plan

Defined **17 December 2026** as a layout/navigation interlude before Milestone 9. The screen map below is implemented locally. Existing business behaviour and server-side permission rules remain the baseline; verification evidence and remaining limits are recorded below.

## Screen map

### Shared visual conventions

The consistency pass uses the existing warm-white/amber palette and system Segoe UI/Arial font stack. Shared typography, heading levels, table headers, labels and field styling live in `apps/web/src/styles.css`. Text inputs, selects and textareas use `.form-control`, including sign-in, device registration, claim actions, filters and reply editing. Mobile fields use 16px text; checkbox and file input behaviour remains native. Sign-in and sign-out reuse the shared Button component, and panel refresh actions sit beside their headings on the right.

Desktop/mobile captures cover sign-in, overview, claims, devices, claim details, automation events and notification previews at 375px and 1440px. The final appearance/automation run passed 30 checks; the preceding navigation, registration, decision and deletion regression run passed 97 checks. Initial captures taken during lazy loading were replaced with captures that wait for screen content to load. Frontend build/type checking, lint, formatting and whitespace checks passed. The existing main-bundle size advisory remains; this was a Chromium/local-fixture review, not verification against live services or every browser.

| Screen        | URL                | Content                                                                                               | Access                                                              |
| ------------- | ------------------ | ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Sign in       | `/sign-in`         | Authentication and useful configuration/session feedback                                              | Signed-out users                                                    |
| Overview      | `/`                | Scoped dashboard metrics, role-appropriate work queue, plus separate Store staff Recent claims        | Active staff                                                        |
| Claims        | `/claims`          | Scoped claim list, filters, and pagination                                                            | Active staff, within existing claim scope                           |
| Claim details | `/claims/:claimId` | Claim facts, permitted workflow actions, history, photos, summaries, and permitted reply drafts       | Active staff, within existing claim scope and operation permissions |
| Devices       | `/devices`         | Device registration, serial lookup, and the existing claim-submission flow from a purchase            | Store staff within assigned stores; Admin across stores             |
| Automation    | `/automation`      | Outbox events/attempts/manual retries and the notification preview inbox, with clear sections or tabs | Admin                                                               |

The Devices screen does not imply an unimplemented inventory list. Warehouse assessment work is reached through the Overview work queue and Claims; no separate assessment feature is needed for this reorganisation. User management and settings pages are outside this slice.

## Navigation and access

- Each screen has a URL. Claim links from the dashboard, lists, automation events, and notification previews all navigate to the same `/claims/:claimId` screen.
- Browser Back/Forward, refresh, and direct links should preserve the selected screen and claim identity. Claims use optional `status` and `page` query parameters (page size remains 20). Invalid or repeated filter values show a reset link without fetching claims. URLs must not contain access tokens or other credentials.
- Sidebar links reflect role permissions. All active staff see Overview and Claims; Store staff/Admin also see Devices; Admin also sees Automation. The current screen is visibly identified and announced with an appropriate active-navigation state.
- NestJS remains the authority for authentication, roles, store/assessor scope, and every protected operation. A hidden navigation item does not protect an endpoint. Direct entry of an inaccessible route must not grant access or display stale records.
- Signed-out users see the sign-in screen. After sign-in, resolve active staff access before rendering operational screens. Inactive/forbidden access and invalid sessions retain useful feedback. Signing out clears protected screen content.
- Visible claim-detail actions continue following current permissions and workflow rules. In particular, reply drafts remain limited to Support/Admin, while claim viewing and summaries use the broader existing claim read scope.

## Layout and behaviour

Signed-in screens prioritise the user's next operational action. Replace the foundation landing page, obsolete stage labels, and placeholder navigation in the signed-in workspace with the real screen layout. Keep fictional portfolio branding clear without placing development implementation details in routine business workflows.

Use a consistent header, navigation, page title, and content area. The desktop sidebar must remain usable on smaller screens through an accessible compact navigation treatment. Links and controls must support keyboard use, visible focus, readable status labels, and accessible names.

The signed-in workspace fills the viewport. Its header/navigation and footer sit outside the main scrolling area, so the footer stays at the bottom on Overview, Claims, Claim details, Devices and Automation without covering content. Only the main pane scrolls; changing the route resets that pane to the top. Footer account/connection details can expand, with a bounded footer height and internal scrolling so they remain reachable on smaller screens.

Within Claim details, device/purchase information and claim information are grouped separately; Store belongs with claim information. A dedicated **Next action** section follows those facts, with the current permitted workflow panel centred beneath its title: assessor assignment, starting assessment, recording findings, recording a decision, or completing repair/replacement work. The panel has a maximum width of 768 px, comfortable inner padding and responsive spacing around it. When no workflow action is available, the section explains that briefly; resolved claims show no further workflow actions. Existing permissions, status/outcome checks, optimistic versions and post-success refreshes remain in place.

Assessment shows recorded findings. Claim photos follows it, containing the compact optional uploader centred above the gallery, followed by Decision and completion information. Decision displays the recorded outcome; its Record decision form now belongs to Next action. The form's explanatory paragraphs are removed; outcome/rejection-reason fields and validation remain. AI reply drafts remain in their own section.

The **17 December 2026 Next action follow-up** passed 90 targeted browser checks: 88 existing assignment/start-assessment/assessment-completion/decision/action-completion cases plus two 375/1280 px placement checks. These verify permitted panels, successful transitions, history/list refreshes, conflict recovery and late responses. Workflow tests now target the accessible Claim facts group rather than the earlier flat details-list markup. Frontend build/type checking and lint/format/whitespace checks passed; the existing main-bundle advisory remains. No backend business rules changed or live integration checks were repeated.

The **17 December 2026 fixed-footer follow-up** passed 46 targeted browser checks: 29 workspace navigation/photo/service checks and 17 summary checks. Two new responsive cases verify all main screens, long claim scrolling, footer position, expanded footer controls and horizontal fit at 375/1280 px. Both footer screenshots were inspected. The new scrolling pane exposed a summary-window overlap with Refresh details; opening the floating window below its toolbar trigger fixed the failing integration check before the summary rerun passed. Frontend build/type checking, lint, formatting and whitespace checks passed, with the existing main-bundle advisory. Full application/backend suites were not repeated.

Refresh/reload controls use the shared `RefreshButton` component: a compact refresh icon with an action-specific accessible name and hover title. Loading disables the control and animates the icon when reduced motion is not requested. Existing callbacks and other disabled conditions remain in their feature panels. Workflow mutations such as retrying an automation delivery keep their distinct labelled controls.

The shared Claims/Recent claims table displays compact UUID fragments (first eight and last four characters) as monospace text controls, rather than large outlined UUID buttons. Hover titles, accessible button names, navigation, and claim details retain the complete UUID. The fragment is display text, not a new unique business reference or a change to stored identifiers.

Reuse the existing feature panels and request/validation logic while moving them into their screens. Dashboard/list refresh, claim links, permission feedback, loading/empty/failure states, cancellation, and stale-response protection must continue working. Avoid loading every operational panel when only one screen is selected.

Claim details remain one shared destination. Recorded claim facts, assessment/decision/completion, and permitted actions appear before photos and AI assistance, followed by history. Existing permissions, human review, and version-based conflict handling are preserved.

## Incremental implementation and verification

Use `feature/frontend-navigation` after the Milestone 8 branch is merged. Introduce the application shell and navigation, move one screen at a time, then connect the shared claim-details destination and responsive navigation. Choose routing dependencies and verify their setup separately before installing them.

Update browser tests alongside each screen change. Check role-specific links, direct-route denial, sign-in/sign-out, Back/Forward, reloads, and claim navigation from each entry point. Preserve meaningful business assertions; shared mock fixtures must recognise any newly mounted requests while continuing to reject unexpected calls.

Run targeted checks as screens change, then a complete browser regression and the relevant type/lint/build checks before closing the interlude. This prepares a stable layout for Milestone 9 verification rather than deferring navigation changes until after those journeys are reviewed.

## Implementation decisions

- React Router **8.5.5** is pinned in the web workspace. The official [declarative installation](https://reactrouter.com/start/declarative/installation) and [router modes](https://reactrouter.com/start/modes) documentation and package compatibility metadata were checked against the installed Node 24 and React 19.3.1. `BrowserRouter` in `main.tsx` owns browser history; `Routes` in `StaffWorkspace` selects a screen. This is client-side navigation, so a link does not reload the entire application.
- `App` owns session and staff-access gates. Signed-out deep links redirect to `/sign-in` with the original internal destination in history state; successful staff verification returns there. Tokens stay in the existing authentication/client request flow. Forbidden accounts retain feedback and sign-out.
- `WorkspaceShell` owns the sidebar, active links, page headings, account details, sign-out, and compact service status. The mobile menu uses an expanded-state button, closes on navigation, and supports Escape with focus returned to its button. Route changes focus the main content; a skip link supports keyboard users.
- `StaffWorkspace` composes existing panels through lazy imports. Overview, Claims, Devices, claim details, and the two Automation sections load independently. The header/navigation persist across screen changes. The initial bundle is smaller, but the existing bundle-size advisory remains; no arbitrary warning threshold was raised.
- `ScreenErrorBoundary` catches failed page downloads and rendering errors within a screen. Its fallback offers an explicit reload while keeping navigation and sign-out available. Navigating to another path resets the boundary. Existing request-specific error messages remain in their feature panels.
- `screens/claims-screen.tsx` validates URL filters and passes controlled query state into `ClaimListPanel`. Its standalone local-state mode remains available for existing component consumers. Browser Back/Forward and reload retain filters and pagination.
- `/automation` redirects to `/automation/events`; `/automation/previews` shows the preview inbox. Admin-only tabs mount one section at a time. Existing event filters, attempts, retry confirmations, and preview pagination remain within their respective panels; those local controls reset when the section is unmounted.
- Claim selections navigate to `/claims/:claimId`. The back-arrow button beside the Claim details heading returns to the originating permitted list URL, including Claims filters/page, or `/claims` for direct links. Returning to a list/dashboard fetches current data; inactive screens do not issue background refreshes after a mutation. Refresh details continues updating facts, workflow actions, history, and draft freshness within the claim screen.
- Navigating away unmounts a screen. Unsaved form values and generated summaries are not preserved across navigation; saved claims and reply drafts are loaded again. There is no unsaved-change prompt in this slice.
- Old foundation marketing, stage labels, and placeholder sidebar items were removed. The fictional portfolio identity remains visible.

## Colour theme

The developer selected **warm white with dark amber accents** on 17 December 2026. Shared semantic colour tokens in `apps/web/src/styles.css` define the canvas (`#F8F7F4`), white card/sidebar surfaces (`#FFFFFF`), dark amber accent (`#B45309`), foreground text, borders, and focus states. Components use these tokens rather than fixed white, slate, or teal utilities. Native form controls use the light colour scheme; this is the chosen application theme, without an appearance switch.

Success, pending, and failure indicators retain separate semantic colours and their existing text labels. Calculated contrast ratios include 15.17:1 for ordinary card text, 5.97:1 for secondary card text, 5.02:1 for primary-button text, and 4.51:1 for active-navigation text. These pair checks are separate from a complete accessibility audit.

The preceding charcoal-blue trial passed the frontend type check/production build, repository lint/format checks, Git whitespace check, and 99 existing Chromium cases. The browser run covers authentication, device registration, the operational dashboard, and navigation, with inspected desktop/mobile claim-list screenshots. This colour-only follow-up did not repeat the full browser or backend suites.

The graphite-amber follow-up passed the frontend type check/production build, repository lint/format checks, Git whitespace check, and 44 existing Chromium checks covering authentication, status cards, and responsive navigation. A desktop claim-list screenshot was inspected after applying the new tokens. The full browser/backend suites were not repeated for this palette change.

The warm-espresso background follow-up passed the frontend type check/production build, repository formatting and whitespace checks, the calculated colour-pair contrast checks, and 19 existing responsive/navigation browser cases. A desktop claim-list screenshot was inspected. This follow-up changes only theme tokens; full application suites were not repeated.

The warm-white follow-up passed the frontend type check/production build, repository formatting/whitespace checks, and 82 existing Chromium cases covering authentication, device forms, status cards, and responsive navigation. Desktop/mobile claim-list screenshots were inspected. Native controls use the light colour scheme, shadows are softer, and secondary text/placeholder colours remain readable. Amber text on hover surfaces measures 4.66:1; input borders against white measure 3.80:1. These checks do not constitute a full accessibility audit or a full application regression run.

## Hosting requirement

`BrowserRouter` needs the frontend host to serve `index.html` for application paths such as `/claims/<uuid>` and `/automation/events`, while still serving real static assets normally. Vite's local development server supplies that fallback. Configure the equivalent SPA rewrite when choosing the Milestone 10 host; production deep links are unverified until deployment smoke testing.

## Verification checkpoint

Assistant-run local checks on **17 December 2026**:

- Both workspace type checks, repository ESLint, both production builds, repository Prettier checks, and `git diff --check` passed. The final frontend build includes separate screen chunks and a roughly 625 kB main JavaScript chunk (about 182 kB gzip); Vite's existing 500 kB advisory remains.
- A complete **1,376-test Chromium run** finished with **1,372 passes and four failures**. Those four completion-view tests still tried to select a claim from the Claims list after reload, although the new URL correctly restored claim details. Their assertions now verify the retained detail URL and reloaded saved notes directly.
- A subsequent **62-test run passed in full** against the final frontend code. It includes all 13 completion-view cases (including the four corrected reload cases), claim details, all 19 navigation cases, two service-status recovery cases, and the new page-download recovery case. The complete suite was not repeated after those focused fixes; there are no unresolved failures from the checks run. The repository now contains 1,377 browser cases, including 22 new navigation/recovery cases.
- Desktop (1280 px) and mobile (375 px) screenshots were inspected. Review caught a UUID column collapsing into very tall phone rows; tables now use readable minimum widths inside their own scroll containers. Final checks verify page-width containment and a bounded row height for the fictional claim fixture, as well as keyboard navigation, Escape/focus return, active links, role-restricted routes, deep links, sign-out, reload, and Back/Forward.

Browser tests now navigate to their feature's screen while retaining permission, failure, concurrency, and mutation assertions. React Strict Mode remains enabled; initial GET checks allow development-only setup/cleanup reruns, while write requests and explicit refresh deltas remain checked separately. No backend business rules were changed, and backend/database test suites were not rerun for this frontend-only reorganisation.

This reorganisation uses mocked API/Auth/Storage services for browser checks. It does not establish live-service or deployed integration evidence. The previous milestone documents retain their separate live verification records. A developer walkthrough of the new layout remains the final usability check before beginning Milestone 9.
