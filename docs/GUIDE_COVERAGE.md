# Reference guide → implementation map

Every module-level requirement of the *ORQLAND Codebase Reference Guide* (Delivery Agent, Orqland Run & Workspace Delivery Management) and where it is implemented. Screens are in `docs/screenshots/`.

## Module A — Registration & KYC
| Requirement | Where |
|---|---|
| Entry point from the existing account ("Delivery Executive — Register") | `orqlandRun/components/OrqlandRunPage.tsx` · screenshot 11 |
| Licence number, **required document images**, validity, result | `RegistrationWizard.tsx` (licence front/back photo capture, DOB, vehicle, optional RC) → `POST /delivery/files` → `registerAsDeliveryAgent(licenceFrontFileId, licenceBackFileId, vehicleRcFileId)` · screenshot 13 |
| Consent | wizard step 3, `@Equals(true)` on the DTO |
| Surepass verification, mismatch / unavailable handling | `services/kyc/agent-registration.service.ts`, `surepass.client.ts`, `kyc-rules.ts`; application timeline · screenshot 14 |
| DA fingerprint (HMAC-SHA-256), licence/vehicle fingerprints, encryption at rest | `kyc-crypto.service.ts`; images AES-256-GCM encrypted, stored privately in Firebase Cloud Storage (`delivery/services/files/delivery-file-storage.ts` → `FirebaseCloudStorage`) |
| Duplicate prevention | partial unique indexes + `assertNoDuplicates` (e2e "rejects the same licence…") |
| Role granted only when all checks pass; start OFFLINE | `activate()` |

## Module B — Re-KYC
| Requirement | Where |
|---|---|
| Licence 12 months / vehicle 4 months, reminders, restrict assignments | `re-kyc.job.ts`, `config/delivery.config.ts`, `assessAgentKyc` |
| Show which document needs re-verification, re-verify / vehicle change | Run → Profile · screenshot 24 |
| Active delivery never taken away | eligibility only blocks **new** offers |

## Module C — Workspace ↔ agent connection
| Requirement | Where |
|---|---|
| Orq ID search only | Delivery operations → Agents · screenshot 05 |
| Mutual consent, 5/5 limits under row locks, invite rate limits | `connections.service.ts` |
| Per-connection rate, history, snapshot at acceptance | rate dialog + rate history; `ratePerKmSnapshot` |
| Disconnect without deleting history; **request disconnection & track pending requests**; safe handling of active deliveries | `disconnectRequestStatus` (no new offers, auto-completes when active deliveries reach zero, withdraw) · Agents tab, Run → Workspaces · screenshot 23 |

## Module D — Orqland Run (screens 1–6)
| Screen | Where |
|---|---|
| 1 Home: ONLINE/OFFLINE, connections, active job + next action, today, requests count, KYC warnings, notifications, empty state | `RunHomeView.tsx` · screenshot 15 |
| 2 Deliveries: requests (workspace, pickup/drop, distance, time, rate, estimate, expiry, accept/decline), pickup/drop workflow, map + navigation, customer contact, COD, OTP/photo proof, failure/return, history with timeline | `OfferCard.tsx`, `ActiveJob.tsx`, `DeliveriesView.tsx` · screenshots 16–19, 28 |
| 3 Workspaces | `WorkspacesView.tsx` · screenshot 23 |
| 4 Earnings & analytics: funnel, km travelled vs billable, by workspace, today/month, month comparison, states, adjustments, statements (1st–last day), CSV/share, disputes | `EarningsView.tsx`, `delivery_statements` · screenshots 20–22 |
| 5 Profile & verification, notification preferences, location-tracking info, deactivation request | `ProfileView.tsx`, `delivery_notification_preferences` · screenshots 24–26 |
| 6 Notifications & support: read/unread history, tickets with categories + attachments, FAQ, emergency guidance | `HelpView.tsx`, `SupportTickets.tsx` · screenshot 27 |
| Availability rules (OFFLINE/ONLINE/BUSY, KYC blocked) | `agent-availability.service.ts` |

## Module E — Workspace order processing & delivery
| Requirement | Where |
|---|---|
| Order queue, accept/reject, preparation, ready, detail with timeline | `dashboard/orders` · screenshots 09–10 |
| Self-delivery, automatic and manual assignment | Delivery operations → Assignment · screenshots 03–04; `assignment-engine.service.ts` (NEAREST / LEAST_LOADED / HYBRID) |
| Atomic accept, separate failure/return/cancel/reassign transitions, audited override | `agent-task-actions.service.ts`, `task-transitions.service.ts` |
| Failed or expired payments | `OrderPaymentHoldJob` (unpaid ONLINE orders cancelled, stock released) |

## §7 Live tracking & monitoring
Map-focused live view with agent, Orq ID, last location + freshness, pickup/drop-off, route trace, duration/distance, exceptions — Delivery operations → Live map · screenshot 02. Purpose-limited tracking, visible GPS state, stale/denied handling — `useLocationTracking.ts`, Run GPS chip · screenshot 26. Retention job 90 days.

## §8 COD
Expected/collected/method/proof/settled/outstanding/discrepancy, order paid only after settlement — `cod.service.ts`, COD tab · screenshot 06.

## §9 Earnings & monthly cycle
Approved km × snapshotted rate, distance source, no duplicates, audited adjustments, statements DRAFT → FINAL at month end (catches up missed months), payout tracked separately — `earnings.service.ts`, `statements.service.ts` · screenshot 07.

## §10 Permissions
Workspace admins never see KYC documents (403); only platform admins, and each view is audited (`kyc_document.viewed`) — `delivery-files.service.ts`.

## §11 UI direction
Neutral `ops-theme` (black/white/neutral), status dot + label everywhere, compact tables and metric strips, map-focused live views, timeline details, phone-first Run app with ≥52px actions, labelled form errors (`FormField`, `ErrorNote`). Overview with time-to-accept / assign / pickup / deliver medians and SLA attainment (Runframe-style MTTA/MTTR analytics) · screenshot 01.

## Order management redesign (Figma round)
| Change requested | Where | Screens |
|---|---|---|
| 1. Order page from the Figma design: analytics on top, filters starting with **All**, a card per order that changes with its status | `dashboard/orders/components/OrdersPage.tsx`; one card per state in `orders/components/cards/` (`NewOrderCard`, `UpcomingCard`, `ProcessingCard`, `OngoingCard`, `CompletedCard`, `CancelledCard`, `SupportCard`) picked by `OrderCard.tsx` from the live order status | 30, 31, 33–37 |
| 2. Geofenced pickup — agent within 50 m | Engine: `delivery/helpers/pickup-geofence.ts` + `agent-task-actions.service.ts#confirmPickup` (`DELIVERY_PICKUP_GEOFENCE_METERS`). Run: distance banner and disabled “Confirm pickup” in `orqlandRun/components/ActiveJob.tsx` (`pickupGate`) | 41, 42 |
| 3. Live tracking inside the order view | `orders/components/OrderView.tsx` → `OrderLiveTracking.tsx` (agent position, recorded route, distance, ETA, location freshness, partner, steps); “Track” on the order card opens it | 38, 39 |
| 4. Assign the delivery agent from “start preparation” | Engine: `DISPATCHABLE_ORDER_STATUSES = PREPARING, READY_FOR_FULFILMENT` in `dispatch.service.ts`; pickup blocked until prepared (`ORDER_NOT_READY`); `ORDER_READY_FOR_PICKUP` notification. Web: partner picker on the processing card (`cards/DeliveryPartner.tsx`), Delivery → Assignment lists preparing orders | 32, 39 |
| 5. Proof of delivery — photo only | Run: `orqlandRun/components/CameraCapture.tsx` (live camera, no file picker). Engine: `completeDelivery` rejects photos uploaded before pickup (`delivery-files.service.ts#assertCapturedAfter`) | 43, 44 |
| 6. Summary cards: total sales, ongoing, completed | `orqspaceOrderSummary` in `orders-query.service.ts`; `SummaryCard` in `OrdersPage.tsx` | 30 |
| 7. Tabs: All, Processing, Ongoing, Upcoming, Completed, Cancelled | `ORDER_TABS` (+ Support for returns/refunds); server-side queues in `orders/helpers/order-queues.ts`, counts from the summary | 30, 32–37 |
| 8. Processing cards blink red as the timer runs low | `cards/PrepTimer.tsx` + `prepUrgency()` in `orders/utils/order-display.ts`; `styles/order-cards.css` (respects reduced motion; solid red when overdue) | 32, 40 |

Card actions follow the Figma set: Accept / Decline and **Accept all** (new entries), **Start Preparation** with minutes (upcoming), **+2 Mins** and **Mark as prepared** (processing), **Track**, **Navigate** / **Arrived** for own-staff delivery and **Customer collected** (ongoing), return-window pie and invoice **Browse / Upload** (completed), **Approve Cancel** / Decline (customer cancel requests), return pickup date → **Confirm Pickup** and **Approve Refund** (support).

The service-booking cards and customer re-schedule requests followed in the next round (below).

## Order lifecycle round (feedback + `Order_lifecycle.pdf`)
Schema: `docs/SCHEMA_DESIGN.md` §13 (migrations `0004`, `0005`, pending approval). Engine paths are under `orqland-engine/src/modules/`, web paths under `orqland-web/src/features/`.

### Feedback on orders & delivery
| Feedback | Where | Screens |
|---|---|---|
| Order cards: ongoing orders, tracking, analytics (total sales, ongoing, completed) | `orqspaceOrderSummary` (+ `delayedOrders`, `newOrdersToday`); `dashboard/orders/components/OrdersPage.tsx` summary row, **Delayed** card and section, Live badge | 45 |
| Partners **at capacity** are unselectable | `AgentSummaryType.atCapacity` / `maxConcurrentTasks` (`delivery/services/agents`); disabled rows with “At capacity” in `cards/DeliveryPartner.tsx` and `delivery/components/DispatchDialog.tsx`; the engine also refuses the offer | 46 |
| **Deliver with own staff**: assign with name + phone; “Track” → **Order Completed** | `dispatch.service.ts` (mode `SELF` requires `selfStaffName` + `selfStaffPhone`; SELF can deliver straight from assignment); own-staff form in `cards/DeliveryPartner.tsx`; `cards/OngoingCard.tsx` shows the staff member and **Order Completed** | 46 |
| Agent may decline before accepting, never cancel after | `agent-task-actions.service.ts` (no agent cancel after `ACCEPTED`); Run offer card keeps **Decline** only before accepting (`orqlandRun/components/OfferCard.tsx`) | 55 |
| Only the workspace admin cancels a live order → agent returns the product → reassign or cancel fully; customer sees the free-text reason | `recallDelivery` / `confirmDeliveryReturned` (`dispatch.service.ts`, task `RECALLED`, order `DELIVERY_RECALLED`, geofenced “Returned to workspace” in Run); `reopenOrderForFulfilment` (reassign) or `cancelOrderByWorkspace` (free-text reason, no dropdown, `RECALL_FIRST` while out for delivery); reason on `myOrders/components/MyOrderDetail.tsx` | 46, 53 |
| Remaining time on each card; **Delayed by X minutes** in red; time set only at Start Preparation | `orders/helpers/order-timing.ts` (+ spec) and `order-timing.service.ts#startPreparationPatch` (fulfilment estimate written once); `cards/TimingBadge.tsx` on every active card; DELAYED queue in `order-queues.ts` | 45, 46 |
| GPS on to go active | `agent-availability.service.ts#usableFix` (`LOCATION_REQUIRED / STALE / INACCURATE`), offline job for silent agents; Run home gate in `orqlandRun/components/RunHomeView.tsx` | 55 |
| Scheduled delivery stays in Upcoming until 1 hour before, then Processing | `inScheduleWindow()` in `order-queues.ts`, `orders/jobs/order-schedule.job.ts` (`ORDER_SCHEDULE_LEAD_MINUTES`); countdown on `cards/UpcomingCard.tsx` | 45 |
| Four delivery types: standard, scheduled, pickup (OTP), scheduled pickup | `deliveryTypeOf()` in `orders/helpers/order-stages.ts`; checkout choice in `myOrders/components/CheckoutSheet.tsx`; pickup OTP: `pickup-code.ts`, `confirmCustomerPickup` (code, or order number fallback), `cards/PickupVerifyDialog.tsx`, code + “I’m at the shop” (`markArrivedForPickup`) on My orders | 46, 53, 56 |

### PDF — product lifecycles A–D and system requirements
| Requirement | Where | Screens |
|---|---|---|
| Lifecycles A standard delivery · B scheduled delivery · C pickup · D scheduled pickup, every stage time-stamped automatically | `orderStages()` in `orders/helpers/order-stages.ts` (exposed as `OrderType.stages`), stage columns on `orders` (§13.1); `dashboard/orders/components/OrderStages.tsx` | 47, 53 |
| Default preparation time per product, editable by the seller | `listing_preparation_times`, `preparation-times.service.ts`, `setProductPreparationTime`; Settings → Preparation times (`orders/components/WorkspaceSettingsPanels.tsx`); the Start Preparation dialog suggests the longest product time | 52 |
| Total fulfilment time = preparation + assignment + handover + travel (no travel for pickup) | `order-timing.service.ts#estimate` (Mapbox Directions via `maps/route-estimator.service.ts`, labelled fallback estimate without a token); breakdown in `OrderStages.tsx` (`FulfilmentEstimateBlock`) | 47 |
| DELAYED status | derived (`delayedCondition()`), queue + summary card, red badge | 45 |
| Local timezone | stage times formatted in the workspace timezone (`OrderType.timezone`, `formatWhen` in `order-display.ts`) | 47 |

### PDF — SERVICE lifecycles 1–7
| Requirement | Where | Screens |
|---|---|---|
| 1 At your location · 2 At customer's location · 3 Dine-in · 4 Consulting — slot booking and instant / requested booking | `bookings/helpers/booking-flows.ts` (`SERVICE_STEPS`, transitions, + spec); `service-bookings.service.ts`; workspace cards in `dashboard/bookings/components/BookingCards.tsx` (Figma “Hair Cut & Colouring” request / upcoming / getting ready / in-progress / completed cards with the **Remaining Time** ring); customer booking in `myBookings/components/BookServiceSheet.tsx` | 48, 54 |
| Propose a new date / time (slot change requests, customer reschedule) with Accept / Decline | `proposeBookingTime`, `proposeMyBookingTime`, `respondToCustomerProposal`, `respondToWorkspaceProposal` (proposal fields on `service_bookings`, `BOOKING_MAX_PROPOSALS`); “Req time change” on the cards, proposals on `myBookings/components/MyBookingsPage.tsx` | 48, 54 |
| Slots | `createServiceSlots`, `closeServiceSlot`, atomic capacity; `dashboard/bookings/components/ServicesSetup.tsx` | 50 |
| 5 Event · 6 Workshop · 7 Online — slot-based sessions, participant reminders, **meeting link mandatory 1 h before** | `service-sessions.service.ts` (`MEETING_LINK_REQUIRED`, alert job, automatic link + reminder sending), `bookings/jobs/booking-jobs.ts`; `dashboard/bookings/components/SessionsPanel.tsx` | 49 |

### PDF — RENTAL seller workflow
| Requirement | Where | Screens |
|---|---|---|
| Request → review → confirmed → handover (customer pickup or seller delivery) → active → extension / early closure → return → inspection → completed; **OVERDUE** | `rentals/services/rentals.service.ts`, `helpers/rental-pricing.ts` (+ spec), `helpers/rental-queues.ts` (OVERDUE derived), `jobs/rental-jobs.ts`; `dashboard/rentals/components/RentalsPage.tsx` | 51 |

### Platform items
| Item | Where |
|---|---|
| Firebase Cloud Storage instead of `LocalEncryptedFileStorage` | `delivery/services/files/delivery-file-storage.ts` (`FirebaseCloudStorage`), `core/utils/firebase-app.ts`; e2e tests run against the Firebase Storage emulator |
| Driver GPS over WebSockets (Socket.IO) instead of 10 s polling | `realtime/` (gateway `/realtime`, token verifier, rooms, request-scoped event buffer), `delivery/gateways/tracking.gateway.ts` (`location:update`); web `dashboard/common/realtime/` (`useLiveLocations`, `useRealtimeInvalidate`; polling only as a fallback while disconnected) |
| Mapbox for maps and routing | engine `maps/route-estimator.service.ts` (`MAPBOX_ACCESS_TOKEN`); web `components/ui/map-view.tsx` (Mapbox GL JS, `NEXT_PUBLIC_MAPBOX_TOKEN`; neutral grid fallback without a token) |
| Workspace admins in `assertWorkspaceAccess` | `core/utils/workspace-access.ts` (owner or live `orqspace_admins` row); `workspace-admins.service.ts`; Settings → Workspace admins |
| Remove the `[HOST SHIM]` files | removed in the last commit of the feature branch; the merge guide lists what your repos must provide instead |
