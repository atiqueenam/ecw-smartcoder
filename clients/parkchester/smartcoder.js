// ==UserScript==
// @name         Parkchester SmartCoder v1.19
// @namespace    http://tampermonkey.net/
// @version      1.19
// @description  Parkchester's dedicated SmartCoder: Coding Snapshot + Patient History + Auto-Link (coding rules based on Hasan Sheikh 2.31).
// @match        https://*.com/mobiledoc/jsp/webemr/*
// @match        *://*.eclinicalworks.com/*
// @match        *://*.ecwcloud.com/*
// @match        *://*.eclinicalweb.com/*
// @grant        none
// ==/UserScript==

// CHANGELOG (condensed; retains debugging/backtracking details)
// 1.19 (2026-12-29) - Healthfirst Medicaid is also detected from the primary member ID (2 letters + 5 digits + 1 letter,
//   read from eCW's patient insurance XML before Analyze). HF Medicaid now also removes G0101, 90461, 99495/99496 (TCM),
//   99497 (ACP) and 99490 (CCM); annual G-codes follow the Medicaid rule and a TCM code no longer blocks the office visit.
//   Loaded in the background (async, once per patient) only when the chart insurance is Healthfirst; other charts make no request.
//   Same fix: Bronx 2.30, El Nunu 1.29, Getwell 6.33, Hasan 2.32, Hasnayen 1.68, Highland 1.37, Xcellcare 1.23.
// 1.18 (2026-12-29) - New vs established uses the 3-year rule: established only when history has a prior visit within
//   3 years before the DOS. Applies to the Preventive code (9938x vs 9939x) and the office visit: NP/NPCPE with a visit
//   in 3 years -> established code; F/U/OV/CPE EXAM whose history shows only visits older than 3 years -> 99203.
// 1.17 (2026-12-29) - NP/NPCPE visit type on a patient with prior visits in history now gets the established office
//   visit code (99212-99214), matching the established Preventive code (no more 99203 + 9939x). Alcohol Use
//   "Drinks regularly" (also daily / every day / heavy) is now positive (G9621).
// 1.16 (2026-12-29) - Commercial insurance + Preventive: no office-visit E/M code (Getwell's list: Aetna, Cigna, Anthem,
//   BCBS/Blue Cross, Empire, UHC/UMR/Oxford), same as the existing NYCE PPO/Emblem rule. Without a Preventive code
//   the office visit is suggested as before. Same rule: Getwell 5.40.
// 1.15 (2026-12-28) - Depression: when G0444 is not used (screening not dated on the visit date, G0444/3725F already billed
//   this year, or Medicaid/Medicare/UHC) and a PHQ is documented, 3725F is added/kept instead of being deleted.
// 1.14 (2026-12-28) - Depression: the result code (G8510/G8431 + Z13.31) is used whenever the PHQ is documented, with or
//   without a date. The annual code is added on any visit type only when "ANNUAL DEPRESSION SCREENING: <DOS>" is dated today
//   and neither G0444 nor 3725F was billed earlier this year: G0444, or 3725F for Medicaid/Medicare/UHC. Not dated today, or
//   already billed this year -> no annual code (G0444/3725F removed if on the chart; no 3725F fallback for a used G0444).
// 1.13 (2026-12-28) - BP qualifiers (3074F/3075F + 3078F/3079F) have no once-a-year limit: billed at every encounter with
//   I10 and both values under 140/90, even if a BP qualifier was billed earlier this year.
// 1.12 (2026-12-28) - Fixes from a read-only review of live charts:
//   Alcohol screening is dated by the "Social History Verified. <date>" line when there is no ANNUAL ALCOHOL SCREENING line
//   (G9622/G9621 + Z13.9 were wrongly removed on charts verified on the DOS). Screening dates tolerate doubled separators
//   ("11/12//26"), so a dated depression screening (and UHC's 3725F) is no longer removed. Vaping / e-cigarette use on the
//   Smoker line counts as current tobacco use even when it also says "quit smoking". The Z71.82/89 correction no longer
//   adds/removes the same code twice alongside the Preventive bundle-ICD rule. The CC/HPI Preventive suggestion also
//   recognizes "CPE" and "annual (physical) check up".
// 1.11 (2026-12-28) - Analyze suggests the Preventive bundle when none is on the chart, Preventive is allowed for this visit (visit
//   type NP/CPE EXAM/NPCPE/ANN, once a year, vitals, not televisit) and the CC or HPI says preventive / annual well / annual physical /
//   annual exam / well visit / complete physical (the Screening checklist's "*CPE VISIT: date" is ignored). Proposed: preventive E&M
//   by age and new/established (G0438/G0439 for Medicare/VNS), Z00.01/Z00.121 or Z00.00/Z00.129, Z71.3, Z71.82/Z71.89; the same run
//   treats the visit as Preventive (Z68, 3008F + BMI G-code, G0444/3725F, G0442, office-visit rules). Not suggested while history loads.
//   Any Preventive visit (on the chart or suggested) now also gets its bundle ICDs from Analyze: correct Z00 variant, Z71.3 and
//   Z71.82/Z71.89 added when missing, wrong variants removed (before, only the PV button added them).
// 1.10 (2026-12-28) - BP now read from Parkchester's vitals format "BP: 123 /88 mm Hg" (space before the slash). Before, the BP
//   was never found here, so no BP codes were added and the high-BP rule (Analyze, Auto Link, snapshot) could not apply.
//   BMI CPTs (3008F + G8417/G8418/G8420): every Preventive visit with a BMI, I10 no longer required (only BP needs I10).
// 1.09 (2026-12-28) - Insurance read from the patient header's primary insurance (span[ng-bind="patientobj.insurance"], the
//   "Billing Details  Ins:" line). Parkchester progress notes have no "Insurance:" line, so the old whole-page fallback could
//   pick up unrelated text, e.g. a non-Healthfirst patient read as Healthfirst and given 1036F/1000F. Tobacco rule itself
//   unchanged and same as every client: 1036F/1000F only for Healthfirst, otherwise G9275/G9276.
// 1.08 (2026-12-28) - Fixes after first Parkchester use:
//   (1) Analyze crash: 1.07 used toDelete before it was declared whenever a screening code was on the chart, so Analyze
//       stopped (no Z13.31/Z13.9, nothing else proposed). Removals are now queued and applied after toDelete exists.
//   (2) Screening date gate is date-only: once-a-year applies only to G0444/G0442. Depression gets G0444 when billable,
//       otherwise 3725F (G0444 already billed this year, or Medicaid/Medicare/UHC) — same rule as Highland 1.26; never both.
//       Auto Link no longer deletes 3725F. Z13.31/Z13.9 follow the screening codes that stay on the chart.
//   (3) Office visit: Parkchester visit types mapped (NP/NPCPE new; OV, F/U, SamedayApt, WI, COMPLEX, CPE EXAM, ANN, Virtual,
//       tele visits established). Before, only Hasan's NP/ESTPT matched, so established visits got no E&M. With a
//       Preventive visit, an office visit needs a problem dx (not F17/E53-56/D51/E66/Z), as in the other clients.
//   (4) Televisit = visit type contains "tele" (was 98012 or the word in the note). Televisit modifiers in Auto/Claim Link
//       still follow 98012 on the claim.
//   (5) High BP (systolic >=140 or diastolic >=90): no BP qualifier at all — Auto Link now also deletes 3074F/3075F/3078F/
//       3079F in that case and the snapshot shows no BP code (Analyze already added neither).
// 1.07 (2026-12-28) - Annual screening dates: depression (G0444 + G8510/G8431 + Z13.31) and alcohol (G0442 + G9622/G9621 + Z13.9)
//   are billed only when the Screening checklist date ("ANNUAL DEPRESSION/ALCOHOL SCREENING: mm-dd-yyyy"; for alcohol also the
//   date on "Alcohol Use : ... mm-dd-yyyy") is TODAY and none of those codes is in this year's patient history. Not dated today,
//   no date, or already billed this year -> not added, and any already on the chart is removed (with the reason). A screening CPT
//   being deleted no longer keeps Z13.31/Z13.9. The Dep/Alc chips still show the documented result.
// 1.06 (2026-12-28) - BMI CPTs (3008F + G8417/G8418/G8420) are added/kept only with a Preventive visit AND I10 on the ICD list;
//   otherwise any already on the chart is removed. Z68.xx BMI dx rule unchanged (Preventive or Obesity Counseling G0447).
// 1.05 (2026-12-28) - Alcohol Use: only "Occasional ETOH use" is a positive screen; "Denies ETOH" and "Drinks Socially"
//   (and any other answer) are negative (G9622). Positive alcohol screen now bills G9621 instead of 3016F: 3016F is
//   never added and a leftover one is removed (still a managed code; Auto Link already deletes it). G9621 links to
//   Z13.89/Z13.9 in Auto Link + Claim Link and counts as the alcohol-screening CPT for the Z13.9 bundle. Note: the UHC
//   no-G-code sweep also removes G9621. Smoker options verified against Parkchester's list: current smoker / smokes
//   everyday / smokes somedays -> smoker; past smoker / non-smoker / never smoked / denies past smoking history -> non-smoker.
// 1.04 (2026-12-28) - Screening sources matched to Parkchester's progress note.
//   Smoking: Social History "Smoker : <answer>" (current/daily -> smoker; denies/never/past/quit -> non-smoker),
//   then "Tobacco use assessment : Are you a smoker Yes/No". Before this, the Tob flag stayed blank (needed "Tobacco Use:"),
//   and the generic parser would read "Are you a smoker" as a confirmed smoker.
//   Alcohol: when there is no "Drugs/Alcohol:" result, Social History "Alcohol Use : <answer>" is used
//   ("Denies ETOH" -> negative G9622, drinking -> positive 3016F; either one also allows G0442 18+, once a year).
//   Depression: HPI "Depression Screening" / "PHQ-2 ... Total Score N" already matched the existing parser - unchanged.
// 1.03 (2026-12-28) - Preventive visit types set to Parkchester's real eCW visit types: NP (New Patient Visit), CPE EXAM, NPCPE, ANN (Annual Visit).
//   1.02's 'CPE'/'NPCE' did not exist in Parkchester's visit list. Matched on code or description, case/extra spaces ignored.
// 1.02 (2026-12-28) - Preventive (annual) only for visit types CPE and NPCE (appointment caption). Any other visit type, or no
//   visit type found, fades the PV button and blocks the Preventive quick action. Analyze also removes a preventive code
//   from the chart, because a faded PV button disqualifies its codes. The other eligibility rules (yearly/365-day, televisit, vitals) still apply.
// 1.01 (2026-12-28) - Hasan-only rules removed so Parkchester uses the rules shared by the other clients:
//   (1) Preventive + chronic-only dx no longer removes the office-visit E/M (Hasan 1.98/2.01/2.03 rule).
//   (2) Analyze no longer proposes deleting Z71.6 (Hasan 2.02); Auto Link still deletes it, as in every client.
//   Kept (shared with other clients): TCM drops the office visit (El Nunu/Highland/XcellCare), capitated plans no 99401
//   (El Nunu/Highland/XcellCare), 98012 Bill to Ins unchecked (all clients).
// 1.00 (2026-12-28) - New client: Parkchester (nywprmapp.ecwcloud.com). Created from Hasan Sheikh 2.31 with all of its coding rules,
//   including the Hasan-only ones (TCM drops office visit, Preventive + chronic-only dx -> no office visit, capitated plans no 99401,
//   Z71.6 removed / 98012 Bill to Ins unchecked). localStorage keys renamed smc_hasan-sheikh_* -> smc_parkchester_*.
//   Entries below are Hasan Sheikh's history up to 2.31, kept for reference.
// 2.31 (2026-12-21) - Obesity code by BMI: 30-39.99 -> E66.9, 40+ -> E66.01 (E66.09 no longer chosen for BMI 50+; an existing E66.09 is corrected to E66.01).
//   Applies to Analyze correction and the Obesity (OB) button. E66.09 popup removed.
//   Same change: Bronx 2.29, El Nunu 1.28, Getwell 6.32, Hasnayen 1.67, Highland 1.36, Xcellcare 1.22.
// 2.30 (2026-11-19) - Emblem Health / GHI / HIP / HealthCare Partners: Preventive Counseling (99401), Smoking Counseling (99406) and Obesity Counseling (G0447) are not applicable (buttons faded);
//   no office-visit E/M code is added or kept alongside a Preventive visit (same rule as NYCE PPO).
//   Same change: Bronx 2.24, El Nunu 1.25, Getwell 6.31, Hasnayen 1.65, Highland 1.35, Xcellcare 1.21.
// 2.27 (2026-11-02) - Auto Link / Claim Link: vaccine codes 90481, 90612, 90613, 90632, 90636, 90639, 90649, 90650, 90655, 90675, 90678, 90679, 90683, 90684, 90690, 90691, 90717, 90733, 90739 had no Z23 link rule
//   (1.16-era port missed them), so they linked like the office visit instead of to Z23 — added to both maps.
//   Same fix: Bronx 2.18, Getwell 6.28, Hasnayen 1.62, Highland 1.32, Xcellcare 1.18. El Nunu already had them all.
// 2.26 (2026-10-30) - Vaccine -> Z23: Analyze: a vaccine (product, admin or COVID code) on the chart or being added now proposes Z23 when it is missing.
//   Auto Link / Claim Link: vaccine codes link only to Z23; without Z23 on the chart/claim the line is left unlinked
//   (no more office-visit ICD fallback) (67 codes). Same change: Bronx 2.16, El Nunu 1.20, Getwell 6.27, Hasnayen 1.61, Highland 1.31, Xcellcare 1.16.
//   90750 (Shingrix) added to the vaccine list. Every vaccine/admin ("push") code now has a Z23 link rule — added:
//   90750, 90670, 90672, 90682, 90685, 90687, 90756, 90473, 90474 (had no rule, so they linked like the office visit). El Nunu already had them all.
// 2.25 (2026-10-29) - Claim Link 0.00 -> 0.01 Billed Fee: "$"/"," now stripped before parsing, so a formatted fee like
//   "$1,250.00" is no longer misread as non-numeric and overwritten with 0.01. Same fix: Getwell 6.26, Highland 1.30, Xcellcare 1.14 (as El Nunu).
//   SL modifier (patients under 19): 90616, 90653, 90662, 90673 added to the SL vaccine list. Same fix: Bronx 2.15, Getwell 6.26, Hasnayen 1.60, Highland 1.30
//   (El Nunu / Xcellcare already covered them via VACCINE_COMPONENT_MAP).
//   "Medicare of New York" / "Medicare of NY" is now recognized as Medicare by the exact-match
//   Medicare check (Medicare BP G8752-G8755); it used to fall through as non-Medicare.
//   Same fix: El Nunu 1.19, Getwell 6.26, Hasnayen 1.60, Highland 1.30, Xcellcare 1.14. Bronx already matched it ("starts with Medicare").
//   Medicare BP check (G8752-G8755) now matches ANY insurance name starting with "Medicare", whatever
//   follows it (same as Bronx).
// 2.24 (2026-10-29) - Vaccine codes 90616, 90653, 90662, 90673 added to the vaccine component map, the Medicare flu list (G0008; 90616 excluded, not a flu product),
//   and the auto-link + claim-link maps -> Z23 (were missing, so Z23 did not link). Same fix: Bronx 2.14, Getwell 6.25, Hasnayen 1.59, Highland 1.29, Xcellcare 1.13.
// 2.23 (2026-10-23) - Loader update notice: when started by loader 1.2.8 or older, a small "SmartCoder
//   loader update available" box appears bottom-left; its Update button opens Tampermonkey's update page
//   for loader 1.2.9. Not shown with loader 1.2.9+. Same snippet in all clients.
// 2.22 (2026-10-23) - Healthfirst Medicaid (insurance starting "Healthfirst"/"Health First" and containing
//   "Medicaid"): G0444, G0442, 99401, 99406, G0447, G0136 are never added and removed if present.
//   The P/C, SM and OB quick-action buttons are disabled for this payer.
//   Same rule in all clients.
// 2.21 (2026-10-23) - Every row in the Proposed changes preview (To add / To remove) has a checkbox.
//   Unchecking a code skips it: Start Action neither adds nor deletes it (the recheck pass skips it
//   too); all other codes run normally. Skips last for the current Analyze only. Same feature: Getwell 6.22.
// 2.20 (2026-10-19) - 90686 and 90688 are replaced with 90656 in all clients (Hasan Sheikh: fixed typo '96686' so 90686 is now caught).
// 2.19 (2026-10-19) - 99214 chronic-dx review: chronic dx billed with 99214 in the prior 30 days are
//   excluded from the 99214 eligibility count (99213/other-visit dx stay eligible); existing
//   client criteria unchanged. Same rule: Getwell/Hasan/Highland/Xcellcare/Elnunu (not Bronx/Hasnayen).
// 2.18 (2026-10-16) - UHC: CPT 99000/99497/Q0091 never added and removed if present
//   (payer rejects them as non-covered). Wellcare: CPT 99051 never added and removed if
//   present (claim rejections). Same rules ported to all clients.
// 2.16 (2026-10-14) - Preventive Counseling (99401) needs a 2-month (60-day) gap since
//   the last 99401, for EVERY payer (was 30 days; Healthfirst-only 60 days in
//   Hasan Sheikh / Hasnayen). A Preventive visit (993xx/G0438/G0439) still blocks
//   P/C for 30 days. Same rule as El Nunu / XcellCare, now in every client.
// 2.15 (2026-10-14) - Medicare 365-day preventive rule refined: a prior preventive
//   counts when it was billed under ANY Medicare plan (e.g. Medicare ->
//   Healthfirst Medicare) or an unknown payer, so changing Medicare plans no
//   longer resets eligibility. Prior encounters under a non-Medicare payer
//   (Medicaid, commercial, ...) are ignored.
// 2.14 (2026-10-14) - Preventive eligibility for ANY Medicare plan (insurance name
//   contains "medicare": Medicare, Healthfirst Medicare, ...) now uses a rolling
//   365 days: if a preventive code (993xx / G0438 / G0439) was billed in the
//   last 365 days the PV button is disabled. Other payers keep the calendar-
//   year rule. Same change in every client.
// 2.13 (2026-10-14) - Pinned eCW itemIds for the codes whose itemId is the same
//   in all 6 scanned clients (Getwell, Hasan Sheikh, Highland, El Nunu,
//   Bronx, Hasnayen): 32 CPT/HCPCS/visit codes (E&M 99203/99211-99215,
//   preventive 99381-99387/99391-99397, 90471/90472, 93000, 99051, 99401,
//   G0009, G0101, Q0091, 3017F, 3077F, 3078F, 3080F). The catalog row with
//   exactly that itemId is used; if eCW doesn't return it, the old rule
//   (first exact match) applies. Codes whose itemId differs by client, and
//   all ICD codes, are unchanged. Same change: Getwell 6.10, Bronx 1.98,
//   Hasnayen 1.47, El Nunu 1.08, Highland 1.09, Hasan Sheikh 2.13.
// 2.12 (2026-10-12) - Pinned eCW itemIds for Preventive and Office Visit
//   codes. When Start Action / quick actions push 99381-99387,
//   99391-99397, G0438, G0439, 99202-99205 or 99211-99215, the catalog
//   entry with Hasan Sheikh's verified itemId is used (VisitCodes), not
//   just the first exact match. Both catalogs are searched for these
//   codes. If the pinned itemId isn't returned, falls back to the old
//   pick with a console warning. Cached lookups for these codes are
//   re-keyed so an old cached pick isn't reused.
// 2.11 (2026-10-12) - Vaccine admin age cutoff moved to 19 (same as XcellCare /
//   El Nunu). 90471/90472 now apply from age 19; 90460/90461 for 18 and
//   under (was 18+ / under 18). SL modifier for pediatric vaccines
//   unchanged (still applies through age 18).
//   Blood draw Z13.0: when 36415 is on the chart and there is no
//   diagnosis (no non-Z ICD, counting ICDs Analyze is adding), Analyze
//   adds Z13.0; Auto Link / Claim Link already link 36415 to Z13.0 in
//   that case.
// 2.10 (2026-10-09) - Z00 dx / no-dx rule (same as El Nunu 1.06).
//   Preventive quick action: no diagnosis on the chart (no non-Z ICD) ->
//   Z00.00 (18+) / Z00.129 (under 18), Z00.01/Z00.121 deleted; with a
//   diagnosis -> Z00.01/Z00.121 as before, Z00.00/Z00.129 deleted. Auto
//   Link no longer deletes Z00.129. Z00.00/Z00.129 link to the preventive
//   codes and 99173 (Auto Link + Claim Link) and are cleared with the
//   preventive bundle (other quick action, or no preventive visit on
//   Analyze). With no non-Z dx, CPTs that link like the office visit
//   (unlisted codes / fallbacks) link to the Z00.xx row instead of blank.
// 2.09 (2026-10-07) - Fast/batch delete hardened (same code as the other
//   clients). Single CPT fast delete now uses pnBillingService.deleteCpt
//   and removes the row by identity/id after the server confirms, instead
//   of removeCpt's index-based splice (a late answer can't remove a
//   shifted row). If eCW leaves an ICD removal pending, ICD fast delete
//   switches off for the page and the click delete is used. Batch ICD
//   now removes the first row of each code (same as the one-by-one
//   delete); a CPT is only batched when its row maps exactly.
// 2.08 (2026-10-06) - Batch delete for Start Action. All CPT deletes are
//   sent to eCW's server at the same time (pnBillingService.deleteCpt,
//   the call removeCpt makes) and the rows removed by identity; ICDs are
//   removed in one pass with removeData(...,true), highest index first;
//   one Angular refresh at the end. Items the batch can't handle safely
//   (lexical dx, no delete permission, not mapped, server refused, ICD
//   bounced back) go through the 2.07 one-by-one delete. Blocked CPTs
//   are still reported as blocked. smcFastDelete.disable() turns off both.
// 2.07 (2026-10-06) - Fast delete. Billing ICD/CPT deletes (Start Action,
//   quick actions, Auto Link cleanup) now call eCW's own functions instead
//   of clicking the trash icon and waiting for the confirm balloon: ICD
//   scope.removeData(index,'icd',null,true), CPT scope.removeCpt(index)
//   (server delete). Each row is mapped to its exact grid index and
//   checked against its code first; success = that code's row count
//   drops. Falls back to the old click-and-confirm delete whenever the
//   fast path can't be used (scope/function missing, row mismatch,
//   disabled delete button, IMO lexical dx). Kill switch in the console:
//   smcFastDelete.disable() / .enable().
// 2.06 (2026-10-06) - Smoking false positive fixed. "Former smoker" +
//   "Tobacco User Moderate cigarette smoker" + "Tobacco Non-User
//   Intolerant ex-smoker" was read as a current smoker: "ex-smoker" (and
//   "never smoker") weren't treated as negations, so the bare word
//   "smoker" inside them counted as active smoking. Both are now
//   negatives.
// 2.05 (2026-10-06) - Claim Link: LSM01, PD001, CP001, AST01 and 98012
//   are never billed to insurance. If present on the claim, their "Bill
//   to Ins" checkbox is unchecked (code stays on the claim). Same rule
//   across all clients.
// 2.04 (2026-10-06) - Claim Link: Billing Note vs primary insurance check.
//   If the claim's Billing Notes name a payer (MetroPlus, Healthfirst,
//   Fidelis, Medicaid, ...) and none of them is the PRIMARY insurance in
//   the claim's Insurances table, a sticky red alert is shown (stays until
//   closed). Alert only, no claim changes. cl_showNotification gained an
//   optional { sticky } flag.
// 2.03 (2026-10-06) - Preventive + Office Visit fix: a chronic dx on the
//   current visit that was NOT billed in the last 30 days now keeps the
//   office visit with Preventive. 1.98/2.01 treated every exact
//   CHRONIC_DISEASE_ICD_CODES entry as non-acute regardless of history,
//   so the OV was deleted. Now a chronic dx (exact list or same category)
//   only removes the OV when its category was billed 1-30 days before
//   this DOS; history not loaded -> OV kept.
// 2.02 (2026-10-05) - Z71.6 is never kept: Analyze now proposes deleting it
//   (Auto Link already did). Claim Link: 98012 stays on the claim but its
//   "Bill to Ins" checkbox is unchecked (runs last in Claim Link).
// 2.01 (2026-10-05) - Preventive + Office Visit: a chronic condition already
//   billed within the last 30 days no longer justifies an office visit with
//   Preventive. Extends the 1.98 rule: besides exact CHRONIC_DISEASE_ICD_CODES,
//   any chart ICD in the same chronic ICD category (e.g. any E11.xx diabetes
//   code) whose category was in a prior encounter's assessments 1-30 days
//   before this DOS is not "acute". If only such codes remain with
//   Preventive, the office visit is deleted / not added. History not loaded
//   -> no change (OV kept). Dates from the encounter dropdown by id.
// 2.00 (2026-10-05) - G0447 modifier rule (Auto Link + Claim Link), ported
//   from Getwell 5.90: G0447 gets 59, and any 25 the HackeRudro sorting
//   extension put on the office visit / preventive code only because of
//   G0447 is removed (a 25 justified by preventive or another code stays;
//   99211 stays 25; only exact "25" values are cleared).
// 1.99 (2026-10-05) - Pediatric Obesity Counseling fixes. (1) False
//   televisit: our own panel text ("...or televisit present" 99051 reason,
//   "...not applicable for a televisit") was read back from the page and
//   faded OB / deleted G0447 after Analyze. Own phrases now ignored by the
//   televisit check (98012 / note text unchanged). (2) OB quick action for
//   under 18 now adds the BMI-percentile Z68.5x code (was none). (3) Analyze
//   adds the correct Z68.xx when G0447 is applied (was Preventive-only), and
//   pediatric Z68 works from BMI % even when raw BMI isn't parsed.
// 1.98 (2026-10-05) - Preventive + chronic-only dx -> no office visit. When
//   a Preventive visit (993xx/G0438/G0439) applies and the ICD list has no
//   acute dx (only CHRONIC_DISEASE_ICD_CODES entries and/or Z/F17/E53-56/
//   D51/E66), any office-visit E/M (99211-99215/99203) on the chart is
//   deleted and none is suggested. Any acute dx keeps the normal OV logic.
//   TCM and NYCE PPO rules unchanged. Hasan Sheikh only.
// 1.97 (2026-10-02) - FY2027 ICD-10-CM: Z68.1 is no longer valid (deleted
//   10/1/2026). Patients 18+: BMI 18.4 or less -> Z68.18, BMI 18.5-19.9 ->
//   Z68.19. Any Z68.1 already on the ICD grid is flagged as a wrong BMI
//   code and replaced by the correct one. Removed the old "BMI < 19.5 ->
//   no code" skip so low BMIs now get coded. Same rule in all clients.
// 1.96 (2026-09-30) [dev] - Direct ICD/CPT injection, ported from Getwell 6.00.
//   ICDs: LookupDiagnosisCodes.jsp -> scope.addToSelectedListFromGrid; CPTs:
//   LookupCPTCodes.jsp -> scope.setBillingInsightsCpt (E&M also VisitCodes).
//   Falls back to search-and-select / E&M picker on any failure and reports
//   it in the "Injection issues" panel. Lookup cache + parallel prefetch,
//   self-verifying CPT batch in Apply, exact-case codes (1170f -> 1170F
//   replaced). Kill switches: smcInjection.disable(), smcInjection.batch(false).
// 1.95 (2026-09-29) - Auto Link no longer deletes Z02.1 unconditionally.
//   It's now removed only when a preventive visit CPT (99381-99397 or
//   G0402/G0438/G0439) is on the chart, since Z02.1 can't sit alongside
//   the preventive Z00.01/Z00.121. Without a preventive code, Z02.1 stays.
//   Same fix: Getwell 5.95. Nothing else changed.
// 1.94 (2026-09-23) - Fixed Auto Link not showing/persisting ICD codes on
//   some interfaces (ported from Bronx 1.85 / Hasnayen 1.34): a CPT row can
//   render TWO icd1-icd4 input sets with identical data-fieldname values
//   (a hidden smart-suggestion set plus the classic set, depending on
//   isSmartIcdToCptMappingSuggestionsEnabled). The plain querySelector in
//   the al_ linking functions could grab the hidden set, so the serial
//   number got written but no code displayed and the value silently
//   didn't persist on tab close. Added al_getICDInput(row, slot), which
//   picks the input whose <td> is actually visible, and routed every al_
//   ICD-slot read/write through it. No rule logic changed.
// 1.93 (2026-09-23) - 92228 (remote retinal imaging) now links to any
//   diabetes ICD on the chart — E11, E10, E13, E08 or E09 (first found, in
//   that priority order) — instead of E11 only, in both the Auto Link and
//   Claim Link rule tables; still falls back to the office-visit codes when
//   no diabetes ICD is present. Nothing else changed.
// 1.92 (2026-09-23) - Advance Care Planning (99497/99498) ICD links are now
//   serial: the chronic-disease ICDs on the chart are linked in the order
//   they appear in the ICD grid (lowest row number first, ascending),
//   instead of the order of the chronic-disease list. Added useRowOrder
//   to the 99497/99498 entries in both the Auto Link and Claim Link rule
//   tables. Nothing else changed.
//
// 1.91 (2026-09-22) - Z13.6 retired entirely: removed from the ecgICDs
//   list in both the Auto Link and Claim Link rule tables, so 93000
//   (EKG) with no linking diagnosis on the chart now falls straight
//   through to the office-visit codes (this file never had a rule that
//   added Z13.6). Also added a new unconditional delete rule: if Z13.6
//   is already on the chart for any reason, it's removed.
// 1.90 (2026-09-16) - Fixed pediatric BMI-for-age G-code mapping: Z68.53
//   (85th-<95th percentile) was wrongly mapped to G8420 (same as the
//   5th-<85th band) in both the PEDIATRIC_BMI_Z_TO_GCODE table and the
//   Coding Snapshot's percentile->G-code calculation; now correctly maps
//   to G8417 (same as Z68.54/95th+). Obesity-counseling eligibility gate
//   (95th percentile and up only) was already correct and unchanged.
// 1.89 (2026-09-02) - 99213-vs-99214 rule (6.iii): added the "3-chronic
//   path" from Getwell's equivalent rule — exactly 3 qualifying dx, all 3
//   chronic, now also qualifies for 99214 (previously only the 4+ dx /
//   >=1 chronic "normal path" qualified, so a 3-dx-all-chronic chart
//   always defaulted to 99213). The existing 30-day 99214-reuse gate
//   (codeUsedInLastDays) is unchanged and applies to both paths the same
//   way.
// 1.88 (2026-09-02) - Advance Care Planning (99497/99498) registered in
//   both al_cptRules and cl_cptRules as customICDCollector against
//   CHRONIC_DISEASE_ICD_CODES, fallback office-visit. Previously unlisted,
//   so Auto Link/Claim Link fell through to office-visit ICDs
//   unconditionally. Same fix: Getwell 5.86, Hasnayen 1.30.
// 1.87 (2026-08-29) - G9664 registered in both Auto Link and Claim Link CPT
//   rule tables: prefers hyperlipidemia (E78.x) ICDs, falls back to office
//   visit linking when none present. Was previously completely
//   unregistered (not linked by either engine). Same fix: Bronx 1.76.
//
// 1.86 (2026-08-25) - 99401/99406 never billed with 99214 (99214
//   wins, all clients). TCM code disables Preventive/Smoking/Obesity
//   Counseling (Preventive itself still allowed). Hasan Sheikh
//   specifically: 99214 never billed with TCM at all, and TCM
//   present drops the office-visit E&M code entirely (stronger than
//   generic 99213 downgrade). 99401 now needs a 60-day gap for
//   Healthfirst, and is never billed for capitated plans (Centerlight,
//   Well Care, Ameri Group).
//
// 1.85 (2026-08-18) - Perf fix: ICD delete retry's settle wait now
//   only triggers after a real bounce-back is detected, not on
//   every delete, keeping clean deletes at full speed.
//
// 1.84 (2026-08-18) - Fixed ICD deletes reporting success on a
//   stale re-rendered row without clicking anything. deleteOneICDRow
//   now re-finds the row by code instead of assuming detached means
//   deleted. Added deleteICDRowWithRetry() with up to 4 retries and
//   increasing settle waits, wired into both delete passes.
//
// 1.83 (2026-08-16) - Fixed OB button staying enabled with no BMI
//   documented; now fades upfront instead of failing after click.
//
// 1.82 (2026-08-16) - Z13.89 standardized to Z13.9 for alcohol
//   screening, replaced or deleted based on applicability.
//
// 1.81 (2026-08-15) - New rule: Preventive/Preventive Counseling/
//   Smoking/Obesity Counseling now require at least one documented
//   vital sign this encounter, else all four buttons fade, checked
//   last so it overrides every other individual gating rule.
//
// 1.80 (2026-08-13) - Reverted 1.79's UHC exception: Z13.31/Z13.9
//   now strictly bundled with matching screening CPT for all payers,
//   no carve-outs. Add and delete logic now share one computed
//   check, closing the add/delete loop from 1.76/1.79 for good.
//
// 1.79 (2026-08-13) - Fixed UHC add/delete loop where G-prefixed
//   screening result codes were wiped but their Z13.9/Z13.31 ICDs
//   kept re-adding (same bug confirmed live on Getwell). Documented
//   screening alone now justifies keeping the ICD for UHC.
//
// 1.78 (2026-08-13) - Fixed UHC's "no G-prefixed CPT" rule wrongly
//   deleting G0101/G0102/G0103. Added explicit exceptions so these
//   three codes are never proposed for deletion for UHC.
//
// 1.77 (2026-08-13) - NYCE PPO: blocked Smoking and Obesity
//   Counseling buttons, same as existing Preventive Counseling
//   block. Preventive visit code on a NYCE PPO claim now excludes
//   any office-visit E/M code, removed if present, none suggested.
//
// 1.76 (2026-08-13) - New rule: depression/alcohol screening ICDs
//   (Z13.31/Z13.9/Z13.89) now flagged for deletion if no matching
//   screening CPT is present or being added to the claim this run.
//
// 1.75 (2026-08-12) - Fixed Preventive quick action possibly
//   billing wrong new/established code while patient history was
//   still loading. Now blocks with a "history still loading"
//   notice via window.__ecwPatientHistory.isLoading() instead.
//
// 1.74 (2026-08-12) - Fixed "Pipe smoker" false positive
//   overriding an explicit "Former smoker" answer elsewhere in the
//   note; product-type smoker phrases now stripped before that
//   check. Added insurance-change carve-out for annual/30-day
//   billing timeline gates, via new payer-brand matching so plan
//   variants still count as the same payer.
//
// 1.73 (2026-08-11) - Audited screening result codes: depression
//   (G8510/G8431) and alcohol (G9622/3016F) result codes already
//   had correct age gates. Added a missing 18+ gate to tobacco
//   result codes (G9275/G9276, or 1036F/1000F for Healthfirst),
//   covering both add-blocking and auto-delete for underage charts.
//
// 1.72 (2026-08-11) - Confirmed G0444 (12+) and G0442 (18+) already
//   had correct age gates on both add and delete sides. Added a
//   missing 18+ age gate for Smoking Counseling (99406), wired into
//   the SM quick-action's existing gating so it also auto-deletes
//   an already-present 99406 for an underage patient.
//
// 1.71 (2026-08-11) - Fixed manual ICD removal confirmations being
//   force-closed by the background popup-dismiss timers. Added an
//   extensionBusy flag limited to Auto Link/Claim Link runs, and a
//   Yes/No-button safeguard so real confirmation dialogs are always
//   left alone for the user to answer.
//
// 1.70 (2026-08-11) - G0444/G0442: added the missing "already
//   billed this year -> delete" half of the rule. Add-side logic
//   was already correct; nothing previously removed a leftover
//   code already billed earlier in the same calendar year.
//
// 1.69 (2026-08-11) - Quick-action gating (PV/PC/SM/OB) now also
//   actively deletes each bundle's CPT code when its button is
//   faded, for any fade reason, cascading to linked ICDs
//   (Z00.01/Z00.121, Z71.3/Z71.82/89, BMI Z68.xx). Ported from
//   Bronx 1.47/Getwell 5.32.
//
// 1.68 (2026-08-10) - Fixed pediatric OB gating in both button and action
//   guards. Under 18 uses documented BMI percentile >=95; missing percentile
//   does not block. Adults still use BMI >=30. Obesity ICD selection and adult-
//   only Z68 behavior unchanged. Tested pediatric high/low/missing percentile
//   and adults above/below BMI 30.
//
// 1.67 (2026-08-10) - Analyze removes orphaned preventive bundles:
//   Z00.01/Z00.121 without preventive/AWV; Z68.xx without preventive or G0447;
//   Z71.3/Z71.82/Z71.89 without preventive or 99401. Existing add/correction
//   behavior unchanged. Branch scenarios tested.
//
// 1.66 (2026-08-10) - Weekend/99051 now reuses widened isUHCInsurance(). Full
//   UHC family blocks 99051. Matching is intentionally anchored to normalized
//   payer-name start instead of arbitrary substring.
//
// 1.65 (2026-08-10) - Expanded normalized UHC matching: names beginning with
//   "United" plus Surest, AARP Supplemental, Golden Rule, UMR, Preferred Care
//   Partners, HPN/Sierra, Medica, All Savers, NHP, Oxford, FlexWork and USNAS.
//   Affects annual G-code eligibility and P/C blocking. Verified against 20+
//   UHC variants and non-UHC controls. Weekend integration completed in 1.66.
//
// 1.64 (2026-08-10) - P/C quick action now requires a chronic ICD on the current
//   encounter using CHRONIC_DISEASE_ICD_CODES. Click-time recheck inherits it.
//
// 1.63 (2026-08-10) - Patient History supports alternate merged-cell Visit/
//   Procedure Code templates using <br>-split parsing; excludes prisma-section
//   SOAP tables. Standard output unchanged; exception sample returns 99213,
//   99395 and 13 procedure codes. This is the active parser fix after 1.53.
//
// 1.62 (2026-08-10) - OB button now reflects BMI blocking before click.
//   Pediatric behavior was subsequently corrected in 1.68.
//
// 1.61 (2026-08-10) - Added render/click quick-action gating: PV (annual use or
//   televisit); P/C (30-day use, blocked payer or televisit); SM (not smoker,
//   30-day 99406 or televisit); OB (30-day G0447, Medicaid or televisit). New
//   patients allow PV only. Also changed vaccine-admin cleanup to run only when
//   a vaccine product exists, preserving patient-supplied vaccine admin codes.
//
// 1.60 (2026-08-09) - BP once/year gate now covers the entire six-code family:
//   3074F/3075F/3077F/3078F/3079F/3080F. Any prior code blocks/removes all four
//   addable BP codes this year; 3077F/3080F remain never-added.
//
// 1.59 (2026-08-09) - Fixed "Tobacco Non-User / Current non-smoker" being read
//   as active smoking by applying negation to "smoker" correctly.
//
// 1.58 (2026-08-09) - Added per-code annual gate for BP quality codes.
//   SUPERSEDED by whole-family gating in 1.60.
//
// 1.57 (2026-08-09) - Added chronic-disease highlighting to the current Patient
//   History encounter.
//
// 1.56 (2026-08-03) - AUDIT Points >0 now overrides contradictory
//   "Interpretation: Negative." Auto Link 93/95 investigation found no Medicaid-
//   specific defect; Medicaid resolved to 95 when required CPTs were present.
//
// 1.55 (2026-08-03) - Added Claim Link televisit modifiers to match Auto Link:
//   Healthfirst/MetroPlus/Fidelis receive 93; all others, including Medicaid,
//   receive 95. Applies when a qualifying office E&M and televisit are present.
//
// 1.54 (2026-08-03) - Removed commercial-payer exclusion from office E&M
//   suggestions. Prevented generic eClinicalWorks popup cleanup from closing the
//   E&M picker by excluding modals containing #billingBtn29.
//
// 1.53 (2026-08-03) - Reverted Patient History Module 1 exactly to 1.45,
//   removing 1.46-1.49 parser/button/visibility/Snapshot coupling. Coding
//   Snapshot and coding rules remained intact. Alternate-template parsing was
//   later restored independently in 1.63.
//
// 1.52 (2026-08-03) - Added G0010 to Z23 linking in Auto Link and Claim Link.
//
// 1.51 (2026-08-03) - P/C now blocks only payer names starting with "Medicare";
//   names such as Healthfirst Medicare are not treated as straight Medicare.
//
// 1.50 (2026-08-03) - Restored final modifier-25 rule: only 99211 always gets
//   modifier 25. Removed 1.44/1.45 handling for G0402/G0438/G0439 and
//   99212-99215/99203 to avoid clearing legitimate provider-entered modifiers.
//
// 1.49 (2026-08-03) - Added visible-patient check for History-button display.
//   SUPERSEDED by Module 1 rollback in 1.53.
//
// 1.48 (2026-08-03) - Coupled History-button visibility to Snapshot open/close.
//   SUPERSEDED by Module 1 rollback in 1.53.
//
// 1.47 (2026-08-03) - Added History-button cleanup heartbeat for same-URL eCW
//   navigation. SUPERSEDED by Module 1 rollback in 1.53.
//
// 1.46 (2026-08-03) - Added plain-cell Visit/Procedure Code fallback.
//   SUPERSEDED by 1.53; safer alternate-template parsing restored in 1.63.
//
// 1.45 (2026-08-03) - Extended modifier 25 to office E&M with preventive codes.
//   SUPERSEDED by 1.50.
//
// 1.44 (2026-08-03) - Cleared manually entered modifier 25 from G0402/G0438/
//   G0439. SUPERSEDED by 1.50.



/* ============================================================
   SCRIPT VERSION — single source of truth
   Reads this file's own "@version" line (in the userscript header
   comment at the very top of this file) at runtime, so the footer
   badge below always matches the header without a second number to
   keep in sync by hand. Captured here, at the true top level of the
   file (before any inner "use strict" module), because
   arguments.callee — the only way to get at this whole file's own
   source text, comments included, when the loader runs it via
   `new Function("window", fileText)` — throws in strict mode.
   ============================================================ */
var __smartCoderOwnSource = '';
try { __smartCoderOwnSource = arguments.callee.toString(); } catch (_) { /* not run as a bare Function body */ }
function __smartCoderReadVersion(fallback) {
    try {
        var match = __smartCoderOwnSource.match(/\/\/ @version\s+([^\s\r\n]+)/);
        if (match) return match[1];
    } catch (_) {}
    try {
        if (typeof GM_info !== 'undefined' && GM_info && GM_info.script && GM_info.script.version) {
            return GM_info.script.version; // standalone Tampermonkey install
        }
    } catch (_) {}
    return fallback; // last-resort literal, only used if both methods above fail
}

/* ============================================================
   MODULE 1 — PATIENT HISTORY
   This is your original history script, logic untouched.
   Its button stays exactly where it was (docked into the
   page's top toolbar, right side). The only addition is a
   small bridge object at the very end so Module 2 can read
   the loaded history data.
   ============================================================ */
(function () {
  "use strict";

  const TARGET_URL_PART =
    "mobiledoc/jsp/webemr/progressnotes/physiciansdashboard/dashboard.jsp";

  const SELECTOR =
    `img[onclick*="showPopUp"][onclick*="/mobiledoc/jsp/picks/selVisitCodes.jsp"]`;

  // ─── WATCH-LIST ICD CODES (auto-highlighted wherever they appear) ────────────
  const WATCHED_ICD_CODES = new Set([
    "B18.8","I10","E03.8","E03.9","E07.89","E07.9","E11.21","E11.22","E11.40","E11.42","E11.49","E11.59",
    "E11.610","E11.618","E11.65","E11.69","E11.8","E11.9","E44.0","E78.1","E78.2","E78.5",
    "F01.50","F01.51","F03.90","F03.91","F06.30","F06.31","F06.32","F06.4","F20.1","F20.3","F20.9","F31.10",
    "F31.61","F31.9","F32.9","F32.A","F33.0","F33.1","F34.9","F39","F41.1","F41.9","F51.01","F51.12","F52.21",
    "G47.00","G47.09","G89.29","H25.013","H34.8192","I25.10","I25.119","I25.810","I25.812","I25.83","I25.9",
    "I48.91","I50.22","I51.7","I51.9","I67.9","I73.9","I83.10","I83.891","I83.93",
    "J32.0","J44.1","J44.9","J45.20","J45.21","J45.30","J45.40","J45.901","J45.909","J45.991",
    "K21.00","K21.9","K58.0","K58.1","K58.2","K70.31","K74.60","K76.0","K86.0","K86.1","K90.0",
    "L40.9","L74.9","L83","M06.89","M06.9","M10.00","M10.072","M10.9","M47.22","M47.25","M47.26","M79.7","M81.0",
    "N18.2","N18.30","N18.31","N18.32","N18.4","N18.9","N40.0","N40.1","N46.9","N52.9",
    "R00.1","R01.1","R41.81","R54","R87.810","R94.4","R94.5","R94.6","T82.212D"
  ].map(c => c.toUpperCase()));

  function normalizeIcd(code) {
    return String(code || "").trim().toUpperCase();
  }

  function isWatchedIcd(code) {
    return WATCHED_ICD_CODES.has(normalizeIcd(code));
  }

  const MAX_HISTORY_ENCOUNTERS    = 50;
  const BUTTON_CHECK_INTERVAL_MS  = 3000;
  const PROGRESS_RENDER_THROTTLE_MS = 300;
  const FETCH_CONCURRENCY         = 4;
  const FETCH_TIMEOUT_MS          = 12000;

  let lastUrl             = location.href;
  let patientHistoryData  = null;
  let isHistoryLoading    = false;
  let currentPatientKey   = "";
  let historyLoadPromise  = null;
  let lastProgressRenderTime = 0;
  let activeLoadToken     = 0;
  let lastEncDropDownTitle = "";

  const encounterCache = new Map();
  const ENCOUNTER_CACHE_MAX = 2000;

  let historyProgress = { total: 0, completed: 0, current: "", errors: 0 };

  function yieldToBrowser(){return new Promise(e=>"requestIdleCallback"in window?requestIdleCallback(e,{timeout:200}):setTimeout(e,0))}function sleep(e){return new Promise(t=>setTimeout(t,e))}async function waitForEncounterIds(e=12e3){let t=Date.now(),r=0;for(;Date.now()-t<e;){r++;let o=getEncounterIds(),i=Object.keys(o).length;if(i)return lastEncDropDownTitle=document.querySelector("#encDropDownItem")?.title||"",o;await sleep(500)}return{}}async function pooledMap(e,t,r){let o=Array(e.length),i=0;async function a(){for(;i<e.length;){let r=i++;o[r]=await t(e[r],r)}}let n=Array.from({length:Math.min(r,e.length)},a);return await Promise.all(n),o}function isDashboardPage(){return location.href.includes(TARGET_URL_PART)}function isModalOpen(){let e=document.getElementById("docproPatientHistoryModal");return!!e&&"none"!==e.style.display}function getPidAndEncDate(){let e=document.querySelector(SELECTOR);if(e?.getAttribute("pid"))return{pid:e.getAttribute("pid"),encdate:e.getAttribute("encdate")||null,encid:e.getAttribute("encid")||null};let t=new URLSearchParams(location.search).get("pid");if(t)return{pid:t,encdate:null,encid:null};let r=document.querySelector("tr.patient_header_tr span, #patientHeaderSpan, .patient_header_tr td span");if(r){let o=r.textContent.match(/Acc\s*No[.:]?\s*(\d+)/i);if(o)return{pid:o[1],encdate:null,encid:null}}let i=document.body?.textContent||"",a=i.match(/Acc\s*No[.:]?\s*(\d+)/i);return a?{pid:a[1],encdate:null,encid:null}:null}function getCurrentPatientKey(){let e=getPidAndEncDate();return e?.pid?`pid_${e.pid}`:""}function getEncounterIds(){let e=Array.from(document.querySelectorAll('#encDropDownList li[id^="encList_"]'));if(!e.length)return{};let t=e.findIndex(e=>e.classList.contains("hlight-enc")),r=t>=0?e.slice(t):e,o=[],i=0,a=0;for(let n of r){let s=n.firstElementChild;if(s&&String(s.className||"").includes("telencounter")){i++;continue}let l=n.id.replace("encList_","").trim();if(!l)continue;let d=n.querySelector(".enc-lbl-span"),c=d?.textContent?.trim()||"",p=c.match(/\d{2}\/\d{2}\/\d{4}/);if(!p){a++;continue}o.push({encounter_id:l,dos:p[0]})}if(!o.length)return{};let f=Object.fromEntries(o.sort((e,t)=>Number(t.encounter_id)-Number(e.encounter_id)).slice(0,MAX_HISTORY_ENCOUNTERS).map(e=>[e.encounter_id,e.dos]));return f}const RE_SCRIPT=/<script[\s\S]*?<\/script>/gi,RE_STYLE=/<style[\s\S]*?<\/style>/gi,RE_TAGS=/<[^>]+>/g,RE_NBSP=/&nbsp;/gi,RE_AMP=/&amp;/gi,RE_QUOT=/&quot;/gi,RE_APOS=/&#039;/gi,RE_NNBSP=/\u00a0/g,RE_WS=/\s+/g;function clean(e){return String(e||"").replace(RE_SCRIPT," ").replace(RE_STYLE," ").replace(RE_TAGS," ").replace(RE_NBSP," ").replace(RE_AMP,"&").replace(RE_QUOT,'"').replace(RE_APOS,"'").replace(RE_NNBSP," ").replace(RE_WS," ").trim()}function nodeText(e){return e?e.textContent.replace(RE_WS," ").trim():""}function normalizeHeading(e){return clean(e).replace(/:$/,"").toLowerCase()}function getSectionContainer(e,t){let r=(Array.isArray(t)?t:[t]).map(normalizeHeading),o=e.querySelectorAll("tr.leftPaneHeading, tr.rightPaneHeading");for(let i of o)if(r.includes(normalizeHeading(i.textContent)))return i.closest('td[valign="top"]')||i.closest("td")||i.parentElement||i;return null}const RE_PAYER_ID=/\s*Payer\s*ID\s*:?\s*\d+\s*$/i;function cleanInsuranceName(e){let t=e.replace(RE_PAYER_ID,"").trim();return t.length>32?t.substring(0,32).trim():t}const RE_INS_AFTER=/Insurance:\s*([^\n\r]+?)(?:\s*(?:Referring:|Appointment Facility:|Account Number:|Guarantor:)|$)/i,RE_INS_SIMPLE=/Insurance:\s*(.+)/i;function parseInsurance(e,t,r){let o=r.querySelectorAll("tr.PatientData td, tr.PtData td");for(let i of o){let a=i.textContent||"";if(/Insurance:/i.test(a)){let n=a.replace(/\u00a0/g," ").replace(/\s+/g," ").trim(),s=n.match(/Insurance:\s*([^]+?)(?:\s*(?:Referring:|Appointment Facility:|Account Number:|Guarantor:)|$)/i);if(s){let l=cleanInsuranceName(clean(s[1]));if(l)return l}}}let d=r.querySelector("tr.patient_header_tr span");if(d){let c=d.textContent.replace(/\u00a0/g," ").replace(/\s+/g," ").trim(),p=c.match(/Insurance:\s*([^]+?)(?:\s*(?:Referring:|Account Number:|Guarantor:|PCP:|$))/i);if(p){let f=cleanInsuranceName(clean(p[1]));if(f)return f}}let $=t.match(RE_INS_AFTER);if($){let b=cleanInsuranceName(clean($[1]));if(b)return b}return cleanInsuranceName(clean(($=e.match(/Insurance:(?:&nbsp;|\s)*([\s\S]*?)<\/td>/i))?.[1]||""))}function cleanProviderName(e){if(!e)return"";let t=clean(e);for(let r of[/\s+on\s+\d{2}\/\d{2}\/\d{4}.*/i,/\s+DOB[:\s].*/i,/\s+Age[:\s]\d+.*/i,/\s+Date[:\s]\d{2}\/\d{2}\/\d{4}.*/i,/\s+Sign\s*off.*/i,/\s+Electronic.*signature.*/i,/\s+\d{2}\/\d{2}\/\d{4}.*/,/\s+at\s+\d{1,2}:\d{2}\s*(?:AM|PM).*/i,/\s+EDT.*/i,/\s+EST.*/i,])t=t.replace(r,"");return(t=t.replace(/[,\s]+$/,"").trim()).length>32&&(t=t.substring(0,32).trim()),t}const RE_PCP_BODY=/\bPCP:\s*(.{1,80}?)(?=\s{2,}|\s+(?:Subjective|Objective|Assessment|Plan|Chief|HPI|DOB|Age|Address|Phone|Account|Patient)\b|$)/i,RE_PCP_PROG_NOTE=/Progress Notes?:\s*(.{1,80}?)(?=\s{2,}|\s+(?:Subjective|Objective|Patient|DOB)\b|$)/i;function parsePcp(e,t){let r=t.querySelectorAll("tr.PatientData td, tr.PtData td");for(let o of r){let i=o.textContent||"";if(/\bPCP:/i.test(i)){let a=i.replace(/\u00a0/g," ").replace(/\s+/g," ").trim(),n=a.match(/\bPCP:\s*(.+)/i);if(n){let s=cleanProviderName(n[1]);if(s)return s}}}let l=t.querySelector('table[prisma-section="Header"]');if(l){let d="",c="";for(let p of l.querySelectorAll("td")){let f=p.textContent.replace(/\u00a0/g," ").replace(/\s+/g," ").trim();if(!d){let $=f.match(/^\s*Pcp\s*:\s*(.+)/i);$&&(d=cleanProviderName($[1]))}if(!c){let b=f.match(/^\s*Provider\s*:\s*(.+)/i);b&&(c=cleanProviderName(b[1]))}if(d&&c)break}let u=d||c;if(u&&u.length>1)return u}let m=t.querySelectorAll("td.PageHeader");for(let x of m){let g=x.textContent.replace(/\u00a0/g," ").replace(/\s+/g," ").trim();if(/Progress Notes?:/i.test(g)){let y=g.match(/Progress Notes?:\s*(.+)/i);if(y){let h=cleanProviderName(y[1]);if(h)return h}}}let w=t.querySelectorAll("tr.TableFooter td");for(let _ of w){let k=_.textContent.replace(/\u00a0/g," ").replace(/\s+/g," ").trim();if(/\bProvider:\s*/i.test(k)){let v=k.match(/\bProvider:\s*(.+)/i);if(v){let P=cleanProviderName(v[1]);if(P)return P}}}let E=e.match(RE_PCP_BODY);if(E){let S=cleanProviderName(E[1]);if(S)return S}return(E=e.match(RE_PCP_PROG_NOTE))?cleanProviderName(E[1]):""}const RE_DATE_US=/\b(\d{2}\/\d{2}\/\d{4})\b/,RE_DATE_DOS=/\bDOS:\s*(\d{2}\/\d{2}\/\d{4})\b/i,RE_DATE_NOTE=/Progress Note:\s*.*?(\d{2}\/\d{2}\/\d{4})\b/i,RE_DATE_LABEL=/\bDate:\s*(\d{2}\/\d{2}\/\d{4})\b/i;function parseEncounterDate(e,t){let r=e.querySelectorAll(".PageHeader");for(let o of r){let i=o.textContent.match(RE_DATE_US);if(i)return i[1]}let a=e.querySelectorAll("td");for(let n of a){let s=n.textContent.replace(/\u00a0/g," ").replace(/\s+/g," ").trim(),l=s.match(RE_DATE_LABEL);if(l)return l[1]}let d=e.querySelector("tr.patient_header_tr span");if(d){let c=d.textContent.match(RE_DATE_DOS);if(c)return c[1]}return t.match(RE_DATE_DOS)?.[1]||t.match(RE_DATE_NOTE)?.[1]||""}const RE_ASSESSMENT=/^(.+?)\s*-\s*([A-Z][A-Z0-9.]+)\s*$/i,RE_LEADING_NUM=/^\d+\.\s*/,RE_PRIMARY=/\(Primary\)/gi;function parseAssessmentLine(e){let t=clean(e).replace(RE_PRIMARY,"").replace(RE_LEADING_NUM,"").trim(),r=t.match(RE_ASSESSMENT);if(!r)return null;let o=clean(r[2]),i=clean(r[1]);return!o||o.replace(/\s/g,"").length<2?null:{code:o,details:i,modifiers:""}}function parseAssessments(e){let t=[],r=new Set,o=e=>{if(!e?.code||!e.code.trim())return;let o=`${e.code}|${e.details}`;r.has(o)||(r.add(o),t.push(e))},i=getSectionContainer(e,"Assessments");if(i){for(let a of i.querySelectorAll("tr.leftPaneData, tr.rightPaneData")){let n=[...a.children].filter(e=>"TD"===e.tagName);n.length&&o(n.length>=2&&/^\s*\d+\.\s*$/.test(nodeText(n[0]))?parseAssessmentLine(n.slice(1).map(e=>e.textContent).join(" ")):parseAssessmentLine(a.textContent))}for(let s of i.querySelectorAll("td")){let l=nodeText(s);l.length<5||o(parseAssessmentLine(l))}}let d=e.querySelector('table[prisma-section="Assessment"]');if(d){for(let c of d.querySelectorAll("div")){let p=nodeText(c);p.length<5||o(parseAssessmentLine(p))}for(let f of d.querySelectorAll("td")){let $=nodeText(f);$.length<5||o(parseAssessmentLine($))}}return t}const RE_MODIFIERS=/Modifiers:\s*([A-Z0-9,\-\s]+)/i,RE_CODE_LINE=/^((?=[A-Z0-9]{4,6}\b)(?=[A-Z0-9]*\d)[A-Z0-9]{4,6})\s+(.+)$/i,RE_SKIP=/^(Visit Codes?|Procedure Codes?|Codes|Sign|Note)$/i,RE_SKIP_BODY=/generated by eClinicalWorks|off status|marked as done/i;function parseCodeLine(e){let t=clean(e);if(!t||RE_SKIP.test(t)||RE_SKIP_BODY.test(t))return null;let r=t.match(RE_MODIFIERS),o=clean(r?.[1]||"").replace(/\.$/,""),i=t.replace(RE_MODIFIERS,"").replace(/\.$/,"").trim(),a=i.match(RE_CODE_LINE);return a?{code:clean(a[1]),details:clean(a[2]).replace(/\.$/,""),modifiers:o}:null}function parseCodeContainer(e,t){let r=[],o=new Set,i=e=>{if(!e?.code||!e.code.trim())return;let t=`${e.code}|${e.details}|${e.modifiers}`;o.has(t)||(o.add(t),r.push(e))},a=getSectionContainer(e,t);if(a){for(let n of a.querySelectorAll("li"))i(parseCodeLine(n.textContent));for(let s of a.querySelectorAll("td")){if(s.querySelector("table, ul, li"))continue;let l=nodeText(s);l.length<5||i(parseCodeLine(l))}if(!r.length)for(let d of a.querySelectorAll("tr.leftPaneData, tr.rightPaneData")){let c=nodeText(d);c.length<5||i(parseCodeLine(c))}}if(!r.length){let p=Array.isArray(t)?t:[t],f=new Set;for(let $ of p){let b=$.replace(/s$/i,""),u=b+"s";for(let m of[b,u])f.add(m),f.add(m.toLowerCase()),f.add(m.replace(/\b\w/g,e=>e.toUpperCase()))}for(let x of f){let g=e.querySelector(`table[prisma-section="${x}"]`);if(g){for(let y of g.querySelectorAll("td")){if(y.querySelector(":scope > table"))continue;let h=nodeText(y);h.length<5||i(parseCodeLine(h))}if(r.length)break}}}if(!r.length){let baseLabels=Array.isArray(t)?t:[t],labelAlt=[...new Set(baseLabels.map(x=>x.replace(/s$/i,"")))].join("|"),labelRe=new RegExp(`^\\s*(?:${labelAlt})s?\\s*:`,"i"),tds=e.querySelectorAll("td");for(let cell of tds){if(cell.querySelector("table"))continue;if(cell.closest('table[prisma-section]'))continue;let raw=nodeText(cell);if(!labelRe.test(raw))continue;let html=cell.innerHTML||"",parts=html.split(/<br\s*\/?>/i);for(let part of parts){let lineText=clean(part).replace(labelRe,"");lineText.length<5||i(parseCodeLine(lineText))}if(r.length)break}}return r}const _domParser=new DOMParser;function parseHtml(e,t){let r=_domParser.parseFromString(e,"text/html"),o=(r.body?.innerText||r.body?.textContent||"").replace(RE_WS," ").trim();return{encounter_id:String(t),encounter_date:parseEncounterDate(r,o),insurance_name:parseInsurance(e,o,r),pcp_name:parsePcp(o,r),assessments:parseAssessments(r),visit_codes:parseCodeContainer(r,["Visit Code","Visit Codes"]),procedure_codes:parseCodeContainer(r,["Procedure Code","Procedure Codes"])}}async function fetchEncounter(e){let t=new AbortController,r=setTimeout(()=>t.abort(),FETCH_TIMEOUT_MS);try{let o=await fetch(e,{credentials:"include",headers:{Accept:"text/html"},signal:t.signal});if(!o.ok)throw Error(`HTTP ${o.status}`);return await o.text()}finally{clearTimeout(r)}}async function get_patient_icd_cpt_history(e,t){let r=await waitForEncounterIds(),o=Object.entries(r),i=document.querySelector("#userProId")?.value||"";e?.(historyProgress={total:o.length,completed:0,current:"",currentDos:"",errors:0,partial:[]});let a=`${location.origin}/mobiledoc/jsp/catalog/xml/printChartOptions.jsp?FormData=Default&isHtml=true&requestFrom=RCP&style=ModernII&encType=1&Device=webemr&ecwappprocessid=0&TrUserId=${encodeURIComponent(i)}`,n=async([r,o])=>{if(t!==activeLoadToken)return{encounter_id:String(r),encounter_date:o,insurance_name:"",assessments:[],visit_codes:[],procedure_codes:[],error:"Cancelled"};if(historyProgress.current=r,historyProgress.currentDos=o,e?.(historyProgress),encounterCache.has(r)){let i=encounterCache.get(r);return t===activeLoadToken&&(historyProgress.partial.push(i),e?.(historyProgress)),historyProgress.completed++,e?.(historyProgress),i}let n=`${a}&encounterID=${encodeURIComponent(r)}`;try{let s=await fetchEncounter(n);if(await yieldToBrowser(),t!==activeLoadToken)throw Error("Cancelled");let l=parseHtml(s,r);return!l.encounter_date&&o&&(l.encounter_date=o),encounterCache.size>=ENCOUNTER_CACHE_MAX&&encounterCache.clear(),encounterCache.set(r,l),t===activeLoadToken&&(historyProgress.partial.push(l),e?.(historyProgress)),l}catch(d){return historyProgress.errors++,{encounter_id:String(r),encounter_date:o,insurance_name:"",assessments:[],visit_codes:[],procedure_codes:[],error:String(d?.message||d)}}finally{historyProgress.completed++,e?.(historyProgress)}},s=await pooledMap(o,n,FETCH_CONCURRENCY);return t===activeLoadToken&&(historyProgress.current="",historyProgress.currentDos="",e?.(historyProgress)),s.filter(e=>!e.error&&rowHasCodes(e)).length,s.filter(e=>!e.error&&!rowHasCodes(e)).length,s.filter(e=>e.error).length,s}const MODAL_CSS=`
    .dp-badge,.dp-desc{text-overflow:ellipsis;overflow:hidden}#docproPatientHistoryBtn,.dp-code{cursor:pointer;white-space:nowrap}.dp-badge,.dp-card-date,.dp-check,.dp-code,.dp-desc{white-space:nowrap}@-webkit-keyframes docproSpin{from{-webkit-transform:rotate(0);transform:rotate(0)}to{-webkit-transform:rotate(360deg);transform:rotate(360deg)}}@keyframes docproSpin{from{-webkit-transform:rotate(0);transform:rotate(0)}to{-webkit-transform:rotate(360deg);transform:rotate(360deg)}}@-webkit-keyframes docproSlideIn{from{-webkit-transform:translateX(100%);transform:translateX(100%)}to{-webkit-transform:translateX(0);transform:translateX(0)}}@keyframes docproSlideIn{from{-webkit-transform:translateX(100%);transform:translateX(100%)}to{-webkit-transform:translateX(0);transform:translateX(0)}}@-webkit-keyframes docproSlideOut{from{-webkit-transform:translateX(0);transform:translateX(0)}to{-webkit-transform:translateX(100%);transform:translateX(100%)}}@keyframes docproSlideOut{from{-webkit-transform:translateX(0);transform:translateX(0)}to{-webkit-transform:translateX(100%);transform:translateX(100%)}}#docproPatientHistoryModal *{-webkit-box-sizing:border-box;-moz-box-sizing:border-box;box-sizing:border-box}#docproPatientHistoryPanel{-webkit-animation:.2s cubic-bezier(.4,0,.2,1) both docproSlideIn;animation:.2s cubic-bezier(.4,0,.2,1) both docproSlideIn}#docproPatientHistoryPanel.closing{-webkit-animation:.16s cubic-bezier(.4,0,.2,1) both docproSlideOut;animation:.16s cubic-bezier(.4,0,.2,1) both docproSlideOut}#docproHistorySearch{width:100%;height:32px;border:1px solid #cbd5e1;-webkit-border-radius:7px;-moz-border-radius:7px;border-radius:7px;padding:0 11px;font-size:12px;background:#fff;color:#1e293b;-webkit-transition:border-color .15s,box-shadow .15s;-moz-transition:border-color .15s,box-shadow .15s;-o-transition:border-color .15s,box-shadow .15s;transition:border-color .15s,box-shadow .15s;outline:0;-webkit-appearance:textfield;-moz-appearance:textfield;appearance:textfield}#docproHistorySearch::-webkit-search-cancel-button{-webkit-appearance:searchfield-cancel-button;cursor:pointer}#docproHistorySearch::-webkit-search-decoration{-webkit-appearance:none}#docproHistorySearch:focus{border-color:#3b82f6;-webkit-box-shadow:0 0 0 3px rgba(59,130,246,.12);-moz-box-shadow:0 0 0 3px rgba(59,130,246,.12);box-shadow:0 0 0 3px rgba(59,130,246,.12)}#docproHistorySearch:-ms-input-placeholder{color:#94a3b8}#docproHistorySearch::-ms-input-placeholder{color:#94a3b8}#docproHistorySearch::placeholder{color:#94a3b8}#docproResizeHandle{position:absolute;left:0;top:0;bottom:0;width:5px;cursor:col-resize;background:0 0;z-index:10;-webkit-transition:background .15s;-moz-transition:background .15s;-o-transition:background .15s;transition:background .15s}#docproResizeHandle:active,#docproResizeHandle:hover{background:rgba(59,130,246,.3)}.dp-card{background:#fff;border:1px solid #e2e8f0;-webkit-border-radius:10px;-moz-border-radius:10px;border-radius:10px;margin-bottom:9px;overflow:hidden;-webkit-box-shadow:0 1px 3px rgba(0,0,0,.05);-moz-box-shadow:0 1px 3px rgba(0,0,0,.05);box-shadow:0 1px 3px rgba(0,0,0,.05);-webkit-transition:box-shadow .15s;-moz-transition:box-shadow .15s;-o-transition:box-shadow .15s;transition:box-shadow .15s}.dp-card:hover{-webkit-box-shadow:0 3px 10px rgba(0,0,0,.09);-moz-box-shadow:0 3px 10px rgba(0,0,0,.09);box-shadow:0 3px 10px rgba(0,0,0,.09)}.dp-card-header{display:-webkit-box;display:-webkit-flex;display:-ms-flexbox;display:flex;-webkit-box-orient:horizontal;-webkit-box-direction:reverse;-webkit-flex-direction:row-reverse;-ms-flex-direction:row-reverse;flex-direction:row-reverse;-webkit-box-align:center;-webkit-align-items:center;-ms-flex-align:center;align-items:center;-webkit-box-pack:justify;-webkit-justify-content:space-between;-ms-flex-pack:justify;justify-content:space-between;gap:8px;padding:8px 12px;background:-webkit-linear-gradient(left,#f0f9ff 0,#e0f2fe 100%);background:-moz-linear-gradient(left,#f0f9ff 0,#e0f2fe 100%);background:-o-linear-gradient(left,#f0f9ff 0,#e0f2fe 100%);background:linear-gradient(90deg,#f0f9ff 0,#e0f2fe 100%);border-bottom:1px solid #e2e8f0;overflow:hidden}.dp-card-date{font-size:13px;font-weight:800;color:#0f172a;letter-spacing:.2px;-webkit-flex-shrink:0;-ms-flex-negative:0;flex-shrink:0}.dp-card-meta{display:-webkit-box;display:-webkit-flex;display:-ms-flexbox;display:flex;-webkit-box-align:center;-webkit-align-items:center;-ms-flex-align:center;align-items:center;gap:6px;-webkit-flex-wrap:nowrap;-ms-flex-wrap:nowrap;flex-wrap:nowrap;min-width:0;overflow:hidden;-webkit-box-flex:1;-webkit-flex:1 1 0%;-ms-flex:1 1 0%;flex:1 1 0%}.dp-badge{font-size:10px;font-weight:700;padding:2px 7px;-webkit-border-radius:20px;-moz-border-radius:20px;border-radius:20px;letter-spacing:.2px;min-width:0;-webkit-flex-shrink:1;-ms-flex-negative:1;flex-shrink:1;display:-webkit-inline-box;display:-webkit-inline-flex;display:-ms-inline-flexbox;display:inline-flex;-webkit-box-align:center;-webkit-align-items:center;align-items:center;max-width:100%}.dp-badge-ins{background:#fff;color:#747474}.dp-badge-pcp{background:#fff;color:#527898}.dp-card-body{display:-ms-grid;display:grid;-ms-grid-columns:1fr 1fr;grid-template-columns:1fr 1fr}.dp-section{padding:9px 12px}.dp-section+.dp-section{border-left:1px solid #f1f5f9}.dp-section-title{font-size:9.5px;font-weight:800;letter-spacing:.7px;text-transform:uppercase;margin-bottom:6px;display:-webkit-box;display:-webkit-flex;display:-ms-flexbox;display:flex;-webkit-box-align:center;-webkit-align-items:center;-ms-flex-align:center;align-items:center;gap:4px}.dp-code-row{display:-ms-grid;display:grid;-ms-grid-columns:54px 1fr;grid-template-columns:54px 1fr;gap:5px;-webkit-box-align:center;-webkit-align-items:center;-ms-flex-align:center;align-items:center;padding:2px 0;border-bottom:1px solid #f8fafc}.dp-code-row:last-child{border-bottom:none}.dp-code{font-size:11.5px;font-weight:800;position:relative;display:inline-block;-webkit-border-radius:3px;-moz-border-radius:3px;border-radius:3px;padding:1px 3px;-webkit-transition:background .15s,color .15s;-moz-transition:background .15s,color .15s;-o-transition:background .15s,color .15s;transition:background .15s,color .15s}.dp-particle,.dp-ripple{border-radius:50%;position:fixed;pointer-events:none;z-index:9999999}.dp-code:hover{background:rgba(0,0,0,.06)}@-webkit-keyframes dpBurst{0%,100%{-webkit-transform:scale(1);transform:scale(1);opacity:1}25%{-webkit-transform:scale(1.28);transform:scale(1.28);opacity:1}60%{-webkit-transform:scale(.94);transform:scale(.94);opacity:1}}@keyframes dpBurst{0%,100%{-webkit-transform:scale(1);transform:scale(1);opacity:1}25%{-webkit-transform:scale(1.28);transform:scale(1.28);opacity:1}60%{-webkit-transform:scale(.94);transform:scale(.94);opacity:1}}@-webkit-keyframes dpRipple{0%{-webkit-transform:scale(.6);transform:scale(.6);opacity:.7}100%{-webkit-transform:scale(2.6);transform:scale(2.6);opacity:0}}@keyframes dpRipple{0%{-webkit-transform:scale(.6);transform:scale(.6);opacity:.7}100%{-webkit-transform:scale(2.6);transform:scale(2.6);opacity:0}}@-webkit-keyframes dpParticle{0%{opacity:1;-webkit-transform:translate(0,0) scale(1);transform:translate(0,0) scale(1)}100%{opacity:0}}@keyframes dpParticle{0%{opacity:1;-webkit-transform:translate(0,0) scale(1);transform:translate(0,0) scale(1)}100%{opacity:0}}@-webkit-keyframes dpCheckIn{0%{opacity:0;-webkit-transform:translateX(-50%) translateY(-50%) scale(.4);transform:translateX(-50%) translateY(-50%) scale(.4)}60%{opacity:1;-webkit-transform:translateX(-50%) translateY(-50%) scale(1.15);transform:translateX(-50%) translateY(-50%) scale(1.15)}100%{opacity:1;-webkit-transform:translateX(-50%) translateY(-50%) scale(1);transform:translateX(-50%) translateY(-50%) scale(1)}}@keyframes dpCheckIn{0%{opacity:0;-webkit-transform:translateX(-50%) translateY(-50%) scale(.4);transform:translateX(-50%) translateY(-50%) scale(.4)}60%{opacity:1;-webkit-transform:translateX(-50%) translateY(-50%) scale(1.15);transform:translateX(-50%) translateY(-50%) scale(1.15)}100%{opacity:1;-webkit-transform:translateX(-50%) translateY(-50%) scale(1);transform:translateX(-50%) translateY(-50%) scale(1)}}.dp-code.dp-copied{-webkit-animation:.35s cubic-bezier(.36,.07,.19,.97) both dpBurst;animation:.35s cubic-bezier(.36,.07,.19,.97) both dpBurst}.dp-code.dp-copied .dp-mod{color:rgba(255,255,255,.75)!important}.dp-ripple{background:rgba(34,197,94,.45);-webkit-transform:scale(.6);transform:scale(.6);-webkit-animation:.5s ease-out forwards dpRipple;animation:.5s ease-out forwards dpRipple}.dp-particle{width:5px;height:5px;-webkit-animation:.55s ease-out forwards dpParticle;animation:.55s ease-out forwards dpParticle}.dp-check{position:fixed;pointer-events:none;z-index:9999999;font-size:11px;font-weight:800;color:#fff;background:#16a34a;border-radius:99px;padding:1px 6px;-webkit-box-shadow:0 2px 8px rgba(22,163,74,.45);box-shadow:0 2px 8px rgba(22,163,74,.45);-webkit-transform:translateX(-50%) translateY(-50%) scale(.4);transform:translateX(-50%) translateY(-50%) scale(.4);opacity:0;-webkit-animation:.28s cubic-bezier(.34,1.56,.64,1) 80ms forwards dpCheckIn;animation:.28s cubic-bezier(.34,1.56,.64,1) 80ms forwards dpCheckIn}.dp-mod{font-size:9px;font-weight:200;color:#929292;vertical-align:super;margin-left:1px}.dp-desc{font-size:11.5px;color:#475569;line-height:1.3;-ms-text-overflow:ellipsis}.dp-cpt-group+.dp-cpt-group{margin-top:6px}.dp-cpt-label{font-size:9px;font-weight:700;letter-spacing:.5px;text-transform:uppercase;color:#94a3b8;margin-bottom:3px}.dp-hl{background:red;color:#fff;-webkit-border-radius:2px;-moz-border-radius:2px;border-radius:2px;padding:0 1px;font-style:normal}.dp-code.dp-watched{display:inline-flex;align-items:center;gap:3px;background:#fef3c7;color:#92400e!important;border:1px solid #f59e0b;font-weight:900;box-shadow:0 0 0 1px rgba(245,158,11,.25);white-space:nowrap}.dp-code.dp-watched:hover{background:#fde68a}.dp-watched-icon{flex:0 0 auto;line-height:1}.dp-code-row.dp-watched-row{background:rgba(254,243,199,.45);-webkit-border-radius:4px;-moz-border-radius:4px;border-radius:4px}#docproHistoryScroll::-webkit-scrollbar{width:4px}#docproHistoryScroll::-webkit-scrollbar-track{background:0 0}#docproHistoryScroll::-webkit-scrollbar-thumb{background:#cbd5e1;-webkit-border-radius:99px;border-radius:99px}#docproPatientHistoryBtn{position:fixed;right:0;z-index:999997;width:48px;height:44px;padding:0 14px;margin:0;border:0;outline:0;overflow:hidden;display:block;-webkit-border-radius:14px 0 0 14px;-moz-border-radius:14px 0 0 14px;border-radius:14px 0 0 14px;background:#eb3d25;background:-webkit-linear-gradient(135deg,#ff6a4d,#eb3d25);background:-moz-linear-gradient(135deg,#ff6a4d,#eb3d25);background:-o-linear-gradient(135deg,#ff6a4d,#eb3d25);background:linear-gradient(135deg,#ff6a4d,#eb3d25);color:#fff;opacity:.82;-webkit-box-shadow:-2px 3px 10px rgba(0,0,0,.18);-moz-box-shadow:-2px 3px 10px rgba(0,0,0,.18);box-shadow:-2px 3px 10px rgba(0,0,0,.18);-webkit-transition:width .28s,opacity .18s,-webkit-box-shadow .18s;-moz-transition:width .28s,opacity .18s,-moz-box-shadow .18s;-o-transition:width .28s,opacity .18s,box-shadow .18s;transition:width .28s,opacity .18s,box-shadow .18s;cursor:pointer;user-select:none}#docproPatientHistoryBtn.dragging{transition:none!important;cursor:grabbing;opacity:1}#docproPatientHistoryBtn:hover{width:175px;opacity:1;-webkit-box-shadow:-4px 6px 18px rgba(235,61,37,.38);-moz-box-shadow:-4px 6px 18px rgba(235,61,37,.38);box-shadow:-4px 6px 18px rgba(235,61,37,.38)}#docproPatientHistoryBtn:active{opacity:.9;-webkit-transform:scale(.97);-moz-transform:scale(.97);-ms-transform:scale(.97);transform:scale(.97)}#docproPatientHistoryBtn .docpro-icon{width:20px;height:20px;min-width:20px;display:inline-block;vertical-align:middle;line-height:20px}#docproPatientHistoryBtn .docpro-icon svg{width:20px;height:20px;display:block;fill:none;stroke:currentColor;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round}#docproPatientHistoryBtn .docpro-text{display:inline-block;vertical-align:middle;margin-left:10px;font-size:13px;font-weight:700;line-height:44px;letter-spacing:.3px;opacity:0;max-width:0;overflow:hidden;-webkit-transition:opacity .2s,max-width .28s;-moz-transition:opacity .2s,max-width .28s;-o-transition:opacity .2s,max-width .28s;transition:opacity .2s,max-width .28s}#docproPatientHistoryBtn:hover .docpro-text{opacity:1;max-width:130px}#docproPatientHistoryClose{-webkit-transition:background .15s,-webkit-transform .12s;-moz-transition:background .15s,-moz-transform .12s;-o-transition:background .15s,transform .12s;transition:background .15s,transform .12s}#docproPatientHistoryClose:hover{background:#b91c1c!important}#docproPatientHistoryClose:active{-webkit-transform:scale(.92);-moz-transform:scale(.92);-ms-transform:scale(.92);transform:scale(.92)}
  `;function createPatientHistoryModal(){if(document.getElementById("docproPatientHistoryModal"))return;if(!document.getElementById("docproPatientHistoryCSS")){let e=document.createElement("style");e.id="docproPatientHistoryCSS",e.textContent=MODAL_CSS,document.head.appendChild(e)}let t=document.createElement("div");t.id="docproPatientHistoryModal",t.style.cssText="display:none;position:fixed;z-index:999998;top:0;right:0;width:0;height:0;overflow:visible;pointer-events:none;";let r="docpro_panel_width",o=(()=>{try{return parseInt(localStorage.getItem(r))||680}catch{return 680}})(),i=Math.min(Math.max(o,320),.95*window.innerWidth);t.innerHTML=`
      <div id="docproPatientHistoryPanel" style="
        position:fixed;top:0;right:0;
        width:${i}px;max-width:96vw;height:100vh;
        background:#f1f5f9;
        -webkit-box-shadow:-4px 0 24px rgba(0,0,0,0.13);
        -moz-box-shadow:-4px 0 24px rgba(0,0,0,0.13);
        box-shadow:-4px 0 24px rgba(0,0,0,0.13);
        font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;
        display:-webkit-box;display:-webkit-flex;display:-ms-flexbox;display:flex;
        -webkit-box-orient:vertical;-webkit-box-direction:normal;
        -webkit-flex-direction:column;-ms-flex-direction:column;flex-direction:column;
        pointer-events:all;
        border-left:1px solid #e2e8f0;
        z-index:999999;
      ">
        <!-- Drag resize handle -->
        <div id="docproResizeHandle" title="Drag to resize"></div>

        <!-- Header -->
        <div style="
          padding:10px 12px 10px 16px;
          display:-webkit-box;display:-webkit-flex;display:-ms-flexbox;display:flex;
          -webkit-box-align:center;-webkit-align-items:center;-ms-flex-align:center;align-items:center;
          -webkit-box-pack:justify;-webkit-justify-content:space-between;-ms-flex-pack:justify;justify-content:space-between;
          background:#ffffff;
          border-bottom:1px solid #e8edf4;
          -webkit-flex-shrink:0;-ms-flex-negative:0;flex-shrink:0;
          -webkit-box-shadow:0 1px 4px rgba(0,0,0,0.06);
          -moz-box-shadow:0 1px 4px rgba(0,0,0,0.06);
          box-shadow:0 1px 4px rgba(0,0,0,0.06);
        ">
          <div style="display:-webkit-box;display:-webkit-flex;display:-ms-flexbox;display:flex;-webkit-box-align:center;-webkit-align-items:center;align-items:center;gap:9px;">
            <div style="
              width:30px;height:30px;
              background:-webkit-linear-gradient(135deg,#72cacc,#5191ff);
              background:linear-gradient(135deg,#72cacc,#5191ff);
              -webkit-border-radius:8px;-moz-border-radius:8px;border-radius:8px;
              display:-webkit-box;display:-webkit-flex;display:flex;
              -webkit-box-align:center;-webkit-align-items:center;align-items:center;
              -webkit-box-pack:center;-webkit-justify-content:center;justify-content:center;
              -webkit-flex-shrink:0;flex-shrink:0;
            ">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M12 8v4l3 3"/><path d="M3.05 11A9 9 0 1 1 6 17.3"/><path d="M3 4v7h7"/>
              </svg>
            </div>
            <div>
              <div style="font-size:12.5px;font-weight:800;color:#0f172a;letter-spacing:0.1px;line-height:1.2;">Patient Visit History</div>
              <div id="docproPatientHistoryHeadInfo" style="font-size:10.5px;color:#94a3b8;margin-top:1px;"></div>
            </div>
          </div>
          <button type="button" id="docproPatientHistoryClose" style="
            border:0;color:#fff;
            background:-webkit-linear-gradient(135deg,#f87171,#ef4444);
            background:linear-gradient(135deg,#f87171,#ef4444);
            font-size:15px;cursor:pointer;line-height:1;
            width:26px;height:26px;
            -webkit-border-radius:7px;-moz-border-radius:7px;border-radius:7px;
            font-weight:900;
            -webkit-flex-shrink:0;-ms-flex-negative:0;flex-shrink:0;
            display:-webkit-box;display:-webkit-flex;display:flex;
            -webkit-box-align:center;-webkit-align-items:center;align-items:center;
            -webkit-box-pack:center;-webkit-justify-content:center;justify-content:center;
            -webkit-box-shadow:0 1px 4px rgba(239,68,68,0.3);
            -moz-box-shadow:0 1px 4px rgba(239,68,68,0.3);
            box-shadow:0 1px 4px rgba(239,68,68,0.3);
          ">&times;</button>
        </div>

        <!-- Search bar -->
        <div style="padding:7px 10px;background:#f8fafc;border-bottom:1px solid #e8edf4;-webkit-flex-shrink:0;flex-shrink:0;">
          <div style="position:relative;">
            <svg style="position:absolute;left:9px;top:50%;-webkit-transform:translateY(-50%);-ms-transform:translateY(-50%);transform:translateY(-50%);pointer-events:none;color:#94a3b8;"
              width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/>
            </svg>
            <input id="docproHistorySearch" type="search"
              placeholder="Search by ICD or CPT code…"
              style="padding-left:28px;"
            />
          </div>
        </div>

        <!-- Card list -->
        <div id="docproPatientHistoryBody" style="
          padding:0;display:-webkit-box;display:-webkit-flex;display:-ms-flexbox;display:flex;
          -webkit-box-orient:vertical;-webkit-box-direction:normal;
          -webkit-flex-direction:column;-ms-flex-direction:column;flex-direction:column;
          min-height:0;-webkit-box-flex:1;-webkit-flex:1;-ms-flex:1;flex:1;overflow:hidden;background:#f1f5f9;
        ">
          <div id="docproHistoryScroll" style="-webkit-box-flex:1;-webkit-flex:1;-ms-flex:1;flex:1;overflow-y:auto;padding:8px 10px;">
            Loading patient history…
          </div>
        </div>
      </div>
    `,document.body.appendChild(t),document.getElementById("docproPatientHistoryClose").addEventListener("click",closePatientHistoryModal),document.addEventListener("keydown",handleModalKeydown);let a=document.getElementById("docproResizeHandle"),n=document.getElementById("docproPatientHistoryPanel"),s=!1,l=0,d=0;a.addEventListener("mousedown",e=>{s=!0,l=e.clientX,d=n.offsetWidth,document.body.style.cursor="ew-resize",document.body.style.userSelect="none",e.preventDefault()}),document.addEventListener("mousemove",e=>{if(!s)return;let t=Math.min(Math.max(d+(l-e.clientX),320),.95*window.innerWidth);n.style.width=t+"px"}),document.addEventListener("mouseup",()=>{if(s){s=!1,document.body.style.cursor="",document.body.style.userSelect="";try{localStorage.setItem(r,Math.round(n.offsetWidth))}catch{}}})}function handleModalKeydown(e){"Escape"===e.key&&isModalOpen()&&closePatientHistoryModal()}function escapeHtml(e){return String(e||"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#039;")}function highlightText(e,t){let r=escapeHtml(e);if(!t)return r;let o=RegExp(`(${t.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")})`,"gi");return r.replace(o,'<mark class="dp-hl">$1</mark>')}function renderCodeRows(e,t,r="",isLatest=false){return e?.length?e.map(e=>{
      const watched = isLatest && isWatchedIcd(e.code);
      const rowClass = watched ? "dp-code-row dp-watched-row" : "dp-code-row";
      const codeStyle = watched ? "" : `style="color:${t};"`;
      return `
      <div class="${rowClass}">
        <span class="dp-code${watched?" dp-watched":""}" ${codeStyle} data-copy="${escapeHtml(e.code)}" title="${watched?"⚠ Watch-list code — ":""}Double-click to copy ${escapeHtml(e.code)}">${watched?'<span class="dp-watched-icon">⚠</span>':""}${highlightText(e.code,r)}${e.modifiers?`<sup class="dp-mod">${escapeHtml(e.modifiers)}</sup>`:""}</span>
        <span class="dp-desc">${escapeHtml(e.details)}</span>
      </div>`;
    }).join(""):`<span style="color:#94a3b8;font-size:12px;">—</span>`}function renderHistoryRows(e,t=""){return e?.length?e.map((e,cardIndex)=>{let r=rowHasCodes(e),o=e.visit_codes?.length,i=e.procedure_codes?.length,a=e.encounter_date||"",n=`
        <div class="dp-card-header">
          <span class="dp-card-date">${escapeHtml(a)}</span>
          <div class="dp-card-meta">
            ${e.insurance_name?`<span class="dp-badge dp-badge-ins">🏥 ${escapeHtml(e.insurance_name)}</span>`:""}
            ${e.pcp_name?`<span class="dp-badge dp-badge-pcp">👤 ${escapeHtml(e.pcp_name)}</span>`:""}
          </div>
        </div>`;if(!r)return`<div class="dp-card" data-encdate="${escapeHtml(a)}">${n}</div>`;let s=[o?`
          <div class="dp-cpt-group">
            <div class="dp-cpt-label">Visit</div>
            ${renderCodeRows(e.visit_codes,"#2563eb",t,cardIndex===0)}
          </div>`:"",i?`
          <div class="dp-cpt-group">
            <div class="dp-cpt-label">Procedure</div>
            ${renderCodeRows(e.procedure_codes,"#7c3aed",t,cardIndex===0)}
          </div>`:"",].filter(Boolean).join("")||`<span style="color:#94a3b8;font-size:12px;">—</span>`;return`
        <div class="dp-card" data-encdate="${escapeHtml(a)}">
          ${n}
          <div class="dp-card-body">
            <div class="dp-section">
              <div class="dp-section-title" style="color:#0f766e;">
                <span>🔵</span> ICD Codes
              </div>
              ${renderCodeRows(e.assessments,"#0f766e",t,cardIndex===0)}
            </div>
            <div class="dp-section">
              <div class="dp-section-title" style="color:#2563eb;">
                <span>🟣</span> CPT Codes
              </div>
              ${s}
            </div>
          </div>
        </div>`}).join(""):`<div style="padding:40px 0;text-align:center;color:#94a3b8;font-size:13px;">
        No matching encounters found.
      </div>`}function renderLoadingProgress(){let e=document.getElementById("docproHistoryScroll"),t=document.getElementById("docproPatientHistoryHeadInfo");if(!e)return;let{total:r=0,completed:o=0,currentDos:i="",errors:a=0,partial:n=[]}=historyProgress,s=r?Math.round(o/r*100):0;t&&(t.innerHTML=`Loading… ${o}/${r}`+(i?` \xb7 <b>${escapeHtml(i)}</b>`:"")+(a?` \xb7 <span style="color:#f87171;">${a} errors</span>`:""));let l=n.length?`<div style="margin-top:10px;">
           <div style="font-size:10px;font-weight:700;letter-spacing:0.5px;text-transform:uppercase;
             color:#94a3b8;margin-bottom:6px;padding-left:2px;">
             Loaded so far
           </div>
           ${renderHistoryRows([...n].sort((e,t)=>parseUSDate(t.encounter_date)-parseUSDate(e.encounter_date)))}
         </div>`:"";e.innerHTML=`
      <div style="padding:28px 16px 0;">
        <!-- Spinner + label -->
        <div style="display:flex;align-items:center;gap:10px;margin-bottom:12px;">
          <div style="width:22px;height:22px;flex-shrink:0;border:3px solid #e2e8f0;border-top-color:#3b82f6;
            border-radius:50%;animation:docproSpin 0.8s linear infinite;"></div>
          <div>
            <div style="font-size:12px;font-weight:700;color:#1e293b;">Loading encounters…</div>
            ${i?`<div style="font-size:11px;color:#64748b;margin-top:1px;">Fetching <b style="color:#3b82f6;">${escapeHtml(i)}</b></div>`:""}
          </div>
          <div style="margin-left:auto;font-size:11px;font-weight:700;color:#3b82f6;">${s}%</div>
        </div>
        <!-- Progress bar -->
        <div style="height:5px;background:#e2e8f0;border-radius:99px;overflow:hidden;margin-bottom:4px;">
          <div style="width:${s}%;height:100%;background:linear-gradient(90deg,#3b82f6,#6366f1);
            border-radius:99px;transition:width 0.3s ease;"></div>
        </div>
        <div style="font-size:10px;color:#94a3b8;text-align:right;margin-bottom:0;">
          ${o} / ${r} encounters${a?` \xb7 <span style="color:#f87171;">${a} failed</span>`:""}
        </div>
      </div>
      ${l}`}function safeRenderProgress(){if(!isModalOpen())return;let e=Date.now();e-lastProgressRenderTime<PROGRESS_RENDER_THROTTLE_MS||(lastProgressRenderTime=e,renderLoadingProgress())}function parseUSDate(e){let t=String(e||"").match(/^(\d{2})\/(\d{2})\/(\d{4})$/);return t?+new Date(+t[3],+t[1]-1,+t[2]):0}function rowHasCodes(e){return!!(e.assessments?.some(e=>e.code?.trim())||e.visit_codes?.some(e=>e.code?.trim())||e.procedure_codes?.some(e=>e.code?.trim()))}function buildHistoryRows(e=[]){let t=getCurrentEncounterDos(),r=t?parseUSDate(t):0;return[...e].filter(e=>{if(!r)return!0;let t=parseUSDate(e.encounter_date);return t<=r}).sort((e,t)=>parseUSDate(t.encounter_date)-parseUSDate(e.encounter_date))}function filterHistoryRows(e,t){let r=t.trim().toLowerCase();return r?e.filter(e=>{let t=[...(e.assessments||[]).map(e=>e.code),...(e.visit_codes||[]).map(e=>e.code),...(e.procedure_codes||[]).map(e=>e.code),];return t.some(e=>e&&e.toLowerCase().includes(r))}):e}function getCurrentEncounterDos(){let e=document.querySelector("#encDropDownItem")?.title||"",t=e.match(/\b(\d{2}\/\d{2}\/\d{4})\b/);return t?t[1]:""}function renderHistoryData(e=""){let t=document.getElementById("docproPatientHistoryHeadInfo"),r=document.getElementById("docproHistoryScroll"),o=document.getElementById("docproHistorySearch");if(!r)return;if(isHistoryLoading){renderLoadingProgress();return}if(!patientHistoryData?.length){t&&(t.innerHTML=""),r.innerHTML='<div style="padding:40px 0;text-align:center;color:#64748b;font-size:13px;">No patient history loaded.</div>';return}let i=buildHistoryRows(patientHistoryData),a=filterHistoryRows(i,e);if(t&&(t.innerHTML=`${a.length} / ${i.length} encounters`+(historyProgress.errors?` \xb7 <span style="color:#f87171;">${historyProgress.errors} errors</span>`:"")),o&&!o._dpWired){o._dpWired=!0;let n=function(){renderHistoryData(this.value)};o.addEventListener("input",n),o.addEventListener("search",n)}r&&!r._dpCopyWired&&(r._dpCopyWired=!0,r.addEventListener("dblclick",function(e){let t=e.target;for(;t&&t!==r;){if(t.classList&&t.classList.contains("dp-code")&&t.dataset.copy){let o=t.dataset.copy,i=e=>{if(navigator.clipboard&&navigator.clipboard.writeText)return navigator.clipboard.writeText(e);let t=document.createElement("textarea");t.value=e,t.style.cssText="position:fixed;top:-9999px;left:-9999px;opacity:0;",document.body.appendChild(t),t.select();try{document.execCommand("copy")}catch{}return document.body.removeChild(t),Promise.resolve()};i(o).then(()=>{let e=t.getBoundingClientRect(),r=e.left+e.width/2,o=e.top+e.height/2,i=t.style.color;t.classList.add("dp-copied"),t.style.removeProperty("color");let a=document.createElement("div");a.className="dp-ripple";let n=2.2*Math.max(e.width,e.height);a.style.cssText=`width:${n}px;height:${n}px;left:${r-n/2}px;top:${o-n/2}px;`,document.body.appendChild(a);let s=["#22c55e","#16a34a","#4ade80","#86efac","#bbf7d0","#34d399"];for(let l=0;l<8;l++){let d=l/8*Math.PI*2,c=22+14*Math.random(),p=Math.cos(d)*c,f=Math.sin(d)*c,$=document.createElement("div");$.className="dp-particle";let b=4+3*Math.random();$.style.cssText=`width:${b}px;height:${b}px;left:${r}px;top:${o}px;background:${s[l%s.length]};-webkit-animation-duration:${.45+.15*Math.random()}s;animation-duration:${.45+.15*Math.random()}s;-webkit-transform:translate(${p}px,${f}px) scale(0);transform:translate(${p}px,${f}px) scale(0);`,document.body.appendChild($),requestAnimationFrame(()=>{requestAnimationFrame(()=>{$.style.webkitTransform=`translate(${p}px,${f}px) scale(1)`,$.style.transform=`translate(${p}px,${f}px) scale(1)`})})}let u=document.createElement("div");u.className="dp-check",u.textContent="✓ Copied",u.style.cssText+=`left:${r}px;top:${o-e.height-6}px;`,document.body.appendChild(u),setTimeout(()=>{t.classList.remove("dp-copied"),t.style.color=i,[a,u].forEach(e=>e.parentNode&&e.parentNode.removeChild(e)),document.querySelectorAll(".dp-particle").forEach(e=>e.parentNode&&e.parentNode.removeChild(e))},950)}).catch(()=>{});return}t=t.parentElement}})),getCurrentEncounterDos(),r.innerHTML=renderHistoryRows(a,e.trim().toLowerCase()),o&&document.activeElement!==o&&(o.value=e)}function openPatientHistoryModal(){createPatientHistoryModal(),document.getElementById("docproPatientHistoryModal").style.display="block",renderHistoryData(),patientHistoryData&&patientHistoryData.length||isHistoryLoading||loadPatientHistoryOnce(!0)}function closePatientHistoryModal(){let e=document.getElementById("docproPatientHistoryPanel"),t=document.getElementById("docproPatientHistoryModal");t&&"none"!==t.style.display&&(e?(e.classList.add("closing"),e.addEventListener("animationend",()=>{t.style.display="none",e.classList.remove("closing")},{once:!0})):t.style.display="none")}function getSavedHistoryBtnTop(){try{let v=parseInt(localStorage.getItem("docpro_history_btn_top"));return isNaN(v)?64:Math.min(Math.max(v,10),window.innerHeight-60)}catch{return 64}}function addPatientHistoryButton(){if(document.getElementById("docproPatientHistoryBtn"))return;let e=document.getElementById("topPanelUl1");if(!e)return;if(!document.getElementById("docproPatientHistoryCSS")){let t=document.createElement("style");t.id="docproPatientHistoryCSS",t.textContent=MODAL_CSS,document.head.appendChild(t)}let r=document.createElement("button");r.id="docproPatientHistoryBtn",r.type="button",r.title="Patient History",r.setAttribute("aria-label","Patient History"),r.style.top=getSavedHistoryBtnTop()+"px",r.innerHTML=`
      <span class="docpro-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24">
          <path d="M12 8v4l3 3"></path>
          <path d="M3.05 11A9 9 0 1 1 6 17.3"></path>
          <path d="M3 4v7h7"></path>
        </svg>
      </span>
      <span class="docpro-text">Patient History</span>
    `;let dpDraggingBtn=!1,dpBtnDragged=!1,dpBtnStartY=0,dpBtnStartTop=0;r.addEventListener("mousedown",n=>{dpDraggingBtn=!0,dpBtnDragged=!1,dpBtnStartY=n.clientY,dpBtnStartTop=r.getBoundingClientRect().top,r.classList.add("dragging"),n.preventDefault()}),document.addEventListener("mousemove",n=>{if(!dpDraggingBtn||!r)return;let o=n.clientY-dpBtnStartY;Math.abs(o)>4&&(dpBtnDragged=!0);let i=dpBtnStartTop+o;i=Math.min(Math.max(i,6),window.innerHeight-48),r.style.top=i+"px"}),document.addEventListener("mouseup",()=>{dpDraggingBtn&&(dpDraggingBtn=!1,r.classList.remove("dragging"),dpBtnDragged?(()=>{try{localStorage.setItem("docpro_history_btn_top",Math.round(r.getBoundingClientRect().top))}catch{}})():openPatientHistoryModal())}),document.body.appendChild(r)}async function loadPatientHistoryOnce(e=!1){let t=getCurrentPatientKey();if(!t)return[];if(!e&&patientHistoryData&&currentPatientKey===t)return patientHistoryData;if(historyLoadPromise)return historyLoadPromise;currentPatientKey=t,isHistoryLoading=!0,patientHistoryData=null,activeLoadToken++;let r=activeLoadToken;return isModalOpen()&&renderHistoryData(),historyLoadPromise=(async()=>{try{let e=await get_patient_icd_cpt_history(safeRenderProgress,r);return r===activeLoadToken?patientHistoryData=e:patientHistoryData||currentPatientKey!==t||(patientHistoryData=e),e}catch(o){return r===activeLoadToken&&(patientHistoryData=[]),[]}finally{r===activeLoadToken?(isHistoryLoading=!1,historyLoadPromise=null,isModalOpen()&&renderHistoryData()):!patientHistoryData&&currentPatientKey===t&&(isHistoryLoading=!1,historyLoadPromise=null,isModalOpen()&&renderHistoryData())}})()}function resetPatientHistoryUi(){activeLoadToken++,patientHistoryData=null,historyLoadPromise=null,isHistoryLoading=!1,currentPatientKey="",lastEncDropDownTitle="",historyProgress={total:0,completed:0,current:"",currentDos:"",errors:0,partial:[]},document.getElementById("docproPatientHistoryBtn")?.remove();let e=document.getElementById("docproPatientHistoryModal");e&&e.remove(),document.removeEventListener("keydown",handleModalKeydown)}function ensurePatientHistoryButton(){if(!isDashboardPage())return;document.getElementById("docproPatientHistoryBtn")||addPatientHistoryButton();let e=getPidAndEncDate();if(!e?.pid)return;let t=getCurrentPatientKey();!t||t===currentPatientKey||isHistoryLoading||historyLoadPromise||loadPatientHistoryOnce(!0)}function checkPageState(){let e=location.href;e!==lastUrl&&(lastUrl=e,resetPatientHistoryUi()),ensurePatientHistoryButton()}function startButtonHeartbeat(){setInterval(()=>{isDashboardPage()&&(document.getElementById("docproPatientHistoryBtn")||(addPatientHistoryButton(),ensurePatientHistoryButton()))},BUTTON_CHECK_INTERVAL_MS)}function startTitleWatcher(){function e(e){if(!e||e===lastEncDropDownTitle||!isDashboardPage())return;let t=getCurrentPatientKey();if(isHistoryLoading||historyLoadPromise||!t){lastEncDropDownTitle=e;return}if(t===currentPatientKey){lastEncDropDownTitle=e,isModalOpen()&&closePatientHistoryModal(),patientHistoryData=null,historyLoadPromise=null,isHistoryLoading=!1,activeLoadToken++,historyProgress={total:0,completed:0,current:"",currentDos:"",errors:0,partial:[]},loadPatientHistoryOnce(!0);return}lastEncDropDownTitle=e,resetPatientHistoryUi(),lastEncDropDownTitle=e,addPatientHistoryButton(),closePatientHistoryModal(),ensurePatientHistoryButton()}function t(){let t=document.querySelector("#encDropDownItem");if(!t)return!1;let r=new MutationObserver(r=>{for(let o of r){if("attributes"===o.type&&"title"===o.attributeName){let i=t.getAttribute("title")||"";e(i)}if("childList"===o.type||"characterData"===o.type){let a=t.getAttribute("title")||t.textContent?.trim()||"";e(a)}}});return r.observe(t,{attributes:!0,attributeFilter:["title"],childList:!0,subtree:!0,characterData:!0}),!0}if(!t()){let r=setInterval(()=>{t()&&clearInterval(r)},500)}let o=document.querySelector("#encDropDownItem");setInterval(()=>{if(!isDashboardPage())return;let r=document.querySelector("#encDropDownItem");r&&r!==o&&(o=r,t());let i=r?.getAttribute("title")||"";i&&i!==lastEncDropDownTitle&&e(i)},1e3)}function startWatcher(){checkPageState(),startButtonHeartbeat(),startTitleWatcher(),window.addEventListener("hashchange",checkPageState),window.addEventListener("popstate",checkPageState);let __smcBodyDebounce=null;let e=new MutationObserver(()=>{clearTimeout(__smcBodyDebounce);__smcBodyDebounce=setTimeout(()=>{isDashboardPage()&&!document.getElementById("docproPatientHistoryBtn")&&(addPatientHistoryButton(),ensurePatientHistoryButton())},400)});e.observe(document.body,{childList:!0,subtree:!0})}"complete"===document.readyState?startWatcher():window.addEventListener("load",startWatcher);

  // ---- Bridge: lets Module 2 (Coding Snapshot) read the loaded history ----
  window.__ecwPatientHistory = {
    getData: () => patientHistoryData,
    isLoading: () => isHistoryLoading,
    getErrors: () => (historyProgress && historyProgress.errors) || 0,
    getCurrentKey: () => currentPatientKey,
    getEncounterCount: () => (patientHistoryData ? patientHistoryData.length : 0)
  };

})();


/* ============================================================
   MODULE 2 — CODING SNAPSHOT
   Left-edge tab (draggable up/down only, like the History
   button's docked look but mirrored) that opens a panel you
   can drag anywhere. Reads window.__ecwPatientHistory (set by
   Module 1 above) to show last-visit context and flag an
   insurance change since the last encounter.
   ============================================================ */
(function () {
    'use strict';

    // Small, unobtrusive version readout so you can confirm which build is
    // actually running in this browser vs. the latest pushed to the repo,
    // without touching the loader at all — this just reads the @version
    // already declared in this file's own userscript header above.
    const SCRIPT_VERSION = __smartCoderReadVersion('1.85');

    let panel = null;
    let tab = null;
    let isDraggingPanel = false;
    let panelOffsetX = 0, panelOffsetY = 0;
    let isDraggingTab = false;
    let tabDragged = false;
    let tabStartY = 0, tabStartTop = 0;

    const PANEL_WIDTH = 236; // slightly narrower than the original 265px
    const TAB_TOP_KEY = 'ecs_tab_top';
    const PANEL_POS_KEY = 'ecs_panel_pos';

    // ---- Auto-coding analysis state ----
    let analysisState = null;   // { toAdd:[{code,reason}], toDelete:[{code,row,reason}] }
    let analysisRunning = false;
    let actionRunning = false;
    // True only while Auto Link (al_mainFlow) or Claim Link (cl_mainFlow) is
    // actively running. Used exclusively to gate the popup-dismiss helpers
    // below so they never touch a dialog the user opened manually — only
    // dialogs that pop up as a side effect of the extension's own actions.
    let extensionBusy = false;
    let actionLog = [];         // [{code, action:'add'|'delete', status:'success'|'fail', message}]

    // Caches SOAP-note text from the last time it was visible (billing tab
    // hides it from innerText), so analysis stays correct on either tab.
    let cachedEncounterText = "";
    let cachedEncounterKey = "";

    // NOTE: the three selectors below are best-effort heuristics because the
    // exact CPT grid table / delete-confirm dialog HTML wasn't available when
    // this was written. Verify these on a live page and adjust if needed.
    const CONFIG = {
        CPT_INPUT_SELECTOR: '#CPTCode',
        DROPDOWN_ITEM_SELECTOR: 'span[ng-bind="item.Code"]',
        DROPDOWN_TIMEOUT_MS: 4000,
        SEARCH_WAIT_MS: 200,
        POLL_MS: 100
    };

    // ====================== STYLES ======================
    const style = document.createElement('style');
    style.textContent = `
        #ecwCodingSnapshot {
            position: fixed;
            width: ${PANEL_WIDTH}px;
            background: #ffffff;
            border: 1px solid #e2e8f0;
            border-radius: 14px;
            z-index: 999999;
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif;
            box-shadow: 0 10px 30px -10px rgba(0,0,0,0.2);
            overflow: hidden;
        }
        #ecsHeader {
            background: linear-gradient(90deg, #0f766e, #14b8a6);
            color: white;
            padding: 10px 10px 10px 13px;
            font-weight: 700;
            font-size: 12.5px;
            display: flex;
            justify-content: space-between;
            align-items: center;
            cursor: move;
            user-select: none;
        }
        #ecsHeaderBtns { display:flex; align-items:center; gap:6px; }
        #ecsHeaderBtns span {
            width: 20px; height:20px; border-radius:6px;
            display:flex; align-items:center; justify-content:center;
            font-size: 14px; line-height:1; cursor:pointer;
            background: rgba(255,255,255,0.18);
        }
        #ecsHeaderBtns span:hover { background: rgba(255,255,255,0.32); }
        #ecsBody { padding: 11px 11px 4px 11px; color: #1e2937; }
        .snapshot-header { font-size: 9px; font-weight: 800; color: #64748b; text-transform: uppercase; margin-bottom: 7px; display:flex; align-items:center; justify-content:space-between; }
        .weekend-toggle { display:flex; align-items:center; gap:5px; cursor:pointer; text-transform:none; }
        .weekend-toggle .weekend-label { font-size: 9px; font-weight: 800; color:#64748b; }
        .weekend-toggle input { display:none; }
        .weekend-toggle .weekend-slider {
            width: 30px; height: 16px; border-radius: 999px; background: #cbd5e1;
            position: relative; transition: background .15s ease; flex-shrink:0;
        }
        .weekend-toggle .weekend-slider::before {
            content: ""; position: absolute; top: 2px; left: 2px; width: 12px; height: 12px;
            border-radius: 50%; background: #fff; box-shadow: 0 1px 2px rgba(0,0,0,0.3);
            transition: transform .15s ease;
        }
        .weekend-toggle input:checked + .weekend-slider { background: #2563eb; }
        .weekend-toggle input:checked + .weekend-slider::before { transform: translateX(14px); }
        .top-info { display: flex; flex-direction: column; gap: 2px; margin-bottom: 9px; font-size: 11px; }
        .link-btn-row { gap: 6px; }
        .qa-row.link-btn-row { margin-top: 0; margin-bottom: 12px; }
        .ecs-script-version {
            font-size: 9px; color: #94a3b8; text-align: center;
            margin: 4px 0; line-height: 1; letter-spacing: .2px;
        }
        .link-btn {
            flex: 1 1 0; min-width: 0; border: 0; border-radius: 7px; padding: 6px 4px;
            font-size: 9.5px; font-weight: 700; letter-spacing: .2px; color: #fff; cursor: pointer;
            line-height: 1.3; box-shadow: 0 1px 3px rgba(0,0,0,0.18);
            white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
            transition: transform .12s ease, box-shadow .12s ease, opacity .12s ease;
        }
        .link-btn:hover { transform: translateY(-1px); box-shadow: 0 3px 7px rgba(0,0,0,0.22); }
        .link-btn:active { transform: translateY(0); box-shadow: 0 1px 2px rgba(0,0,0,0.2); }
        .link-btn-al { background: linear-gradient(160deg, #ef4444, #b91c1c); }
        .link-btn-cl { background: linear-gradient(160deg, #1e3a8a, #1e293b); }
        .ins-line { font-size: 10.5px; color: #334155; margin-bottom: 6px; white-space: normal; word-break: break-word; }
        .cc-area { font-size: 11px; color: #334155; line-height: 1.4; margin: 6px 0 9px; }
        .vitals { display: flex; flex-wrap: wrap; gap: 6px; justify-content: flex-end; margin: 8px 0; }
        .chip, .flag {
            display: inline-flex; align-items: center; gap: 4px;
            background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 9999px;
            padding: 3px 8px; font-size: 10px;
        }
        .flag-good { background: #dcfce7; color: #166534; border-color: #86efac; }
        .flag-bad { background: #fee2e2; color: #b91c1c; }
        .flag-grey { background: #f1f5f9; color: #64748b; }
        .bmi-orange { background: #fef3c7; color: #b45309; border-color: #fcd34d; }
        .bmi-red { background: #fee2e2; color: #b91c1c; border-color: #fda4af; }
        .bp-red { color: #b91c1c; font-weight: 700; }
        .code-tag { font-size: 8.5px; opacity: 0.75; font-weight: 600; margin-left: 3px; }

        .hist-integration {
            margin-top: 9px; padding: 7px 9px;
            background: #f0fdfa; border: 1px solid #99f6e4;
            border-radius: 9px; font-size: 10.5px; color: #0f766e;
        }
        .hist-integration-title { font-weight: 800; margin-bottom: 2px; }
        .hist-integration-sub { color: #0f766eaa; font-size: 10px; }
        .hist-loading { color: #64748b; }
        .hist-warn {
            margin-top: 6px; padding: 6px 9px;
            background: #fff7ed; border: 1px solid #fed7aa;
            border-radius: 9px; font-size: 10px; color: #b45309; font-weight: 700;
        }

        #ecwSnapshotTab {
            position: fixed;
            left: 0;
            z-index: 999997;
            width: 46px;
            height: 42px;
            padding: 0 14px;
            margin: 0;
            border: 0;
            outline: 0;
            overflow: hidden;
            cursor: pointer;
            display: flex;
            align-items: center;
            border-radius: 0 14px 14px 0;
            background: linear-gradient(135deg, #2dd4bf, #0f766e);
            color: #fff;
            box-shadow: 2px 3px 10px rgba(0,0,0,0.18);
            opacity: 0.85;
            transition: width 0.28s, opacity 0.18s, box-shadow 0.18s;
            user-select: none;
        }
        #ecwSnapshotTab:hover { width: 172px; opacity: 1; box-shadow: 4px 6px 18px rgba(15,118,110,0.38); }
        #ecwSnapshotTab.dragging { transition: none; cursor: grabbing; opacity: 1; }
        #ecwSnapshotTab .ecs-tab-icon { width:20px; height:20px; min-width:20px; display:flex; align-items:center; justify-content:center; }
        #ecwSnapshotTab .ecs-tab-icon svg { width:20px; height:20px; display:block; fill:none; stroke:currentColor; stroke-width:2.2; stroke-linecap:round; stroke-linejoin:round; }
        #ecwSnapshotTab .ecs-tab-text {
            display:inline-block; margin-left:10px; font-size:12.5px; font-weight:700;
            line-height:20px; letter-spacing:.2px; opacity:0; max-width:0; overflow:hidden;
            white-space: nowrap;
            transition: opacity .2s, max-width .28s;
        }
        #ecwSnapshotTab:hover .ecs-tab-text { opacity:1; max-width:140px; }

        .ecs-analysis { margin-top: 10px; border-top: 1px dashed #e2e8f0; padding-top: 9px; }
        .ecs-analysis-title { font-size: 10px; font-weight: 800; color: #64748b; text-transform: uppercase; margin-bottom: 7px; }
        .ecs-analysis-scroll {
            max-height: 260px;
            overflow-y: auto;
            padding-right: 4px;
        }
        .ecs-analysis-scroll::-webkit-scrollbar { width: 5px; }
        .ecs-analysis-scroll::-webkit-scrollbar-track { background: transparent; }
        .ecs-analysis-scroll::-webkit-scrollbar-thumb { background: #cbd5e1; border-radius: 99px; }
        .ecs-analysis-actions {
            display: flex;
            gap: 6px;
            margin-top: 8px;
            padding-top: 8px;
            border-top: 1px solid #f1f5f9;
        }
        .ecs-btn {
            border: 0; border-radius: 8px; padding: 7px 10px; font-size: 11.5px; font-weight: 700;
            cursor: pointer; margin-right: 6px; margin-top: 4px;
        }
        .ecs-btn-primary { background: linear-gradient(90deg, #0f766e, #14b8a6); color: #fff; }
        .ecs-btn-primary:disabled { opacity: .5; cursor: not-allowed; }
        .ecs-btn-ghost { background: #f1f5f9; color: #475569; }
        .qa-row { display: flex; gap: 5px; margin-top: 8px; }
        .qa-btn {
            flex: 1 1 0; min-width: 0; border: 0; border-radius: 7px; padding: 4px 2px;
            font-size: 10px; font-weight: 700; letter-spacing: .3px; color: #fff; cursor: pointer;
            line-height: 1.4; box-shadow: 0 1px 3px rgba(0,0,0,0.18);
            transition: transform .12s ease, box-shadow .12s ease, opacity .12s ease;
        }
        .qa-btn:hover { transform: translateY(-1px); box-shadow: 0 3px 7px rgba(0,0,0,0.22); }
        .qa-btn:active { transform: translateY(0); box-shadow: 0 1px 2px rgba(0,0,0,0.2); }
        .qa-btn:disabled { opacity: .45; cursor: not-allowed; transform: none; box-shadow: none; }
        .qa-prev { background: linear-gradient(160deg, #10b981, #059669); }
        .qa-counsel { background: linear-gradient(160deg, #8b5cf6, #6d28d9); }
        .qa-smoke { background: linear-gradient(160deg, #f97316, #c2410c); }
        .qa-obesity { background: linear-gradient(160deg, #06b6d4, #0e7490); }
        .ecs-diff-group { margin-bottom: 8px; }
        .ecs-diff-label { font-size: 9.5px; font-weight: 700; color: #94a3b8; text-transform: uppercase; margin-bottom: 3px; }
        .ecs-diff-row { font-size: 11px; padding: 2px 0; color: #334155; }
        .ecs-diff-row span { color: #64748b; margin-left: 4px; }
        .ecs-diff-add b { color: #0f766e; }
        .ecs-diff-del b { color: #b91c1c; }
        .ecs-diff-empty { font-size: 10.5px; color: #94a3b8; }
        .ecs-log-row { font-size: 11px; padding: 2px 0; color: #334155; }
        .ecs-spinner-row { display: flex; align-items: center; gap: 8px; font-size: 11.5px; color: #475569; }
        .ecs-mini-spin {
            width: 14px; height: 14px; border: 2px solid #e2e8f0; border-top-color: #14b8a6;
            border-radius: 50%; animation: ecsSpin 0.8s linear infinite;
        }
        @keyframes ecsSpin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
    `;
    document.head.appendChild(style);

    // ====================== AGE EXTRACTION ======================
    // Old approach: just read whatever "(43 yo)" text eCW already prints on
    // the page. Problem: that age is computed as of TODAY (whenever the
    // page rendered), not as of the DOS being coded — wrong for anything
    // that isn't same-day charting (a late note, a back-dated encounter,
    // etc.), which matters since age drives Z00.01/Z00.121, Z71.82/89,
    // Preventive Medicine code selection, and more. Now computed directly
    // from DOB + current DOS instead, with the old text-scan kept only as
    // a fallback if DOB parsing fails.
    function getAge(text) {
        const patterns = [
            /\((\d{1,3})\s*yo/i,
            /\bAge[:\s]+(\d{1,3})/i,
            /(\d{1,3})\s*(?:yo|year[- ]?old)/i,
            /\b(\d{1,3})\s*y(?:ears?)?\b/i
        ];
        for (let regex of patterns) {
            const match = text.match(regex);
            if (match && match[1]) {
                const age = parseInt(match[1]);
                if (age > 0 && age < 150) return age.toString();
            }
        }
        return "";
    }

    // Matches "Jan 7, 1983" / "Jul 31, 1975" style DOB shown next to the
    // patient name/header.
    function parseDOBFromPage(text) {
        // Primary: direct DOM read of the Angular-bound DOB span, format
        // MM/DD/YYYY (e.g. "11/07/1992"). Same reliability as the
        // GENDERINITIALS span used for gender — a live DOM query, so it
        // isn't affected by getEncounterText()'s cached-text limitations.
        const dobSpan = document.querySelector('span[ng-bind="patientobj.DATE_OF_BIRTH"]');
        if (dobSpan) {
            const m = dobSpan.textContent.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
            if (m) {
                const dob = new Date(parseInt(m[3], 10), parseInt(m[1], 10) - 1, parseInt(m[2], 10));
                if (!isNaN(dob.getTime())) return dob;
            }
        }

        // Fallback: "Jan 7, 1983" style text elsewhere on the page.
        const m2 = text.match(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+(\d{1,2}),\s*(\d{4})\b/i);
        if (!m2) return null;
        const months = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
        const monthIdx = months[m2[1].toLowerCase().slice(0, 3)];
        if (monthIdx == null) return null;
        const dob = new Date(parseInt(m2[3], 10), monthIdx, parseInt(m2[2], 10));
        return isNaN(dob.getTime()) ? null : dob;
    }

    function calculateAgeAtDate(dob, atDate) {
        if (!dob || !atDate) return null;
        let age = atDate.getFullYear() - dob.getFullYear();
        const hadBirthdayYet =
            atDate.getMonth() > dob.getMonth() ||
            (atDate.getMonth() === dob.getMonth() && atDate.getDate() >= dob.getDate());
        if (!hadBirthdayYet) age--;
        return age;
    }

    // Primary age source for all age-dependent logic: DOB parsed from the
    // page, computed as of the current DOS (not today's real-world date).
    // Falls back to the old "(43 yo)" text-scan only if DOB parsing fails.
    function getAgeAtDOS(text) {
        const dob = parseDOBFromPage(text);
        if (dob) {
            const age = calculateAgeAtDate(dob, getCurrentDosDate());
            if (age != null && age >= 0 && age < 150) return age;
        }
        const textAge = getAge(text);
        return textAge ? parseInt(textAge) : null;
    }

    function snapshotExtract(str, regex) {
        const m = str.match(regex);
        return m ? m[1].trim() : "";
    }

    // ====================== GENDER EXTRACTION ======================
    // GENDERINITIALS span sits next to the age span in the patient header;
    // read it off the DOM with text fallbacks.
    function getGenderFromDOM() {
        const genderSpan = document.querySelector('span[ng-bind*="GENDERINITIALS"]');
        if (genderSpan) {
            const t = (genderSpan.textContent || "").replace(/^[,\s]+/, "").trim().toUpperCase();
            if (/^[MFOU]$/.test(t)) return t;
        }
        // Fallback: the FULL_NAME span's title attribute ends with ", F" / ", M"
        const nameSpan = document.querySelector('span[ng-bind*="FULL_NAME"]');
        if (nameSpan) {
            const title = (nameSpan.getAttribute("title") || nameSpan.textContent || "").trim();
            const m = title.match(/,\s*([MFOU])\s*$/i);
            if (m) return m[1].toUpperCase();
        }
        // Last-resort text fallback: ", 49 Y, M" pattern in the header text
        const h2 = document.querySelector("h2");
        const fallbackText = h2 ? (h2.textContent || "") : (document.body.innerText || "");
        const m2 = fallbackText.match(/,\s*\d{1,3}\s*Y\s*,\s*([MFOU])\b/i);
        return m2 ? m2[1].toUpperCase() : "";
    }

    function genderLabel(g) {
        if (g === "M") return "Male";
        if (g === "F") return "Female";
        if (g === "O") return "Other";
        if (g === "U") return "Unknown";
        return "";
    }

    // ====================== INSURANCE EXTRACTION ======================
    const RE_PAYER_ID_SNAP = /\s*Payer\s*ID\s*:?\s*\d+[\s\S]*$/i;
    const RE_INS_AFTER_SNAP = /Insurance:\s*([^\n\r]+?)(?:\s*(?:Referring:|Appointment Facility:|Account Number:|Guarantor:|Payer\s*ID)|$)/i;

    function cleanInsuranceTextSnap(str) {
        return String(str || "")
            .replace(/<script[\s\S]*?<\/script>/gi, " ")
            .replace(/<style[\s\S]*?<\/style>/gi, " ")
            .replace(/<[^>]+>/g, " ")
            .replace(/&nbsp;/gi, " ")
            .replace(/&amp;/gi, "&")
            .replace(/&quot;/gi, '"')
            .replace(/&#039;/gi, "'")
            .replace(/\u00a0/g, " ")
            .replace(/\s+/g, " ")
            .trim();
    }

    function cleanInsuranceNameSnap(str) {
        const t = str.replace(RE_PAYER_ID_SNAP, "").trim();
        return t.length > 32 ? t.substring(0, 32).trim() : t;
    }

    // Same source the Patient History feature already uses (fetches the
    // real encounter print-page) — more reliable than scanning the live
    // DOM, which can be covered by modals (Billing, Claim, etc). Finds the
    // entry matching the current DOS and reuses its insurance_name.
    function getInsuranceFromHistoryForCurrentDos() {
        const api = window.__ecwPatientHistory;
        const data = api && api.getData ? api.getData() : null;
        if (!data || !data.length) return "";
        const currentDosStr = document.querySelector("#encDropDownItem")?.title?.match(/\b\d{2}\/\d{2}\/\d{4}\b/)?.[0] || "";
        if (!currentDosStr) return "";
        const match = data.find(enc => enc.encounter_date === currentDosStr);
        return (match && match.insurance_name) ? match.insurance_name : "";
    }

    function parseInsuranceFromPage(text) {
        const fromHistory = getInsuranceFromHistoryForCurrentDos();
        if (fromHistory) return fromHistory;

        // Parkchester 1.09: progress notes here have no "Insurance:" line, so
        // the generic fallbacks below could pick up "Insurance:" text from an
        // unrelated panel (e.g. a non-Healthfirst patient read as Healthfirst).
        // Use the patient header's primary insurance ("Billing Details  Ins:").
        const pkHeaderIns = document.querySelector('span[ng-bind="patientobj.insurance"]');
        if (pkHeaderIns) {
            const name = cleanInsuranceNameSnap(cleanInsuranceTextSnap(pkHeaderIns.textContent || ''));
            if (name) return name;
        }

        const cells = document.querySelectorAll("tr.PatientData td, tr.PtData td");
        for (const cell of cells) {
            const raw = cell.textContent || "";
            if (/Insurance:/i.test(raw)) {
                const norm = raw.replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
                const m = norm.match(/Insurance:\s*([^]+?)(?:\s*(?:Referring:|Appointment Facility:|Account Number:|Guarantor:|Payer\s*ID)|$)/i);
                if (m) {
                    const name = cleanInsuranceNameSnap(cleanInsuranceTextSnap(m[1]));
                    if (name) return name;
                }
            }
        }
        const headerSpan = document.querySelector("tr.patient_header_tr span");
        if (headerSpan) {
            const norm = headerSpan.textContent.replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
            const m = norm.match(/Insurance:\s*([^]+?)(?:\s*(?:Referring:|Account Number:|Guarantor:|PCP:|Payer\s*ID)|$)/i);
            if (m) {
                const name = cleanInsuranceNameSnap(cleanInsuranceTextSnap(m[1]));
                if (name) return name;
            }
        }
        const afterMatch = text.match(RE_INS_AFTER_SNAP);
        if (afterMatch) {
            const name = cleanInsuranceNameSnap(cleanInsuranceTextSnap(afterMatch[1]));
            if (name) return name;
        }
        const htmlMatch = (document.body.innerHTML || "").match(/Insurance:(?:&nbsp;|\s)*([\s\S]*?)<\/td>/i);
        const htmlName = cleanInsuranceNameSnap(cleanInsuranceTextSnap(htmlMatch?.[1] || ""));
        if (htmlName) return htmlName;

        // Fallback: the "Billing Details" sidebar widget uses the short
        // label "Ins:" instead of "Insurance:" — try that too.
        const bodyText = document.body.textContent || "";
        const shortMatch = bodyText.match(/\bIns\s*:\s*([^\n\r]+?)(?:\s*(?:Acc\s*Bal|Guar|Gr\s*Bal)\s*:|$)/i);
        if (shortMatch) {
            const name = cleanInsuranceNameSnap(cleanInsuranceTextSnap(shortMatch[1]));
            if (name) return name;
        }
        return "";
    }

    // ====================== HISTORY INTEGRATION ======================
    function parseUSDateSnap(str) {
        const m = String(str || "").match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
        return m ? +new Date(+m[3], +m[1] - 1, +m[2]) : 0;
    }

    function normForCompare(str) {
        return String(str || "").toLowerCase().replace(/[^a-z0-9]/g, "");
    }

    function renderHistoryIntegration(currentInsurance) {
        const api = window.__ecwPatientHistory;
        if (!api) return "";

        if (api.isLoading && api.isLoading()) {
            return `<div class="hist-integration hist-loading">⏳ Loading visit history…</div>`;
        }

        const data = api.getData ? api.getData() : null;
        if (!data || !data.length) return "";

        const sorted = [...data]
            .filter(r => r.encounter_date)
            .sort((a, b) => parseUSDateSnap(b.encounter_date) - parseUSDateSnap(a.encounter_date));
        const last = sorted[0];
        if (!last) return "";

        // NOTE: last.encounter_date is intentionally kept for internal date
        // comparisons only (e.g. annual G-code year eligibility) — per current
        // requirements we no longer render the last visit date, ICD/CPT
        // counts, or provider/practice name on the snapshot panel.
        let warnHtml = "";
        if (currentInsurance && last.insurance_name &&
            normForCompare(currentInsurance) !== normForCompare(last.insurance_name)) {
            warnHtml = `<div class="hist-warn">⚠️ Insurance differs from last visit (${escapeHtml(last.insurance_name)})</div>`;
        }

        return warnHtml;
    }

    // ====================== ANNUAL SCREENING G-CODE HELPERS ======================
    // G0444/G0442: once-per-year, never for Medicaid/Medicare/UHC. Check if
    // already used this DOS year before proposing again.
    function getCurrentDosYear() {
        const title = document.querySelector("#encDropDownItem")?.title || "";
        const m = title.match(/\b(\d{2})\/(\d{2})\/(\d{4})\b/);
        if (m) return parseInt(m[3], 10);
        return new Date().getFullYear();
    }

    function getCurrentDosDate() {
        const title = document.querySelector("#encDropDownItem")?.title || "";
        const m = title.match(/\b(\d{2})\/(\d{2})\/(\d{4})\b/);
        if (m) return new Date(parseInt(m[3], 10), parseInt(m[1], 10) - 1, parseInt(m[2], 10));
        return new Date();
    }

    // ====================== HEALTH PROMOTION / CANCER SCREENING PARSING ======================
    // Finds the Social History category div by its heading text (ids like
    // readOnlyCategory_477148 are per-encounter, not fixed).
    function findHealthPromotionCategoryDiv() {
        const candidates = document.querySelectorAll('div[id^="readOnlyCategory_"]');
        for (const div of candidates) {
            const heading = div.querySelector('.cattablink');
            const headingText = (heading ? heading.textContent : div.textContent) || "";
            if (/HEALTH PROMOTION AND DISEASE PREVENTION/i.test(headingText)) {
                return div;
            }
        }
        return null;
    }

    // Reads via .textContent (not innerText) so it works even if this
    // section is hidden behind the billing tab.
    function getHealthPromotionSectionText(text) {
        const domDiv = findHealthPromotionCategoryDiv();
        if (domDiv) return domDiv.textContent || "";

        // Fallback: text-based extraction, in case this encounter's markup
        // doesn't use the expected readOnlyCategory_* container.
        const idx = text.search(/HEALTH PROMOTION AND DISEASE PREVENTION/i);
        if (idx === -1) return "";
        const rest = text.slice(idx);
        const m = rest.match(/^HEALTH PROMOTION AND DISEASE PREVENTION([\s\S]*?)(?=\n[A-Z][A-Z \/&-]{3,}\n|$)/i);
        return m ? m[1] : rest;
    }

    function parseUSDateParts(dateStr) {
        const m = String(dateStr || "").match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
        if (!m) return null;
        return new Date(parseInt(m[3], 10), parseInt(m[1], 10) - 1, parseInt(m[2], 10));
    }

    // Rolling window: pastDate must fall within the last `years` years,
    // ending at (and including) the current DOS.
    function isWithinYearsOfDos(pastDateStr, dosDate, years) {
        const pastDate = parseUSDateParts(pastDateStr);
        if (!pastDate) return false;
        const cutoff = new Date(dosDate.getFullYear() - years, dosDate.getMonth(), dosDate.getDate());
        return pastDate >= cutoff && pastDate <= dosDate;
    }

    // Same calendar year as the current DOS (used for the breast screening rule).
    function isSameYearAsDos(pastDateStr, dosDate) {
        const pastDate = parseUSDateParts(pastDateStr);
        if (!pastDate) return false;
        return pastDate.getFullYear() === dosDate.getFullYear();
    }

    function getCancerScreeningDates(text) {
        const hpText = getHealthPromotionSectionText(text);
        const cervical = hpText.match(/Cervical Cancer Screening[^:]*:\s*Last PAP Completed [Oo]n\s*(\d{2}\/\d{2}\/\d{4})/i);
        // 3017F applies regardless of which colorectal test was done.
        const colorectal = hpText.match(/Colorectal Cancer Screening[^:]*:\s*Last\s+(?:Colonoscopy|FIT|Sigmoidoscopy|Cologuard|FOBT|Fecal Occult Blood Test|CT Colonography)\s+Completed [Oo]n\s*(\d{2}\/\d{2}\/\d{4})/i);
        const breast = hpText.match(/Breast Cancer Screening[^:]*:\s*Last Mammogram Completed [Oo]n\s*(\d{2}\/\d{2}\/\d{4})/i);
        return {
            cervical: cervical ? cervical[1] : null,
            colorectal: colorectal ? colorectal[1] : null,
            breast: breast ? breast[1] : null
        };
    }

    // A1c extraction/control-CPT logic removed entirely (not used).

    // Exact list of pain-related ICD-10 codes — supplements the broader
    // M-code-by-default rule below for non-M codes (nerve pain, headache,
    // chest/abdominal pain, etc.).
    const PAIN_RELATED_ICD_CODES = new Set([
        "R52", "R52.0", "R52.1", "R52.2", "R52.9", "R51",
        "G44.1", "G44.209", "G44.401", "G44.501",
        "R07.0", "R07.1", "R07.2", "R07.9",
        "M54.2", "M54.5", "M54.4", "M54.8", "M54.9", "M54.59", "M54.50", "M54.12",
        "M25.5", "M25.51", "M25.52", "M25.53", "M25.54", "M25.55", "M25.56", "M25.57", "M25.58", "M25.59",
        "M25.511", "M25.512", "M25.519", "M25.521", "M25.522", "M25.529", "M25.531", "M25.532", "M25.539", "M25.541", "M25.542", "M25.549",
        "M25.551", "M25.552", "M25.559", "M25.561", "M25.562", "M25.569", "M25.571", "M25.572", "M25.579",
        "M79.6", "M79.1", "M79.2", "M79.7",
        "G89.0", "G89.2", "G89.3", "G89.4", "G89.21", "G89.22", "G89.29",
        "G50.1", "G56.0", "G57.0",
        "R10.0", "R10.2", "R10.30", "R10.4", "M17.0",
        "N94.4", "N94.5", "N94.6","M72.2",
        "R52.81", "R52.82", "R52.89", "M54.16", "M10.9", "M17.12", "M79.10","M85.80","R25.2","M43.16","K59.4",
        "T14.0", "T79.8XXA",
        "K52.9",
        "R11.2"
    ]);

    // M-codes are treated as pain-related BY DEFAULT, except this specific
    // exclude list — structural deformities, stiffness/contracture/
    // ankylosis, asymptomatic bone-density findings, and instability-not-
    // pain joint findings. Everything else under M is pain-related unless
    // listed here.
    const NON_PAIN_M_EXACT_CODES = new Set([
        "M67.4", "M72.0", "M79.3",
        "M81.0", "M81.6", "M81.8",
        "M22.0", "M22.1", "M24.4", "M24.5", "M24.6", "M25.6", "M62.4", "M62.81", "M89.7"
    ]);
    const NON_PAIN_M_PREFIXES = [
        "M20.", "M21.", "M40.", "M41.", "M43.0", "M43.1", "M85.", "M95.", "M96.", "M88"
    ];

    function isNonPainMCode(code) {
        const c = (code || "").toUpperCase().trim();
        if (NON_PAIN_M_EXACT_CODES.has(c)) return true;
        return NON_PAIN_M_PREFIXES.some(p => c.startsWith(p));
    }

    // Used for the Z71.82-vs-Z71.89 decision and the 1125F/1126F
    // correction logic. Pain-related if: it's on the exact list above,
    // OR the literal word "pain" is in the diagnosis name, OR it's any
    // M-code that ISN'T on the non-pain-M exclude list above. S-codes
    // (injury) do NOT count here — those are handled separately.
    function isPainRelatedICDEntry(code, name) {
        const c = (code || "").toUpperCase().trim();
        if (PAIN_RELATED_ICD_CODES.has(c)) return true;
        if (/\bpain\b/i.test(name || "")) return true;
        if (/^M/i.test(c)) return !isNonPainMCode(c);
        return false;
    }

    // Injury/trauma (S-codes). Used only to route Z71.82-vs-Z71.89 to
    // Z71.89 — exercise counseling isn't appropriate with a fresh injury.
    function isInjuryICDEntry(code) {
        return /^S\d{2}/i.test(code || "");
    }

    function isMedicaidOrMedicareIns(insurance) {
        if (!insurance) return false;
        const name = insurance.trim();
        // MetroPlus is its own distinct payer (G0444/G0442 ARE billable for
        // it) even though it's administratively Medicaid — never exclude it.
        if (/metro\s*plus/i.test(name)) return false;
        return /^\s*medicaid\b/i.test(name) || /^\s*medicare\b/i.test(name);
    }

    function isUHCInsurance(insurance) {
        if (!insurance) return false;
        // Normalize: trim, lowercase, drop periods/commas, collapse whitespace/
        // hyphens to single spaces — so "United-Health Care", "United  Health
        // One", "UnitedHealthcare", "UnitedHealthOne" etc. all normalize the
        // same way, and a spacing/hyphenation quirk in the payer name never
        // causes a miss.
        const name = insurance.trim().toLowerCase()
            .replace(/[.,]/g, '')
            .replace(/[\s-]+/g, ' ')
            .trim();

        // Core rule: ANY insurance name starting with "united" is treated as
        // United Healthcare family — covers UnitedHealthcare, United Health
        // Care, United-Health-Care, UnitedHealthOne, United Health One,
        // UnitedHealthcare Community Plan of NJ/MO/NM/OH/TN/MI/KS/AZ,
        // UnitedHealthcare Student Resources, UnitedHealthcare All Savers
        // Insurance, UnitedHealthcare Neighborhood Health Partnership,
        // UnitedHealthcare Oxford, UnitedHealthcare Global, etc. — every
        // "United..." branded plan, regardless of spacing.
        // NOTE: deliberately NOT using \b after "united" — once normalized,
        // "UnitedHealthcare" becomes one continuous word ("unitedhealthcare"),
        // and \b never fires between "united" and "healthcare" in that case,
        // so a word-boundary anchor here would silently miss every no-space
        // brand name.
        if (/^united/.test(name)) return true;

        // Plain "UHC" abbreviation.
        if (/^uhc\b/.test(name)) return true;

        // UHC-owned/underwritten brands that do NOT start with "United" in
        // the payer name, so the rule above can't catch them.
        const UHC_BRAND_PATTERNS = [
            /^surest\b/,
            /^aarp\s+supplemental\s+health\b/,
            /^golden\s+rule\b/,
            /^umr\b/,
            /^preferred\s+care\s+partners\b/,
            /^health\s+plan\s+of\s+nv\b/,
            /^sierra\s+health\s+and\s+life\b/,
            /^medica\s+health\s+plans\b/,
            /^all\s+savers\b/,
            /^neighborhood\s+health\s+partnership\b/,
            /^oxford\b/,
            /^flexwork\b/,
            /\busnas\b/
        ];

        return UHC_BRAND_PATTERNS.some(re => re.test(name));
    }

    // ---- Healthfirst Medicaid by member ID (all clients, 2026-12-29) ----
    // A Healthfirst Medicaid plan doesn't always say "Medicaid" in its name,
    // but its member ID does: 2 letters + 5 digits + 1 letter (e.g. AB12345C).
    // The PRIMARY insurance's subscriber number is read from eCW's own
    // patient-insurance XML (getInsuranceInfo.jsp — the same data the Info
    // panel loads), cached per patient. Loaded before Analyze runs; quick-
    // action gating starts the load and re-renders when it arrives.
    const HF_MEDICAID_ID_RE = /^[A-Z]{2}\d{5}[A-Z]$/i;
    let hfInsCache = { pid: '', state: '', primaryName: '', primaryId: '', promise: null };
    // Memoised for 1.5 s per encounter, so frequent re-renders don't rescan
    // eCW's resource list (performance entries) every time.
    let hfPidMemo = { key: '', pid: '', at: 0 };
    function hfCurrentPatientId() {
        const key = document.querySelector('#encDropDownItem')?.title || location.href;
        const now = Date.now();
        if (hfPidMemo.pid && hfPidMemo.key === key && now - hfPidMemo.at < 1500) return hfPidMemo.pid;
        const pid = hfFindPatientId();
        hfPidMemo = { key, pid, at: now };
        return pid;
    }
    function hfFindPatientId() {
        try {
            const img = document.querySelector('img[onclick*="selVisitCodes.jsp"][pid]');
            const p = img && img.getAttribute('pid');
            if (p && /^\d+$/.test(p)) return p;
        } catch (e) { /* ignore */ }
        try {
            const entries = performance.getEntriesByType('resource');
            for (let i = entries.length - 1; i >= 0; i--) {
                const m = /[?&](?:patientId|PatientId|ptId)=(\d+)/.exec(entries[i].name);
                if (m) return m[1];
            }
        } catch (e) { /* ignore */ }
        return '';
    }
    function hfXmlTag(block, name) {
        const m = block.match(new RegExp('<' + name + '>(?:<!\\[CDATA\\[([\\s\\S]*?)\\]\\]>|([^<]*))</' + name + '>', 'i'));
        if (!m) return '';
        return String(m[1] != null ? m[1] : (m[2] || ''))
            .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
            .trim();
    }
    function hfParsePrimaryInsurance(xml) {
        const re = /<insurance>([\s\S]*?)<\/insurance>/gi;
        let m;
        while ((m = re.exec(xml || ''))) {
            const letter = hfXmlTag(m[1], 'SequenceView').toUpperCase();
            const num = parseInt(hfXmlTag(m[1], 'SeqNo'), 10);
            if (letter === 'P' || (!letter && num === 1)) return { name: hfXmlTag(m[1], 'name'), id: hfXmlTag(m[1], 'sbno') };
        }
        return null;
    }
    function hfFetchText(url) {
        return new Promise(resolve => {
            const done = t => resolve(typeof t === 'string' ? t : '');
            const $ = window.jQuery || window.$;
            if ($ && $.ajax) {
                $.ajax({ url, method: 'GET', dataType: 'text', cache: false, timeout: 6000, success: done, error: () => done('') });
            } else {
                fetch(url, { credentials: 'include' }).then(r => (r.ok ? r.text() : '')).then(done, () => done(''));
            }
        });
    }
    function hfLoadInsurance(pid) {
        if (hfInsCache.pid === pid && (hfInsCache.state === 'ok' || hfInsCache.state === 'loading')) return hfInsCache.promise;
        const entry = { pid, state: 'loading', primaryName: '', primaryId: '', promise: null };
        entry.promise = hfFetchText(`/mobiledoc/jsp/catalog/xml/getInsuranceInfo.jsp?patientId=${encodeURIComponent(pid)}&isPtDemo=true`)
            .then(xml => {
                const p = /<insurance>/i.test(xml) ? hfParsePrimaryInsurance(xml) : null;
                entry.state = /<insurances[\s>\/]/i.test(xml) ? 'ok' : 'fail';
                if (p) { entry.primaryName = p.name; entry.primaryId = p.id; }
            }, () => { entry.state = 'fail'; });
        hfInsCache = entry;
        return entry.promise;
    }
    // Chart header insurance (eCW's patient banner). '' when the banner isn't found.
    function hfHeaderInsurance() {
        const el = document.querySelector('span[ng-bind="patientobj.insurance"]');
        return el ? (el.getAttribute('title') || el.textContent || '').trim() : null;
    }
    // Called by runAnalysis before computeAnalysis. Never waits for a chart
    // whose header insurance isn't Healthfirst (no request is made at all);
    // for Healthfirst it normally returns at once, because the background
    // load started when the panel first rendered. Waits at most maxWaitMs.
    async function hfEnsureInsuranceInfo(maxWaitMs = 2500) {
        const hdr = hfHeaderInsurance();
        if (hdr !== null && !/^health[\s-]*first\b/i.test(hdr)) return;
        const pid = hfCurrentPatientId();
        if (!pid) return;
        if (hfInsCache.pid === pid && hfInsCache.state === 'ok') return;
        const p = hfLoadInsurance(pid);
        if (p) await Promise.race([p, new Promise(r => setTimeout(r, maxWaitMs))]);
    }
    // Healthfirst primary whose member ID has the Medicaid shape.
    function isHfMedicaidById(insurance) {
        if (!insurance || !/^health[\s-]*first\b/i.test(String(insurance).trim())) return false;
        const pid = hfCurrentPatientId();
        if (!pid) return false;
        if (hfInsCache.pid !== pid) {
            // Not loaded for this patient yet — start it; re-render once it lands.
            const p = hfLoadInsurance(pid);
            if (p) p.then(() => { try { if (typeof renderSnapshotBlock === 'function' && !analysisRunning) renderSnapshotBlock(); } catch (e) { /* ignore */ } });
            return false;
        }
        if (hfInsCache.state !== 'ok') return false;
        return /health\s*first/i.test(hfInsCache.primaryName) && HF_MEDICAID_ID_RE.test(String(hfInsCache.primaryId).replace(/[\s-]/g, ''));
    }
    // Healthfirst Medicaid by plan name ("...Medicaid...") OR by member ID.
    function isHfMedicaidIns(insurance) {
        if (!insurance || !/^health[\s-]*first\b/i.test(String(insurance).trim())) return false;
        return /medicaid/i.test(insurance) || isHfMedicaidById(insurance);
    }

    // Eligible unless insurance starts with Medicaid/Medicare or is
    // UHC/United Health Care. Unknown/unparsed insurance defaults eligible
    // (previously required truthy insurance, which wrongly blocked/removed
    // G0444/G0442 whenever parsing came back empty).
    function annualGCodesEligible(insurance) {
        return !isMedicaidOrMedicareIns(insurance) && !isUHCInsurance(insurance) && !isHfMedicaidIns(insurance);
    }

    // Plan-variant words stripped out when deriving a payer "brand" key —
    // used to tell a genuine insurance CHANGE (MetroPlus -> Healthfirst)
    // apart from a same-payer plan-name variation (Healthfirst ->
    // Healthfirst PPO / Healthfirst Leaf Premier). Only used for the
    // insurance-change carve-out below; does not affect any other payer
    // matching elsewhere in this file (isUHCInsurance, etc.).
    const INSURANCE_PLAN_VARIANT_WORDS = new Set([
        'ppo', 'hmo', 'epo', 'pos', 'hdhp', 'plan', 'choice', 'advantage',
        'gold', 'silver', 'bronze', 'platinum', 'essential', 'elite',
        'complete', 'premier', 'leaf', 'select', 'value', 'basic',
        'standard', 'preferred', 'network', 'of', 'ny', 'nyc', 'the',
        'insurance', 'health', 'care', 'plus'
    ]);
    function getPayerBrand(insuranceName) {
        if (!insuranceName) return "";
        const words = insuranceName.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);
        if (!words.length) return "";
        const significant = words.filter(w => !INSURANCE_PLAN_VARIANT_WORDS.has(w));
        // If every word got stripped (e.g. name was ALL plan-variant
        // words), fall back to the unfiltered words rather than losing
        // the brand entirely.
        return (significant.length ? significant : words)[0];
    }

    // True if `pastInsuranceName` should be treated as a DIFFERENT payer
    // than the current encounter's insurance, for the purpose of the
    // preventive/counseling timeline carve-out below. Unknown/unparsed
    // insurance on either side is treated conservatively as SAME payer
    // (i.e. still counts against the timeline) so missing data never
    // opens up a duplicate-billing gap.
    function isDifferentPayerThanCurrent(pastInsuranceName) {
        const currentInsurance = parseInsuranceFromPage(getEncounterText());
        if (!currentInsurance || !pastInsuranceName) return false; // unknown -> treat as same, conservative
        const currentBrand = getPayerBrand(currentInsurance);
        const pastBrand = getPayerBrand(pastInsuranceName);
        if (!currentBrand || !pastBrand) return false;
        return currentBrand !== pastBrand;
    }

    // Was `code` already billed in a PRIOR encounter this `year`? Excludes
    // the currently-open encounter's own date, so today's own claim doesn't
    // count against a genuinely new instance later in the year.
    //
    // Insurance-change carve-out: if that prior encounter was billed under
    // a DIFFERENT payer than the current encounter's insurance, it does
    // NOT count against this year's timeline — e.g. MetroPlus billed
    // G0442 in 2026, patient's insurance is now Healthfirst -> Healthfirst
    // can still bill G0442 this year, since it never used it. An
    // established patient stays established regardless of this — that
    // status isn't derived from this function.
    function codeUsedInYear(code, year) {
        const api = window.__ecwPatientHistory;
        const data = api && api.getData ? api.getData() : null;
        if (!data || !data.length) return false;
        const upperCode = code.toUpperCase();
        const currentDos = document.querySelector("#encDropDownItem")?.title?.match(/\b\d{2}\/\d{2}\/\d{4}\b/)?.[0] || "";
        return data.some(enc => {
            if (currentDos && enc.encounter_date === currentDos) return false;
            const ts = parseUSDateSnap(enc.encounter_date);
            if (!ts) return false;
            if (new Date(ts).getFullYear() !== year) return false;
            if (isDifferentPayerThanCurrent(enc.insurance_name)) return false;
            const codes = [
                ...(enc.visit_codes || []),
                ...(enc.procedure_codes || [])
            ].map(c => (c.code || "").toUpperCase());
            return codes.includes(upperCode);
        });
    }

    // Was `code` billed in any PRIOR encounter within the last `days` days
    // of the current DOS? Excludes the currently-open encounter's own date.
    // Used for the 99214 "not used in the last 30 days" rule.
    //
    // Same insurance-change carve-out as codeUsedInYear above: a prior
    // encounter billed under a different payer than the current
    // encounter's insurance doesn't count against the day window.
    function codeUsedInLastDays(code, days, opts) {
        const api = window.__ecwPatientHistory;
        const data = api && api.getData ? api.getData() : null;
        if (!data || !data.length) return false;
        const upperCode = code.toUpperCase();
        const currentDosStr = document.querySelector("#encDropDownItem")?.title?.match(/\b\d{2}\/\d{2}\/\d{4}\b/)?.[0] || "";
        const currentTs = currentDosStr ? parseUSDateSnap(currentDosStr) : null;
        if (!currentTs) return false;
        return data.some(enc => {
            if (currentDosStr && enc.encounter_date === currentDosStr) return false;
            const ts = parseUSDateSnap(enc.encounter_date);
            if (!ts) return false;
            const diffDays = Math.abs(currentTs - ts) / 86400000;
            if (diffDays > days) return false;
            // opts.anyMedicarePlan (Medicare preventive 365-day rule): the current
            // plan is a Medicare plan, so a prior encounter counts when it was
            // billed under ANY Medicare plan (Medicare, Healthfirst Medicare, ...)
            // or its payer is unknown. A prior encounter under a non-Medicare
            // payer (Medicaid, commercial, ...) does not count.
            if (opts && opts.anyMedicarePlan) {
                const priorIns = String(enc.insurance_name || '').trim();
                if (priorIns && !/medicare/i.test(priorIns)) return false;
            } else if (isDifferentPayerThanCurrent(enc.insurance_name)) return false;
            const codes = [
                ...(enc.visit_codes || []),
                ...(enc.procedure_codes || [])
            ].map(c => (c.code || "").toUpperCase());
            return codes.includes(upperCode);
        });
    }

    // 99214 chronic-dx review: before judging 99214 eligibility, drop from
    // the dx list every CHRONIC diagnosis (CHRONIC_DISEASE_ICD_CODES) that
    // was billed on a prior encounter with CPT 99214 within the last 30
    // days (current encounter excluded). Chronic dx last billed with 99213
    // or any other visit code stay in. Affects only the 99214 eligibility
    // count — never the dx on the claim. History not loaded -> no exclusion.
    // Prior encounters billed under a different payer than the current one
    // don't count (same carve-out as the existing 99214 history checks).
    function excludeChronicDxBilledOn99214(dxRows, days = 30) {
        const api = window.__ecwPatientHistory;
        const data = api && api.getData ? api.getData() : null;
        if (!data || !data.length) return dxRows;
        const currentDosStr = document.querySelector("#encDropDownItem")?.title?.match(/\b\d{2}\/\d{2}\/\d{4}\b/)?.[0] || "";
        const currentTs = currentDosStr ? parseUSDateSnap(currentDosStr) : null;
        if (!currentTs) return dxRows;
        const billedOn99214 = new Set();
        data.forEach(enc => {
            if (enc.encounter_date === currentDosStr) return;
            const ts = parseUSDateSnap(enc.encounter_date);
            if (!ts) return;
            const diffDays = (currentTs - ts) / 86400000;
            if (diffDays < 0 || diffDays > days) return;
            if (isDifferentPayerThanCurrent(enc.insurance_name)) return;
            const is99214 = [...(enc.visit_codes || []), ...(enc.procedure_codes || [])]
                .some(c => (c.code || "").toUpperCase() === '99214');
            if (!is99214) return;
            (enc.assessments || []).forEach(a => {
                const c = (a.code || "").toUpperCase();
                if (c) billedOn99214.add(c);
            });
        });
        if (!billedOn99214.size) return dxRows;
        return dxRows.filter(e => {
            const c = e.code.toUpperCase();
            return !(CHRONIC_DISEASE_ICD_CODES.has(c) && billedOn99214.has(c));
        });
    }

    // Vitals documented: at least one real reading (BP, weight, height,
    // pulse, temp, resp rate, O2 sat) anywhere in the note. Used for the
    // 99212 ("no vitals documented") rule.
    //
    // The "Patient Info" sidebar widget always shows a cached Wt/Ht (e.g.
    // "Wt: 253 lbs (on 07/13/26)") regardless of whether vitals were taken
    // THIS visit — scanning the raw page text made this check always true.
    // Strip that widget's text out first.
    function isVitalsDocumented(text) {
        const cleaned = (text || "").replace(/Patient Info\b[\s\S]{0,300}?(?=Billing Details\b|Notes\b|Secure Notes\b|Healow\b|$)/i, '');
        return /\bBP\s*:?\s*\d{2,3}\s*\/\s*\d{2,3}\b/i.test(cleaned) ||
               /\b(?:Wt|Weight)\s*:?\s*\d/i.test(cleaned) ||
               /\b(?:Ht|Height)\s*:?\s*\d/i.test(cleaned) ||
               /\b(?:Pulse|HR)\s*:?\s*\d/i.test(cleaned) ||
               /\bTemp(?:erature)?\s*:?\s*\d/i.test(cleaned) ||
               /\b(?:Resp|RR)\s*:?\s*\d/i.test(cleaned) ||
               /\b(?:O2\s*Sat|SpO2)\s*:?\s*\d/i.test(cleaned);
    }

    // Drives the "Tob" flag chip (red = false) and the Smoking button. A
    // literal "smoker" word confirms active smoking on its own; other
    // tobacco language (smokeless, chewing tobacco, cigar) without that word
    // needs a prior F17.210 in history to confirm. Returns true = NOT a
    // confirmed smoker (green), false = confirmed (red).
    // "Smoker" not preceded by a negation word (not/denies/no/never/
    // former/past) or "non-"/"non "/"ex-"/"ex " — used for both checks
    // below. 2.06: "ex-smoker" and "never smoker" are negatives too.
    const NEG_BEFORE_SMOKER = "(?<!(?:not|denies|no|never|former|past)\\s)(?<!non[\\s-])(?<!\\bex[\\s-])";

    function isConfirmedNonSmoker(socText) {
        // "current ... smoker" wins over other text in the section (eCW
        // sometimes appends a contradicting trailing summary). Allows a
        // short gap for phrasing like "current every day smoker". The
        // negation lookbehind must guard the word "smoker" itself, not
        // "current" — otherwise "Current non-smoker" (current tense of a
        // non-smoker finding) matches "current" + "smoker" and gets
        // misread as an active smoker, when "non-" right before "smoker"
        // is exactly the negation this guard exists to catch.
        if (new RegExp(`\\bcurrent\\b[\\s\\S]{0,25}?${NEG_BEFORE_SMOKER}\\bsmoker\\b`, "i").test(socText)) return false;

        const explicitNegative = /non[\s-]?smoker|former\s+smoker|never\s+smoker|\bex[\s-]?smoker|other\s+tobacco.*No/i.test(socText);

        // When an explicit "Former smoker" / "non-smoker" answer already
        // exists, a later "<product type> smoker" phrase (e.g. "Pipe
        // smoker", "Cigar smoker", "Cigarette smoker") coming from a
        // SEPARATE "Additional Findings: Tobacco user" sub-question is
        // just describing what type of tobacco they used/use — it is not
        // a fresh, independent affirmation of CURRENT smoking, and must
        // not override the former/non-smoker answer. Without this,
        // "Tobacco use: Former smoker, ... Additional Findings: Tobacco
        // user Pipe smoker" was being flagged as a confirmed CURRENT
        // smoker even though the patient explicitly answered "Former
        // smoker".
        const textForBareSmokerCheck = explicitNegative
            ? socText.replace(/\b(?:pipe|cigar|cigarette|cigarillo|hookah|chew(?:ing)?)\s+smoker\b/gi, '')
            : socText;

        // Bare "smoker" mention (e.g. "Light cigarette smoker") — checked
        // before "other tobacco use? No" below, since that question is
        // about smokeless/chewing tobacco, not cigarettes.
        if (new RegExp(`${NEG_BEFORE_SMOKER}\\bsmoker\\b`, "i").test(textForBareSmokerCheck)) return false;

        if (explicitNegative) return true;

        const otherTobaccoUse = /smokeless|chewing tobacco|tobacco user(?!\?\s*No)|\bcigar\b/i.test(socText);
        if (otherTobaccoUse) {
            const api = window.__ecwPatientHistory;
            const data = api && api.getData ? api.getData() : null;
            const confirmedByHistory = !!data && data.some(enc =>
                [...(enc.assessments || []), ...(enc.visit_codes || []), ...(enc.procedure_codes || [])]
                    .some(c => (c.code || "").toUpperCase().startsWith("F17.210"))
            );
            return !confirmedByHistory; // unconfirmed -> treat as not-a-confirmed-smoker
        }

        return true; // no positive indicators found
    }

    // ====================== PARKCHESTER SOCIAL HISTORY (1.04) ======================
    // Parkchester's Social History lists each item as "<Label> : <answer>":
    //   Tobacco use assessment : Are you a smoker No , ...
    //   Smoker options: Pt is a current smoker / Pt smokes everyday / Pt smokes somedays (smoker);
    //   Pt is a past smoker / Pt is a non-smoker / Never smoked Tobacco / Denies past smoking history (non-smoker).
    //   Smoker : Never smoked Tobacco. / Denies past smoking history. / Pt is a past smoker, ... Quit in May 2020.
    //   Alcohol Use : Denies ETOH.
    // The answer runs to the end of the line, or to the next "<Label> :" when eCW
    // puts several items on one line.
    const PK_SOC_NEXT_LABEL = /\s(?:General|Activities of Daily Living|Tobacco use assessment|Smoker|Drug|Sexually active|HEDIS|Alcohol Use)\s*:|Social History Verified/i;
    function pkSocialAnswer(socText, labelRe) {
        const m = (socText || '').match(labelRe);
        if (!m) return null;
        const value = m[1].split(PK_SOC_NEXT_LABEL)[0].trim();
        return value || null;
    }
    // Phrase not negated by a nearby denies/no/not/never (same sentence part).
    const PK_NOT_NEGATED = '(?<!\\b(?:denies|denied|no|not|never)\\b[^.,;]{0,20})';

    // true = NOT a confirmed smoker, false = confirmed smoker, null = not documented.
    // The "Smoker :" line wins; the "Are you a smoker Yes/No" answer is used when
    // that line is missing or unclear.
    function pkSmokingStatus(socText) {
        const line = pkSocialAnswer(socText, /\bSmoker\s*:\s*([^\n]+)/i);
        if (line) {
            if (new RegExp(PK_NOT_NEGATED + '\\b(?:current(?:ly)?|every\\s*day|some\\s*days|daily|smokes|active\\s+smoker|packs?\\s*(?:a|per)\\s*day|ppd)\\b', 'i').test(line)) return false;
            // 1.12: vaping / e-cigarette use is current use even when the line also says "quit smoking".
            if (new RegExp(PK_NOT_NEGATED + '\\b(?:vapes?|vaping|e[\\s-]?cig(?:arette)?s?)\\b', 'i').test(line)) return false;
            if (/\b(?:denies|denied|never|no|none|non[\s-]?smoker|former|past|ex[\s-]?smoker|quit|stopped)\b/i.test(line)) return true;
            if (/\b(?:yes|smoker|smoking|cigarettes?|cigars?|vapes?|vaping)\b/i.test(line)) return false;
        }
        const ans = (socText || '').match(/Are you a smoker\s*\??\s*:?\s*(Yes|No)\b/i);
        if (ans) return /^no$/i.test(ans[1]);
        return null;
    }

    // true = alcohol screening negative, false = positive, null = not documented.
    // Parkchester's Alcohol Use options: "Denies ETOH", "Drinks Socially", "Occasional ETOH use".
    // 1.05: only "Occasional" is positive; every other answer is negative.
    function pkAlcoholStatus(socText) {
        const line = pkSocialAnswer(socText, /\bAlcohol\s+Use\s*:\s*([^\n]+)/i);
        if (!line) return null;
        // 1.17: "Drinks regularly" (also daily / every day / heavy) is positive too.
        if (new RegExp(PK_NOT_NEGATED + '\\b(?:regular(?:ly)?|daily|every\\s*day|heav(?:y|ily))\\b', 'i').test(line)) return false;
        return !/\boccasional(?:ly)?\b/i.test(line);
    }

    // ====================== PARKCHESTER ANNUAL SCREENING DATES (1.07) ======================
    // The note's "Screening" checklist carries the date each yearly screening was
    // done, e.g. "* ANNUAL DEPRESSION SCREENING: 12-24-2026" / "* ANNUAL ALCOHOL
    // SCREENING: 12-24-2026". Alcohol may instead carry the date on the Social
    // History line ("Alcohol Use : Denies ETOH. 12-24-2026").
    // 1.08: a screening is billed only when it is dated TODAY (the DOS); otherwise
    // its codes are not added and any already on the chart are removed. The
    // once-a-year limit (patient history) applies only to G0444/G0442 — see the
    // annual screening block in computeAnalysis (3725F replaces a used G0444).
    function pkParseScreenDate(str) {
        const m = (str || '').match(/\b(\d{1,2})\s*[-\/]+\s*(\d{1,2})\s*[-\/]+\s*(\d{2,4})\b/);
        if (!m) return null;
        let y = parseInt(m[3], 10);
        if (y < 100) y += 2000;
        return { y, mo: parseInt(m[1], 10), d: parseInt(m[2], 10) };
    }
    function pkAnnualScreeningGate(text, socText) {
        const dos = getCurrentDosDate();
        const depM = (text || '').match(/ANNUAL\s+DEPRESSION\s+SCREENING\s*:\s*([^*\n]{0,30})/i);
        const depDate = depM ? pkParseScreenDate(depM[1]) : null;
        const alcM = (text || '').match(/ANNUAL\s+ALCOHOL\s+SCREENING\s*:\s*([^*\n]{0,30})/i);
        let alcDate = alcM ? pkParseScreenDate(alcM[1]) : null;
        if (!alcDate) {
            const alcLine = pkSocialAnswer(socText, /\bAlcohol\s+Use\s*:\s*([^\n]+)/i);
            if (alcLine) alcDate = pkParseScreenDate(alcLine);
            // 1.12: Parkchester has no "ANNUAL ALCOHOL SCREENING" checklist line;
            // the Alcohol Use answer is dated by the "Social History Verified. <date>"
            // line right below it.
            if (!alcDate && alcLine) {
                const ver = (text || '').match(/Social\s+History\s+Verified\.?\s*([\d\s\/-]{6,14})/i);
                if (ver) alcDate = pkParseScreenDate(ver[1]);
            }
        }
        const gate = (date, label) => {
            if (!date) return { ok: false, reason: `${label}: no date in the Screening section` };
            if (date.y !== dos.getFullYear() || date.mo !== dos.getMonth() + 1 || date.d !== dos.getDate()) {
                return { ok: false, reason: `${label} dated ${date.mo}/${date.d}/${date.y}, not today` };
            }
            return { ok: true, reason: '' };
        };
        return {
            dep: gate(depDate, 'Annual depression screening'),
            alc: gate(alcDate, 'Annual alcohol screening')
        };
    }

    // ====================== SHARED CLINICAL FLAG EXTRACTION ======================
    // Used by both the visual snapshot chips AND the auto-coding analysis
    // engine, so the two never disagree about what's "green" vs "red".
    function extractClinicalFlags(text) {
        const socialHistoryMatch = text.match(/Social History\s*[:\*]?([\s\S]*?)(?=\n\s*(?:Family History|Medical History|Surgical History|Review of Systems|Objective|Assessment|Plan|HPI|Subjective)\b|$)/i);
        const socText = socialHistoryMatch ? socialHistoryMatch[1] : "";
        const hpiText = text;

        const depPresent = /Depression Screening|PHQ-?\d/i.test(hpiText);
        const depScoreMatches = [...hpiText.matchAll(/Total\s+Score\s+(\d+)/gi)];
        const depScores = depScoreMatches.map(m => Number(m[1]));
        const hasDep = depPresent ? (depScores.length ? depScores.every(s => s === 0) : null) : null;

        // Parkchester 1.04: read the "Smoker :" / "Are you a smoker" lines first;
        // the generic "Tobacco Use:" parsing is the fallback.
        const pkTob = pkSmokingStatus(socText);
        const tobPresent = pkTob !== null || /Tobacco Use:/i.test(socText);
        const hasTob = pkTob !== null ? pkTob : (tobPresent ? isConfirmedNonSmoker(socText) : null);

        const drugsAlcMatch = text.match(/Drugs?\/Alcohol:([\s\S]*?)(?=\n\s*\*[A-Za-z]|\n\s*(?:Screening:|ROS:|Social History Verified)|$)/i);
        const drugsAlcText = drugsAlcMatch ? drugsAlcMatch[1] : "";
        // The "Drugs/Alcohol:" heading covers both topics, but a given
        // encounter may only have answered the drug questions with no
        // alcohol content at all — only treat it as alcohol data if the
        // word "alcohol" or "drink" actually appears in this section.
        const alcPresent = !!drugsAlcMatch && /alcohol|drink/i.test(drugsAlcText);
        let hasAlc = null;
        if (alcPresent) {
            let officialResult = null;

            // Points > 0 means a positive screen, regardless of what the
            // source "Interpretation:" label says — some notes show
            // "Points 2 ... Interpretation Negative" together, but a
            // nonzero point total is treated as positive here first,
            // before the Interpretation text is even checked.
            const pointsMatches = [...drugsAlcText.matchAll(/\bPoints\s+(\d+)/gi)];
            const hasPositivePoints = pointsMatches.some(m => Number(m[1]) > 0);

            if (hasPositivePoints) {
                officialResult = false; // positive screen
            } else {
                const auditInterp = drugsAlcText.match(/Interpretation\s+(Negative|Positive)\b/i);
                if (auditInterp) officialResult = /negative/i.test(auditInterp[1]);
                const scoredInterp = drugsAlcText.match(/Interpretation of Score:\s*(No[nz]e|Low|Minimal|Mild|Moderate|Substantial|Severe|High)/i);
                if (scoredInterp) {
                    const level = scoredInterp[1].toLowerCase();
                    const isLow = /no[nz]e|low|minimal/.test(level);
                    officialResult = officialResult === false ? false : isLow;
                }
            }

            if (officialResult !== null) {
                hasAlc = officialResult;
            } else {
                const positiveUse = /\bAdmits\b|\byes\b(?!\s*no)|\bcurrent(ly)?\s+(drink|use)|drinks?\s+per\s+(week|day)|\bAUDIT\b.*(?:[1-9]\d*\s*$|positive)/i.test(drugsAlcText);
                const explicitNegative = /\bNo\b/i.test(drugsAlcText);
                hasAlc = !positiveUse && explicitNegative;
            }
        }

        // Parkchester 1.04: no "Drugs/Alcohol:" result -> use the Social History
        // "Alcohol Use :" answer (e.g. "Denies ETOH." = negative screen).
        if (hasAlc === null) hasAlc = pkAlcoholStatus(socText);

        // Hasan Sheikh's notes use "SCN Screening" (e.g. "SCN Screening
        // Composite"), not "Social Needs Screening" — detect both.
        const hasSocialNeeds = /Social Needs Screening|SCN\s*Screening/i.test(socText);

        return { hasDep, hasTob, hasAlc, hasSocialNeeds, hpiText, socText };
    }

    // ====================== AUTO-CODING ANALYSIS ENGINE ======================
    // Ported from the working ICD auto-add/delete script (Button_Disabled_v2_1),
    // same technique applied to the CPT side: real table IDs, the real
    // autosuggest-link selector (not just the bare span), and the proven
    // bootbox "Yes" button selectors.

    // Codes this engine actively manages: present but not in "desired" =
    // flagged for deletion. 3014F/3015F/3017F/99000 are add-only, never
    // deleted (not in this set on purpose). G0444/G0442 also excluded —
    // once-per-year codes, left alone if already on the chart.
    const MANAGED_CODES = new Set([
        '3008F', 'G8418', 'G8420', 'G8417',
        '3074F', '3075F', '3077F',
        '3078F', '3079F', '3080F',
        '1159F', '1160F',
        '1125F', '1126F',
        '1157F', '1158F', '1170F',
        'G8510', 'G8431', 'G9622', '3016F', 'G9621', // 1.05: 3016F stays managed so a leftover one is removed
        'G9275', 'G9276', '1036F', '1000F',
        'G0136', 'G9744', '99051'
        // NOTE: G0444 / G0442 are also deliberately NOT in this set.
    ]);

    function getCPTRows() {
        return Array.from(document.querySelectorAll('#billingTbl4 tbody tr'));
    }

    // ICD grid: #billingTbl2, code lives in the 3rd <td> (title + text = the
    // code itself, e.g. "M54.5"), diagnosis name lives in the 4th <td>.
    function getICDRows() {
        return Array.from(document.querySelectorAll('#billingTbl2 tbody tr')).map(row => {
            const cells = row.querySelectorAll('td');
            const code = (cells[2]?.textContent || '').trim();
            const name = (cells[3]?.textContent || '').trim();
            return { row, code, name };
        }).filter(r => r.code);
    }

    function getCPTRowByCode(code) {
        return getCPTRows().find(r =>
            r.querySelector('td:nth-child(2)')?.textContent.trim().toUpperCase() === code.toUpperCase()
        );
    }

    // ====================== VACCINE ADMINISTRATION CODING ======================
    // Component counts per vaccine product CPT code (from the AAP
    // "Component Count" reference). Used to compute 90460/90461 units for
    // patients under 18. Anything not listed defaults to 1 component.
    // Every vaccine counts as 1 component (no component counting, so no
    // 90461) — the map now only lists which CPTs are vaccine products.
    const VACCINE_COMPONENT_MAP = {
        '90750': 1, // Zoster recombinant (Shingrix)
        '90589': 1, '90700': 1, '90702': 1, '90696': 1, '90697': 1,
        '90723': 1, '90698': 1, '90633': 1, '90740': 1, '90743': 1,
        '90744': 1, '90746': 1, '90747': 1, '90647': 1, '90648': 1,
        '90651': 1, '90707': 1, '90710': 1, '90619': 1, '90620': 1,
        '90621': 1, '90623': 1, '90624': 1, '90734': 1, '90670': 1,
        '90671': 1, '90677': 1, '90732': 1, '90713': 1, '90680': 1,
        '90681': 1, '90714': 1, '90715': 1, '90716': 1, '90622': 1,
        '90611': 1,
        // Influenza (all single-component)
        '90656': 1, '90657': 1, '90658': 1, '90660': 1, '90661': 1,
        '90672': 1, '90674': 1, '90682': 1, '90685': 1, '90686': 1,
        '90687': 1, '90688': 1, '90756': 1,
        '90616': 1, '90653': 1, '90662': 1, '90673': 1
    };
    // COVID vaccines are never counted via 90460-90474 — always 90480,
    // for every patient regardless of age or payer.
    const COVID_VACCINE_CODES = new Set(['91319', '91320', '91321', '91322', '91323', '91304']);
    // Medicare-only overrides (no age limit) — these use their own G-codes
    // instead of the standard 90460-90474 scheme, for Medicare patients only.
    const FLU_VACCINE_CODES = new Set(['90653', '90656', '90657', '90658', '90660', '90661', '90662', '90672', '90673', '90674', '90682', '90685', '90686', '90687', '90688', '90756']);
    const PNEUMOCOCCAL_VACCINE_CODES = new Set(['90670', '90671', '90677', '90732']);
    const HEPB_VACCINE_CODES = new Set(['90740', '90743', '90744', '90746', '90747']);
    // Every admin code this feature manages — used to find stale/wrong ones.
    const VACCINE_ADMIN_CODE_UNIVERSE = ['90460', '90461', '90471', '90472', '90473', '90474', 'G0008', 'G0009', 'G0010', '90480'];

    function getCPTRowUnits(row) {
        const input = row.querySelector('input[data-fieldname="units"]');
        if (!input) return null;
        const n = parseFloat(input.value);
        return isNaN(n) ? null : n;
    }

    // Sets the Units field on an existing CPT row (the ng-model="cpt.units"
    // input eCW renders per row) — tries the Angular scope first, falls
    // back to a manual input + event dispatch.
    async function setCPTUnitsByCode(code, units) {
        const row = getCPTRowByCode(code);
        if (!row) return { ok: false };
        const unitsStr = Number(units).toFixed(2); // eCW displays units as "1.00", "2.00", etc.
        try {
            const scope = angular.element(row).scope();
            if (scope && scope.cpt) {
                scope.$applyAsync(() => { scope.cpt.units = unitsStr; });
                await new Promise(r => setTimeout(r, 300));
                return { ok: true };
            }
        } catch (e) { /* fall through to manual input path */ }
        const unitsInput = row.querySelector('input[data-fieldname="units"]');
        if (unitsInput) {
            unitsInput.focus();
            unitsInput.value = unitsStr;
            unitsInput.dispatchEvent(new Event('input', { bubbles: true }));
            unitsInput.dispatchEvent(new Event('change', { bubbles: true }));
            unitsInput.blur();
            await new Promise(r => setTimeout(r, 300));
            return { ok: true };
        }
        return { ok: false };
    }

    // Pure planning function: given the vaccine PRODUCT rows currently on
    // the chart, works out which administration code(s) apply and at what
    // unit count. `rows` is an array of {code, row} (from currentRows).
    function computeVaccineAdminPlan(rows, age, isMedicareIns) {
        const covidRows = [];
        const fluRows = [];
        const pneumoRows = [];
        const hepbRows = [];
        const otherVaccineRows = [];

        rows.forEach(r => {
            const code = r.code;
            if (COVID_VACCINE_CODES.has(code)) { covidRows.push(r); return; }
            if (!(code in VACCINE_COMPONENT_MAP)) return; // not a vaccine product code
            if (isMedicareIns && FLU_VACCINE_CODES.has(code)) { fluRows.push(r); return; }
            if (isMedicareIns && PNEUMOCOCCAL_VACCINE_CODES.has(code)) { pneumoRows.push(r); return; }
            if (isMedicareIns && HEPB_VACCINE_CODES.has(code)) { hepbRows.push(r); return; }
            otherVaccineRows.push(r);
        });

        const plan = []; // { code, units, reason }

        if (covidRows.length) {
            plan.push({ code: '90480', units: 1, reason: 'COVID-19 vaccine administration' });
        }
        if (fluRows.length) {
            plan.push({ code: 'G0008', units: 1, reason: 'Medicare — Influenza vaccine administration' });
        }
        if (pneumoRows.length) {
            plan.push({ code: 'G0009', units: 1, reason: 'Medicare — Pneumococcal vaccine administration' });
        }
        if (hepbRows.length) {
            plan.push({ code: 'G0010', units: 1, reason: 'Medicare — Hepatitis B vaccine administration (high/intermediate risk)' });
        }

        if (otherVaccineRows.length) {
            const vaccineCount = otherVaccineRows.length;
            // Adult admin codes from age 19; 90460/90461 for 18 and under.
            if (age != null && age >= 19) {
                plan.push({ code: '90471', units: 1, reason: `${vaccineCount} vaccine(s) — first/only vaccine administered` });
                if (vaccineCount > 1) {
                    plan.push({ code: '90472', units: vaccineCount - 1, reason: `${vaccineCount} vaccine(s) — each additional vaccine` });
                }
            } else if (age != null) {
                // Every vaccine = 1 component: 90460 x vaccine count, never 90461.
                plan.push({ code: '90460', units: vaccineCount, reason: `${vaccineCount} vaccine(s) — 1 component each` });
            }
        }

        return plan;
    }

    // Same selector set the working ICD script uses for eCW's bootbox confirm dialog.
    function clickAnyYesButton() {
        const yesBtn =
            document.querySelector('button[data-bb-handler="Yes"].btn-yes') ||
            document.querySelector('#balloon-alertMessage-tpl-yes') ||
            document.querySelector('.bootbox .btn-primary') ||
            Array.from(document.querySelectorAll('button, a')).find(
                b => b.offsetParent !== null && ['yes', 'delete'].includes(b.textContent.trim().toLowerCase())
            );
        if (yesBtn) { yesBtn.click(); return true; }
        return false;
    }

    function waitUntilGoneCPT(getter, timeout, callback) {
        const start = Date.now();
        const timer = setInterval(() => {
            if (!getter()) { clearInterval(timer); setTimeout(() => callback(true), 200); return; }
            if (Date.now() - start > timeout) { clearInterval(timer); callback(false); }
        }, 100);
    }

    // ── Fast delete ─────────────────────────────────────────────────
    // Deletes Billing ICD/CPT rows through eCW's own functions instead of
    // clicking the trash icon and waiting for the confirm balloon
    // (verified on live charts):
    //   ICD: scope.removeData(index, 'icd', null, true) — 4th arg is eCW's
    //        own deleteWithoutConfirming flag (same path as "Delete").
    //   CPT: pnBillingService.deleteCpt(encounterId, cptId, billingId) —
    //        the server call eCW's removeCpt makes; the row is then removed
    //        from the grid by identity/id (never by a stale index). If the
    //        service isn't reachable, scope.removeCpt(index) is used.
    // Safety:
    //  - Every row is mapped to eCW's own data and the code must match
    //    exactly; otherwise the old click delete is used, unchanged.
    //  - Never falls back to clicking after a fast call was sent, so
    //    nothing is deleted twice.
    //  - If eCW ever leaves an ICD removal pending (no answer in time),
    //    ICD fast delete switches itself off for the rest of the page so a
    //    late removal can't hit a shifted row; the click delete is used.
    // Console: smcFastDelete.disable() / .enable() / .isEnabled()
    const FAST_DELETE_KEY = 'smc_parkchester_fast_delete_enabled';
    let fastDeleteIcdStuck = false;
    function isFastDeleteEnabled() {
        try { return localStorage.getItem(FAST_DELETE_KEY) !== '0'; } catch (e) { return true; }
    }
    window.smcFastDelete = {
        enable: () => { try { localStorage.setItem(FAST_DELETE_KEY, '1'); } catch (e) {} fastDeleteIcdStuck = false; return 'fast delete ON'; },
        disable: () => { try { localStorage.setItem(FAST_DELETE_KEY, '0'); } catch (e) {} return 'fast delete OFF (old click-and-confirm delete)'; },
        isEnabled: isFastDeleteEnabled
    };

    function getBillingServiceForDelete() {
        try {
            const svc = window.angular.element(document.querySelector('#billingBtn1')).injector().get('pnBillingService');
            return svc && typeof svc.deleteCpt === 'function' ? svc : null;
        } catch (e) { return null; }
    }

    function fastDeleteDigest(scope) {
        try { if (!scope.$root.$$phase) scope.$apply(); else scope.$applyAsync(); }
        catch (e) { try { scope.$applyAsync(); } catch (_) {} }
    }

    // Removes deleted CPT objects from eCW's grid data by identity or id.
    function fastDeleteRemoveCptObjs(scope, objs) {
        const ids = new Set(objs.map(o => String(o.id)));
        for (let i = scope.cptData.length - 1; i >= 0; i--) {
            const o = scope.cptData[i];
            if (o && (objs.includes(o) || ids.has(String(o.id)))) scope.cptData.splice(i, 1);
        }
    }

    function fastDeleteBillingRow(kind, row, delBtn) {
        if (!isFastDeleteEnabled() || !row) return null;
        const isIcd = kind === 'icd';
        if (isIcd && fastDeleteIcdStuck) return null;
        const rowText = (row.querySelector(isIcd ? 'td:nth-child(3)' : 'td:nth-child(2)')?.textContent || '').trim();
        if (!rowText) return null;
        if (delBtn && (delBtn.classList.contains('disabledDeleteButton') || delBtn.classList.contains('per'))) return null;

        let scope, rowScope;
        try { scope = getBillingScopeForInjection(); } catch (e) { return null; }
        if (!Array.isArray(isIcd ? scope.icdData : scope.cptData)) return null;
        if (isIcd && (typeof scope.removeData !== 'function' || (scope.elements && scope.elements.cmdDeleteAsmt === false))) return null;
        try { rowScope = window.angular.element(row).scope(); } catch (e) { return null; }
        const index = rowScope && typeof rowScope.$index === 'number' ? rowScope.$index : -1;
        const list = isIcd ? scope.icdData : scope.cptData;
        const item = index >= 0 ? list[index] : null;
        if (!item) return null;
        const itemCode = String((isIcd ? item.medicalcode : item.code) || '').trim();
        if (isIcd ? itemCode.toUpperCase() !== rowText.toUpperCase() : itemCode !== rowText) return null;
        if (isIcd) {
            try {
                if (scope.isIMOLexicalDisplay && typeof scope.isLexicalDiagnosis === 'function' && scope.isLexicalDiagnosis(item)) return null;
            } catch (e) { return null; }
        }

        const gridSel = isIcd ? '#billingTbl2 tbody tr' : '#billingTbl4 tbody tr';
        const cellSel = isIcd ? 'td:nth-child(3)' : 'td:nth-child(2)';
        const countNow = () => Array.from(document.querySelectorAll(gridSel))
            .filter(r => (r.querySelector(cellSel)?.textContent || '').trim() === rowText).length;
        const before = countNow();

        // ---- CPT ----
        if (!isIcd) {
            const svc = getBillingServiceForDelete();
            const hasId = item.id !== undefined && item.id !== null && item.id !== '';
            if (svc && hasId && scope.encounterId) {
                const billingId = item.billingid !== undefined ? parseInt(item.billingid, 10) : 0;
                return new Promise(resolve => {
                    let settled = false;
                    const finish = ok => { if (!settled) { settled = true; resolve(ok); } };
                    const timer = setTimeout(() => {
                        console.warn(`SmartCoder fast delete: CPT ${rowText} — no server answer after 8000 ms`);
                        finish(false);
                    }, 8000);
                    let req;
                    try { req = Promise.resolve(svc.deleteCpt(scope.encounterId, item.id, billingId)); }
                    catch (e) { clearTimeout(timer); console.warn(`SmartCoder fast delete: CPT ${rowText} threw`, e); finish(false); return; }
                    req.then(() => {
                        // Removed by identity/id even if the answer is late.
                        fastDeleteRemoveCptObjs(scope, [item]);
                        fastDeleteDigest(scope);
                        clearTimeout(timer);
                        setTimeout(() => finish(countNow() < before || !scope.cptData.includes(item)), 150);
                    }, err => {
                        clearTimeout(timer);
                        console.warn(`SmartCoder fast delete: server refused CPT ${rowText}`, err);
                        finish(false);
                    });
                });
            }
            if (typeof scope.removeCpt !== 'function') return null;
            try { scope.removeCpt(index); }
            catch (e) { console.warn(`SmartCoder fast delete: CPT ${rowText} threw — using the normal delete`, e); return null; }
            fastDeleteDigest(scope);
        } else {
            // ---- ICD ----
            try { scope.removeData(index, 'icd', null, true); }
            catch (e) {
                console.warn(`SmartCoder fast delete: ICD ${rowText} threw — using the normal delete`, e);
                if (scope.icdData.includes(item)) return null;
            }
            fastDeleteDigest(scope);
        }

        const timeoutMs = isIcd ? 4000 : 8000;
        return new Promise(resolve => {
            const start = Date.now();
            const timer = setInterval(() => {
                if (countNow() < before) {
                    clearInterval(timer);
                    setTimeout(() => resolve(true), 150); // let the grid settle
                    return;
                }
                if (Date.now() - start > timeoutMs) {
                    clearInterval(timer);
                    if (isIcd && scope.icdData.includes(item)) fastDeleteIcdStuck = true;
                    console.warn(`SmartCoder fast delete: ${kind.toUpperCase()} ${rowText} still on the grid after ${timeoutMs} ms`);
                    resolve(false);
                }
            }, 50);
        });
    }

    // ── Batch delete (Start Action) ─────────────────────────────────
    //  1. CPTs: every server delete is sent at the same time through
    //     pnBillingService.deleteCpt; deleted rows are removed from the
    //     grid by identity/id. A CPT is only batched when its captured row
    //     maps exactly to eCW's own data for that code.
    //  2. ICDs: removeData(index,'icd',null,true), highest index first so
    //     nothing shifts. Like the one-by-one delete, each item removes the
    //     FIRST remaining row with that code; duplicate cleanup items
    //     (item.dup) never remove the last copy.
    //  3. One Angular refresh at the end, then a bounce-back check: any
    //     ICD that came back goes to the one-by-one retry.
    // Returns Map(item -> result) for handled items, or null when switched
    // off / eCW functions missing (whole old path). Items not in the map
    // use the old one-by-one delete.
    async function batchDeleteBillingCodes(items) {
        if (!isFastDeleteEnabled() || !Array.isArray(items) || !items.length) return null;
        let scope;
        try { scope = getBillingScopeForInjection(); } catch (e) { return null; }
        if (!Array.isArray(scope.icdData) || !Array.isArray(scope.cptData)) return null;
        const billingService = getBillingServiceForDelete();
        const canBatchCpt = !!billingService && !!scope.encounterId;
        const canBatchIcd = typeof scope.removeData === 'function' && !fastDeleteIcdStuck &&
            !(scope.elements && scope.elements.cmdDeleteAsmt === false);

        const results = new Map();
        const norm = v => String(v || '').trim().toUpperCase();
        const rowIndexOf = row => {
            try { const rs = row && document.body.contains(row) ? window.angular.element(row).scope() : null; return rs && typeof rs.$index === 'number' ? rs.$index : -1; }
            catch (e) { return -1; }
        };
        const icdLexical = obj => {
            try { return !!(scope.isIMOLexicalDisplay && typeof scope.isLexicalDiagnosis === 'function' && scope.isLexicalDiagnosis(obj)); }
            catch (e) { return true; }
        };

        const cptPicks = [], icdPicks = [], usedObjs = new Set();
        for (const item of items) {
            if (item.kind === 'icd') {
                if (!canBatchIcd) continue;
                const want = norm(item.code);
                const free = scope.icdData.filter(o => o && norm(o.medicalcode) === want && !usedObjs.has(o));
                if (!free.length) continue; // old path decides
                if (item.dup && free.length < 2) { results.set(item, { ok: true, skipped: true, batch: true }); continue; }
                const obj = free[0]; // first remaining row, same as the one-by-one delete
                if (icdLexical(obj)) continue;
                usedObjs.add(obj);
                icdPicks.push({ item, obj });
            } else {
                const want = String(item.code || '').trim();
                const idx = rowIndexOf(item.row);
                const obj = idx >= 0 ? scope.cptData[idx] : null;
                if (!obj || String(obj.code || '').trim() !== want || usedObjs.has(obj)) continue;
                const delBtn = item.row.querySelector('button, i.blue-delete, .blue-delete');
                if (delBtn && (delBtn.classList.contains('disabledDeleteButton') || delBtn.classList.contains('per'))) {
                    results.set(item, { ok: false, blocked: true, batch: true });
                    continue;
                }
                if (!canBatchCpt || obj.id === undefined || obj.id === null || obj.id === '') continue;
                usedObjs.add(obj);
                cptPicks.push({ item, obj });
            }
        }
        if (!cptPicks.length && !icdPicks.length) return results;

        // ---- 1. CPTs: parallel server deletes ----
        if (cptPicks.length) {
            const settled = await Promise.allSettled(cptPicks.map(p => {
                const billingId = p.obj.billingid !== undefined ? parseInt(p.obj.billingid, 10) : 0;
                return Promise.resolve(billingService.deleteCpt(scope.encounterId, p.obj.id, billingId));
            }));
            const deleted = [];
            settled.forEach((r, k) => {
                const p = cptPicks[k];
                if (r.status === 'fulfilled') { deleted.push(p.obj); results.set(p.item, { ok: true, batch: true }); }
                else {
                    console.warn(`SmartCoder batch delete: server refused CPT ${p.obj.code}`, r.reason);
                    results.set(p.item, { ok: false, batch: true });
                }
            });
            if (deleted.length) fastDeleteRemoveCptObjs(scope, deleted);
        }

        // ---- 2. ICDs: highest index first ----
        icdPicks.sort((a, b) => scope.icdData.indexOf(b.obj) - scope.icdData.indexOf(a.obj));
        for (const p of icdPicks) {
            if (fastDeleteIcdStuck) break; // remaining ones -> click delete
            const index = scope.icdData.indexOf(p.obj);
            if (index < 0) { results.set(p.item, { ok: true, batch: true }); continue; }
            try { scope.removeData(index, 'icd', null, true); }
            catch (e) {
                console.warn(`SmartCoder batch delete: ICD ${p.obj.medicalcode} threw`, e);
                if (scope.icdData.includes(p.obj)) continue; // untouched -> one-by-one
            }
            if (scope.icdData.includes(p.obj)) {
                // eCW removed it asynchronously — wait so nothing shifts.
                const start = Date.now();
                while (scope.icdData.includes(p.obj) && Date.now() - start < 8000) await new Promise(r => setTimeout(r, 25));
                if (scope.icdData.includes(p.obj)) {
                    // Still pending: stop ICD fast delete for this page and
                    // report it as failed (no second delete is sent for it).
                    fastDeleteIcdStuck = true;
                    console.warn(`SmartCoder batch delete: ICD ${p.obj.medicalcode} removal still pending — ICD fast delete switched off for this page`);
                    results.set(p.item, { ok: false, batch: true });
                    continue;
                }
            }
            results.set(p.item, { ok: true, batch: true });
        }

        // ---- 3. one refresh + bounce-back check ----
        fastDeleteDigest(scope);
        await new Promise(r => setTimeout(r, 300));
        for (const p of icdPicks) {
            const res = results.get(p.item);
            if (res && res.ok && scope.icdData.includes(p.obj)) results.delete(p.item); // came back -> retry one-by-one
        }
        return results;
    }

    // Deletion mechanism ported directly from the verified, working
    // Auto_link_for_GetWell script — same selectors, same confirm-dialog
    // handling, same "wait until gone" polling, for both the CPT grid and
    // (newly, for the quick-action cleanup below) the ICD grid.
    function deleteOneCPTRow(row, expectedCode, callback) {
        if (!row || !document.body.contains(row)) { callback({ ok: true }); return; }

        // eCW's ng-repeat uses "track by $index" — if the grid changed since
        // this row reference was captured, Angular can silently reuse this
        // same DOM node for a DIFFERENT CPT row. Re-verify it still holds
        // the code we actually mean to delete before touching anything; if
        // not, re-find the right row by code instead of deleting whatever's
        // sitting here now.
        let actualCode = row.querySelector('td:nth-child(2)')?.textContent.trim();
        if (expectedCode && actualCode && actualCode.toUpperCase() !== expectedCode.toUpperCase()) {
            const freshRow = getCPTRowByCode(expectedCode);
            if (!freshRow) { callback({ ok: false, mismatched: true }); return; }
            row = freshRow;
        }

        const code = row.querySelector('td:nth-child(2)')?.textContent.trim();
        const delBtn = row.querySelector('button, i.blue-delete, .blue-delete');
        if (!delBtn) { callback({ ok: false }); return; }

        // Disabled via ng-class when cptMappedInPT==='true' (mapped/tracked
        // elsewhere in eCW) — clicking does nothing, no confirm dialog ever
        // appears. Fail immediately instead of waiting out a timeout.
        if (delBtn.classList.contains('disabledDeleteButton') || delBtn.classList.contains('per')) {
            callback({ ok: false, blocked: true });
            return;
        }

        // 2.07: fast delete through eCW's removeCpt (no confirm click).
        const fastCpt = fastDeleteBillingRow('cpt', row, delBtn);
        if (fastCpt) { fastCpt.then(ok => callback({ ok, fast: true })); return; }

        // If a confirm dialog from a PREVIOUS delete is still sitting open
        // (its poll window ran out before eCW finished rendering it), its
        // backdrop blocks every click on the page — including the one
        // we're about to make — which is exactly what "stuck" looks like.
        // Clear it first (best-effort, harmless no-op if nothing's open).
        clickAnyYesButton();

        delBtn.click();
        const start = Date.now();
        const confirmTimer = setInterval(() => {
            if (clickAnyYesButton()) {
                clearInterval(confirmTimer);
                waitUntilGoneCPT(() => {
                    return getCPTRows().find(r =>
                        r.querySelector('td:nth-child(2)')?.textContent.trim() === code
                    );
                }, 6000, (gone) => callback({ ok: gone }));
                return;
            }
            if (Date.now() - start > 6000) {
                clearInterval(confirmTimer);
                callback({ ok: false });
            }
        }, 100);
    }

    function deleteOneICDRow(row, expectedCode, callback) {
        if (!row || !document.body.contains(row)) {
            // BUG FIX: a detached/stale row reference does NOT mean the
            // ICD is already gone — it usually means Angular re-rendered
            // the grid (e.g. an earlier CPT/ICD delete in this same
            // applyAnalysis batch caused a re-render), leaving our
            // captured DOM node orphaned while the ICD is still sitting
            // on the chart under a NEW row node. Report success without
            // deleting only if the code is genuinely not there anymore in
            // the CURRENT grid.
            if (expectedCode) {
                const entry = getICDRows().find(r => r.code.toUpperCase() === expectedCode.toUpperCase());
                if (entry) { row = entry.row; }
                else { callback(true); return; }
            } else {
                callback(true);
                return;
            }
        }

        // Same reuse risk as the CPT grid — re-verify before deleting.
        let actualCode = row.querySelector('td:nth-child(3)')?.textContent.trim();
        if (expectedCode && actualCode && actualCode.toUpperCase() !== expectedCode.toUpperCase()) {
            const entry = getICDRows().find(r => r.code.toUpperCase() === expectedCode.toUpperCase());
            if (!entry) { callback(false); return; }
            row = entry.row;
        }

        const code = row.querySelector('td:nth-child(3)')?.textContent.trim();
        const delBtn = row.querySelector('button, i.blue-delete, .blue-delete');
        if (!delBtn) { callback(false); return; }

        // 2.07: fast delete through eCW's removeData(index,'icd',_,true).
        const fastIcd = fastDeleteBillingRow('icd', row, delBtn);
        if (fastIcd) { fastIcd.then(ok => callback(ok)); return; }

        // If a confirm dialog from a PREVIOUS delete is still sitting open
        // (its poll window ran out before eCW finished rendering it), its
        // backdrop blocks every click on the page — including the one
        // we're about to make — which is exactly what "stuck" looks like.
        // Clear it first (best-effort, harmless no-op if nothing's open).
        clickAnyYesButton();

        delBtn.click();
        const start = Date.now();
        const confirmTimer = setInterval(() => {
            if (clickAnyYesButton()) {
                clearInterval(confirmTimer);
                waitUntilGoneCPT(() => {
                    return getICDRows().find(r => r.code === code);
                }, 6000, callback);
                return;
            }
            if (Date.now() - start > 6000) {
                clearInterval(confirmTimer);
                callback(false);
            }
        }, 100);
    }

    // Some ICD deletes visually succeed (row vanishes, confirm click
    // worked) but bounce back a moment later — eCW's backend hadn't
    // actually committed the delete yet when something else (usually the
    // next add/delete in the same run) touched the grid and it
    // re-rendered from a not-yet-updated list. Retry the delete itself a
    // few times with an increasing settle wait after each attempt,
    // re-reading the row fresh each time (never reusing a stale DOM
    // reference across attempts).
    async function deleteICDRowWithRetry(code, maxAttempts = 4) {
        for (let attempt = 1; attempt <= maxAttempts; attempt++) {
            const entry = getICDRows().find(r => r.code.toUpperCase() === code.toUpperCase());
            if (!entry) return { ok: true }; // already gone (or never there)

            const clicked = await new Promise(resolve => deleteOneICDRow(entry.row, code, resolve));
            if (!clicked) {
                await new Promise(r => setTimeout(r, 500));
                continue;
            }

            // Fast path: deleteOneICDRow already waited for the row to
            // leave the DOM, so a normal, working delete confirms and
            // returns here immediately — no added delay. Only a code that
            // ACTUALLY bounces back pays an extra wait, and only on the
            // retry after that happens (900ms, 1600ms, 2300ms), giving
            // eCW's backend a little more time to commit before checking
            // again.
            if (!findICDRowByCodeFast(code)) return { ok: true };
            if (attempt < maxAttempts) await new Promise(r => setTimeout(r, 200 + attempt * 700));
            // Still there (or back) — loop and try again.
        }
        return { ok: false };
    }

    // Deletes any of the given ICD codes that are currently on the grid.
    // Used by the quick-action buttons to clean up codes that belong to a
    // *different* quick action (e.g. Preventive's Z00.01/Z00.121 shouldn't
    // linger after running Preventive Counseling instead).
    async function deleteICDCodesByCode(codes) {
        for (const code of codes) {
            const entry = getICDRows().find(r => r.code.toUpperCase() === code.toUpperCase());
            if (!entry) continue;
            await new Promise(resolve => deleteOneICDRow(entry.row, code, resolve));
        }
    }

    // Deletes any of the given CPT codes that are currently on the grid.
    // Same purpose as deleteICDCodesByCode above, for the CPT side (e.g.
    // Preventive Counseling's 99401 shouldn't linger after running
    // Preventive instead).
    async function deleteCPTCodesByCode(codes) {
        for (const code of codes) {
            const row = getCPTRowByCode(code);
            if (!row) continue;
            await new Promise(resolve => deleteOneCPTRow(row, code, resolve));
        }
    }

    // Mutual exclusivity across the 4 quick actions (PV/P-C/SM/OB): only
    // one's bundle should be on the chart at a time. Call with the action
    // that's currently running ('pv'/'pc'/'sm'/'ob') — clears the OTHER
    // three's bundles, never the diagnosis codes that stand on their own:
    //  - PV bundle:  993xx E&M + Medicare AWV G-codes + Z00.01/Z00.121,
    //                plus Z71.3/Z71.82/Z71.89 (shared with P/C below).
    //  - P/C bundle: 99401 (Z71.3/82/89 already covered above, since PV
    //                and P/C use the exact same counseling Z-codes).
    //  - SM bundle:  99406 ONLY — never F17.210 (that's a real diagnosis).
    //  - OB bundle:  G0447 ONLY — never E66.9 (a real diagnosis).
    // BMI (Z68.xx): PV and OB both need it, so it's left alone when either
    // of those is the one running. P/C and SM don't use BMI at all, so
    // when either of THOSE runs, any leftover Z68.xx (from a prior PV/OB
    // run) gets cleared too.
    async function deleteAllBMIZ68Codes() {
        let entry;
        while ((entry = getICDRows().find(r => /^Z68\./i.test(r.code)))) {
            await new Promise(resolve => deleteOneICDRow(entry.row, entry.code, resolve));
        }
    }

    async function clearOtherQuickActionBundles(current) {
        if (current !== 'pv') {
            await deleteCPTCodesByCode(ALL_PREVENTIVE_EM_CODES);
            await deleteCPTCodesByCode(MEDICARE_AWV_CODES);
            await deleteICDCodesByCode(["Z00.01", "Z00.121", "Z00.00", "Z00.129"]);
        }
        if (current !== 'pv' && current !== 'pc') {
            await deleteICDCodesByCode(["Z71.3", "Z71.82", "Z71.89"]);
        }
        if (current !== 'pc') {
            await deleteCPTCodesByCode(["99401"]);
        }
        if (current !== 'sm') {
            await deleteCPTCodesByCode(["99406"]);
        }
        if (current !== 'ob') {
            await deleteCPTCodesByCode(["G0447"]);
        }
        if (current !== 'pv' && current !== 'ob') {
            await deleteAllBMIZ68Codes();
        }
    }

    // The visible #CPTCode box (eCW's markup can have more than one element
    // sharing this id — pick the one that's actually visible/usable).
    function getCPTSearchInput() {
        const inputs = Array.from(document.querySelectorAll(CONFIG.CPT_INPUT_SELECTOR));
        return inputs.find(i => i.offsetParent !== null) || inputs[0];
    }

    // Mirrors waitForSuggestion() from the working ICD script: the real
    // clickable element is the <a id="...AutoSuggest-tplLink..."> wrapping the
    // code span inside #cptmaintable, not the bare span.
    function waitForCPTSuggestion(code, timeoutMs) {
        return new Promise(resolve => {
            const start = Date.now();
            const check = () => {
                const links = document.querySelectorAll('#cptmaintable a[id*="AutoSuggest-tplLink"]');
                let match = Array.from(links).find(a => {
                    const span = a.querySelector(CONFIG.DROPDOWN_ITEM_SELECTOR) || a.querySelector('span');
                    return span && span.textContent.trim() === code;
                });
                if (!match) {
                    // fallback: bare span match, walk up to the nearest <a> if present
                    const span = Array.from(document.querySelectorAll(CONFIG.DROPDOWN_ITEM_SELECTOR))
                        .find(s => s.textContent.trim() === code);
                    if (span) match = span.closest('a') || span;
                }
                if (match) return resolve(match);
                if (Date.now() - start > timeoutMs) return resolve(null);
                setTimeout(check, 120);
            };
            check();
        });
    }

    function waitForCPTRowAppear(code, timeoutMs) {
        return new Promise(resolve => {
            const start = Date.now();
            const timer = setInterval(() => {
                if (getCPTRowByCode(code)) { clearInterval(timer); resolve(true); return; }
                if (Date.now() - start > timeoutMs) { clearInterval(timer); resolve(false); }
            }, 100);
        });
    }

    async function addSingleCPTViaSearch(code) {
        if (getCPTRowByCode(code)) return { ok: true, message: 'Already present' };

        // A confirm dialog left open from an earlier delete blocks every
        // click on the page, including typing into the search box below.
        clickAnyYesButton();

        const input = getCPTSearchInput();
        if (!input) return { ok: false, message: 'CPT search box not found/visible' };

        input.focus();
        input.value = code;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        // autocompleteData is bound to ng-keyup, so a real keyup event is required
        input.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: code.slice(-1) }));

        const suggestion = await waitForCPTSuggestion(code, CONFIG.DROPDOWN_TIMEOUT_MS);
        if (!suggestion) return { ok: false, message: 'No autosuggest match found' };

        suggestion.click();
        // small settle delay so eCW finishes inserting the row before we check
        await new Promise(r => setTimeout(r, CONFIG.SEARCH_WAIT_MS));

        const appeared = await waitForCPTRowAppear(code, 3000);
        return { ok: appeared, message: appeared ? null : 'Selected but not confirmed in grid' };
    }

    // Current-medication rules removed entirely (not used).

    function computeAnalysis() {
        const text = getEncounterText();
        const insurance = parseInsuranceFromPage(text);
        const bp = snapshotExtract(text, /BP:\s*(\d{2,3}\s*\/\s*\d{2,3})/i).replace(/\s+/g, ''); // 1.10: "123 /88" allowed
        const bmi = snapshotExtract(text, /BMI:\s*(\d{1,3}(?:\.\d{1,2})?)/i);
        const bmiPercentile = snapshotExtract(text, /BMI\s*%:\s*(\d{1,3}(?:\.\d{1,2})?)\s*%/i);
        const age = getAgeAtDOS(text) ?? 0;
        const gender = getGenderFromDOM();

        // Insurance sometimes renders as "Health First" (with a space) instead
        // of "Healthfirst" as one word — treat both as the same payer for
        // the Healthfirst-specific coding rules below.
        const isHealthfirst = !!insurance && /^health[\s-]*first\b/i.test(insurance.trim());
        const isMedicareInsurance = !!insurance && /^medicare\b/i.test(insurance.trim());

        const flags = extractClinicalFlags(text);
        let { hasDep, hasAlc } = flags;
        const { hasTob, hasSocialNeeds } = flags;
        // Parkchester 1.07: depression/alcohol screening only when dated today and
        // not already billed this year (see pkAnnualScreeningGate).
        // 1.14: the depression RESULT code (G8510/G8431 + Z13.31) no longer needs a
        // date — only the annual code (G0444/3725F) does (see below).
        const pkScreenGate = pkAnnualScreeningGate(text, flags.socText);
        if (!pkScreenGate.alc.ok) hasAlc = null;

        // Raw CPT codes currently on the chart — read early so preventive
        // detection, the age-based correction-only codes, and the
        // 90686/90688→90656 swap can all see what's already there.
        const rawCPTCodesNow = getCPTRows()
            .map(r => (r.querySelector('td:nth-child(2)')?.textContent.trim() || '').toUpperCase())
            .filter(Boolean);
        const rawCPTCodeSet = new Set(rawCPTCodesNow);

        // Televisit is determined the same way isTelevisitNow(text) does
        // for the quick-action buttons (98012 CPT present, or "televisit"
        // mentioned in the HPI). Computed early because it also gates
        // whether any Preventive/Preventive-Counseling bundle (CPT +
        // linked ICDs) is allowed to remain on the chart below.
        const isTelevisitNote = pkIsTeleVisitType(); // Parkchester 1.08: visit type contains "tele"

        // Single source of truth for whether each of the 4 quick-action
        // buttons (PV/PC/SM/OB) is currently allowed to fire — same
        // function that fades/enables them in the floating panel. Reusing
        // it here means "button faded" and "code gets cleaned off the
        // chart" can never drift apart: whatever reason disables a button
        // (already billed this year/30 days, wrong insurance, no chronic
        // dx, not a confirmed smoker, BMI doesn't qualify, new patient,
        // televisit, etc.) also disqualifies that bundle's codes from
        // staying on THIS chart.
        const gating = computeQuickActionGating(insurance, flags, text);

        // Whether a preventive visit code is on this chart — several
        // other rules below (G0444/G0442, BMI CPTs) are gated on this.
        const PREVENTIVE_VISIT_CODES = new Set([
            '99381', '99382', '99383', '99384', '99385', '99386', '99387',
            '99391', '99392', '99393', '99394', '99395', '99396', '99397',
            'G0438', 'G0439'
        ]);
        const hasPreventiveVisitRaw = rawCPTCodesNow.some(c => PREVENTIVE_VISIT_CODES.has(c));
        // If the PV button is faded (for ANY reason — already billed this
        // year, televisit, etc.) an already-present preventive code no
        // longer counts for downstream bundle logic; the code itself is
        // deleted below, right alongside its linked ICDs.
        // Parkchester 1.11: no preventive code yet, Preventive allowed for this
        // visit (gating: visit type, once/year, vitals, not televisit) and the
        // CC or HPI says preventive / annual well / annual physical / well
        // visit -> the Preventive bundle is proposed in this Analyze run, and
        // every Preventive-dependent rule below treats the visit as Preventive.
        const pkPreventiveSuggestion = (() => {
            if (hasPreventiveVisitRaw || gating.pv.disabled || age == null || age <= 0) return null;
            const histApi = window.__ecwPatientHistory;
            if (!histApi || !histApi.getData || (histApi.isLoading && histApi.isLoading())) return null; // new/established unknown yet
            const cc = getChiefComplaintTextFast(text);
            const hpiM = text.match(/\bHPI\s*:([\s\S]*?)(?=\n\s*(?:ROS|Review of Systems|Medical History|Surgical History|Family History|Social History|Objective|Vitals|Examination|Physical Examination|Assessment)\s*:|$)/i);
            const hpi = (hpiM ? hpiM[1] : '').replace(/\*\s*CPE\s+VISIT\s*:[^*\n]*/gi, ' ');
            const re = /\bCPE\b|\bannual\s+(?:physical\s+)?check[\s-]?up\b|\bpreventive\b|\bannual\s+(?:well|physical|check[\s-]?up)\b|\bannual\s+(?:exam|visit)\b(?!\s*:?\s*\d)|\bwell(?:ness)?\s+(?:visit|exam|check)\b|\bcomplete\s+physical\b/i;
            const m = (cc + '\n' + hpi).match(re);
            if (!m) return null;
            const established = isEstablishedPatient();
            const awv = isVNSChoiceIns(insurance) || isAnyMedicareIns(insurance);
            const code = awv ? (established ? 'G0439' : 'G0438') : mapAgeToPreventiveCPT(age, established);
            return code ? { code, established, awv, phrase: m[0] } : null;
        })();
        const hasPreventiveVisit = (hasPreventiveVisitRaw || !!pkPreventiveSuggestion) && !gating.pv.disabled;

        // ---- Quick-action gating cleanup ----
        // Whenever PV/PC/SM/OB is faded, delete that bundle's own CPT code
        // if it's already sitting on the chart. Linked ICDs (Z00.01/
        // Z00.121, Z71.3/Z71.82/Z71.89, BMI Z68.xx) are handled further
        // down by the existing hasPreventiveVisit/has99401ForZ71/
        // hasObesityCPTForBMI-driven logic, which now folds this gating in
        // too — so a faded button cascades into ICDs automatically without
        // duplicating the "still needed?" rules here.
        // Collected here (before `toDelete` exists yet below) and merged in
        // once `toDelete` is declared.
        const gatedBundleCPTDeletes = [];
        function deleteBundleCPTIfPresent(codes, reason) {
            getCPTRows().forEach(r => {
                const code = (r.querySelector('td:nth-child(2)')?.textContent.trim() || '').toUpperCase();
                if (codes.includes(code) && !gatedBundleCPTDeletes.some(d => d.code === code)) {
                    gatedBundleCPTDeletes.push({ code, row: r, kind: 'cpt', reason });
                }
            });
        }
        if (gating.pv.disabled) {
            deleteBundleCPTIfPresent([...PREVENTIVE_VISIT_CODES], `Preventive not applicable — ${gating.pv.title}`);
        }
        if (gating.pc.disabled) {
            deleteBundleCPTIfPresent(['99401'], `Preventive Counseling not applicable — ${gating.pc.title}`);
        }
        if (gating.sm.disabled) {
            deleteBundleCPTIfPresent(['99406'], `Smoking Counseling not applicable — ${gating.sm.title}`);
        }
        if (gating.ob.disabled) {
            deleteBundleCPTIfPresent(['G0447'], `Obesity Counseling not applicable — ${gating.ob.title}`);
        }

        const desired = new Map(); // code -> reason

        // Pap smear (Q0091/G0101), Advance Care (99497), TCM/Post-Hosp
        // (99495/99496) — no counseling code may coexist with these, and
        // (per the block below) none of the three block Weekend either.
        const HIGH_LEVEL_BLOCKING_CODES = ['Q0091', 'G0101', '99497', '99495', '99496'];
        const hasHighLevelCode = HIGH_LEVEL_BLOCKING_CODES.some(c => rawCPTCodesNow.includes(c));

        // ---- Weekend rule: CPT 99051 is desired only when the Weekend
        // toggle is on AND none of the blocking conditions below are met.
        // Blocked by: any 9-series CPT code already on the chart except
        // 99000 (blood draw) and the regular office-visit E&M codes
        // (OFFICE_VISIT_EM_CODES — every visit has one of these, so they
        // were wrongly blocking 99051 on every chart before this fix);
        // the Medicare AWV G-codes; G0447 (Obesity); a televisit (98012
        // present, or "televisit" in the HPI — same detection this file
        // already uses elsewhere, see the isTelevisitNote note near the
        // office-visit E&M rule); the insurance being part of the full
        // United Healthcare family (now via isUHCInsurance() — see its
        // v1.65 changelog entry; previously this rule used its own
        // narrower inline regex covering only UMR/Oxford, kept separate
        // by design, but isUHCInsurance() is now a strict superset of
        // that regex so reusing it here only adds coverage, never removes
        // any); or one of the high-level codes above being present.
        // Analyze/Apply decides this, not the toggle itself — flipping the
        // toggle just changes what the next Analyze run will propose. ----
        const isUHCFamilyForWeekend = isUHCInsurance(insurance);
        if (isWeekendEnabled()) {
            const isTelevisitForWeekend = pkIsTeleVisitType(); // Parkchester 1.08
            const has9CodeExceptExempt = rawCPTCodesNow.some(c =>
                /^9/.test(c) && c !== '99000' && c !== '99051' && !OFFICE_VISIT_EM_CODES.includes(c));
            const weekendBlocked = has9CodeExceptExempt ||
                MEDICARE_AWV_CODES.some(c => rawCPTCodeSet.has(c)) ||
                rawCPTCodeSet.has('G0447') ||
                rawCPTCodeSet.has('99406') ||
                isTelevisitForWeekend ||
                /well[s-]*care/i.test(insurance || '') || // Wellcare: no 99051
                isUHCFamilyForWeekend ||
                hasHighLevelCode;
            if (!weekendBlocked) desired.set('99051', 'Weekend/holiday visit, no blocking code or televisit present');
        }

        // ---- BMI: CPTs only added when a preventive visit is present.
        // Adults (18+): G8417/G8418/G8420 from raw BMI thresholds.
        // Under 18: BMI-for-age percentile, not raw BMI. Preferred source
        // is a documented "BMI %:" percentile in the note; if that's not
        // there, falls back to an already-present Z68.51-Z68.54 ICD code. ----
        const PEDIATRIC_BMI_Z_TO_GCODE = { 'Z68.51': 'G8418', 'Z68.52': 'G8420', 'Z68.53': 'G8417', 'Z68.54': 'G8417' };
        function pediatricZ68FromPercentile(pct) {
            if (pct == null || isNaN(pct)) return null;
            if (pct < 5) return 'Z68.51';
            if (pct < 85) return 'Z68.52';
            if (pct < 95) return 'Z68.53';
            return 'Z68.54';
        }
        // Computed independently of hasPreventiveVisit — the ICD
        // correction below (delete a wrong Z68.xx) must fire regardless
        // of preventive status, same as the adult flow. Only the CPT
        // G-code add is gated on hasPreventiveVisit.
        let correctZ68Ped = null;
        if ((bmi || bmiPercentile) && age != null && age < 18) {
            correctZ68Ped = pediatricZ68FromPercentile(parseFloat(bmiPercentile));
            if (!correctZ68Ped) {
                const pedZ68Row = getICDRows().find(r => PEDIATRIC_BMI_Z_TO_GCODE[r.code.toUpperCase()]);
                if (pedZ68Row) correctZ68Ped = pedZ68Row.code.toUpperCase();
            }
        }
        // Parkchester 1.10: BMI CPTs (3008F + G8417/G8418/G8420) on every
        // preventive visit with a BMI — I10 is NOT required (only the BP codes
        // need I10). 1.06's I10 requirement removed.
        if (bmi && hasPreventiveVisit && age != null) {
            if (age >= 18) {
                desired.set('3008F', 'BMI documented (preventive visit)');
                const bmiNum = parseFloat(bmi);
                const gCode = bmiNum < 18 ? 'G8418' : (bmiNum < 26 ? 'G8420' : 'G8417');
                desired.set(gCode, `BMI ${bmi} (preventive visit)`);
            } else if (correctZ68Ped) {
                desired.set('3008F', 'BMI documented (preventive visit)');
                desired.set(PEDIATRIC_BMI_Z_TO_GCODE[correctZ68Ped], `Pediatric BMI percentile ${bmiPercentile ? bmiPercentile + '%' : correctZ68Ped} (preventive visit)`);
            }
        }
        // If no preventive visit is present, 3008F/G8417/G8418/G8420 are
        // left out of `desired` entirely — MANAGED_CODES diff below will
        // flag any of them already on the chart for removal.

        // Deletion reasons override for specific MANAGED_CODES that need
        // more than the generic message (populated below, used in the
        // toDelete diff further down).
        const exclusionReasons = new Map();

        // ---- BP: needs I10, both values under threshold. Yearly limit —
        // the BP qualifier set as a WHOLE can only be used once per
        // calendar year, not each code independently. The full BP code
        // family is 3074F/3075F/3077F (systolic tiers) and
        // 3078F/3079F/3080F (diastolic tiers); 3077F/3080F (the
        // "over threshold" tier) are never added for Hasan Sheikh, but
        // they still count as "the BP measure was billed" — if either was
        // used earlier this year (e.g. billed elsewhere, or left over from
        // before this rule existed), that still blocks billing any BP
        // qualifier again this year, same as a repeat of 3074F/3075F/
        // 3078F/3079F would. If ANY of the six was already billed earlier
        // this year, the entire addable set (3074F/3075F/3078F/3079F) is
        // excluded for this encounter and deleted from the chart if
        // present, regardless of which specific pair the current reading
        // would otherwise select. ----
        // Parkchester 1.13: NO yearly limit — the BP qualifiers are billed at
        // every encounter that meets the rule (I10 + both values under 140/90).
        const BP_ADDABLE_CODES = ['3074F', '3075F', '3078F', '3079F'];
        if (!bp) {
            BP_ADDABLE_CODES.forEach(c => exclusionReasons.set(c, 'No BP documented this encounter'));
        } else {
            const [sys, dia] = bp.split('/').map(n => parseInt(n));
            const hasI10 = getICDRows().some(r => r.code.toUpperCase() === 'I10');
            const sysOk = !isNaN(sys) && sys < 140;
            const diaOk = !isNaN(dia) && dia < 90;
            let bpReason = null;
            if (!hasI10) bpReason = 'No I10 (hypertension) on the ICD list';
            else if (!sysOk && !diaOk) bpReason = `Systolic ${sys} and diastolic ${dia} both at/over threshold (140/90)`;
            else if (!sysOk) bpReason = `Systolic ${sys} at/over 140`;
            else if (!diaOk) bpReason = `Diastolic ${dia} at/over 90`;

            if (bpReason) {
                BP_ADDABLE_CODES.forEach(c => exclusionReasons.set(c, bpReason));
            } else {
                const sysCode = sys <= 129 ? '3074F' : '3075F';
                const diaCode = dia <= 79 ? '3078F' : '3079F';
                desired.set(sysCode, `Systolic ${sys}`);
                desired.set(diaCode, `Diastolic ${dia}`);
            }
        }

        // ---- Blood draw / EKG in CC — 36415/99000 no longer auto-added; EKG → 93000 ----
        const ccRaw = text.match(/Chief Complaint\(s\)\s*:?\s*([\s\S]+?)(?=\n\s*\n|\n\s*(?:Subjective|Objective|HPI|History|Assessment|Plan|Review|Physical|Vital|Social|Family|Medical|Surgical)\b|$)/i);
        const ccText = ccRaw ? ccRaw[1] : '';
        // CC entries sometimes render as tracked-change <li> elements
        // (e.g. <li section="Chief Complaint(s):" content="EKG done">)
        // rather than as plain visible text — those don't reliably show up
        // in document.body.innerText, so the regex above alone can miss
        // them. Read those elements directly as a second signal.
        const ccDomItems = document.querySelectorAll('[section="Chief Complaint(s):"]');
        const ccDomText = ccDomItems.length
            ? Array.from(ccDomItems).map(el => el.getAttribute('content') || el.textContent || '').join(' ')
            : '';
        if (/\bekg\b|\becg\b/i.test(ccText) || /\bekg\b|\becg\b/i.test(ccDomText)) {
            desired.set('93000', 'EKG mentioned in CC');
        }

        // ---- Age-based correction-only CPTs ----
        // 1170F/1157F/1158F/1125F(pain)/1126F(no pain): age 65+, never
        // added fresh, only corrected/deleted. No televisit rule here —
        // 1157F and 1158F are each just kept if present and age-eligible,
        // with no swap between them (that's a separate E&M rule elsewhere).
        const icdRows = getICDRows();
        const hasPainOrM = icdRows.some(r => isPainRelatedICDEntry(r.code, r.name));

        if (age >= 65) {
            ['1157F', '1158F', '1170F'].forEach(c => {
                if (rawCPTCodeSet.has(c)) desired.set(c, `Age ${age} — retained`);
            });
            const has1125or1126 = rawCPTCodeSet.has('1125F') || rawCPTCodeSet.has('1126F');
            if (has1125or1126) {
                const correctPain = hasPainOrM ? '1125F' : '1126F';
                const wrongPain = correctPain === '1125F' ? '1126F' : '1125F';
                desired.set(correctPain, `Pain-code correction based on ICD grid (age ${age})`);
                if (rawCPTCodeSet.has(wrongPain)) {
                    exclusionReasons.set(wrongPain, `Wrong pain-status code — should be ${correctPain} (${hasPainOrM ? 'pain ICD present' : 'no pain ICD'})`);
                }
            }
        } else {
            const reason = `Patient age ${age} — under 65, code not applicable`;
            ['1170F', '1157F', '1158F', '1125F', '1126F'].forEach(c => exclusionReasons.set(c, reason));
        }

        // 1159F/1160F: age 66+, no insurance-based rule. Never added fresh
        // by us; if one or both are already present on the chart, they're
        // left alone (no swap, no deletion) — only deleted outright if the
        // patient is under 66.
        if (age >= 66) {
            if (rawCPTCodeSet.has('1159F')) desired.set('1159F', `Age ${age} — retained`);
            if (rawCPTCodeSet.has('1160F')) desired.set('1160F', `Age ${age} — retained`);
        } else {
            const reason = `Patient age ${age} — under 66, code not applicable`;
            exclusionReasons.set('1159F', reason);
            exclusionReasons.set('1160F', reason);
        }

        // ---- Screenings: alcohol 18+, depression 12+ ----
        if (age >= 12) {
            if (hasDep === true) desired.set('G8510', 'Depression screening negative');
            else if (hasDep === false) desired.set('G8431', 'Depression screening positive');
        }

        if (age >= 18) {
            if (hasAlc === true) desired.set('G9622', 'Alcohol screening negative');
            else if (hasAlc === false) desired.set('G9621', 'Alcohol screening positive'); // 1.05: G9621, not 3016F
        }

        // Tobacco/smoking screening result codes share 99406's 18+ age
        // requirement — same pattern as the depression (12+) and alcohol
        // (18+) screening result codes above. Both are in MANAGED_CODES,
        // so wrapping the add in this age check also makes an
        // already-present one auto-delete for a now-too-young patient.
        if (age >= 18) {
            if (hasTob === true) {
                desired.set(isHealthfirst ? '1036F' : 'G9275', 'Tobacco screening negative');
            } else if (hasTob === false) {
                desired.set(isHealthfirst ? '1000F' : 'G9276', 'Tobacco screening positive');
            }
        }

        // G0136 (social needs screening) can only be used once every 6
        // months — skip it if already billed within the last 180 days.
        if (hasSocialNeeds && !codeUsedInLastDays('G0136', 180)) {
            desired.set('G0136', 'Social needs screening');
        }

        // A1c control-CPT logic removed.

        // Cancer screening CPTs (3014F/3015F/3017F) not auto-added; not in
        // MANAGED_CODES so any already present are never deleted either.

        // ---- Annual screening G-codes: G0444 (depression), G0442 (alcohol) ----
        // Only when a preventive visit is present on this chart.
        // Still skipped for Medicaid/Medicare/UHC and gated to once/year.
        // Rule 19 age gates apply here too.
        // Parkchester 1.08 (same rule as Highland 1.26): depression screening
        // gets G0444 when billable, otherwise 3725F — G0444 already billed this
        // calendar year (patient history), or Medicaid/Medicare/UHC (never
        // G0444). G0444 and 3725F are never kept together (see below).
        // Parkchester 1.14: annual depression code, on ANY visit type —
        //   "ANNUAL DEPRESSION SCREENING: <DOS>" and neither G0444 nor 3725F billed
        //   earlier this year -> G0444 (3725F for Medicaid/Medicare/UHC);
        //   not dated today, or already billed this year -> 3725F instead of G0444
        //   (with the G8510/G8431 result code + Z13.31).
        let pkDepAnnualReason = null;
        if (age >= 12 && hasDep !== null) {
            const depAnnualUsed = ['G0444', '3725F'].find(c => codeUsedInYear(c, getCurrentDosYear()));
            if (!pkScreenGate.dep.ok) pkDepAnnualReason = `${pkScreenGate.dep.reason} — 3725F used instead of G0444`;
            else if (depAnnualUsed) pkDepAnnualReason = `Annual depression code ${depAnnualUsed} already billed this year — 3725F used instead of G0444`;
            else if (!annualGCodesEligible(insurance)) pkDepAnnualReason = 'Medicaid/Medicare/UHC — 3725F used instead of G0444';
            if (pkDepAnnualReason) desired.set('3725F', `Depression screening documented — ${pkDepAnnualReason}`);
            else desired.set('G0444', 'Annual depression screening dated today');
        } else {
            pkDepAnnualReason = 'No depression screening result documented';
        }
        if (hasPreventiveVisit) {
            const dosYear = getCurrentDosYear();
            const gEligible = annualGCodesEligible(insurance);
            if (gEligible && age >= 18 && hasAlc !== null && !codeUsedInYear('G0442', dosYear)) {
                desired.set('G0442', 'Annual alcohol screening (once/year, preventive visit)');
            }
        }

        // Parkchester 1.07/1.08: annual screening not dated today -> none of its
        // codes is added. G8510/G8431/G9622/G9621 on the chart are removed by the
        // MANAGED_CODES diff (with this reason); G0444/G0442/3725F are not managed,
        // so they are queued here and removed right after toDelete is created.
        const pkScreenRemove = new Map(); // code -> reason
        [
            { g: pkScreenGate.alc, codes: ['G0442', 'G9622', 'G9621'] }
        ].forEach(({ g, codes }) => {
            if (g.ok) return;
            codes.forEach(code => {
                desired.delete(code);
                exclusionReasons.set(code, g.reason);
                if (code === 'G0444' || code === 'G0442' || code === '3725F') pkScreenRemove.set(code, g.reason);
            });
        });
        if (pkDepAnnualReason) ['G0444', '3725F'].forEach(code => {
            if (!desired.has(code)) { exclusionReasons.set(code, pkDepAnnualReason); pkScreenRemove.set(code, pkDepAnnualReason); }
        });

        // ---- Diff against current chart ----
        const currentRows = getCPTRows().map(r => ({
            row: r,
            code: (r.querySelector('td:nth-child(2)')?.textContent.trim() || '').toUpperCase()
        })).filter(r => r.code);
        const currentCodes = new Set(currentRows.map(r => r.code));

        // United Health Care: no G-prefixed CPT codes at all, for any
        // reason — EXCEPT G0101/G0102/G0103, which UHC does use and which
        // must never be swept up by this rule.
        const isUHC = isUHCInsurance(insurance);
        const UHC_GCODE_EXCEPTIONS = new Set(['G0101', 'G0102', 'G0103']);
        if (isUHC) {
            Array.from(desired.keys()).forEach(code => {
                if (/^G\d/i.test(code) && !UHC_GCODE_EXCEPTIONS.has(code)) desired.delete(code);
            });
        }

        const toAdd = [];
        desired.forEach((reason, code) => {
            if (!currentCodes.has(code)) toAdd.push({ code, reason, kind: 'cpt' });
        });

        // Parkchester 1.11: proposed Preventive bundle (same codes as the PV
        // quick action): preventive E&M (or G0438/G0439 for Medicare/VNS),
        // Z00.01/Z00.121 (with a problem dx) or Z00.00/Z00.129 (without),
        // Z71.3 and Z71.82/Z71.89. Z68 and 3008F/BMI G-code come from the
        // regular rules (hasPreventiveVisit is already true for them).
        const pkPreventiveIcdAdds = [];
        if (pkPreventiveSuggestion) {
            const sug = pkPreventiveSuggestion;
            const why = `CC/HPI says "${sug.phrase}" — Preventive not yet added`;
            if (sug.awv) toAdd.unshift({ code: sug.code, reason: `${why} (Medicare AWV, ${sug.established ? 'established' : 'new'})`, kind: 'cpt' });
            else toAdd.unshift({ code: sug.code, reason: `${why} (${sug.established ? 'established' : 'new'} patient, age ${age})`, kind: 'em', emCategory: 'Preventive Medicine', emIsNewPatient: !sug.established });
        }
        // Parkchester 1.11: every Preventive visit (on the chart or suggested)
        // carries its bundle ICDs — the correct Z00 variant, Z71.3 and the
        // correct Z71.82/Z71.89 — added when missing, wrong variants removed.
        if (hasPreventiveVisit && age != null && age > 0) {
            const icdNowPv = getICDGridEntriesFast();
            const hasDxPv = icdNowPv.some(e => !/^Z/i.test(e.code));
            const wellCode = hasDxPv ? (age >= 18 ? 'Z00.01' : 'Z00.121') : (age >= 18 ? 'Z00.00' : 'Z00.129');
            const z71Code = determineZ71CodeFast(age, gender, getChiefComplaintTextFast(text), icdNowPv);
            const icdCodesNowPv = icdNowPv.map(e => e.code.toUpperCase());
            [wellCode, 'Z71.3', z71Code].forEach(c => {
                if (c && !icdCodesNowPv.includes(c) && !toAdd.some(a => a.code === c)) {
                    toAdd.push({ code: c, reason: pkPreventiveSuggestion ? 'Preventive bundle (suggested from CC/HPI)' : 'Preventive bundle ICD missing', kind: 'icd' });
                    pkPreventiveIcdAdds.push(c);
                }
            });
            // wrong well-visit variant / opposite Z71.8x already on the chart
            pkPreventiveIcdAdds.wrongIcds = ['Z00.01', 'Z00.121', 'Z00.00', 'Z00.129', 'Z71.82', 'Z71.89']
                .filter(c => c !== wellCode && c !== z71Code);
        }

        // ---- Screening ICDs: whenever depression or alcohol screening is
        // documented — positive OR negative, doesn't matter — propose the
        // corresponding screening ICD. These go through the same
        // Proposed-changes / Start-Action flow as everything else, not
        // added automatically.
        //
        // Z13.31/Z13.9 and their screening CPT are billed as a bundle —
        // the ICD is only proposed/kept when the matching CPT is actually
        // billable for this payer. "Matching CPT" means either already on
        // the chart OR about to be added this run (`desired`, post any
        // payer-specific filtering above — e.g. United Health Care's "no
        // G-prefixed CPT" sweep). For UHC, that sweep wipes G8510/G8431/
        // G0444/G0442/G9622, so when the actual screening result is the
        // G-coded one (e.g. a negative alcohol screen → G9622), NO CPT in
        // the bundle survives — Z13.31/Z13.9 are correctly never
        // suggested/kept for UHC in that case either, same as the G-code
        // itself. ICD and CPT move together, never one without the other.
        // ---- Vaccine -> Z23 ----
        // A vaccine (product, admin or COVID code) on the chart or being
        // added this run needs Z23, so Auto Link / Claim Link can link the
        // vaccine to Z23 (they no longer fall back to the office-visit ICDs).
        const Z23_VACCINE_CPTS = [
            ...VACCINE_ADMIN_CODE_UNIVERSE,
            ...Object.keys(VACCINE_COMPONENT_MAP),
            ...COVID_VACCINE_CODES,
            '90749', '90380', '90381', '90382', '96380', '96381'
        ];
        if (Z23_VACCINE_CPTS.some(c => currentCodes.has(c) || desired.has(c)) &&
            !getICDGridEntriesFast().some(e => e.code.toUpperCase() === 'Z23') &&
            !toAdd.some(a => (a.code || '').toUpperCase() === 'Z23')) {
            toAdd.push({ code: 'Z23', reason: 'Vaccine on chart — encounter for immunization', kind: 'icd' });
        }

        const DEPRESSION_SCREENING_CPTS = ['G8510', 'G8431', 'G0444', '3725F'];
        const ALCOHOL_SCREENING_CPTS = ['G9622', 'G9621', 'G0442', 'H0049', '99408'];
        // Parkchester 1.08: a screening CPT that is being removed this run (not
        // dated today, or a managed code no longer wanted) no longer keeps
        // Z13.31/Z13.9 on the chart. (toDelete does not exist yet here.)
        const pkScreenCptKept = c => desired.has(c) ||
            (currentCodes.has(c) && !pkScreenRemove.has(c) && !(MANAGED_CODES.has(c) && !desired.has(c)));
        const hasDepressionScreeningCpt = DEPRESSION_SCREENING_CPTS.some(pkScreenCptKept);
        const hasAlcoholScreeningCpt = ALCOHOL_SCREENING_CPTS.some(pkScreenCptKept);
        const currentICDCodesForScreening = getICDGridEntriesFast().map(e => e.code.toUpperCase());
        if (age >= 12 && hasDep !== null && hasDepressionScreeningCpt && !currentICDCodesForScreening.includes('Z13.31')) {
            toAdd.push({ code: 'Z13.31', reason: 'Depression screening documented', kind: 'icd' });
        }
        if (age >= 18 && hasAlc !== null && hasAlcoholScreeningCpt && !currentICDCodesForScreening.includes('Z13.9')) {
            toAdd.push({ code: 'Z13.9', reason: 'Alcohol screening documented', kind: 'icd' });
        }

        const toDelete = [...gatedBundleCPTDeletes];
        if (pkPreventiveIcdAdds.wrongIcds) {
            getICDRows().forEach(e => {
                if (pkPreventiveIcdAdds.wrongIcds.includes(e.code.toUpperCase()) && !toDelete.some(d => d.row === e.row)) {
                    toDelete.push({ code: e.code, row: e.row, kind: 'icd', reason: 'Wrong Preventive bundle ICD — replaced by the correct one' });
                }
            });
        }

        // Parkchester 1.08: queued screening removals (not dated today), then
        // G0444 and 3725F never together (whichever this run chose stays).
        {
            const pkDropCode = (code, reason) => {
                if (rawCPTCodesNow.includes(code) && !toDelete.some(d => d.code === code)) {
                    const row = getCPTRowByCode(code);
                    if (row) toDelete.push({ code, row, kind: 'cpt', reason });
                }
            };
            pkScreenRemove.forEach((reason, code) => pkDropCode(code, reason));
            if (desired.has('G0444')) pkDropCode('3725F', 'G0444 billed for depression screening — 3725F not used with it');
            else if (desired.has('3725F')) pkDropCode('G0444', '3725F billed for depression screening — G0444 not used with it');
        }

        // ---- Depression/alcohol screening ICD cleanup: Z13.31 or Z13.9
        // (or Z13.89) on the chart with no matching screening CPT means
        // the screening was never actually billed — someone added the
        // diagnosis code (or it carried over from a prior visit) but no
        // screening was documented/ordered this time, or (as above) the
        // only matching CPT is a G-code this payer never bills. Delete
        // the ICD in that case rather than leaving an orphaned screening
        // diagnosis sitting on the claim with nothing to justify it. Uses
        // the SAME hasDepressionScreeningCpt/hasAlcoholScreeningCpt as
        // the add rule above, so add and delete can never disagree.
        getICDGridEntriesFast().forEach(entry => {
            const code = entry.code.toUpperCase();
            if (code === 'Z13.6' && !toDelete.some(d => d.code === entry.code)) {
                toDelete.push({ code: entry.code, row: entry.row, kind: 'icd', reason: 'Z13.6 is no longer used for EKG (93000) linking or any other purpose — always deleted if present' });
            }
            if (code === 'Z13.31' && !hasDepressionScreeningCpt && !toDelete.some(d => d.code === entry.code)) {
                toDelete.push({ code: entry.code, row: entry.row, kind: 'icd', reason: 'Depression screening ICD present but no depression screening CPT on chart' });
            }
            if (code === 'Z13.89' && !toDelete.some(d => d.code === entry.code)) {
                // Z13.89 and Z13.9 are the same alcohol-screening ICD for
                // this practice's purposes — we standardize on Z13.9 only.
                // If alcohol screening applies, Z13.89 is replaced with
                // Z13.9 (the add rule above already adds Z13.9 whenever
                // hasAlcoholScreeningCpt is true and it's not already on
                // the chart). If alcohol screening does NOT apply, Z13.89
                // is deleted outright with no replacement, same as Z13.9
                // would be in that case.
                toDelete.push({
                    code: entry.code, row: entry.row, kind: 'icd',
                    reason: hasAlcoholScreeningCpt
                        ? 'Z13.89 replaced with Z13.9 — same alcohol screening ICD, this practice standardizes on Z13.9'
                        : 'Alcohol screening ICD present but no alcohol screening CPT on chart'
                });
            } else if (code === 'Z13.9' && !hasAlcoholScreeningCpt && !toDelete.some(d => d.code === entry.code)) {
                toDelete.push({ code: entry.code, row: entry.row, kind: 'icd', reason: 'Alcohol screening ICD present but no alcohol screening CPT on chart' });
            }
        });

        currentRows.forEach(r => {
            if (MANAGED_CODES.has(r.code) && !desired.has(r.code) && !toDelete.some(d => d.code === r.code)) {
                const reason = exclusionReasons.get(r.code) || 'Not applicable / wrong value for current chart';
                toDelete.push({ code: r.code, row: r.row, kind: 'cpt', reason });
            }
        });

        // Wellcare: CPT 99051 must not be used (claim rejections) — remove it
        // if it's already on the chart. Also blocked from being added by the
        // weekend rule above.
        if (/well[s-]*care/i.test(insurance || '')) {
            currentRows.forEach(r => {
                if (r.code === '99051' && !toDelete.some(d => d.row === r.row)) {
                    toDelete.push({ code: r.code, row: r.row, kind: 'cpt', reason: 'Wellcare — 99051 not allowed for this payer (claim rejections)' });
                }
            });
        }

        // United Health Care: also remove any G-code already on the chart,
        // even ones normally exempt from deletion elsewhere (e.g. G0444/
        // G0442) — this payer doesn't use G-codes at all, EXCEPT
        // G0101/G0102/G0103 (UHC_GCODE_EXCEPTIONS above), which stay.
        if (isUHC) {
            currentRows.forEach(r => {
                if (/^G\d/i.test(r.code) && !UHC_GCODE_EXCEPTIONS.has(r.code) && !toDelete.some(d => d.code === r.code)) {
                    toDelete.push({ code: r.code, row: r.row, kind: 'cpt', reason: 'United Health Care — G-codes not used for this payer' });
                }
            });
            // UHC rejects 99000/99497/Q0091 as non-covered — remove if already on the chart.
            currentRows.forEach(r => {
                if (['99000', '99497', 'Q0091'].includes(r.code) && !toDelete.some(d => d.row === r.row)) {
                    toDelete.push({ code: r.code, row: r.row, kind: 'cpt', reason: 'United Health Care — ' + r.code + ' rejected as non-covered' });
                }
            });
        }

        // High-level codes (Pap smear Q0091/G0101, Advance Care 99497, TCM/
        // Post-Hospitalization 99495/99496): no counseling code may coexist
        // with these. If any is present, any existing counseling code
        // (99401 Preventive Counseling, 99406 Smoking, G0447 Obesity) gets
        // proposed for deletion here. Preventive itself is unaffected —
        // this list intentionally excludes the preventive E&M/AWV codes.
        const triggeringHighLevelCode = HIGH_LEVEL_BLOCKING_CODES.find(c => rawCPTCodesNow.includes(c));
        if (triggeringHighLevelCode) {
            ['99401', '99406', 'G0447'].forEach(code => {
                if (rawCPTCodesNow.includes(code) && !toDelete.some(d => d.code === code)) {
                    const row = getCPTRowByCode(code);
                    if (row) toDelete.push({ code, row, kind: 'cpt', reason: `${triggeringHighLevelCode} present — counseling codes can't coexist with it` });
                }
            });
        }

        // ---- Preventive bundle ICDs (Z00.01/Z00.121): delete if Preventive
        // isn't on the chart. These two are the age-split "well visit"
        // diagnosis codes that only belong alongside a Preventive E&M/AWV
        // code (993xx or G0438/G0439) — same pairing the quick-action
        // buttons already enforce via clearOtherQuickActionBundles(), now
        // also enforced here so it's caught by the regular Analyze/Start
        // Action flow, not just when a quick-action button is clicked. ----
        if (!hasPreventiveVisit) {
            const preventiveBundleEntries = getICDRows().filter(e =>
                ['Z00.01', 'Z00.121', 'Z00.00', 'Z00.129'].includes(e.code.toUpperCase()));
            preventiveBundleEntries.forEach(e => {
                toDelete.push({ code: e.code, row: e.row, kind: 'icd', reason: 'Preventive visit not present this encounter — preventive bundle ICD not applicable' });
            });
        }

        // ---- BMI Z68.xx ICD code: add if missing, fix if wrong, delete if
        // no longer needed ----
        // The correct Z68.xx code is added if it's not already on the ICD
        // list, and any OTHER Z68.xx code (wrong value, including an
        // adult-format code like Z68.28 wrongly used on a pediatric
        // chart) gets proposed for removal — same Analyze/Start Action
        // flow as everything else, not just the quick-action buttons.
        // BMI is only "needed" for this encounter if either a Preventive
        // visit is present OR Obesity Counseling (G0447) is on the chart
        // (Obesity's own gating already depends on BMI, per
        // computeQuickActionGating's BMI<30 fade rule) — if neither
        // applies, any existing Z68.xx is proposed for deletion instead of
        // being corrected/kept.
        const bmiNum = parseFloat(bmi) || null;
        const correctZ68 = age >= 18 ? mapBMIToZ68(bmiNum, age) : correctZ68Ped;
        const hasObesityCPTForBMI = rawCPTCodesNow.includes('G0447') && !gating.ob.disabled;
        const bmiZ68StillNeeded = hasPreventiveVisit || hasObesityCPTForBMI;
        const currentZ68Entries = getICDRows().filter(e => /^Z68\./i.test(e.code));
        if (!bmiZ68StillNeeded) {
            currentZ68Entries.forEach(e => {
                toDelete.push({ code: e.code, row: e.row, kind: 'icd', reason: 'Preventive visit not present and Obesity not billed — BMI code not needed' });
            });
        } else if (correctZ68) {
            const hasCorrectZ68 = currentZ68Entries.some(e => e.code.toUpperCase() === correctZ68.toUpperCase());
            // Rule 1: no Z68.xx present at all → don't add it, unless a
            // preventive visit is being applied this encounter. A WRONG
            // Z68.xx already present always gets corrected either way.
            // Also added when Obesity Counseling (G0447) is applied.
            if (!hasCorrectZ68 && (currentZ68Entries.length > 0 || hasPreventiveVisit || hasObesityCPTForBMI)) {
                toAdd.push({ code: correctZ68, reason: `BMI ${age >= 18 ? bmiNum : (bmiPercentile ? bmiPercentile + '%' : correctZ68)} — correct Z68.xx code`, kind: 'icd' });
            }
            currentZ68Entries.forEach(e => {
                if (e.code.toUpperCase() !== correctZ68.toUpperCase()) {
                    toDelete.push({ code: e.code, row: e.row, kind: 'icd', reason: `Wrong BMI code (should be ${correctZ68})` });
                }
            });
        }

        // ---- Obesity ICD (E66.9/E66.01/E66.09): correction-only, by BMI ----
        // Never added from nothing here (the Obesity Counseling quick
        // action handles that) — but if one is already on the chart
        // (added by a provider, a prior visit, etc.), it gets corrected
        // or removed to match the current BMI. Adult BMI scale only.
        if (age >= 18 && bmi) {
            const OBESITY_ICD_CODES = ['E66.9', 'E66.01', 'E66.09'];
            const currentObesityEntries = getICDRows().filter(e => OBESITY_ICD_CODES.includes(e.code.toUpperCase()));
            if (currentObesityEntries.length) {
                const bmiNumObesity = parseFloat(bmi);
                let correctObesityCode = null;
                // BMI 30-39.99 -> E66.9, 40+ -> E66.01 (E66.09 no longer chosen;
                // an existing E66.09 is corrected to E66.01).
                if (bmiNumObesity >= 30 && bmiNumObesity < 40) correctObesityCode = 'E66.9';
                else if (bmiNumObesity >= 40) correctObesityCode = 'E66.01';

                if (correctObesityCode) {
                    const hasCorrectObesity = currentObesityEntries.some(e => e.code.toUpperCase() === correctObesityCode);
                    if (!hasCorrectObesity) {
                        toAdd.push({ code: correctObesityCode, reason: `BMI ${bmiNumObesity} — correct obesity code`, kind: 'icd' });
                    }
                    currentObesityEntries.forEach(e => {
                        if (e.code.toUpperCase() !== correctObesityCode) {
                            toDelete.push({ code: e.code, row: e.row, kind: 'icd', reason: `Wrong obesity code for BMI ${bmiNumObesity} (should be ${correctObesityCode})` });
                        }
                    });
                } else {
                    // BMI under 30 — none of the obesity codes apply.
                    currentObesityEntries.forEach(e => {
                        toDelete.push({ code: e.code, row: e.row, kind: 'icd', reason: `BMI ${bmiNumObesity} — under 30, obesity code not applicable` });
                    });
                }
            }
        }

        // ---- Preventive/P-C counseling bundle (Z71.3, Z71.82/89): keep only
        // if Preventive OR Preventive Counseling (99401) is on the chart;
        // delete the whole bundle if NEITHER is present ----
        // These three ICDs are shared between the Preventive (PV) and
        // Preventive Counseling (P/C) bundles (see the quick-action
        // clearOtherQuickActionBundles() comment above) — they only belong
        // on the chart when one of those two is actually being billed.
        const has99401ForZ71 = rawCPTCodesNow.includes('99401') && !gating.pc.disabled;
        const z71BundleNeeded = hasPreventiveVisit || has99401ForZ71;
        if (!z71BundleNeeded) {
            const z71BundleEntries = getICDRows().filter(e =>
                ['Z71.3', 'Z71.82', 'Z71.89'].includes(e.code.toUpperCase()));
            z71BundleEntries.forEach(e => {
                toDelete.push({ code: e.code, row: e.row, kind: 'icd', reason: 'Neither Preventive nor Preventive Counseling present — counseling bundle ICD not applicable' });
            });
        } else {
            // ---- Z71.82 vs Z71.89 (exercise vs other counseling): fix if wrong ----
            // Only corrects this when one of the two is ALREADY on the chart
            // (added earlier by Preventive/Preventive Counsel) — this doesn't
            // introduce the code to charts that never had it, it just keeps an
            // existing one in sync as the ICD list changes (e.g. asthma gets
            // added later and Z71.82 should become Z71.89).
            const z71Entries = getICDRows().filter(e => e.code.toUpperCase() === 'Z71.82' || e.code.toUpperCase() === 'Z71.89');
            if (z71Entries.length) {
                const ccTextForZ71 = getChiefComplaintTextFast(text);
                const correctZ71 = determineZ71CodeFast(age, gender, ccTextForZ71, getICDRows());
                const hasCorrectZ71 = z71Entries.some(e => e.code.toUpperCase() === correctZ71.toUpperCase());
                if (!hasCorrectZ71 && !toAdd.some(a => a.code.toUpperCase() === correctZ71.toUpperCase())) {
                    toAdd.push({ code: correctZ71, reason: 'Z71.82/89 correction based on current CC/ICD/age/gender criteria', kind: 'icd' });
                }
                z71Entries.forEach(e => {
                    if (e.code.toUpperCase() !== correctZ71.toUpperCase() && !toDelete.some(d => d.row === e.row)) {
                        toDelete.push({ code: e.code, row: e.row, kind: 'icd', reason: `Wrong counseling code (should be ${correctZ71})` });
                    }
                });
            }
        }

        // ---- Office Visit E&M code ----
        // Only NP (new, always 99203) and ESTP (established, sub-rules
        // below) exist for this provider. Suggested code goes to the TOP
        // of Proposed Changes; any other office-visit code on the chart
        // gets flagged for removal if it doesn't match.

        // isTelevisitNote is computed earlier in this function (see above,
        // right before hasPreventiveVisit) so it can also gate the
        // Preventive/Preventive-Counseling bundle cleanup. Used for rule
        // 6.v below (televisit ESTPT visits always use 99213). No longer
        // used for 1157F/1158F — those have no televisit rule.

        // ---- NYCE PPO: no office-visit E/M code alongside a Preventive
        // visit. If a preventive CPT (993xx or G0438/G0439) is present on
        // a NYCE PPO claim, an office-visit code isn't billable alongside
        // it — remove any already on the chart and don't suggest a new one.
        // Parkchester 1.16: the Getwell commercial list (Aetna, Cigna, Anthem,
        // BCBS/Blue Cross, Empire, UHC/UMR/Oxford) gets the same rule.
        const isNycePPOForOV = isNycePPOIns(insurance) || isEmblemGroupIns(insurance) || isPkCommercialInsurance(insurance); // also EmblemHealth / GHI / HIP / HealthCare Partners + commercial
        if (isNycePPOForOV && hasPreventiveVisit) {
            for (let i = toAdd.length - 1; i >= 0; i--) {
                if (OFFICE_VISIT_EM_CODES.includes(toAdd[i].code)) toAdd.splice(i, 1);
            }
            currentRows.forEach(r => {
                if (OFFICE_VISIT_EM_CODES.includes(r.code) && !toDelete.some(d => d.code === r.code)) {
                    const pkOvPayer = isNycePPOIns(insurance) ? 'NYCE PPO' : isEmblemGroupIns(insurance) ? insurance : `Commercial insurance (${insurance})`;
                    toDelete.push({ code: r.code, row: r.row, kind: 'cpt', reason: `${pkOvPayer} — office-visit E/M code not billable alongside a Preventive visit` });
                }
            });
        }

        // If a TCM code (99495/99496) is on the chart, NO office-visit E&M
        // code is billed alongside it at all (same as Hasan Sheikh, El Nunu,
        // Highland, XcellCare; Hasnayen downgrades 99214 -> 99213 instead).
        let computedOvCodeForBilling = null;
        const hasTCMOnChartForOV = (rawCPTCodesNow.includes('99495') || rawCPTCodesNow.includes('99496')) && !isHfMedicaidIns(insurance); // HF Medicaid: TCM removed, OV billed
        const visitType = getVisitType();
        const visitCategory = classifyVisitType(visitType);
        if (hasTCMOnChartForOV) {
            currentRows.forEach(r => {
                if (OFFICE_VISIT_EM_CODES.includes(r.code) && !toDelete.some(d => d.code === r.code)) {
                    toDelete.push({ code: r.code, row: r.row, kind: 'cpt', reason: 'TCM code (99495/99496) is on the chart — no office-visit E/M code is billed alongside a TCM code for this provider' });
                }
            });
            for (let i = toAdd.length - 1; i >= 0; i--) {
                if (OFFICE_VISIT_EM_CODES.includes(toAdd[i].code)) toAdd.splice(i, 1);
            }
        } else if (visitCategory && !(isNycePPOForOV && hasPreventiveVisit) &&
                   !(hasPreventiveVisit && !getICDRows().some(e => !/^(?:F17|E5[3-6]|D51|E66|Z)/i.test(e.code)))) {
            // Parkchester 1.08: with a Preventive visit, an office visit needs at
            // least one problem dx (not F17/E53-E56/D51/E66/Z) — same as the
            // other clients.
            let ovCode;
            let ovIsNewPatient = false;
            let ovReason;

            // 1.17: an NP/NPCPE visit type on a patient with a prior encounter in
            // history is established — same check the Preventive code uses
            // (isEstablishedPatient), so 99203 is never paired with 9939x.
            const pkNpButEstablished = visitCategory === 'new' && isEstablishedPatient();
            // 1.18: an established visit type whose only prior visits are older
            // than 3 years is a new patient (3-year rule). Needs history that
            // actually shows those old visits — empty history stays established.
            const pkEstButNew = visitCategory === 'established' && !isTelevisitNote && pkOnlyVisitsOlderThan3Years();
            if ((visitCategory === 'new' && !pkNpButEstablished) || pkEstButNew) {
                ovCode = '99203';
                ovIsNewPatient = true;
                ovReason = pkEstButNew
                    ? `Office visit (${visitType}) — no visit in the last 3 years, new-patient code`
                    : `Office visit (${visitType}) — NP, suggested E&M code`;
            } else {
                // established patient — evaluate in priority order
                if (rawCPTCodeSet.has('99211')) {
                    // rule 6.i: 99211 is never used — force-correct to 99212
                    ovCode = '99212';
                    ovReason = '99211 is never used for this provider — corrected to 99212';
                } else if (isTelevisitNote) {
                    // rule 6.v: televisit (visit type contains "tele") always uses 99213
                    ovCode = '99213';
                    ovReason = 'Televisit (visit type) — 99213';
                } else if (!isVitalsDocumented(text)) {
                    // rule 6.ii
                    ovCode = '99212';
                    ovReason = 'No vitals documented — 99212';
                } else {
                    const qualifyingAll = getICDRows().filter(e => {
                        const c = e.code.toUpperCase();
                        if (/^F17/.test(c)) return false;
                        if (/^E5[3-6]/.test(c)) return false;
                        if (/^D51/.test(c)) return false;
                        if (/^E66/.test(c)) return false;
                        if (/^Z/.test(c)) return false;
                        return true;
                    });
                    const qualifying = excludeChronicDxBilledOn99214(qualifyingAll);
                    const chronicCount = qualifying.filter(e => CHRONIC_DISEASE_ICD_CODES.has(e.code.toUpperCase())).length;
                    // rule 6.iii: eligible for 99214 via either path below,
                    // AND not used within the last 30 days —
                    // Normal path: 4+ qualifying dx, >=1 chronic.
                    // 3-chronic path: exactly 3 qualifying dx, all 3 chronic
                    // — fewer total codes, but all chronic is complex
                    // enough on its own (same as Getwell's rule).
                    const normalPathEligible = qualifying.length >= 4 && chronicCount >= 1;
                    const threeChronicPathEligible = qualifying.length === 3 && chronicCount === 3;
                    if ((normalPathEligible || threeChronicPathEligible) && !codeUsedInLastDays('99214', 30)) {
                        ovCode = '99214';
                        ovReason = normalPathEligible
                            ? `4+ dx with ${chronicCount} chronic — 99214 (not used in last 30 days)`
                            : `3 dx, all chronic — 99214 (not used in last 30 days)`;
                    } else {
                        ovCode = '99213'; // rule 6.iv: default
                        ovReason = 'Established visit — 99213 (default)';
                    }
                }
                if (pkNpButEstablished) ovReason += ` (visit type ${visitType}, but the patient has prior visits — established)`;
            }

            if (ovCode) {
                if (!currentCodes.has(ovCode)) {
                    toAdd.unshift({
                        code: ovCode,
                        reason: ovReason,
                        kind: 'em',
                        emCategory: 'E/M SERVICES',
                        emIsNewPatient: ovIsNewPatient
                    });
                }
                currentRows.forEach(r => {
                    if (OFFICE_VISIT_EM_CODES.includes(r.code) && r.code !== ovCode) {
                        toDelete.unshift({ code: r.code, row: r.row, kind: 'cpt', reason: `Wrong office-visit code for this visit type (should be ${ovCode})` });
                    }
                });
            }
            computedOvCodeForBilling = ovCode || null;
        }

        // ---- Billing-exclusivity rule: 99401/99406 vs 99214 ----
        // Never billed together with 99214 — if both are applicable,
        // 99214 wins and 99401/99406 is removed. Applies to every client
        // (moot here whenever the TCM branch above already cleared the
        // office-visit code entirely, since computedOvCodeForBilling
        // stays null in that case).
        if (computedOvCodeForBilling === '99214') {
            ['99401', '99406'].forEach(code => {
                const row = currentRows.find(r => r.code === code);
                if (row && !toDelete.some(d => d.code === code)) {
                    toDelete.push({ code, row: row.row, kind: 'cpt', reason: '99214 applies this encounter — 99401/99406 is not billed together with 99214' });
                }
                for (let i = toAdd.length - 1; i >= 0; i--) {
                    if (toAdd[i].code === code) toAdd.splice(i, 1);
                }
            });
        }

        // ---- L21.0 vs L21.9 (seborrheic dermatitis): correction-only ----
        // <18 → L21.0 | >=18 → L21.9. Only corrects when ONE of the two is
        // ALREADY on the chart — never introduces either fresh if neither
        // is present.
        const l21Entries = getICDRows().filter(e => e.code.toUpperCase() === 'L21.0' || e.code.toUpperCase() === 'L21.9');
        if (l21Entries.length) {
            const correctL21 = (age != null && age < 18) ? 'L21.0' : 'L21.9';
            const hasCorrectL21 = l21Entries.some(e => e.code.toUpperCase() === correctL21);
            if (!hasCorrectL21) {
                toAdd.push({ code: correctL21, reason: `L21.0/L21.9 correction based on age (${age})`, kind: 'icd' });
            }
            l21Entries.forEach(e => {
                if (e.code.toUpperCase() !== correctL21) {
                    toDelete.push({ code: e.code, row: e.row, kind: 'icd', reason: `Wrong age-based L21 code (should be ${correctL21})` });
                }
            });
        }

        // ---- CPT codes starting with '8' → delete + add Z13.88 ----
        // Previously only in the Link-button module; now also enforced
        // here so it fires from Analyze/Start Action too, not just Link.
        const eightPrefixRows = currentRows.filter(r => /^8/.test(r.code));
        eightPrefixRows.forEach(r => {
            if (!toDelete.some(d => d.code === r.code)) {
                toDelete.push({ code: r.code, row: r.row, kind: 'cpt', reason: "CPT code starting with '8' — not applicable, removed" });
            }
        });
        if (eightPrefixRows.length) {
            const currentICDCodesFor8 = getICDRows().map(e => e.code.toUpperCase());
            if (!currentICDCodesFor8.includes('Z13.88')) {
                toAdd.push({ code: 'Z13.88', reason: "CPT code starting with '8' removed — add Z13.88", kind: 'icd' });
            }
        }

        // ---- 99173 (visual acuity) — same rule as the Link button ----
        // Preventive visit + no eye ICD -> delete 99173. Not preventive +
        // 99173 present + no eye ICD -> add H53.8 so it has something to
        // link to. (Kept in sync with al_deleteUnwantedCodes.)
        {
            const has99173Now = currentCodes.has('99173');
            if (has99173Now) {
                const hasEyeICDNow = getICDRows().some(r => al_isEyeICD(r.code));
                if (hasPreventiveVisit && !hasEyeICDNow) {
                    const row99173 = currentRows.find(r => r.code === '99173');
                    if (row99173 && !toDelete.some(d => d.code === '99173')) {
                        toDelete.push({ code: '99173', row: row99173.row, kind: 'cpt', reason: 'Preventive visit with no eye-related ICD — 99173 not applicable' });
                    }
                } else if (!hasPreventiveVisit && !hasEyeICDNow) {
                    const currentICDCodesFor99173 = getICDRows().map(e => e.code.toUpperCase());
                    if (!currentICDCodesFor99173.includes('H53.8')) {
                        toAdd.push({ code: 'H53.8', reason: '99173 present, no eye ICD — added for linking', kind: 'icd' });
                    }
                }
            }
        }

        // ---- Age cleanup for G0442/G0444 ----
        // These two are deliberately excluded from MANAGED_CODES (so a
        // legitimately-billed prior one isn't stripped by an incomplete
        // eligibility recheck) — but an under-age one is unambiguously
        // wrong regardless of who/what added it, so it's still removed.
        if (age != null && age < 18) {
            const g0442Row = currentRows.find(r => r.code === 'G0442');
            if (g0442Row && !toDelete.some(d => d.code === 'G0442')) {
                toDelete.push({ code: 'G0442', row: g0442Row.row, kind: 'cpt', reason: `Patient age ${age} — under 18, alcohol screening G-code not applicable` });
            }
        }
        if (age != null && age < 12) {
            const g0444Row = currentRows.find(r => r.code === 'G0444');
            if (g0444Row && !toDelete.some(d => d.code === 'G0444')) {
                toDelete.push({ code: 'G0444', row: g0444Row.row, kind: 'cpt', reason: `Patient age ${age} — under 12, depression screening G-code not applicable` });
            }
        }

        // Medicaid/Medicare never use G0444/G0442 at all — same reasoning
        // as the age cleanup above (deliberately excluded from
        // MANAGED_CODES, so this is the only path that removes either one
        // if it's already on the chart, e.g. left from a prior insurance).
        if (isMedicaidOrMedicareIns(insurance)) {
            ['G0444', 'G0442'].forEach(code => {
                if (rawCPTCodesNow.includes(code) && !toDelete.some(d => d.code === code)) {
                    const row = getCPTRowByCode(code);
                    if (row) toDelete.push({ code, row, kind: 'cpt', reason: 'Medicaid/Medicare — G0444/G0442 not used for this payer' });
                }
            });
        }

        // ---- G0444/G0442: already billed this calendar year -> delete ----
        // Mirrors the add rule above (only added when NOT already billed
        // this year, per codeUsedInYear). If one is already on THIS chart
        // but a PRIOR encounter this same calendar year already billed it,
        // it can't be billed again — deleted outright regardless of
        // whether a preventive visit is present this encounter. Excluded
        // from MANAGED_CODES on purpose (see the age-cleanup comment
        // above), so this is the only path that catches this specific
        // case.
        {
            const dosYearForAnnualGCodes = getCurrentDosYear();
            ['G0444', 'G0442'].forEach(code => {
                if (rawCPTCodesNow.includes(code) && !toDelete.some(d => d.code === code) &&
                    codeUsedInYear(code, dosYearForAnnualGCodes)) {
                    const row = getCPTRowByCode(code);
                    if (row) toDelete.push({ code, row, kind: 'cpt', reason: `${code} already billed this calendar year — can't bill again` });
                }
            });
        }

        // ---- 90686 / 90688 → 90656 replacement (rule 13) ----
        ['90686', '90688'].forEach(oldCode => {
            const row = currentRows.find(r => r.code === oldCode);
            if (row && !toDelete.some(d => d.code === oldCode)) {
                toDelete.push({ code: oldCode, row: row.row, kind: 'cpt', reason: 'Replaced with 90656' });
            }
        });
        if (!currentCodes.has('90656') && currentRows.some(r => r.code === '90686' || r.code === '90688')) {
            toAdd.push({ code: '90656', reason: 'Replaces 90686/90688', kind: 'cpt' });
        }

        // ---- Vaccine administration coding ----
        // Works out 90460/90461 (18 and under, component-based), 90471/90472
        // (19+, per-vaccine), and the Medicare-only overrides (G0008 flu,
        // G0009 pneumococcal, G0010 HepB, 90480 COVID — no age limit) from
        // whatever vaccine PRODUCT codes are already on the chart. Uses
        // kind:'vaxadmin' so Start Action will fix the Units field even
        // when the admin code itself is already present.
        {
            const isMedicareForVax = isAnyMedicareIns(insurance) || isVNSChoiceIns(insurance);
            const vaccinePlan = computeVaccineAdminPlan(currentRows, age, isMedicareForVax);
            const plannedCodes = new Set(vaccinePlan.map(p => p.code));

            vaccinePlan.forEach(p => {
                const existingRow = currentRows.find(r => r.code === p.code);
                if (!existingRow) {
                    toAdd.push({ code: p.code, reason: p.reason, kind: 'vaxadmin', units: p.units });
                } else {
                    const currentUnits = getCPTRowUnits(existingRow.row);
                    if (currentUnits !== p.units) {
                        toAdd.push({ code: p.code, reason: `${p.reason} (units ${currentUnits ?? '?'} → ${p.units})`, kind: 'vaxadmin', units: p.units });
                    }
                }
            });

            // Any admin code from the managed universe that's present but
            // not part of the current plan is stale — remove it. BUT only
            // when at least one vaccine PRODUCT code is actually on the
            // chart (vaccinePlan is non-empty) — if there's no product
            // code at all, that doesn't necessarily mean no vaccine was
            // given: the patient may have brought their own vaccine and
            // the doctor only pushed the administration code, with no
            // product code ever entered. In that case there's nothing to
            // compare the admin code against, so it's left alone rather
            // than deleted.
            if (vaccinePlan.length) {
                currentRows.forEach(r => {
                    if (VACCINE_ADMIN_CODE_UNIVERSE.includes(r.code) && !plannedCodes.has(r.code) && !toDelete.some(d => d.code === r.code)) {
                        toDelete.push({ code: r.code, row: r.row, kind: 'cpt', reason: 'Vaccine admin code not applicable for the vaccines currently on this chart' });
                    }
                });
            }
        }

        // ---- Blood draw with no diagnosis -> Z13.0 (2.11) ----
        // Runs last so every ICD add/delete above is known. 36415 with no
        // real dx (no non-Z ICD left on the chart after this run's deletes,
        // and none being added) gets Z13.0; Auto Link / Claim Link
        // (officeVisitThenZ13) then link 36415 to it.
        {
            const icdNow = getICDGridEntriesFast().map(e => e.code.toUpperCase());
            const cptStays = (currentCodes.has('36415') && !toDelete.some(d => d.kind === 'cpt' && d.code === '36415')) || desired.has('36415');
            if (cptStays && !icdNow.includes('Z13.0') && !toAdd.some(a => a.code === 'Z13.0')) {
                const icdDeletes = new Set(toDelete.filter(d => d.kind === 'icd').map(d => String(d.code).toUpperCase()));
                const remaining = icdNow.filter(c => !icdDeletes.has(c));
                const pendingIcdAdds = toAdd.filter(a => a.kind === 'icd').map(a => String(a.code).toUpperCase());
                const hasRealDx = [...remaining, ...pendingIcdAdds].some(c => c && !c.startsWith('Z'));
                if (!hasRealDx) {
                    toAdd.push({ code: 'Z13.0', reason: '36415 with no diagnosis — blood draw screening ICD', kind: 'icd' });
                }
            }
        }

        // Healthfirst Medicaid: G0444/G0442/99401/99406/G0447/G0136 are not
        // billed — dropped from this run's adds and removed if already on the
        // chart. Runs last so it wins over every add rule above.
        if (isHealthfirst && isHfMedicaidIns(insurance)) {
            // 2026-12-29: also G0101, 90461 (additional vaccine component), 99495/99496 (TCM),
            // 99497 (ACP) and 99490 (CCM); Medicaid is also detected from the member ID.
            const HF_MEDICAID_REMOVE_CPTS = new Set(['G0444', 'G0442', '99401', '99406', 'G0447', 'G0136', 'G0101', '90461', '99495', '99496', '99497', '99490']);
            for (let i = toAdd.length - 1; i >= 0; i--) {
                if (toAdd[i].kind !== 'icd' && HF_MEDICAID_REMOVE_CPTS.has(String(toAdd[i].code).toUpperCase())) toAdd.splice(i, 1);
            }
            currentRows.forEach(r => {
                if (HF_MEDICAID_REMOVE_CPTS.has(r.code) && !toDelete.some(d => d.row === r.row)) {
                    toDelete.push({ code: r.code, row: r.row, kind: 'cpt', reason: 'Healthfirst Medicaid' + (/medicaid/i.test(insurance) ? '' : ' (member ID)') + ' — ' + r.code + ' not billed for this payer' });
                }
            });
        }

        return { toAdd, toDelete, insurance, bp, bmi, isHealthfirst, isMedicareInsurance };
    }

    // ====================== FAST ICD ADD (search box + selection only, ported from the Button_Disabled ICD linker script) ======================
    function getICDSearchInput() {
        const inputs = Array.from(document.querySelectorAll("#ICDCode"));
        // Multiple elements can share this id in ECW's markup; pick the visible one
        // whose placeholder says "ICD".
        return inputs.find(i => {
            if (i.offsetParent === null) return false;
            const ph = (i.getAttribute("placeholder") || "").toUpperCase();
            return ph === "ICD";
        });
    }

    function waitForICDSuggestion(code, timeoutMs = 2500) {
        return new Promise(resolve => {
            const start = Date.now();
            const check = () => {
                const links = document.querySelectorAll('#cptmaintable a[id^="CPT-ICDAutoSuggest-tplLink"]');
                const match = Array.from(links).find(a => {
                    const span = a.querySelector("span[ng-bind='item.code']") || a.querySelector("span");
                    return span && span.textContent.trim().toUpperCase() === code.toUpperCase();
                });
                if (match) return resolve(match);
                if (Date.now() - start > timeoutMs) return resolve(null);
                setTimeout(check, 60);
            };
            check();
        });
    }

    function findICDRowByCodeFast(code) {
        return Array.from(document.querySelectorAll('#billingTbl2 tbody tr')).find(row =>
            row.querySelector('td:nth-child(3)')?.textContent.trim().toUpperCase() === code.toUpperCase()
        );
    }

    function waitForICDRowAppear(code, timeoutMs = 2000) {
        return new Promise(resolve => {
            if (findICDRowByCodeFast(code)) return resolve(true);
            const start = Date.now();
            const timer = setInterval(() => {
                if (findICDRowByCodeFast(code)) { clearInterval(timer); resolve(true); return; }
                if (Date.now() - start > timeoutMs) { clearInterval(timer); resolve(false); }
            }, 60);
        });
    }

    // Skips codes already present, then types + autosuggest-clicks the rest.
    // Polls for the row to actually appear instead of a blind fixed sleep,
    // so it settles as soon as ECW finishes inserting (usually well under
    // the old flat delay).
    async function addSingleICDCodeViaSearch(code) {
        if (findICDRowByCodeFast(code)) return true;

        // Same reasoning as addSingleCPT — clear any leftover confirm
        // dialog before it blocks this new action too.
        clickAnyYesButton();

        const input = getICDSearchInput();
        if (!input) { console.warn("ICD search box not found/visible"); return false; }

        input.focus();
        input.value = code;
        input.dispatchEvent(new Event("input", { bubbles: true }));
        // autocompleteData is bound to ng-keyup, so a real keyup event is required
        input.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true, key: code.slice(-1) }));

        const suggestion = await waitForICDSuggestion(code);
        if (!suggestion) { console.warn(`No ICD autosuggest match found for "${code}"`); return false; }
        suggestion.click();
        return await waitForICDRowAppear(code);
    }

    async function addICDCodesFast(codes) {
        prefetchICDLookups(codes);   // all lookups in parallel up front
        const results = [];
        for (const raw of codes) {
            const code = (raw || '').trim();
            if (!code) continue;
            const ok = await addSingleICDCodeFast(code);
            results.push({ code, ok });
        }
        const failed = results.filter(r => !r.ok).map(r => r.code);
        if (failed.length) {
            alert(`Could not add ICD: ${failed.join(", ")}\n(check the code is valid, or add it manually)`);
        }
        return results;
    }

    // ====================== DIRECT INJECTION (ported from Getwell 6.00 in v1.96) ======================
    // Adds ICD/CPT codes straight into eCW's Billing Angular scope instead of
    // typing into the search box and clicking an autosuggest row:
    //   ICD : LookupDiagnosisCodes.jsp  -> scope.addToSelectedListFromGrid(icd)
    //   CPT : LookupCPTCodes.jsp        -> scope.setBillingInsightsCpt({action:'add', isEm, cpt})
    //         (E&M codes fall back to the VisitCodes catalog when the general
    //          CPTCodes+HCPCS catalog has no exact match)
    //
    // SAFETY / FALLBACK RULES
    //  - Every injection failure is recorded and surfaced in the
    //    "Injection issues" panel (and the console) so it can be tested
    //    separately. Nothing fails silently.
    //  - On failure the old search-and-select path runs automatically, so a
    //    coder is never left worse off than before injection.
    //  - EXCEPTION: if the code already landed in eCW's scope data but the
    //    grid never showed it, the search fallback is NOT run — that could
    //    add the same code twice. It is reported instead.
    //  - All page globals go through `window` (= unsafeWindow under the
    //    loader). Bare `angular` / `XMLWriter` etc. are NOT reliably visible
    //    from the Tampermonkey sandbox.
    //
    // Console helpers (window.smcInjection):
    //   .disable() / .enable() / .isEnabled()  -> kill switch (persists per browser)
    //   .errors()   -> table of recorded injection issues
    //   .copy()     -> copy the issue report as text
    //   .clear()    -> clear recorded issues
    //   .testICD('E11.9')            -> injection ONLY, no fallback
    //   .testCPT('99213', true)      -> injection ONLY, no fallback (2nd arg = isEm)
    //   .lookupICD('E11.9') / .lookupCPT('99213', true) -> lookup only, adds nothing
    const INJECT_ENABLED_KEY = 'smc_parkchester_injection_enabled';
    const INJECT_ERRORS_KEY = 'smc_parkchester_injection_errors';
    const INJECT_MAX_STORED = 50;
    const INJECT_HTTP_TIMEOUT_MS = 15000;
    const INJECT_ICD_CONFIRM_MS = 4000;
    const INJECT_CPT_CONFIRM_MS = 6000;   // associated-CPT processing is async
    const INJECT_ICD_ENDPOINT = '/mobiledoc/jsp/catalog/xml/edi/LookupDiagnosisCodes.jsp?parentId=0';
    const INJECT_CPT_ENDPOINT = '/mobiledoc/jsp/catalog/xml/edi/LookupCPTCodes.jsp?parentId=0&encId=';

    let injectionIssues = [];
    let injectionPanelTimer = null;

    function isInjectionEnabled() {
        try { return localStorage.getItem(INJECT_ENABLED_KEY) !== '0'; } catch { return true; }
    }

    function setInjectionEnabled(on) {
        try { localStorage.setItem(INJECT_ENABLED_KEY, on ? '1' : '0'); } catch {}
        console.info(`SmartCoder: direct injection ${on ? 'ENABLED' : 'DISABLED (search-and-select only)'}.`);
        return on;
    }

    // stage values: precheck | api-missing | lookup-http | lookup-parse |
    // no-exact-match | api-threw | not-confirmed | side-effect
    class InjectionError extends Error {
        constructor(stage, message, detail = {}, opts = {}) {
            super(message);
            this.name = 'InjectionError';
            this.stage = stage;
            this.detail = detail;
            this.noFallback = !!opts.noFallback;
        }
    }

    function toInjectionError(err) {
        if (err instanceof InjectionError) return err;
        return new InjectionError('unexpected', String(err?.message || err), { stack: String(err?.stack || '').slice(0, 600) });
    }

    const injNorm = code => String(code || '').trim().toUpperCase();
    const injSleep = ms => new Promise(r => setTimeout(r, ms));
    const injText = (el, sel) => el.querySelector(sel)?.textContent?.trim() || '';

    function getBillingScopeForInjection() {
        const ng = window.angular;
        if (!ng || typeof ng.element !== 'function') {
            throw new InjectionError('precheck', 'AngularJS is not reachable from the script (window.angular missing).');
        }
        const billingBtn = document.querySelector('#billingBtn1');
        if (!billingBtn) {
            throw new InjectionError('precheck', 'Billing screen is not open (#billingBtn1 not found).');
        }
        let scope = null;
        try { scope = ng.element(billingBtn).scope(); } catch (e) {
            throw new InjectionError('precheck', `angular.element(#billingBtn1).scope() threw: ${e?.message || e}`);
        }
        if (!scope) {
            throw new InjectionError('precheck', 'Billing Angular scope not found (debug info may be disabled on this page).');
        }
        return scope;
    }

    function requireXmlHelpers() {
        const missing = ['XMLWriter', 'startSoapPacket', 'addElement', 'endSoapPacket']
            .filter(name => typeof window[name] !== 'function');
        if (missing.length) {
            throw new InjectionError('precheck', `eCW XML helper function(s) not found: ${missing.join(', ')}.`);
        }
    }

    // Runs fn inside a digest without ever triggering
    // "$digest already in progress".
    function injSafeApply(scope, fn) {
        const phase = scope.$root && scope.$root.$$phase;
        if (phase === '$apply' || phase === '$digest') {
            fn();
        } else {
            scope.$apply(fn);
        }
    }

    function injNudgeDigest(scope) {
        try { if (typeof scope.$applyAsync === 'function') scope.$applyAsync(); } catch {}
    }

    function injCreateWriter() {
        return new window.XMLWriter('ISO-8859-1', '1.0');
    }

    function injAdd(xw, name, value) {
        window.addElement(xw, name, value, 'xsi:type', 'xsd:string');
    }

    async function injPostLookup(path, xml, label) {
        let url = path;
        if (typeof window.makeURL === 'function') {
            try { url = window.makeURL(url); } catch { url = path; }
        }
        const fetchFn = typeof window.fetch === 'function' ? window.fetch.bind(window) : fetch;
        const controller = typeof AbortController === 'function' ? new AbortController() : null;
        const timer = controller ? setTimeout(() => controller.abort(), INJECT_HTTP_TIMEOUT_MS) : null;
        let response, text;
        try {
            response = await fetchFn(url, {
                method: 'POST',
                credentials: 'same-origin',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                body: new URLSearchParams({ FormData: xml }).toString(),
                signal: controller ? controller.signal : undefined
            });
            text = await response.text();
        } catch (e) {
            const aborted = e?.name === 'AbortError';
            throw new InjectionError('lookup-http', aborted
                ? `${label} lookup timed out after ${INJECT_HTTP_TIMEOUT_MS / 1000}s.`
                : `${label} lookup request failed: ${e?.message || e}`);
        } finally {
            if (timer) clearTimeout(timer);
        }
        if (!response.ok) {
            throw new InjectionError('lookup-http', `${label} lookup returned HTTP ${response.status}.`,
                { responseSnippet: String(text || '').slice(0, 300) });
        }
        if (!text || !text.includes('<')) {
            throw new InjectionError('lookup-parse', `${label} lookup returned a non-XML response.`,
                { responseSnippet: String(text || '').slice(0, 300) });
        }
        const doc = new DOMParser().parseFromString(text, 'text/xml');
        if (doc.querySelector('parsererror')) {
            throw new InjectionError('lookup-parse', `${label} lookup returned invalid XML (session expired or server error page?).`,
                { responseSnippet: text.slice(0, 300) });
        }
        return doc;
    }

    // ---------- ICD lookup (mirrors the captured LookupDiagnosisCodes.jsp request) ----------
    function injBuildICDLookupXml(code, encounterDate) {
        const xw = injCreateWriter();
        window.startSoapPacket(xw);
        xw.writeStartElement('lookup');
        xw.writeAttributeString('xsi:type', 'xsd:string');
        injAdd(xw, 'searchBy', 'code');
        injAdd(xw, 'code', String(code).trim().toLowerCase());
        injAdd(xw, 'keyName', 'Assessments');
        injAdd(xw, 'ShowCodes', '1');
        injAdd(xw, 'ValidDate', encounterDate || '');
        injAdd(xw, 'counter', '1');
        injAdd(xw, 'maxcount', '12');
        injAdd(xw, 'StartWith', 'Starts With');
        xw.writeEndElement();
        window.endSoapPacket(xw);
        return xw.flush();
    }

    async function injLookupICD(code) {
        code = injNorm(code);
        const scope = getBillingScopeForInjection();
        requireXmlHelpers();
        const doc = await injPostLookup(INJECT_ICD_ENDPOINT, injBuildICDLookupXml(code, scope.encounterDate), `ICD ${code}`);
        return [...doc.querySelectorAll('ICDCodes > icd')].map(icd => ({
            itemId: injText(icd, 'itemId'),
            code: injText(icd, 'code'),
            name: injText(icd, 'name'),
            snowMedCode: injText(icd, 'snowMedCode'),
            hasMultiple: injText(icd, 'hasMultiple'),
            overdue: injText(icd, 'overdue'),
            ecwstatus: injText(icd, 'ecwstatus'),
            raf: injText(icd, 'raf'),
            ValidFrom: injText(icd, 'ValidFrom'),
            ValidTo: injText(icd, 'ValidTo'),
            icdversion: injText(icd, 'icdversion')
        }));
    }

    // ---------- CPT lookup (mirrors eCW's own creatCPTXml()) ----------
    // catalog: "normal" = CPTCodes + HCPCS, "visit" = VisitCodes
    function injBuildCPTLookupXml(code, catalog) {
        const xw = injCreateWriter();
        window.startSoapPacket(xw);
        xw.writeStartElement('lookup');
        xw.writeAttributeString('xsi:type', 'xsd:string');
        injAdd(xw, 'searchBy', 'code');
        injAdd(xw, 'code', String(code).trim());
        injAdd(xw, 'counter', '1');
        if (catalog === 'visit') {
            injAdd(xw, 'keyName', 'VisitCodes');
        } else {
            injAdd(xw, 'keyName', 'CPTCodes');
            injAdd(xw, 'keyName', 'HCPCS');
        }
        injAdd(xw, 'maxcount', '12');
        injAdd(xw, 'bActive', 'Active');
        injAdd(xw, 'ShowInvalid', '0');
        injAdd(xw, 'Fee', '');
        injAdd(xw, 'Amount', '0.00');
        injAdd(xw, 'FeeSchId', '1');
        injAdd(xw, 'ValidDate', '');       // eCW's creatCPTXml() sends a BLANK ValidDate here
        injAdd(xw, 'inlinelookup', 'yes');
        xw.writeEndElement();
        window.endSoapPacket(xw);
        return xw.flush();
    }

    async function injLookupCPTCatalog(code, catalog, encounterId) {
        const doc = await injPostLookup(
            INJECT_CPT_ENDPOINT + encodeURIComponent(encounterId),
            injBuildCPTLookupXml(code, catalog),
            `CPT ${code} (${catalog})`
        );
        return [...doc.querySelectorAll('procedures > procedure')].map(p => ({
            itemId: injText(p, 'itemId'),
            code: injText(p, 'code'),
            name: injText(p, 'name'),
            Mod1: injText(p, 'Mod1'),
            Mod2: injText(p, 'Mod2'),
            Mod3: injText(p, 'Mod3'),
            Mod4: injText(p, 'Mod4'),
            units: injText(p, 'units'),
            chargecode: injText(p, 'chargecode'),
            DocumentMinutes: injText(p, 'DocumentMinutes'),
            TimedCode: injText(p, 'TimedCode')
        }));
    }

    // ---------- Pinned itemIds (2.12) ----------
    // Verified on Hasan Sheikh's eCW (VisitCodes catalog). When one of these
    // codes is pushed, the catalog row with exactly this itemId is used.
    const HS_PINNED_CPT_ITEM_IDS = {
        // Preventive — new patient
        '99381': '188181', '99382': '188182', '99383': '188183', '99384': '455',
        '99385': '456',    '99386': '457',    '99387': '458',
        // Preventive — established patient
        '99391': '188178', '99392': '188179', '99393': '188180', '99394': '459',
        '99395': '460',    '99396': '461',    '99397': '462',
        // Medicare AWV
        'G0438': '275969', 'G0439': '275970',
        // Office visit — new patient
        '99202': '443', '99203': '444', '99204': '445', '99205': '446',
        // Office visit — established patient
        '99211': '447', '99212': '448', '99213': '449', '99214': '450', '99215': '451',
        // Common to all 6 clients (2.13)
        '3017F': '196823', '3077F': '196846', '3078F': '196847', '3080F': '196849',
        '90471': '140689', '90472': '140690', '93000': '134644', '99051': '196761',
        '99401': '48479', 'G0009': '135801', 'G0101': '135822', 'Q0091': '137528'
    };
    window.__hsPinnedItemIds = HS_PINNED_CPT_ITEM_IDS;

    async function injLookupCPT(code, isEm = false) {
        code = injNorm(code);
        const scope = getBillingScopeForInjection();
        requireXmlHelpers();
        if (!scope.encounterId) {
            throw new InjectionError('precheck', 'Billing scope has no encounterId — cannot run the CPT lookup.');
        }
        const pinnedId = HS_PINNED_CPT_ITEM_IDS[code];
        if (pinnedId) {
            const [normalRes, visitRes] = await Promise.all([
                injLookupCPTCatalog(code, 'normal', scope.encounterId).catch(() => []),
                injLookupCPTCatalog(code, 'visit', scope.encounterId).catch(() => [])
            ]);
            const pinVisit = visitRes.find(x => injCodeText(x) === code && String(x.itemId).trim() === pinnedId);
            const pinNormal = normalRes.find(x => injCodeText(x) === code && String(x.itemId).trim() === pinnedId);
            const pin = pinVisit || pinNormal;
            if (pin) {
                return { results: normalRes.concat(visitRes), exact: [pin], catalog: pinVisit ? 'visit' : 'normal', pinned: true };
            }
            console.warn(`[SmartCoder] Pinned itemId ${pinnedId} for ${code} not returned by eCW — using the default pick.`,
                { normal: normalRes.map(x => `${x.code}:${x.itemId}`), visit: visitRes.map(x => `${x.code}:${x.itemId}`) });
            const nEx = normalRes.filter(x => injCodeText(x) === code);
            if (nEx.length) return { results: normalRes, exact: nEx, catalog: 'normal' };
            return { results: normalRes.concat(visitRes), exact: visitRes.filter(x => injCodeText(x) === code), catalog: 'visit' };
        }
        // E&M: query both catalogs AT THE SAME TIME (one round-trip instead
        // of two). Same preference as before: a CPTCodes+HCPCS exact match
        // wins; VisitCodes is used only when that has none.
        const [normalResults, visitResults] = await Promise.all([
            injLookupCPTCatalog(code, 'normal', scope.encounterId),
            isEm ? injLookupCPTCatalog(code, 'visit', scope.encounterId).catch(err => ({ err })) : Promise.resolve([])
        ]);
        const normalExact = normalResults.filter(x => injCodeText(x) === code);
        if (normalExact.length || !isEm) return { results: normalResults, exact: normalExact, catalog: 'normal' };
        if (visitResults && visitResults.err) throw visitResults.err;
        return {
            results: normalResults.concat(visitResults),
            exact: visitResults.filter(x => injCodeText(x) === code),
            catalog: 'visit'
        };
    }

    // ---------- exact-case code handling (6.00) ----------
    // eCW's catalog can hold the same code in two cases (e.g. "1170f" and
    // "1170F"). Only the UPPERCASE form is used, so:
    //  - lookups accept ONLY a result whose code text is exactly the
    //    uppercase code (a lowercase-only result = no match, reported);
    //  - the grid/scope "already present" checks are case-exact, so a
    //    "1170f" row no longer hides a missing "1170F";
    //  - a wrong-case CPT row on the chart is REPLACED: the uppercase code is
    //    looked up first (so nothing is removed unless the replacement
    //    exists), then the wrong-case row is deleted and the uppercase added.
    const injCodeText = x => String((x && x.code) || '').trim();

    function injPickExact(results, code) {
        const exact = results.filter(x => injCodeText(x) === code);
        const wrongCase = [...new Set(results.map(injCodeText).filter(c => c !== code && c.toUpperCase() === code))];
        return { exact, wrongCase };
    }

    function injNoMatchError(kind, code, results, suffix = '') {
        const { wrongCase } = injPickExact(results, code);
        return new InjectionError('no-exact-match', wrongCase.length
            ? `eCW only returned ${wrongCase.join(', ')} for ${code} — the lowercase form is not used, so it was NOT added${suffix}.`
            : `No exact eCW ${kind} match for ${code}${suffix}.`,
            { returnedCodes: results.map(injCodeText).slice(0, 12), wrongCase });
    }

    function injCPTRowText(row) {
        return (row.querySelector('td:nth-child(2)')?.textContent || '').trim();
    }

    function injCPTRowExact(code) {
        return getCPTRows().find(r => injCPTRowText(r) === code) || null;
    }

    function injCPTWrongCaseRows(code) {
        return getCPTRows().filter(r => { const t = injCPTRowText(r); return t !== code && t.toUpperCase() === code; });
    }

    // Every CPT row whose code contains lowercase letters -> [{text, upper}]
    function getWrongCaseCPTCodes() {
        const seen = new Set();
        const out = [];
        getCPTRows().forEach(r => {
            const text = injCPTRowText(r);
            if (!text || !/[a-z]/.test(text) || seen.has(text)) return;
            seen.add(text);
            out.push({ text, upper: text.toUpperCase() });
        });
        return out;
    }

    // Adds "replace 1170f with 1170F" items to an Analyze result so they are
    // visible in the panel and fixed by Apply.
    function appendCaseFixItems(state) {
        if (!state || !Array.isArray(state.toAdd) || !isInjectionEnabled()) return state;
        const has = (list, c) => (list || []).some(i => injNorm(i.code) === c);
        getWrongCaseCPTCodes().forEach(({ text, upper }) => {
            if (has(state.toAdd, upper) || has(state.toDelete, upper)) return;
            state.toAdd.push({ code: upper, kind: 'cpt', reason: `Replace lowercase ${text} with ${upper}`, caseFix: text });
        });
        return state;
    }

    function injDeleteCPTRowAsync(row, text) {
        return new Promise(resolve => {
            try { deleteOneCPTRow(row, text, resolve); } catch (e) { resolve({ ok: false, error: e }); }
        });
    }

    // ---------- grid / scope readers ----------
    function injScopeHasICD(scope, code) {
        return (scope.icdData || []).some(x => x && String(x.medicalcode || '').trim().toUpperCase() === code);
    }

    function injScopeHasCPT(scope, code) {
        return (scope.cptData || []).some(x => x && injCodeText(x) === code);
    }

    function injCPTCodeCounts() {
        const counts = {};
        getCPTRows().forEach(row => {
            const c = injCPTRowText(row);
            if (c) counts[c] = (counts[c] || 0) + 1;
        });
        return counts;
    }

    async function injWaitFor(checkFn, timeoutMs, onTick, intervalMs = 100) {
        const start = Date.now();
        while (Date.now() - start < timeoutMs) {
            try { onTick && onTick(); } catch {}
            if (checkFn()) return true;
            await injSleep(intervalMs);
        }
        return !!checkFn();
    }

    // ---------- ICD lookup cache + parallel prefetch (5.97) ----------
    // The server lookup was the slow part of every ICD injection (one
    // round-trip per code, strictly one after another, and only after the
    // delete steps had finished). Now:
    //  - the first exact match per code is cached in this browser, keyed by
    //    the ICD fiscal year of the encounter date (ICD-10 updates every
    //    Oct 1), so common codes skip the server entirely;
    //  - quick actions / Analyze fire every ICD lookup IN PARALLEL up front,
    //    so they complete while the deletes are still running;
    //  - concurrent requests for the same code share one in-flight request;
    //  - a cached entry eCW refuses is dropped and re-looked-up fresh once
    //    before the search-and-select fallback is used.
    const INJECT_ICD_CACHE_KEY = 'smc_parkchester_icd_lookup_cache_v1';
    const INJECT_CPT_CACHE_KEY = 'smc_parkchester_cpt_lookup_cache_v1';
    const INJECT_CACHE_TTL_MS = 14 * 24 * 60 * 60 * 1000;
    const INJECT_CACHE_MAX = 500;
    const injLookupCaches = {
        icd: { storageKey: INJECT_ICD_CACHE_KEY, mem: null },
        cpt: { storageKey: INJECT_CPT_CACHE_KEY, mem: null }
    };
    const injLookupInflight = new Map();   // "icd:FY2026|E11.9" / "cpt:2026|em|99213" -> Promise
    let injectionTimings = [];

    // ICD-10 updates every Oct 1 -> key ICD entries by fiscal year.
    function injIcdFiscalYear(dateStr) {
        const s = String(dateStr || '');
        let y, m;
        let mt = s.match(/^(\d{1,2})\/\d{1,2}\/(\d{4})/);          // MM/DD/YYYY
        if (mt) { m = +mt[1]; y = +mt[2]; }
        else if ((mt = s.match(/^(\d{4})-(\d{1,2})-\d{1,2}/))) {  // YYYY-MM-DD
            y = +mt[1]; m = +mt[2];
        }
        if (!y || !m) return `raw:${s || 'none'}`;
        return `FY${m >= 10 ? y + 1 : y}`;
    }

    // CPT/HCPCS update every Jan 1 -> key CPT entries by calendar year.
    function injCptYear(dateStr) {
        const s = String(dateStr || '');
        const mt = s.match(/^\d{1,2}\/\d{1,2}\/(\d{4})/) || s.match(/^(\d{4})-\d{1,2}-\d{1,2}/);
        return mt ? mt[1] : `raw:${s || 'none'}`;
    }

    function injCacheObj(kind) {
        const c = injLookupCaches[kind];
        if (c.mem) return c.mem;
        try { c.mem = JSON.parse(localStorage.getItem(c.storageKey) || '{}') || {}; }
        catch { c.mem = {}; }
        return c.mem;
    }

    function injCacheSave(kind) {
        const cache = injCacheObj(kind);
        const keys = Object.keys(cache);
        if (keys.length > INJECT_CACHE_MAX) {
            keys.sort((a, b) => (cache[a].ts || 0) - (cache[b].ts || 0))
                .slice(0, keys.length - INJECT_CACHE_MAX)
                .forEach(k => delete cache[k]);
        }
        try { localStorage.setItem(injLookupCaches[kind].storageKey, JSON.stringify(cache)); } catch {}
    }

    function injCacheGet(kind, key) {
        const cache = injCacheObj(kind);
        const hit = cache[key];
        if (!hit || !hit.selected) return null;
        if (Date.now() - (hit.ts || 0) > INJECT_CACHE_TTL_MS) { delete cache[key]; return null; }
        return hit;
    }

    function injCacheSet(kind, key, value) {
        injCacheObj(kind)[key] = { ...value, ts: Date.now() };
        injCacheSave(kind);
    }

    function injCacheDrop(kind, key) {
        const cache = injCacheObj(kind);
        if (cache[key]) { delete cache[key]; injCacheSave(kind); }
    }

    function injCacheClearAll() {
        Object.values(injLookupCaches).forEach(c => {
            c.mem = {};
            try { localStorage.removeItem(c.storageKey); } catch {}
        });
    }

    // Shared cache -> in-flight -> server resolution for both code types.
    async function injResolveCached(kind, key, fresh, fetchFn) {
        const flightKey = `${kind}:${key}`;
        if (!fresh) {
            const cached = injCacheGet(kind, key);
            if (cached) return { ...cached, source: 'cache', key };
            if (injLookupInflight.has(flightKey)) {
                const shared = await injLookupInflight.get(flightKey);
                return { ...shared, source: 'prefetch', key };
            }
        }
        const promise = (async () => {
            const value = await fetchFn();
            injCacheSet(kind, key, value);
            return { ...value, source: 'server', key };
        })();
        injLookupInflight.set(flightKey, promise);
        try { return await promise; }
        finally { if (injLookupInflight.get(flightKey) === promise) injLookupInflight.delete(flightKey); }
    }

    // Resolves a code to its first exact eCW match: cache -> in-flight -> server.
    async function injResolveICD(code, scope, { fresh = false } = {}) {
        const key = `${injIcdFiscalYear(scope.encounterDate)}|${code}`;
        const r = await injResolveCached('icd', key, fresh, async () => {
            const results = await injLookupICD(code);
            const { exact } = injPickExact(results, code);
            if (!exact.length) throw injNoMatchError('ICD', code, results);
            return { selected: exact[0] };   // rule: FIRST exact (case-exact) result
        });
        if (injCodeText(r.selected) !== code) {          // wrong-case entry cached by an older build
            injCacheDrop('icd', key);
            return injResolveICD(code, scope, { fresh: true });
        }
        return r;
    }

    // Fire-and-forget: start every lookup now, in parallel. Never throws;
    // any failure is simply re-hit (and reported) by the real add later.
    function prefetchICDLookups(codes) {
        try {
            if (!isInjectionEnabled()) return;
            const scope = getBillingScopeForInjection();
            requireXmlHelpers();
            [...new Set((codes || []).map(injNorm).filter(Boolean))]
                .filter(code => !findICDRowByCodeFast(code))
                .forEach(code => { injResolveICD(code, scope).catch(() => {}); });
        } catch { /* billing not open etc. — the add path handles and reports it */ }
    }

    function injRecordTiming(entry) {
        injectionTimings.push(entry);
        if (injectionTimings.length > 100) injectionTimings = injectionTimings.slice(-100);
        console.debug(`SmartCoder ${entry.type} inject ${entry.code}: ${entry.totalMs}ms (lookup ${entry.lookupMs}ms via ${entry.source}, add ${entry.addMs}ms, grid ${entry.confirmMs}ms)`);
    }

    // ---------- ICD injection ----------
    async function injectICD(rawCode) {
        const code = injNorm(rawCode);
        if (!code) throw new InjectionError('precheck', 'Empty ICD code.');
        if (findICDRowByCodeFast(code)) return { ok: true, message: 'Already present' };

        const scope = getBillingScopeForInjection();
        requireXmlHelpers();
        if (typeof scope.addToSelectedListFromGrid !== 'function') {
            throw new InjectionError('api-missing', 'scope.addToSelectedListFromGrid() not found on the Billing scope.');
        }

        if (injScopeHasICD(scope, code)) {
            // In eCW's data but not drawn yet — wait for the grid instead of adding again.
            injNudgeDigest(scope);
            const shown = await injWaitFor(() => !!findICDRowByCodeFast(code), 1500, null, 50);
            if (shown) return { ok: true, message: 'Already present' };
            throw new InjectionError('not-confirmed',
                `ICD ${code} is already in eCW's billing data but is not visible in the ICD grid.`, {}, { noFallback: true });
        }

        // Remove only broken, code-less rows left by earlier failed attempts.
        const badRows = (scope.icdData || []).filter(x => !x || !x.medicalcode);
        if (badRows.length) {
            console.warn(`SmartCoder injection: removing ${badRows.length} invalid empty ICD row(s) from scope.`, badRows);
            injSafeApply(scope, () => {
                scope.icdData = (scope.icdData || []).filter(x => x && x.medicalcode);
            });
        }

        const t0 = performance.now();
        let resolved = await injResolveICD(code, scope);
        const t1 = performance.now();

        // One attempt = add + wait for the grid. Returns 'ok' | 'in-scope' | 'absent'.
        const attempt = async selected => {
            try {
                injSafeApply(scope, () => scope.addToSelectedListFromGrid(selected));
            } catch (e) {
                if (injScopeHasICD(scope, code)) {
                    throw new InjectionError('api-threw', `addToSelectedListFromGrid threw: ${e?.message || e}`,
                        { selected }, { noFallback: true });
                }
                return { state: 'threw', error: e };
            }
            const confirmed = await injWaitFor(
                () => !!findICDRowByCodeFast(code),
                INJECT_ICD_CONFIRM_MS,
                dismissAssociatedCPTModalIfPresent,
                50
            );
            if (confirmed) return { state: 'ok' };
            if (injScopeHasICD(scope, code)) {
                injNudgeDigest(scope);
                if (await injWaitFor(() => !!findICDRowByCodeFast(code), 1500, null, 50)) return { state: 'ok' };
                return { state: 'in-scope' };
            }
            return { state: 'absent' };
        };

        let result = await attempt(resolved.selected);
        const t2 = performance.now();

        // A cached/prefetched entry eCW didn't accept: drop it, look up fresh, retry once.
        if ((result.state === 'absent' || result.state === 'threw') && resolved.source !== 'server') {
            injCacheDrop('icd', resolved.key);
            resolved = await injResolveICD(code, scope, { fresh: true });
            result = await attempt(resolved.selected);
        }

        const t3 = performance.now();
        injRecordTiming({
            type: 'ICD', code, source: resolved.source,
            lookupMs: Math.round(t1 - t0), addMs: Math.round(t2 - t1),
            confirmMs: Math.round(t3 - t2), totalMs: Math.round(t3 - t0), result: result.state
        });

        if (result.state === 'ok') return { ok: true, message: null, selected: resolved.selected, source: resolved.source };
        if (result.state === 'threw') {
            throw new InjectionError('api-threw', `addToSelectedListFromGrid threw: ${result.error?.message || result.error}`,
                { selected: resolved.selected });
        }
        const inScope = result.state === 'in-scope';
        throw new InjectionError('not-confirmed', inScope
            ? `ICD ${code} was added to eCW's data but never appeared in the grid.`
            : `ICD ${code} was sent to eCW but was not added (not in scope data or grid).`,
            { selected: resolved.selected, source: resolved.source }, { noFallback: inScope });
    }

    // ---------- CPT resolve + prefetch (5.98) ----------
    async function injResolveCPT(code, isEm, scope, { fresh = false } = {}) {
        const key = `${injCptYear(scope.encounterDate)}|${HS_PINNED_CPT_ITEM_IDS[code] ? 'pin' + HS_PINNED_CPT_ITEM_IDS[code] : (isEm ? 'em' : 'cpt')}|${code}`;
        const r = await injResolveCached('cpt', key, fresh, async () => {
            const lookup = await injLookupCPT(code, isEm);
            if (!lookup.exact.length) {
                throw injNoMatchError('CPT', code, lookup.results,
                    isEm ? ' (searched CPTCodes+HCPCS and VisitCodes)' : ' (searched CPTCodes+HCPCS)');
            }
            return { selected: lookup.exact[0], catalog: lookup.catalog };   // rule: FIRST exact (case-exact) result
        });
        if (injCodeText(r.selected) !== code) {          // wrong-case entry cached by an older build
            injCacheDrop('cpt', key);
            return injResolveCPT(code, isEm, scope, { fresh: true });
        }
        return r;
    }

    // Fire-and-forget parallel CPT lookups. items: [{code, isEm}]
    function prefetchCPTLookups(items) {
        try {
            if (!isInjectionEnabled()) return;
            const scope = getBillingScopeForInjection();
            requireXmlHelpers();
            if (!scope.encounterId) return;
            const seen = new Set();
            (items || []).forEach(it => {
                const code = injNorm(it && it.code);
                const isEm = !!(it && it.isEm);
                if (!code || seen.has(`${isEm}|${code}`) || injCPTRowExact(code)) return;
                seen.add(`${isEm}|${code}`);
                injResolveCPT(code, isEm, scope).catch(() => {});
            });
        } catch { /* the add path handles and reports it */ }
    }

    // Prefetch for an Analyze/Apply toAdd list (ICD + CPT + E&M together).
    function prefetchAnalysisLookups(items) {
        const list = items || [];
        prefetchICDLookups(list.filter(i => i.kind === 'icd').map(i => i.code));
        prefetchCPTLookups(list.filter(i => i.kind !== 'icd').map(i => ({ code: i.code, isEm: i.kind === 'em' })));
    }

    // ---------- CPT injection ----------
    async function injectCPT(rawCode, isEm = false) {
        const code = injNorm(rawCode);
        if (!code) throw new InjectionError('precheck', 'Empty CPT code.');
        if (injCPTRowExact(code)) return { ok: true, message: 'Already present' };
        const wrongCaseRows = injCPTWrongCaseRows(code);

        const scope = getBillingScopeForInjection();
        requireXmlHelpers();
        if (typeof scope.setBillingInsightsCpt !== 'function') {
            throw new InjectionError('api-missing', 'scope.setBillingInsightsCpt() not found on the Billing scope.');
        }
        if (!scope.encounterId) {
            throw new InjectionError('precheck', 'Billing scope has no encounterId — cannot run the CPT lookup.');
        }

        if (injScopeHasCPT(scope, code)) {
            injNudgeDigest(scope);
            const shown = await injWaitFor(() => !!injCPTRowExact(code), 1500, null, 50);
            if (shown) return { ok: true, message: 'Already present' };
            throw new InjectionError('not-confirmed',
                `CPT ${code} is already in eCW's billing data but is not visible in the CPT grid.`, {}, { noFallback: true });
        }

        const t0 = performance.now();
        let resolved = await injResolveCPT(code, isEm, scope);   // throws before anything is deleted
        const t1 = performance.now();

        // Replace wrong-case row(s) (e.g. 1170f) now that 1170F is confirmed to exist.
        const replacedFrom = [];
        for (const row of wrongCaseRows) {
            const text = injCPTRowText(row);
            if (!text || !document.body.contains(row)) continue;
            const del = await injDeleteCPTRowAsync(row, text);
            if (!del || !del.ok) {
                throw new InjectionError('case-fix',
                    `Could not delete wrong-case row ${text}${del && del.blocked ? ' (eCW blocks deleting it here)' : ''} — ${code} was NOT added. Replace it manually.`,
                    { wrongCase: text }, { noFallback: true });
            }
            replacedFrom.push(text);
        }
        const replaceNote = replacedFrom.length ? ` (replaced ${replacedFrom.join(', ')})` : '';
        let before = injCPTCodeCounts();

        // One attempt = add + wait for the grid. -> {state: 'ok'|'in-scope'|'absent'|'threw'}
        const attempt = async selected => {
            before = injCPTCodeCounts();
            try {
                // NOT wrapped in $apply — setBillingInsightsCpt/addCode runs its
                // own digest internally (wrapping it throws "$digest already in progress").
                scope.setBillingInsightsCpt({ action: 'add', isEm: Boolean(isEm), cpt: selected });
            } catch (e) {
                if (injScopeHasCPT(scope, code)) {
                    throw new InjectionError('api-threw', `setBillingInsightsCpt threw: ${e?.message || e}`,
                        { selected }, { noFallback: true });
                }
                return { state: 'threw', error: e };
            }
            let confirmed = await injWaitFor(() => !!injCPTRowExact(code), INJECT_CPT_CONFIRM_MS / 2, null, 50);
            if (!confirmed) {
                injNudgeDigest(scope);
                confirmed = await injWaitFor(() => !!injCPTRowExact(code), INJECT_CPT_CONFIRM_MS / 2, null, 50);
            }
            if (confirmed) return { state: 'ok' };
            return { state: injScopeHasCPT(scope, code) ? 'in-scope' : 'absent' };
        };

        let result = await attempt(resolved.selected);
        const t2 = performance.now();

        // A cached/prefetched entry eCW didn't accept: drop it, look up fresh, retry once.
        if ((result.state === 'absent' || result.state === 'threw') && resolved.source !== 'server') {
            injCacheDrop('cpt', resolved.key);
            resolved = await injResolveCPT(code, isEm, scope, { fresh: true });
            result = await attempt(resolved.selected);
        }

        const t3 = performance.now();
        injRecordTiming({
            type: isEm ? 'E&M' : 'CPT', code, source: resolved.source,
            lookupMs: Math.round(t1 - t0), addMs: Math.round(t2 - t1),
            confirmMs: Math.round(t3 - t2), totalMs: Math.round(t3 - t0), result: result.state
        });

        const lostWarning = replacedFrom.length ? ` WARNING: ${replacedFrom.join(', ')} was already removed — add ${code} manually.` : '';
        if (result.state === 'threw') {
            throw new InjectionError('api-threw', `setBillingInsightsCpt threw: ${result.error?.message || result.error}.${lostWarning}`,
                { selected: resolved.selected, catalog: resolved.catalog, replacedFrom });
        }
        if (result.state !== 'ok') {
            const inScope = result.state === 'in-scope';
            throw new InjectionError('not-confirmed', (inScope
                ? `CPT ${code} was added to eCW's data but never appeared in the grid.`
                : `CPT ${code} was sent to eCW but was not added (not in scope data or grid).`) + lostWarning,
                { selected: resolved.selected, catalog: resolved.catalog, source: resolved.source, replacedFrom }, { noFallback: inScope });
        }
        if (replacedFrom.length) {
            showQuickNotice(`Replaced ${replacedFrom.join(', ')} with ${code}.`);
            console.info(`SmartCoder: replaced wrong-case CPT ${replacedFrom.join(', ')} with ${code}.`);
        }

        // Side-effect check: an add must never silently replace an existing
        // code. E&M adds get a short settle (eCW may swap visit codes async).
        if (isEm) await injSleep(150);
        const after = injCPTCodeCounts();
        const lost = Object.keys(before).filter(c => c !== code && (after[c] || 0) < before[c]);
        if (lost.length) {
            recordInjectionIssue({
                type: isEm ? 'E&M' : 'CPT', code, stage: 'side-effect',
                reason: `Adding ${code} removed existing CPT row(s): ${lost.join(', ')}. Re-add them manually and check this code.`,
                fallback: 'n/a — code was added', detail: { lost, catalog: resolved.catalog }
            });
        }
        return { ok: true, message: replacedFrom.length ? `Replaced ${replacedFrom.join(', ')} with ${code}` : null,
            selected: resolved.selected, catalog: resolved.catalog, source: resolved.source, replacedFrom };
    }

    // ---------- CPT batch injection (5.99) ----------
    // Sends every non-E&M CPT to eCW back-to-back, then waits ONCE for all
    // rows, instead of add -> wait -> add -> wait. eCW's setBillingInsightsCpt
    // was built for one code at a time, so the batch VERIFIES itself:
    //  - any code that didn't show up is re-added one-by-one (injection,
    //    then search fallback) and reported as "batch-missed";
    //  - a code that landed in eCW's data but not the grid is NOT re-added
    //    (duplicate risk) and is reported;
    //  - pre-existing rows that vanished, or a code that ended up twice, are
    //    reported so you can check them.
    // E&M codes are never batched (visit-code logic stays sequential).
    // Kill switch: smcInjection.batch(false)  -> back to one-by-one.
    const INJECT_BATCH_KEY = 'smc_parkchester_cpt_batch_enabled';
    const INJECT_BATCH_CONFIRM_MS = 6000;

    function isCPTBatchEnabled() {
        try { return isInjectionEnabled() && localStorage.getItem(INJECT_BATCH_KEY) !== '0'; } catch { return isInjectionEnabled(); }
    }

    function setCPTBatchEnabled(on) {
        try { localStorage.setItem(INJECT_BATCH_KEY, on ? '1' : '0'); } catch {}
        console.info(`SmartCoder: CPT batch injection ${on ? 'ENABLED' : 'DISABLED (one-by-one)'}.`);
        return on;
    }

    // codes: array of non-E&M CPT codes. Returns Map(code -> {ok, message}).
    async function addCPTCodesBatch(rawCodes) {
        const out = new Map();
        const codes = [...new Set((rawCodes || []).map(injNorm).filter(Boolean))];
        if (!codes.length) return out;

        const sequential = async list => {
            for (const c of list) out.set(c, await addSingleCPT(c));
            return out;
        };
        if (!isCPTBatchEnabled()) return sequential(codes);

        const pending = [];
        const caseFix = [];   // wrong-case row on the chart -> single path replaces it
        codes.forEach(c => {
            if (injCPTRowExact(c)) out.set(c, { ok: true, message: 'Already present' });
            else if (injCPTWrongCaseRows(c).length) caseFix.push(c);
            else pending.push(c);
        });
        if (pending.length <= 1) return sequential([...caseFix, ...pending]);

        let scope;
        try {
            scope = getBillingScopeForInjection();
            requireXmlHelpers();
            if (typeof scope.setBillingInsightsCpt !== 'function' || !scope.encounterId) throw new Error('not ready');
        } catch {
            return sequential([...caseFix, ...pending]);   // addSingleCPT reports the exact precheck problem per code
        }

        const t0 = performance.now();
        // 1) Resolve every code in parallel (cache / prefetch / server).
        const resolved = await Promise.all(pending.map(c =>
            injScopeHasCPT(scope, c)
                ? Promise.resolve({ code: c, skip: true })
                : injResolveCPT(c, false, scope).then(r => ({ code: c, r })).catch(err => ({ code: c, err }))
        ));
        const t1 = performance.now();

        const retryOneByOne = [];
        const sent = [];
        resolved.forEach(x => {
            if (x.skip || x.err) retryOneByOne.push(x.code);   // single path handles/reports these
            else sent.push(x);
        });

        // 2) Fire them all, back-to-back, in the original order.
        const before = injCPTCodeCounts();
        sent.forEach(x => {
            try {
                scope.setBillingInsightsCpt({ action: 'add', isEm: false, cpt: x.r.selected });
            } catch (e) {
                x.threw = e;
            }
        });

        // 3) Wait once for all of them.
        // Stops early once some rows have appeared and the grid then stays
        // unchanged for 1.2s (eCW finished; the rest are not coming), so a
        // dropped code gets repaired quickly instead of after the full timeout.
        const shownCount = () => sent.filter(x => !!injCPTRowExact(x.code)).length;
        const waitStart = Date.now();
        let lastCount = -1, lastChange = Date.now(), nudged = false;
        while (Date.now() - waitStart < INJECT_BATCH_CONFIRM_MS) {
            const n = shownCount();
            if (n === sent.length) break;
            if (n !== lastCount) { lastCount = n; lastChange = Date.now(); }
            else if (n > 0 && Date.now() - lastChange > 1200) {
                if (nudged) break;
                injNudgeDigest(scope); nudged = true; lastChange = Date.now();
            }
            if (!nudged && Date.now() - waitStart > INJECT_BATCH_CONFIRM_MS / 2) { injNudgeDigest(scope); nudged = true; }
            await injSleep(50);
        }
        const t2 = performance.now();

        // 4) Verify.
        sent.forEach(x => {
            if (injCPTRowExact(x.code)) {
                out.set(x.code, { ok: true, message: null });
            } else if (injScopeHasCPT(scope, x.code)) {
                out.set(x.code, { ok: false, message: 'Batch: in eCW data but not shown in grid' });
                recordInjectionIssue({ type: 'CPT', code: x.code, stage: 'batch-not-shown',
                    reason: `Batch add: ${x.code} is in eCW's billing data but never appeared in the grid.`,
                    fallback: 'NOT run (would risk a duplicate). Check the grid / reopen Billing.',
                    detail: { threw: x.threw ? String(x.threw.message || x.threw) : undefined } });
            } else {
                retryOneByOne.push(x.code);
                if (x.r.source !== 'server') injCacheDrop('cpt', x.r.key);
                recordInjectionIssue({ type: 'CPT', code: x.code, stage: 'batch-missed',
                    reason: x.threw
                        ? `Batch add: setBillingInsightsCpt threw (${x.threw.message || x.threw}).`
                        : `Batch add: eCW did not keep ${x.code} when sent together with ${sent.length - 1} other code(s).`,
                    fallback: 're-added one-by-one (see result below / grid)', detail: { batchSize: sent.length } });
            }
        });

        const after = injCPTCodeCounts();
        const lost = Object.keys(before).filter(c => (after[c] || 0) < before[c]);
        if (lost.length) {
            recordInjectionIssue({ type: 'CPT', code: sent.map(x => x.code).join(','), stage: 'side-effect',
                reason: `Batch add removed existing CPT row(s): ${lost.join(', ')}. Re-add them manually and check.`,
                fallback: 'n/a', detail: { lost } });
        }
        const dup = sent.map(x => x.code).filter(c => (after[c] || 0) > 1 && !(before[c] > 0));
        if (dup.length) {
            recordInjectionIssue({ type: 'CPT', code: dup.join(','), stage: 'batch-duplicate',
                reason: `Batch add produced duplicate row(s) for ${dup.join(', ')}.`,
                fallback: 'n/a — remove the extra row(s)', detail: { dup } });
        }

        injRecordTiming({ type: 'CPT batch', code: sent.map(x => x.code).join(','), source: `${sent.length} sent`,
            lookupMs: Math.round(t1 - t0), addMs: 0, confirmMs: Math.round(t2 - t1), totalMs: Math.round(t2 - t0),
            result: retryOneByOne.length ? `${retryOneByOne.length} retried` : 'ok' });

        // 5) Anything that didn't make it goes through the normal single path.
        return sequential([...caseFix, ...retryOneByOne]);
    }

    // ---------- issue reporting / notification ----------
    function loadStoredInjectionIssues() {
        try { return JSON.parse(localStorage.getItem(INJECT_ERRORS_KEY) || '[]') || []; } catch { return []; }
    }

    function recordInjectionIssue(entry) {
        let encounterId = '';
        try { encounterId = String(window.angular?.element(document.querySelector('#billingBtn1'))?.scope()?.encounterId || ''); } catch {}
        const full = { time: new Date().toISOString(), encounterId, version: SCRIPT_VERSION, ...entry };
        injectionIssues.push(full);
        try {
            const stored = loadStoredInjectionIssues();
            stored.push(full);
            localStorage.setItem(INJECT_ERRORS_KEY, JSON.stringify(stored.slice(-INJECT_MAX_STORED)));
        } catch {}
        console.warn(`SmartCoder injection issue [${full.type} ${full.code}] (${full.stage}): ${full.reason} | fallback: ${full.fallback}`, full.detail || '');
        clearTimeout(injectionPanelTimer);
        injectionPanelTimer = setTimeout(renderInjectionIssuePanel, 300);
    }

    function injectionReportText(list) {
        return (list || injectionIssues).map(e =>
            `[${e.time}] v${e.version} enc ${e.encounterId || '?'} | ${e.type} ${e.code} | stage: ${e.stage} | ${e.reason} | fallback: ${e.fallback}` +
            (e.detail && Object.keys(e.detail).length ? ` | detail: ${JSON.stringify(e.detail)}` : '')
        ).join('\n');
    }

    function copyInjectionReport() {
        const text = injectionReportText(injectionIssues.length ? injectionIssues : loadStoredInjectionIssues());
        const done = () => showQuickNotice('Injection issue report copied to clipboard.');
        if (navigator.clipboard?.writeText) {
            navigator.clipboard.writeText(text).then(done).catch(() => console.log(text));
        } else {
            console.log(text);
        }
        return text;
    }

    function renderInjectionIssuePanel() {
        if (!injectionIssues.length || !document.body) return;
        let box = document.getElementById('smcInjectionIssues');
        if (!box) {
            box = document.createElement('div');
            box.id = 'smcInjectionIssues';
            Object.assign(box.style, {
                position: 'fixed', bottom: '20px', right: '20px', width: '380px', maxHeight: '320px',
                overflowY: 'auto', background: '#fff', border: '1px solid #f87171', borderLeft: '5px solid #dc2626',
                borderRadius: '10px', boxShadow: '0 6px 18px rgba(0,0,0,0.18)', zIndex: '9999999',
                fontFamily: 'sans-serif', fontSize: '12px', color: '#1f2937', padding: '10px 12px'
            });
            document.body.appendChild(box);
        }
        const rows = injectionIssues.slice(-15).reverse().map(e => {
            const tone = /search-and-select OK/.test(e.fallback) ? '#b45309' : '#b91c1c';
            return `<div style="padding:5px 0;border-top:1px solid #f1f5f9;">
                <b>${escapeHtml(e.type)} ${escapeHtml(e.code)}</b>
                <span style="color:#6b7280;">· ${escapeHtml(e.stage)}</span><br>
                <span>${escapeHtml(e.reason)}</span><br>
                <span style="color:${tone};">Fallback: ${escapeHtml(e.fallback)}</span></div>`;
        }).join('');
        box.innerHTML = `
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:4px;">
                <b style="color:#b91c1c;">⚠ Injection issues (${injectionIssues.length}) — please test these</b>
                <span>
                    <button type="button" data-smc-inj="copy" style="font-size:11px;cursor:pointer;">Copy</button>
                    <button type="button" data-smc-inj="close" style="font-size:11px;cursor:pointer;">✕</button>
                </span>
            </div>${rows}`;
        box.querySelector('[data-smc-inj="copy"]').onclick = copyInjectionReport;
        box.querySelector('[data-smc-inj="close"]').onclick = () => { injectionIssues = []; box.remove(); };
    }

    // ---------- public wrappers (same contracts as the old functions) ----------
    function injFallbackLabel(ok, message) {
        return ok ? 'search-and-select OK' : `search-and-select FAILED${message ? ` (${message})` : ''}`;
    }

    // Returns boolean, like the old addSingleICDCodeFast.
    async function addSingleICDCodeFast(code) {
        code = (code || '').trim();
        if (!code) return false;
        if (!isInjectionEnabled()) return addSingleICDCodeViaSearch(code);
        try {
            const r = await injectICD(code);
            return !!r.ok;
        } catch (raw) {
            const err = toInjectionError(raw);
            if (err.noFallback) {
                recordInjectionIssue({ type: 'ICD', code, stage: err.stage, reason: err.message,
                    fallback: 'NOT run (code already in eCW data — would risk a duplicate). Check the grid / reopen Billing.', detail: err.detail });
                return false;
            }
            let ok = false;
            try { ok = await addSingleICDCodeViaSearch(code); } catch (e) { console.error('ICD search fallback threw', e); }
            recordInjectionIssue({ type: 'ICD', code, stage: err.stage, reason: err.message, fallback: injFallbackLabel(ok), detail: err.detail });
            return ok;
        }
    }

    // Returns {ok, message}, like the old addSingleCPT.
    async function addSingleCPT(code) {
        code = (code || '').trim();
        if (!code) return { ok: false, message: 'Empty code' };
        if (!isInjectionEnabled()) return addSingleCPTViaSearch(code);
        try {
            const r = await injectCPT(code, false);
            return { ok: !!r.ok, message: r.message || null };
        } catch (raw) {
            const err = toInjectionError(raw);
            if (err.noFallback) {
                recordInjectionIssue({ type: 'CPT', code, stage: err.stage, reason: err.message,
                    fallback: 'NOT run (code already in eCW data — would risk a duplicate). Check the grid / reopen Billing.', detail: err.detail });
                return { ok: false, message: `Injection: ${err.message}` };
            }
            let result = { ok: false, message: 'fallback threw' };
            try { result = await addSingleCPTViaSearch(code); } catch (e) { console.error('CPT search fallback threw', e); }
            recordInjectionIssue({ type: 'CPT', code, stage: err.stage, reason: err.message,
                fallback: injFallbackLabel(result.ok, result.message), detail: err.detail });
            return result;
        }
    }

    // Returns {ok, message}, like the old addEMTreeCode. Injects as E&M;
    // falls back to the "Add E&M" tree picker.
    async function addEMTreeCode(code, categoryLabel, isNewPatient) {
        code = (code || '').trim();
        if (!code) return { ok: false, message: 'Empty code' };
        if (!isInjectionEnabled()) return addEMTreeCodeViaPicker(code, categoryLabel, isNewPatient);
        try {
            const r = await injectCPT(code, true);
            return { ok: !!r.ok, message: r.message || null };
        } catch (raw) {
            const err = toInjectionError(raw);
            if (err.noFallback) {
                recordInjectionIssue({ type: 'E&M', code, stage: err.stage, reason: err.message,
                    fallback: 'NOT run (code already in eCW data — would risk a duplicate). Check the grid / reopen Billing.', detail: err.detail });
                return { ok: false, message: `Injection: ${err.message}` };
            }
            let result = { ok: false, message: 'fallback threw' };
            try { result = await addEMTreeCodeViaPicker(code, categoryLabel, isNewPatient); } catch (e) { console.error('E&M picker fallback threw', e); }
            recordInjectionIssue({ type: 'E&M', code, stage: err.stage, reason: err.message,
                fallback: injFallbackLabel(result.ok, result.message).replace('search-and-select', 'E&M picker'), detail: err.detail });
            return result;
        }
    }

    // ---------- console test API ----------
    async function injTestRun(label, fn) {
        try {
            const r = await fn();
            console.info(`SmartCoder injection test ${label}: OK`, r);
            return r;
        } catch (raw) {
            const err = toInjectionError(raw);
            console.error(`SmartCoder injection test ${label}: FAILED at "${err.stage}" — ${err.message}`, err.detail);
            return { ok: false, stage: err.stage, message: err.message, detail: err.detail };
        }
    }

    window.smcInjection = {
        enable: () => setInjectionEnabled(true),
        disable: () => setInjectionEnabled(false),
        isEnabled: isInjectionEnabled,
        errors: () => {
            const list = injectionIssues.length ? injectionIssues : loadStoredInjectionIssues();
            console.table(list.map(e => ({ time: e.time, type: e.type, code: e.code, stage: e.stage, reason: e.reason, fallback: e.fallback })));
            return list;
        },
        copy: copyInjectionReport,
        clear: () => {
            injectionIssues = [];
            try { localStorage.removeItem(INJECT_ERRORS_KEY); } catch {}
            document.getElementById('smcInjectionIssues')?.remove();
            return 'cleared';
        },
        testICD: code => injTestRun(`ICD ${code}`, () => injectICD(code)),
        testCPT: (code, isEm = false) => injTestRun(`CPT ${code}${isEm ? ' [E&M]' : ''}`, () => injectCPT(code, isEm)),
        lookupICD: code => injTestRun(`lookup ICD ${code}`, () => injLookupICD(code)),
        lookupCPT: (code, isEm = false) => injTestRun(`lookup CPT ${code}`, () => injLookupCPT(code, isEm)),
        wrongCaseCPTs: () => { const l = getWrongCaseCPTCodes(); console.table(l); return l; },
        batch: on => (on === undefined ? isCPTBatchEnabled() : setCPTBatchEnabled(!!on)),
        testBatch: codes => injTestRun(`CPT batch ${codes}`, async () => Object.fromEntries(await addCPTCodesBatch(codes))),
        timings: () => { console.table(injectionTimings); return injectionTimings; },
        clearCache: () => { injCacheClearAll(); return 'ICD + CPT lookup caches cleared'; }
    };

    // ====================== PREVENTIVE / COUNSEL / SMOKING / OBESITY ACTIONS ======================
    // Adult BMI thresholds only (Z68.18/Z68.19-Z68.45, raw BMI number). Pediatric
    // BMI coding needs age/sex percentile charts (Z68.51-Z68.54) that this
    // script doesn't have data for — returns null under 18 rather than
    // misapplying adult thresholds to a child.
    function mapBMIToZ68(bmi, age) {
        if (age != null && age < 18) return null;
        if (bmi == null || isNaN(bmi)) return null;
        if (bmi < 18.5) return "Z68.18"; // BMI 18.4 or less, adult (FY2027, replaces Z68.1)
        if (bmi < 20) return "Z68.19";   // BMI 18.5-19.9, adult (FY2027, replaces Z68.1)
        if (bmi < 30) return `Z68.${Math.floor(bmi)}`;   // Z68.20 .. Z68.29
        if (bmi < 40) return `Z68.${Math.floor(bmi)}`;   // Z68.30 .. Z68.39
        if (bmi < 45) return "Z68.41";
        if (bmi < 50) return "Z68.42";
        if (bmi < 60) return "Z68.43";
        if (bmi < 70) return "Z68.44";
        return "Z68.45";
    }

    function getChiefComplaintTextFast(text) {
        const m = text.match(/Chief Complaint\(s\)\s*:?\s*([\s\S]+?)(?=\n\s*\n|\n\s*(?:Subjective|Objective|HPI|History|Assessment|Plan|Review|Physical|Vital|Social|Family|Medical|Surgical)\b|$)/i);
        return m ? m[1] : "";
    }

    function getICDGridEntriesFast() {
        return Array.from(document.querySelectorAll('#billingTbl2 tbody tr')).map(row => {
            const cells = row.querySelectorAll('td');
            const code = (cells[2]?.textContent || '').trim();
            const name = (cells[3]?.textContent || '').trim();
            return { code, name };
        }).filter(r => r.code);
    }

    // "pain" word in the Chief Complaint, or a pain-related ICD already on
    // the grid (pain-related ICD-10 codes normally start with "M", or the
    // diagnosis description itself contains the word "pain").
    // Only for the Z71.82-vs-Z71.89 decision (not 0521F/1125F/1126F, which
    // stays ICD-grid-only). Pain word in CC counts here too, plus ICD-grid
    // pain/injury codes.
    function hasPainIndicatorFast(ccText, icdEntries) {
        if (/\bpain\b/i.test(ccText || "")) return true;
        return icdEntries.some(e => isPainRelatedICDEntry(e.code, e.name) || isInjuryICDEntry(e.code));
    }

    // Checks each keyword is actually documented as present, not denied —
    // ROS entries like "Shortness of Breath denies." were matching as a
    // positive finding on a plain substring search.
    // CC and ICD list only — no ROS/whole-note scanning.
    function hasSpecialConditionKeywordsFast(ccText, icdEntries) {
        const combined = (ccText || "") + " " + icdEntries.map(e => e.name).join(" ");
        return /\basthma\b/i.test(combined) ||
               /shortness of (?:breath|breadth)/i.test(combined) ||
               /\bweakness\b/i.test(combined) ||
               /\bpregnan(?:t|cy)\b/i.test(combined);
    }

    // Z71.82 (exercise counseling) vs Z71.89 (other counseling). Z71.89 if:
    // pain (CC or ICD list), any fracture/injury ICD, age <18, female 50+,
    // male 55+, or asthma/SOB/weakness (CC or ICD list). Otherwise Z71.82.
    function determineZ71CodeFast(age, gender, ccText, icdEntries) {
        if (age != null && age < 18) return "Z71.89";
        if (hasPainIndicatorFast(ccText, icdEntries)) return "Z71.89";
        if (gender === "F" && age != null && age >= 50) return "Z71.89";
        if (gender === "M" && age != null && age >= 55) return "Z71.89";
        if (hasSpecialConditionKeywordsFast(ccText, icdEntries)) return "Z71.89";
        return "Z71.82";
    }

    // Lightweight, non-blocking toast for the "add appropriate E&M code" reminder.
    function showQuickNotice(message) {
        const el = document.createElement('div');
        el.textContent = message;
        Object.assign(el.style, {
            position: 'fixed',
            top: '80px',
            right: '20px',
            maxWidth: '360px',
            padding: '12px 16px',
            background: '#fff3cd',
            border: '1px solid #ffc107',
            borderRadius: '8px',
            boxShadow: '0 4px 12px rgba(0,0,0,0.15)',
            zIndex: '9999999',
            fontFamily: 'sans-serif',
            fontSize: '13px',
            color: '#333',
            transition: 'opacity 0.3s'
        });
        document.body.appendChild(el);
        setTimeout(() => {
            el.style.opacity = '0';
            setTimeout(() => el.remove(), 400);
        }, 5000);
    }

    // Pap smear (Q0091/G0101), Advance Care (99497), TCM/Post-Hosp (99495/
    // 99496): no counseling quick action (P/C, Smoking, Obesity) may run
    // while any of these is present. Preventive (PV) is unaffected.
    function getHighLevelBlockingCode() {
        const codes = ['Q0091', 'G0101', '99497', '99495', '99496'];
        for (const code of codes) {
            if (getCPTRowByCode(code)) return code;
        }
        return null;
    }

    let quickActionRunning = false;

    // ── Preventive: Z00.01/Z00.121, Z68.xx, Z71.3, Z71.82/89, then a reminder popup ──
    // All 14 Preventive Medicine E&M codes (7 age bands × New/Established),
    // used to detect and clean up a wrong one if age or patient status
    // changes between visits.
    const ALL_PREVENTIVE_EM_CODES = [
        '99381', '99382', '99383', '99384', '99385', '99386', '99387',
        '99391', '99392', '99393', '99394', '99395', '99396', '99397'
    ];

    // Medicare's "Welcome to Medicare" / Annual Wellness Visit codes. These
    // REPLACE the 993xx Preventive Medicine code for Medicare/VNS Choice —
    // never both. G0402 retired — only G0438/G0439 apply now, for VNS
    // Choice and any other Medicare alike.
    const MEDICARE_AWV_CODES = ['G0438', 'G0439'];

    function isVNSChoiceIns(insurance) {
        return !!insurance && /\bvns\b/i.test(insurance);
    }

    function isAnyMedicareIns(insurance) {
        return !!insurance && /medicare/i.test(insurance);
    }

    // Established = at least one PRIOR encounter in patient history within
    // the last 3 years before the DOS (1.18: 3-year rule). No history, only
    // today's own encounter, or only visits older than 3 years means New Patient.
    function isEstablishedPatient() {
        const api = window.__ecwPatientHistory;
        const data = api && api.getData ? api.getData() : null;
        if (!data || !data.length) return false;
        const currentDos = document.querySelector("#encDropDownItem")?.title?.match(/\b\d{2}\/\d{2}\/\d{4}\b/)?.[0] || "";
        const dos = getCurrentDosDate();
        const cutoff = new Date(dos.getFullYear() - 3, dos.getMonth(), dos.getDate());
        return data.some(enc => {
            if (!enc.encounter_date || enc.encounter_date === currentDos) return false;
            const m = String(enc.encounter_date).match(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/);
            if (!m) return true; // unreadable date: keep the old "any prior visit" behaviour
            const d = new Date(parseInt(m[3], 10), parseInt(m[1], 10) - 1, parseInt(m[2], 10));
            return d < dos && d >= cutoff;
        });
    }

    // 1.18: history shows prior visits, but every one is more than 3 years
    // before the DOS (so the patient is new again under the 3-year rule).
    function pkOnlyVisitsOlderThan3Years() {
        const api = window.__ecwPatientHistory;
        if (api && api.isLoading && api.isLoading()) return false;
        const data = api && api.getData ? api.getData() : null;
        if (!data || !data.length) return false;
        const currentDos = document.querySelector("#encDropDownItem")?.title?.match(/\b\d{2}\/\d{2}\/\d{4}\b/)?.[0] || "";
        const hasOlderPrior = data.some(enc => enc.encounter_date && enc.encounter_date !== currentDos);
        return hasOlderPrior && !isEstablishedPatient();
    }

    // Age-band mapping per eCW's Preventive Medicine E&M list.
    function mapAgeToPreventiveCPT(age, established) {
        if (age == null) return null;
        if (age < 1) return established ? '99391' : '99381';
        if (age <= 4) return established ? '99392' : '99382';
        if (age <= 11) return established ? '99393' : '99383';
        if (age <= 17) return established ? '99394' : '99384';
        if (age <= 39) return established ? '99395' : '99385';
        if (age <= 64) return established ? '99396' : '99386';
        return established ? '99397' : '99387';
    }

    // Generic poll-until-found helper for the E&M picker below.
    function waitForElement(finder, timeoutMs = 3000, intervalMs = 100) {
        return new Promise(resolve => {
            const start = Date.now();
            const timer = setInterval(() => {
                const el = finder();
                if (el) { clearInterval(timer); resolve(el); return; }
                if (Date.now() - start > timeoutMs) { clearInterval(timer); resolve(null); }
            }, intervalMs);
        });
    }

    function findEMTreeNode(labelText) {
        return Array.from(document.querySelectorAll('span[bo-bind="node.label"]'))
            .find(el => el.offsetParent !== null && el.textContent.trim().toLowerCase() === labelText.toLowerCase()) || null;
    }

    // "Est Patient"/"New Patient" exist under MULTIPLE categories (E/M
    // SERVICES, Eye Codes, Preventive Medicine, ...) — a plain document-wide
    // text search for "Est Patient" always finds the FIRST one (E/M
    // SERVICES', since it comes earlier in the tree), not the one actually
    // nested under the category we just expanded. Scoped to the handful of
    // tree nodes immediately following the category label instead, since a
    // category's own children render right after it in document order.
    function findEMChildNode(categoryLabel, childLabel) {
        const allNodes = Array.from(document.querySelectorAll('span[bo-bind="node.label"]'))
            .filter(el => el.offsetParent !== null);
        const catIndex = allNodes.findIndex(el => el.textContent.trim().toLowerCase() === categoryLabel.toLowerCase());
        if (catIndex === -1) return null;
        for (let i = catIndex + 1; i < allNodes.length && i - catIndex <= 6; i++) {
            if (allNodes[i].textContent.trim().toLowerCase() === childLabel.toLowerCase()) return allNodes[i];
        }
        return null;
    }

    function findEMCodeCell(code) {
        return Array.from(document.querySelectorAll('td[ng-bind="item.code"]'))
            .find(el => el.offsetParent !== null && el.textContent.trim() === code) || null;
    }

    // Preventive Medicine E&M codes go through the "Add E&M" picker
    // (billingBtn2 -> optional confirm popup -> Preventive Medicine tree ->
    // Est/New Patient -> click the code cell -> OK), NOT the normal CPT
    // search box, per the actual eCW markup.
    // Shared "Add E&M" picker mechanism — works for any category/subsection
    // in the tree (Preventive Medicine, E/M SERVICES, etc.). Only clicks the
    // category to expand it if its children aren't already visible (some
    // categories stay expanded by default; clicking one that's already open
    // toggles it CLOSED instead, which hides Est/New Patient).
    async function addEMTreeCodeViaPicker(code, categoryLabel, isNewPatient) {
        // Already there — no need to reopen the picker at all.
        if (getCPTRowByCode(code)) return { ok: true, message: 'Already present' };

        // A leftover "Could not add ICD: ..." error from the ICD-add step
        // right before this would otherwise block every click below.
        dismissEcwErrorPopup();

        const addBtn = document.getElementById('billingBtn2');
        if (!addBtn) return { ok: false, message: 'Add E&M button not found' };
        addBtn.click();

        // eCW sometimes shows a confirmation popup before opening the
        // picker — click Yes if it appears (no-op otherwise).
        await new Promise(r => setTimeout(r, 300));
        clickAnyYesButton();
        dismissEcwErrorPopup();

        const categoryNode = await waitForElement(() => findEMTreeNode(categoryLabel));
        if (!categoryNode) return { ok: false, message: `${categoryLabel} category not found` };

        const subLabel = isNewPatient ? 'New Patient' : 'Est Patient';

        let subNode = findEMChildNode(categoryLabel, subLabel);
        if (!subNode) {
            categoryNode.click();
            subNode = await waitForElement(() => findEMChildNode(categoryLabel, subLabel));
        }
        if (!subNode) return { ok: false, message: `${subLabel} subsection not found under ${categoryLabel}` };
        subNode.click();

        const codeCell = await waitForElement(() => findEMCodeCell(code));
        if (!codeCell) return { ok: false, message: `CPT ${code} not found in the E&M list` };
        codeCell.click();

        await new Promise(r => setTimeout(r, 150));
        const okBtn = document.getElementById('billingBtn29');
        if (!okBtn) return { ok: false, message: 'OK button not found' };
        okBtn.click();

        const added = await waitForElement(() => getCPTRowByCode(code), 3000);
        return { ok: !!added };
    }

    // ====================== OFFICE VISIT E&M (visit-type driven) ======================
    const OFFICE_VISIT_EM_CODES = ['99211', '99212', '99213', '99214', '99215', '99203'];

    // Chronic disease ICD list used for the 99213-vs-99214 complexity check.
    const CHRONIC_DISEASE_ICD_CODES = new Set([
        "B18.8", "I10", "E03.8", "E03.9", "E07.89", "E07.9", "E11.21", "E11.22", "E11.40", "E11.42", "E11.49", "E11.59",
        "E11.610", "E11.618", "E11.65", "E11.69", "E11.8", "E11.9", "E44.0", "E78.1", "E78.2", "E78.5",
        "F01.50", "F01.51", "F03.90", "F03.91", "F06.30", "F06.31", "F06.32", "F06.4", "F20.1", "F20.3", "F20.9", "F31.10",
        "F31.61", "F31.9", "F32.9", "F32.A", "F33.0", "F33.1", "F34.9", "F39", "F41.1", "F41.9", "F51.01", "F51.12", "F52.21",
        "G47.00", "G47.09", "G89.29", "H25.013", "H34.8192", "I25.10", "I25.119", "I25.810", "I25.812", "I25.83", "I25.9",
        "I48.91", "I50.22", "I51.7", "I51.9", "I67.9", "I73.9", "I83.10", "I83.891", "I83.93",
        "J32.0", "J44.1", "J44.9", "J45.20", "J45.21", "J45.30", "J45.40", "J45.901", "J45.909", "J45.991",
        "K21.00", "K21.9", "K58.0", "K58.1", "K58.2", "K70.31", "K74.60", "K76.0", "K86.0", "K86.1", "K90.0",
        "L40.9", "L74.9", "L83", "M06.89", "M06.9", "M10.00", "M10.072", "M10.9", "M47.22", "M47.25", "M47.26", "M79.7", "M81.0",
        "N18.2", "N18.30", "N18.31", "N18.32", "N18.4", "N18.9", "N40.0", "N40.1", "N46.9", "N52.9",
        "R00.1", "R01.1", "R41.81", "R54", "R87.810", "R94.4", "R94.5", "R94.6", "T82.212D", "E78.00"
    ]);

    // ── Preventive + Office Visit (2.01): chronic condition billed in the
    // last 30 days ──
    // A chart ICD is a "chronic condition" when it is in
    // CHRONIC_DISEASE_ICD_CODES or shares its ICD category (first 3
    // characters, e.g. E11 = diabetes) with a code on that list. Returns
    // true when that same category appears in the assessments of a PRIOR
    // encounter dated 1-30 days before the current DOS. DOS comes from
    // eCW's encounter dropdown by encounter id (falls back to the parsed
    // note date) and the current encounter is skipped by id. If history
    // isn't loaded yet, returns false, so the office visit is kept rather
    // than wrongly removed.
    const CHRONIC_ICD_CATEGORIES = new Set(
        Array.from(CHRONIC_DISEASE_ICD_CODES).map(c => c.toUpperCase().slice(0, 3))
    );
    function icdCategory(code) {
        return String(code || '').toUpperCase().trim().slice(0, 3);
    }
    function chronicConditionBilledInLast30Days(code) {
        const cat = icdCategory(code);
        if (cat.length < 3 || !CHRONIC_ICD_CATEGORIES.has(cat)) return false;
        const api = window.__ecwPatientHistory;
        if (!api || !api.getData || (api.isLoading && api.isLoading())) return false;
        const data = api.getData();
        if (!data || !data.length) return false;
        const currentDosStr = document.querySelector("#encDropDownItem")?.title?.match(/\b\d{2}\/\d{2}\/\d{4}\b/)?.[0] || "";
        const currentTs = currentDosStr ? parseUSDateSnap(currentDosStr) : 0;
        if (!currentTs) return false;
        const dosById = {};
        let currentEncId = "";
        document.querySelectorAll('#encDropDownList li[id^="encList_"]').forEach(li => {
            const id = li.id.replace("encList_", "").trim();
            const dos = (li.querySelector(".enc-lbl-span")?.textContent || "").match(/\d{2}\/\d{2}\/\d{4}/)?.[0];
            if (id && dos) dosById[id] = dos;
            if (id && li.classList.contains("hlight-enc")) currentEncId = id;
        });
        return data.some(enc => {
            if (!enc || enc.error) return false;
            const encId = String(enc.encounter_id || "");
            if (currentEncId && encId === currentEncId) return false;
            const dos = dosById[encId] || enc.encounter_date;
            if (!dos || dos === currentDosStr) return false;
            const ts = parseUSDateSnap(dos);
            if (!ts) return false;
            const diffDays = (currentTs - ts) / 86400000;
            if (diffDays <= 0 || diffDays > 30) return false; // prior encounters only
            return (enc.assessments || []).some(a => icdCategory(a.code) === cat);
        });
    }

    // Reads the visit type from the appointment caption, e.g.
    // 'Appt: (07/24/2026 10:30 am, Same Day) ' -> "Same Day".
    function getVisitType() {
        const span = document.querySelector('span.appt-caption-main[ng-bind="apptCaption"]');
        const raw = span ? (span.getAttribute('title') || span.textContent || '') : '';
        const m = raw.match(/,\s*([^,)]+)\)/);
        return m ? m[1].trim() : '';
    }

    // Parkchester 1.08: office-visit E&M by Parkchester's eCW visit types
    // (code or description). new -> 99203; established -> 99212-99214 rules.
    // Any other visit type (lab, vaccine, sono, PT, OB, ...) gets no E&M.
    const PK_NEW_VISIT_TYPES = ['NP', 'NEW PATIENT VISIT', 'NPCPE'];
    const PK_ESTABLISHED_VISIT_TYPES = [
        'ESTPT', 'OV', 'OFFICE VISIT', 'F/U', 'FOLLOW UP VISIT', 'SAMEDAYAPT', 'SAME DAY APPT',
        'WI', 'WALK-IN VISIT', 'COMPLEX', 'CPE EXAM', 'ANN', 'ANNUAL VISIT',
        'VIRTUAL', 'VIRTUAL VISIT', 'TELVISTF/U', 'TVISIT F/U', 'TELEVSTCON', 'TELEVISIT CONSULT'
    ];
    function classifyVisitType(visitType) {
        const v = (visitType || '').replace(/\s+/g, ' ').trim().toUpperCase();
        if (PK_NEW_VISIT_TYPES.includes(v)) return 'new';
        if (PK_ESTABLISHED_VISIT_TYPES.includes(v)) return 'established';
        return null;
    }

    // Parkchester 1.08: a visit is a televisit only when its visit type
    // contains "tele" (e.g. TeleVstCon). 98012 / the word "televisit" in the
    // note no longer decide it.
    function pkIsTeleVisitType() {
        return /tele/i.test(getVisitType() || '');
    }


    // ====================== IMPORTED MODULE: AUTO LINK (ICD/CPT linking on the billing tab) ======================
    // Ported from the standalone 'ECW Auto-link getwell' script, kept fully
    // self-contained — every top-level name below is prefixed al_ so nothing
    // here can collide with the rest of this script (it has its own
    // getICDRows/getCPTRows/etc. with a different shape than ours).
    // Triggered by the AL quick-action button; assigns ICD1-4 links on the
    // CPT grid based on its own CPT->ICD rule table, flags duplicate/
    // unlisted codes, validates preventive-CPT age matching, and applies
    // the SL modifier for pediatric vaccines.

    // ─── UI notification (non‑blocking) ────────────────────────────────
    function al_showNotification(messages, isWarning = true) {
        if (typeof messages === 'string') messages = [messages];
        if (!messages.length) return;
        const container = document.createElement('div');
        Object.assign(container.style, {
            position: 'fixed',
            top: '80px',
            right: '20px',
            maxWidth: '450px',
            padding: '14px 20px',
            background: isWarning ? '#fff3cd' : '#d1ecf1',
            border: '1px solid ' + (isWarning ? '#ffc107' : '#17a2b8'),
            borderRadius: '8px',
            boxShadow: '0 4px 12px rgba(0,0,0,0.15)',
            zIndex: '9999999',
            fontFamily: 'sans-serif',
            fontSize: '14px',
            color: '#333',
            transition: 'opacity 0.3s'
        });
        const title = document.createElement('strong');
        title.textContent = isWarning ? '⚠️ ' : 'ℹ️ ';
        container.appendChild(title);
        const list = document.createElement('ul');
        list.style.margin = '4px 0 0 0';
        list.style.paddingLeft = '20px';
        messages.forEach(msg => {
            const li = document.createElement('li');
            li.textContent = msg;
            list.appendChild(li);
        });
        container.appendChild(list);
        document.body.appendChild(container);
        setTimeout(() => {
            container.style.opacity = '0';
            setTimeout(() => container.remove(), 400);
        }, 5000);
    }

    // ─── Helpers ────────────────────────────────────────────────────────
    function al_setInputValue(inputEl, value) {
        if (!inputEl) return;
        inputEl.focus();
        inputEl.value = value;
        inputEl.dispatchEvent(new Event('input', { bubbles: true }));
        inputEl.dispatchEvent(new Event('change', { bubbles: true }));
        inputEl.blur();
        if (typeof window.txtIcdBlur === 'function') {
            try {
                const idx = inputEl.closest('tr')
                                  .querySelector('input[data-fieldindex]')?.getAttribute('data-fieldindex') || 0;
                window.txtIcdBlur(
                    inputEl.getAttribute('data-fieldname'),
                    inputEl.value,
                    'GET_CODE',
                    parseInt(idx, 10),
                    'yes'
                );
            } catch (e) {}
        }
    }

    // Some interfaces render TWO icd1-icd4 input sets per CPT row with
    // identical data-fieldname values (a hidden smart-suggestion set plus
    // the classic set, depending on isSmartIcdToCptMappingSuggestionsEnabled).
    // A plain querySelector can grab the hidden one, so the serial number
    // gets written but no ICD code ever displays and the value doesn't
    // persist. This picks the input whose <td> is actually visible.
    function al_getICDInput(row, slot) {
        const inputs = row.querySelectorAll(`input[data-fieldname="icd${slot}"]`);
        if (inputs.length === 0) return null;
        if (inputs.length === 1) return inputs[0];
        for (const inp of inputs) {
            const td = inp.closest('td');
            if (td && !td.classList.contains('ng-hide') && td.offsetParent !== null) return inp;
        }
        for (const inp of inputs) {
            const td = inp.closest('td');
            if (td && !td.classList.contains('ng-hide')) return inp;
        }
        return inputs[inputs.length - 1];
    }

    function al_refreshICDDisplay(row) {
        row.querySelectorAll('td.ng-binding[title]').forEach(td => {
            td.dispatchEvent(new Event('mouseover'));
        });
    }

    function al_getPatientAge() {
        // Try AngularJS ng-if age span: displays as ", 52 Y" or ", 2 M" etc.
        const ageSpan = document.querySelector('span[ng-if*="patientobj.age"]');
        if (ageSpan) {
            const text = ageSpan.textContent.trim();
            // Matches patterns like ", 52 Y", ", 6 M", ", 3 Y", ", 0 M"
            const mYear  = text.match(/(\d+)\s*Y\b/i);
            if (mYear) return parseInt(mYear[1], 10);
            // If age is in months (infant <1 yr), treat as 0
            const mMonth = text.match(/(\d+)\s*M\b/i);
            if (mMonth) return 0;
        }
        // Fallback: scan h2 text for the same pattern
        const h2 = document.querySelector('h2');
        if (h2) {
            const mYear  = h2.textContent.match(/,\s*(\d+)\s*Y\b/i);
            if (mYear) return parseInt(mYear[1], 10);
            const mMonth = h2.textContent.match(/,\s*(\d+)\s*M\b/i);
            if (mMonth) return 0;
        }
        return null;
    }

    // ─── Preventive age rules ──────────────────────────────────────────
    const al_PREVENTIVE_RULES = {
        "99391": { min: 0, max: 0 },
        "99392": { min: 1, max: 4 },
        "99393": { min: 5, max: 11 },
        "99394": { min: 12, max: 17 },
        "99395": { min: 18, max: 39 },
        "99396": { min: 40, max: 64 },
        "99397": { min: 65, max: 999 },
        "99381": { min: 0, max: 0 },
        "99382": { min: 1, max: 4 },
        "99383": { min: 5, max: 11 },
        "99384": { min: 12, max: 17 },
        "99385": { min: 18, max: 39 },
        "99386": { min: 40, max: 64 },
        "99387": { min: 65, max: 999 }
    };

    // Eye/adnexa ICD detection (H00-H59 minus unused ranges, plus C69/D31/
    // Q10-15/S05/T15/T26/P39.1) — used to route 99173 (visual acuity).
    const AL_EYE_ICD_PATTERNS = [
        /^H(0[0-6]|1[0-9]|2[0-8]|3[0-6]|40|4[2-9]|5[0-9])/,
        /^C69/, /^D31/, /^Q1[0-5]/, /^S05/, /^T15/, /^T26/, /^P39\.1/
    ];
    function al_isEyeICD(code) {
        return !!code && AL_EYE_ICD_PATTERNS.some(rx => rx.test(code.toUpperCase()));
    }
    const AL_PREVENTIVE_Z_CODES_99173 = ["Z00.01", "Z00.121", "Z00.00", "Z00.129"];

    // ─── CPT Rules ──────────────────────────────────────────────────────
    function al_buildCPTRules() {
        const rules = {};
        const prevICDs = ["Z00.01", "Z00.121", "Z00.00", "Z00.129", "Z68", "Z71.3", "Z71.82", "Z71.89"];
        const prevCodes = [
            "99391","99392","99393","99394","99395","99396","99397",
            "99381","99382","99383","99384","99385","99386","99387",
            "G0438","G0439","G0402"
        ];
        prevCodes.forEach(c => { rules[c] = { type: "customICDCollector", icdList: prevICDs }; });

        const bmiBPICDs = ["Z00.01","Z68","Z00.121","Z00.00","Z00.129","E66.3","E66.9","E66.01","E66.09","R63.6"];
        const bmiOnlyICDs = ["Z00.01","Z00.121","Z00.00","Z00.129","Z68"];
        const ecgICDs = ["E78.5","I10","R00.2","R03.0","R06.02","R07.9"];
        const b12ICDs = ["D51.9","E53.9"];

        Object.assign(rules, {
            "3008F": { type: "customICDCollector", icdList: ["Z00.01","Z00.121","Z00.00","Z00.129","E66.3","E66.9","E66.01","E66.09","R63.6","Z68"] },
            "2010F": { type: "startsWith", icds: ["Z68"] },
            "0503F": { type: "exact", icds: ["Z39.2"], fallback: "al_officeVisit" },
            "99401": { type: "multiICD", icds: [["Z71.3"], ["Z71.82","Z71.89"]] },
            "99402": { type: "multiICD", icds: [["Z71.3"], ["Z71.82","Z71.89"]] },
            "99406": { type: "multiICD", icds: [["F17"], ["Z71.6"]] },
            "G0447": { type: "multiICD", icds: [["E66.9","E66.01","E66.09"], ["Z68"]] },
            "G8418": { type: "customICDCollector", icdList: bmiOnlyICDs, fallback: "al_officeVisit" },
            "G8417": { type: "customICDCollector", icdList: bmiOnlyICDs, fallback: "al_officeVisit" },
            "G8420": { type: "customICDCollector", icdList: bmiOnlyICDs, fallback: "al_officeVisit" },
            "LSM01": { type: "customICDCollector", icdList: ["Z71.3","Z71.82","Z71.89"], fallback: "al_officeVisit" },
            "PD001": { type: "customICDCollector", icdList: ["Z71.3","Z71.82","Z71.89"], fallback: "al_officeVisit" },
            "4013F": { type: "startsWith", icds: ["E78"], fallback: "al_officeVisit" },
            "G9664": { type: "startsWith", icds: ["E78"], fallback: "al_officeVisit" },
            "2026F": { type: "startsWith", icds: ["E11"], fallback: "al_officeVisit" },
            "2033F": { type: "startsWith", icds: ["E11"], fallback: "al_officeVisit" },
            "4010F": { type: "startsWith", icds: ["I10"], fallback: "al_officeVisit" },
            "CP001": { type: "exact", icds: ["Z09","Z71.89","Z76.89"], fallback: "al_officeVisit" },
            "3074F": { type: "startsWith", icds: ["I10"], fallback: "al_officeVisit" },
            "3075F": { type: "startsWith", icds: ["I10"], fallback: "al_officeVisit" },
            "3077F": { type: "startsWith", icds: ["I10"], fallback: "al_officeVisit" },
            "3078F": { type: "startsWith", icds: ["I10"], fallback: "al_officeVisit" },
            "3079F": { type: "startsWith", icds: ["I10"], fallback: "al_officeVisit" },
            "3080F": { type: "startsWith", icds: ["I10"], fallback: "al_officeVisit" },
            "3725F": { type: "exact", icds: ["Z13.31"], fallback: "al_officeVisit" },
            "G8510": { type: "exact", icds: ["Z13.31"], fallback: "al_officeVisit" },
            "G0444": { type: "exact", icds: ["Z13.31"], fallback: "al_officeVisit" },
            "G8431": { type: "exact", icds: ["Z13.31"], fallback: "al_officeVisit" },
            "1000F": { type: "startsWith", icds: ["F17"], fallback: "al_officeVisit" },
            "1036F": { type: "startsWith", icds: ["F17"], fallback: "al_officeVisit" },
            "G9275": { type: "startsWith", icds: ["F17"], fallback: "al_officeVisit" },
            "G9276": { type: "startsWith", icds: ["F17"], fallback: "al_officeVisit" },
            "G9622": { type: "exact", icds: ["Z13.89","Z13.9"], fallback: "al_officeVisit" },
            "G9621": { type: "exact", icds: ["Z13.89","Z13.9"], fallback: "al_officeVisit" },
            "G0442": { type: "exact", icds: ["Z13.89","Z13.9"], fallback: "al_officeVisit" },
            "3016F": { type: "exact", icds: ["Z13.89","Z13.9"], fallback: "al_officeVisit" },
            "H0049": { type: "exact", icds: ["Z13.89","Z13.9"], fallback: "al_officeVisit" },
            "G0136": { type: "al_officeVisit" },
            "1100F": { type: "al_officeVisit" },
            "3288F": { type: "al_officeVisit" },
            "1101F": { type: "al_officeVisit" },
            "1125F": { type: "startsWith", icds: ["M"], fallback: "al_officeVisit" },
            "1126F": { type: "al_officeVisit" },
            "1157F": { type: "al_officeVisit" },
            "1160F": { type: "al_officeVisit" },
            "1170F": { type: "al_officeVisit" },
            "3048F": { type: "startsWith", icds: ["E78","Z71.2"], fallback: "al_officeVisit" },
            "3049F": { type: "startsWith", icds: ["E78","Z71.2"], fallback: "al_officeVisit" },
            "3050F": { type: "startsWith", icds: ["E78","Z71.2"], fallback: "al_officeVisit" },
            "3044F": { type: "startsWith", icds: ["E11","R73.03","Z71.2"], fallback: "al_officeVisit" },
            "3051F": { type: "startsWith", icds: ["E11","R73.03","Z71.2"], fallback: "al_officeVisit" },
            "3052F": { type: "startsWith", icds: ["E11","R73.03","Z71.2"], fallback: "al_officeVisit" },
            "3046F": { type: "startsWith", icds: ["E11","R73.03","Z71.2"], fallback: "al_officeVisit" },
            "3060F": { type: "exact", icds: ["Z71.2"], fallback: "al_officeVisit" },
            "3061F": { type: "exact", icds: ["Z71.2"], fallback: "al_officeVisit" },
            "Q0091": { type: "exact", icds: ["Z12.4"], fallback: "al_officeVisit" },
            "G0101": { type: "exact", icds: ["Z12.4"], fallback: "al_officeVisit" },
            "88150": { type: "exact", icds: ["Z12.4"], fallback: "al_officeVisit" },
            "88142": { type: "exact", icds: ["Z12.4"], fallback: "al_officeVisit" },
            "86480": { type: "exact", icds: ["Z11.1"], fallback: "al_officeVisit" },
            "S0612": { type: "multiICD", icds: [["Z11.51","Z12.4"]], fallback: "al_officeVisit" },
            "90460": { type: "exact", icds: ["Z23"] },
            "90461": { type: "exact", icds: ["Z23"] },
            "90471": { type: "exact", icds: ["Z23"] },
            "90472": { type: "exact", icds: ["Z23"] },
            "G0008": { type: "exact", icds: ["Z23"] },
            "G0009": { type: "exact", icds: ["Z23"] },
            "G0010": { type: "exact", icds: ["Z23"] },
            "90674": { type: "exact", icds: ["Z23"] },
            "90686": { type: "exact", icds: ["Z23"] },
            "90688": { type: "exact", icds: ["Z23"] },
            "90715": { type: "exact", icds: ["Z23"] },
            "90746": { type: "exact", icds: ["Z23"] },
            "90589": { type: "exact", icds: ["Z23"] },
            "90700": { type: "exact", icds: ["Z23"] },
            "90702": { type: "exact", icds: ["Z23"] },
            "90696": { type: "exact", icds: ["Z23"] },
            "90697": { type: "exact", icds: ["Z23"] },
            "90723": { type: "exact", icds: ["Z23"] },
            "90698": { type: "exact", icds: ["Z23"] },
            "90633": { type: "exact", icds: ["Z23"] },
            "90740": { type: "exact", icds: ["Z23"] },
            "90743": { type: "exact", icds: ["Z23"] },
            "90744": { type: "exact", icds: ["Z23"] },
            "90747": { type: "exact", icds: ["Z23"] },
            "90647": { type: "exact", icds: ["Z23"] },
            "90648": { type: "exact", icds: ["Z23"] },
            "90651": { type: "exact", icds: ["Z23"] },
            "90707": { type: "exact", icds: ["Z23"] },
            "90710": { type: "exact", icds: ["Z23"] },
            "90619": { type: "exact", icds: ["Z23"] },
            "90620": { type: "exact", icds: ["Z23"] },
            "90621": { type: "exact", icds: ["Z23"] },
            "90624": { type: "exact", icds: ["Z23"] },
            "90734": { type: "exact", icds: ["Z23"] },
            "90623": { type: "exact", icds: ["Z23"] },
            "90732": { type: "exact", icds: ["Z23"] },
            "90671": { type: "exact", icds: ["Z23"] },
            "90677": { type: "exact", icds: ["Z23"] },
            "90713": { type: "exact", icds: ["Z23"] },
            "90680": { type: "exact", icds: ["Z23"] },
            "90681": { type: "exact", icds: ["Z23"] },
            "90714": { type: "exact", icds: ["Z23"] },
            "90622": { type: "exact", icds: ["Z23"] },
            "90611": { type: "exact", icds: ["Z23"] },
            "90716": { type: "exact", icds: ["Z23"] },
            "90749": { type: "exact", icds: ["Z23"] },
            "90750": { type: "exact", icds: ["Z23"] },
            "90670": { type: "exact", icds: ["Z23"] },
            "90672": { type: "exact", icds: ["Z23"] },
            "90682": { type: "exact", icds: ["Z23"] },
            "90685": { type: "exact", icds: ["Z23"] },
            "90687": { type: "exact", icds: ["Z23"] },
            "90756": { type: "exact", icds: ["Z23"] },
            "90473": { type: "exact", icds: ["Z23"] },
            "90474": { type: "exact", icds: ["Z23"] },
            "90656": { type: "exact", icds: ["Z23"] },
            "90657": { type: "exact", icds: ["Z23"] },
            "90658": { type: "exact", icds: ["Z23"] },
            "90660": { type: "exact", icds: ["Z23"] },
            "90661": { type: "exact", icds: ["Z23"] },
            "90616": { type: "exact", icds: ["Z23"] },
            "90653": { type: "exact", icds: ["Z23"] },
            "90662": { type: "exact", icds: ["Z23"] },
            "90673": { type: "exact", icds: ["Z23"] },
            "91319": { type: "exact", icds: ["Z23"] },
            "91320": { type: "exact", icds: ["Z23"] },
            "91321": { type: "exact", icds: ["Z23"] },
            "91322": { type: "exact", icds: ["Z23"] },
            "91323": { type: "exact", icds: ["Z23"] },
            "91304": { type: "exact", icds: ["Z23"] },
            "90480": { type: "exact", icds: ["Z23"] },
            "90380": { type: "exact", icds: ["Z23"] },
            "90381": { type: "exact", icds: ["Z23"] },
            "90382": { type: "exact", icds: ["Z23"] },
            "96380": { type: "exact", icds: ["Z23"] },
            "96381": { type: "exact", icds: ["Z23"] },
            "90481": { type: "exact", icds: ["Z23"] },
            "90612": { type: "exact", icds: ["Z23"] },
            "90613": { type: "exact", icds: ["Z23"] },
            "90632": { type: "exact", icds: ["Z23"] },
            "90636": { type: "exact", icds: ["Z23"] },
            "90639": { type: "exact", icds: ["Z23"] },
            "90649": { type: "exact", icds: ["Z23"] },
            "90650": { type: "exact", icds: ["Z23"] },
            "90655": { type: "exact", icds: ["Z23"] },
            "90675": { type: "exact", icds: ["Z23"] },
            "90678": { type: "exact", icds: ["Z23"] },
            "90679": { type: "exact", icds: ["Z23"] },
            "90683": { type: "exact", icds: ["Z23"] },
            "90684": { type: "exact", icds: ["Z23"] },
            "90690": { type: "exact", icds: ["Z23"] },
            "90691": { type: "exact", icds: ["Z23"] },
            "90717": { type: "exact", icds: ["Z23"] },
            "90733": { type: "exact", icds: ["Z23"] },
            "90739": { type: "exact", icds: ["Z23"] },
            "93000": { type: "customICDCollector", icdList: ecgICDs, fallback: "al_officeVisit", useRowOrder: true },
            "93005": { type: "customICDCollector", icdList: ecgICDs, fallback: "al_officeVisit", useRowOrder: true },
            "93010": { type: "customICDCollector", icdList: ecgICDs, fallback: "al_officeVisit", useRowOrder: true },
            "81025": { type: "exact", icds: ["Z32.00","Z32.01","Z32.02"], fallback: "al_officeVisit" },
            "83014": { type: "exact", icds: ["B96.81"], fallback: "al_officeVisit" },
            "86580": { type: "exact", icds: ["Z11.1"], fallback: "al_officeVisit" },
            "87811": { type: "exact", icds: ["Z11.52"], fallback: "al_officeVisit" },
            "92228": { type: "startsWith", icds: ["E11","E10","E13","E08","E09"], fallback: "al_officeVisit" },
            "92227": { type: "startsWith", icds: ["E11","E10","E13","E08","E09"], fallback: "al_officeVisit" },
            "92250": { type: "startsWith", icds: ["E11"], fallback: "al_officeVisit" },
            "82962": { type: "startsWith", icds: ["E11"], fallback: "al_officeVisit" },
            "94060": { type: "exact", icds: ["R06.2"], fallback: "al_officeVisit" },
            "96160": { type: "exact", icds: ["Z71.89"], fallback: "al_officeVisit" },
            "G9820": { type: "exact", icds: ["Z11.3"], fallback: "al_officeVisit" },
            "96372": { type: "customICDCollector", icdList: b12ICDs, fallback: "al_officeVisit" },
            "97802": { type: "customICDCollector", icdList: ["Y93.79","Y93.81"], fallback: "al_officeVisit" },
            "J3420": { type: "customICDCollector", icdList: b12ICDs, fallback: "al_officeVisit" },
            "99408": { type: "exact", icds: ["Z13.9"], fallback: "al_officeVisit" },
            "99173": { type: "eyeExam", fallback: "al_officeVisit" },
            "82270": { type: "exact", icds: ["Z12.11"], fallback: "al_officeVisit" },
            "G0108": { type: "startsWith", icds: ["E11"], fallback: "al_officeVisit" },
            "2028F": { type: "startsWith", icds: ["E11"], fallback: "al_officeVisit" },
            "2023F": { type: "startsWith", icds: ["E11"], fallback: "al_officeVisit" },
            "4008F": { type: "startsWith", icds: ["I10"], fallback: "al_officeVisit" },
            "69209": { type: "startsWith", icds: ["H61"], fallback: "al_officeVisit" },
            "96210": { type: "startsWith", icds: ["H61"], fallback: "al_officeVisit" },
            "G0445": { type: "exact", icds: ["Z11.3"], fallback: "al_officeVisit" },
            "G0328": { type: "exact", icds: ["Z12.11"], fallback: "al_officeVisit" },
            "G0123": { type: "exact", icds: ["Z12.4"], fallback: "al_officeVisit" },
            "G2023": { type: "exact", icds: ["Z11.52"], fallback: "al_officeVisit" },
            "87110": { type: "exact", icds: ["Z11.8"], fallback: "al_officeVisit" },
            "82950": { type: "exact", icds: ["Z13.1"], fallback: "al_officeVisit" },
            "95251": { type: "exact", icds: ["E11.9"], fallback: "al_officeVisit" },
            "95249": { type: "exact", icds: ["Z46.89"], fallback: "al_officeVisit" },
            "3014F": { type: "exact", icds: ["Z71.2", "Z12.31"], fallback: "al_officeVisit" },
            "3015F": { type: "exact", icds: ["Z12.4","Z71.2"], fallback: "al_officeVisit" },
            "3017F": { type: "multiICD", icds: [["Z12.11","Z71.2"]], fallback: "al_officeVisit" },
            "99211": { type: "al_officeVisit" },
            "99212": { type: "al_officeVisit" },
            "99213": { type: "al_officeVisit" },
            "99214": { type: "al_officeVisit" },
            "99215": { type: "al_officeVisit" },
            "99201": { type: "al_officeVisit" },
            "99202": { type: "al_officeVisit" },
            "99203": { type: "al_officeVisit" },
            "99204": { type: "al_officeVisit" },
            "99205": { type: "al_officeVisit" },
            "36415": { type: "officeVisitThenZ13" },
            "1111F": { type: "al_officeVisit" },
            "99051": { type: "al_officeVisit" },
            "82274": { type: "al_officeVisit" },
            "99000": { type: "al_officeVisit" },
            // Advance Care Planning — link to a chronic-disease ICD only
            // (CHRONIC_DISEASE_ICD_CODES, same list the 99213/99214 rule
            // uses); office-visit ICDs are used only if no chronic ICD is
            // on the chart.
            "99497": { type: "customICDCollector", icdList: Array.from(CHRONIC_DISEASE_ICD_CODES), fallback: "al_officeVisit", useRowOrder: true },
            "99498": { type: "customICDCollector", icdList: Array.from(CHRONIC_DISEASE_ICD_CODES), fallback: "al_officeVisit", useRowOrder: true }
        });
        return rules;
    }

    const al_cptRules = al_buildCPTRules();

    // ─── Core Functions ──────────────────────────────────────────────
    // Well-visit Z00.xx row (Z00.00/Z00.129 without findings, Z00.01/
    // Z00.121 with findings), used when there's no disease dx to link to.
    const WELL_VISIT_Z00_CODES = ["Z00.00", "Z00.129", "Z00.01", "Z00.121"];
    function al_findWellVisitRow(icdRows) {
        for (const code of WELL_VISIT_Z00_CODES) {
            const r = icdRows.find(row => row.querySelector('td:nth-child(3)')?.textContent.trim().toUpperCase() === code);
            if (r) return r;
        }
        return null;
    }

    function al_officeVisit(cptCodes, icdRows, cptRows) {
        const topICDs = [];
        for (const row of icdRows) {
            const val = row.querySelector('td:nth-child(3)')?.textContent.trim().toUpperCase();
            if (!val) continue;
            if (val.startsWith('Z')) break;
            const firstChar = val[0];
            if (firstChar >= 'A' && firstChar <= 'Y') {
                const rowNum = row.querySelector('td:first-child center.ng-binding')?.textContent.trim();
                if (rowNum) topICDs.push(rowNum);
                if (topICDs.length === 4) break;
            }
        }
        // 2.10: no disease dx on the grid (Preventive with Z00.00/Z00.129)
        // -> link to the well-visit Z00.xx row instead of leaving it blank.
        if (!topICDs.length) {
            const wvRow = al_findWellVisitRow(icdRows);
            const wvNum = wvRow?.querySelector('td:first-child center.ng-binding')?.textContent.trim();
            if (wvNum) topICDs.push(wvNum);
        }
        if (!topICDs.length) return;
        cptCodes.forEach(code => {
            const matches = cptRows.filter(row => row.querySelector('td:nth-child(2)')?.textContent.trim() === code);
            matches.forEach(row => {
                for (let i = 1; i <= 4; i++) {
                    const input = al_getICDInput(row, i);
                    if (input) al_setInputValue(input, '');
                }
                topICDs.forEach((num, idx) => {
                    const input = al_getICDInput(row, idx + 1);
                    if (input) al_setInputValue(input, num);
                });
                al_refreshICDDisplay(row);
            });
        });
    }

    function al_matchICDsFromList(icdList, availableICDs) {
        const matched = [];
        icdList.forEach(code => {
            if (code.includes('.')) {
                const exact = availableICDs.find(i => i === code.toUpperCase());
                if (exact) matched.push(exact);
            } else {
                availableICDs.forEach(i => {
                    if (i.startsWith(code.toUpperCase())) matched.push(i);
                });
            }
        });
        return [...new Set(matched)];
    }

    function al_linkCPTGeneric(icdRows, cptRows) {
        const allICDs = icdRows.map(r =>
            r.querySelector("td:nth-child(3)")?.textContent.trim().toUpperCase()
        ).filter(Boolean);

        for (const [cpt, rule] of Object.entries(al_cptRules)) {
            const matches = cptRows.filter(row => row.querySelector('td:nth-child(2)')?.textContent.trim() === cpt);
            matches.forEach(row => {
                for (let i = 1; i <= 4; i++) {
                    const input = al_getICDInput(row, i);
                    if (input) al_setInputValue(input, '');
                }

                if (rule.type === "officeVisitThenZ13") {
                    const hasNonZ = icdRows.some(r => {
                        const val = r.querySelector('td:nth-child(3)')?.textContent.trim().toUpperCase();
                        return val && !val.startsWith('Z');
                    });
                    if (hasNonZ) {
                        al_officeVisit([cpt], icdRows, cptRows);
                    } else {
                        const z13Row = icdRows.find(r =>
                            r.querySelector('td:nth-child(3)')?.textContent.trim().toUpperCase() === 'Z13.0'
                        );
                        if (z13Row) {
                            const rowNum = z13Row.querySelector('td:first-child center.ng-binding')?.textContent.trim();
                            if (rowNum) {
                                const input = al_getICDInput(row, 1);
                                if (input) al_setInputValue(input, rowNum);
                                al_refreshICDDisplay(row);
                            }
                        }
                    }
                    return;
                }

                // ─── 2010F special case: requires a BMI (Z68.xx) ICD to link; otherwise treat like an office visit ───
                if (cpt === "2010F") {
                    const z68RowCheck = icdRows.find(r =>
                        r.querySelector("td:nth-child(3)")?.textContent.trim().toUpperCase().startsWith("Z68")
                    );
                    if (!z68RowCheck) {
                        al_officeVisit([cpt], icdRows, cptRows);
                        return;
                    }
                }

                // ─── Special handling like 3008F for requested codes ───────────────────────────────
                if (["3008F", "G8417", "G8418", "G8420", "2010F"].includes(cpt)) {
                    let slot = 1;
                    const priorityICDs = ["Z00.01", "Z00.121", "Z00.00", "Z00.129", "E66.3", "E66.9", "E66.01", "E66.09", "R63.6"];

                    let firstRowNum = null;
                    for (const code of priorityICDs) {
                        const found = icdRows.find(r =>
                            r.querySelector("td:nth-child(3)")?.textContent.trim().toUpperCase() === code
                        );
                        if (found) {
                            firstRowNum = found.querySelector('td:first-child center.ng-binding')?.textContent.trim();
                            break;
                        }
                    }

                    if (!firstRowNum) {
                        for (const r of icdRows) {
                            const val = r.querySelector("td:nth-child(3)")?.textContent.trim().toUpperCase();
                            if (val && !val.startsWith('Z')) {
                                firstRowNum = r.querySelector('td:first-child center.ng-binding')?.textContent.trim();
                                break;
                            }
                        }
                    }

                    if (firstRowNum) {
                        const input1 = al_getICDInput(row, 1);
                        if (input1) al_setInputValue(input1, firstRowNum);
                        slot = 2;
                    }

                    const z68Row = icdRows.find(r =>
                        r.querySelector("td:nth-child(3)")?.textContent.trim().toUpperCase().startsWith("Z68")
                    );
                    if (z68Row && slot <= 4) {
                        const z68Num = z68Row.querySelector('td:first-child center.ng-binding')?.textContent.trim();
                        if (z68Num) {
                            const input = al_getICDInput(row, slot);
                            if (input) al_setInputValue(input, z68Num);
                        }
                    }
                    al_refreshICDDisplay(row);
                    return;
                }

                if (rule.type === "al_officeVisit") {
                    al_officeVisit([cpt], icdRows, cptRows);
                    return;
                }

                if (rule.type === "customICDCollector") {
                    let matchedRows = [];
                    if (rule.useRowOrder) {
                        // Preserve the order ICDs appear in the claim's ICD
                        // grid, rather than the order in rule.icdList.
                        matchedRows = icdRows.filter(r => {
                            const val = r.querySelector("td:nth-child(3)")?.textContent.trim().toUpperCase();
                            if (!val) return false;
                            return rule.icdList.some(code =>
                                code.includes('.') ? val === code.toUpperCase() : val.startsWith(code.toUpperCase())
                            );
                        });
                    } else {
                        const matchedICDs = al_matchICDsFromList(rule.icdList, allICDs);
                        matchedRows = matchedICDs
                            .map(icd => icdRows.find(r =>
                                r.querySelector("td:nth-child(3)")?.textContent.trim().toUpperCase() === icd
                            ))
                            .filter(Boolean);
                    }
                    if (matchedRows.length) {
                        matchedRows.slice(0, 4).forEach((icdRow, idx) => {
                            const rowNum = icdRow.querySelector('td:first-child center.ng-binding')?.textContent.trim();
                            if (rowNum) {
                                const input = al_getICDInput(row, idx + 1);
                                if (input) al_setInputValue(input, rowNum);
                            }
                        });
                    } else if (rule.fallback === "al_officeVisit") {
                        al_officeVisit([cpt], icdRows, cptRows);
                    }
                    al_refreshICDDisplay(row);
                    return;
                }

                if (rule.type === "eyeExam") {
                    // Link to eye-related (non-Z) ICDs if any are present,
                    // up to 4. If none, fall back to Office Visit linking.
                    const matchedRows = icdRows.filter(r => {
                        const val = r.querySelector("td:nth-child(3)")?.textContent.trim().toUpperCase();
                        return al_isEyeICD(val);
                    });
                    if (matchedRows.length) {
                        matchedRows.slice(0, 4).forEach((icdRow, idx) => {
                            const rowNum = icdRow.querySelector('td:first-child center.ng-binding')?.textContent.trim();
                            if (rowNum) {
                                const input = al_getICDInput(row, idx + 1);
                                if (input) al_setInputValue(input, rowNum);
                            }
                        });
                    } else if (rule.fallback === "al_officeVisit") {
                        al_officeVisit([cpt], icdRows, cptRows);
                    }
                    al_refreshICDDisplay(row);
                    return;
                }

                const icdGroups = Array.isArray(rule.icds[0]) ? rule.icds : [rule.icds];
                let foundAny = false;
                icdGroups.forEach((options, idx) => {
                    let found = null;
                    for (const code of options) {
                        const rowMatch = icdRows.find(r => {
                            const icdVal = r.querySelector('td:nth-child(3)')?.textContent.trim().toUpperCase();
                            if (!icdVal) return false;
                            return code.length <= 3 ? icdVal.startsWith(code) : icdVal === code;
                        });
                        if (rowMatch) { found = rowMatch; break; }
                    }
                    if (found) {
                        const rowNum = found.querySelector('td:first-child center.ng-binding')?.textContent.trim();
                        if (rowNum) {
                            const input = al_getICDInput(row, idx + 1);
                            if (input) al_setInputValue(input, rowNum);
                            foundAny = true;
                        }
                    }
                });

                if (!foundAny && rule.fallback === "al_officeVisit") {
                    al_officeVisit([cpt], icdRows, cptRows);
                }
                al_refreshICDDisplay(row);
            });
        }
    }

    // ... [Rest of the script remains exactly the same] ...

    function al_handleUnlistedCPTs(cptRows) {
        cptRows.forEach(row => {
            const cptCode = row.querySelector("td:nth-child(2)")?.textContent.trim();
            if (cptCode && !al_cptRules[cptCode]) {
                al_officeVisit([cptCode], document.querySelectorAll("#billingTbl2 tbody tr"), cptRows);
            }
        });
    }

    function al_alertDuplicateICDStart(icdRows) {
        const prefixesMap = {};
        for (const row of icdRows) {
            const icdVal = row.querySelector('td:nth-child(3)')?.textContent.trim().toUpperCase();
            if (!icdVal || icdVal.length < 3) continue;
            const prefix = icdVal.slice(0, 3);
            if (prefix.startsWith("Z")) continue;
            if (!prefixesMap[prefix]) prefixesMap[prefix] = [];
            prefixesMap[prefix].push(icdVal);
        }
        const duplicates = Object.values(prefixesMap).filter(arr => arr.length > 1);
        if (duplicates.length) {
            const msg = duplicates.map(arr => arr.join(", ")).join(" | ");
            al_showNotification([`Duplicate ICD prefix conflict: ${msg}`]);
        }
    }

    function al_alertDuplicateCPT(cptRows) {
        const cptMap = {};
        for (const row of cptRows) {
            const cptVal = row.querySelector('td:nth-child(2)')?.textContent.trim();
            if (!cptVal) continue;
            if (!cptMap[cptVal]) cptMap[cptVal] = [];
            cptMap[cptVal].push(cptVal);
        }
        const duplicates = Object.values(cptMap).filter(arr => arr.length > 1);
        if (duplicates.length) {
            const msg = duplicates.map(arr => arr[0]).join(", ");
            al_showNotification([`Duplicate CPT(s) detected: ${msg}`]);
        }
    }

    function al_validatePreventiveCPT(cptRows) {
        const age = al_getPatientAge();
        if (age === null) return;
        const warnings = [];
        for (const row of cptRows) {
            const cpt = row.querySelector('td:nth-child(2)')?.textContent.trim();
            if (!cpt || !al_PREVENTIVE_RULES[cpt]) continue;
            const { min, max } = al_PREVENTIVE_RULES[cpt];
            if (age < min || age > max) {
                const correct = Object.entries(al_PREVENTIVE_RULES)
                    .filter(([k, r]) => age >= r.min && age <= r.max)
                    .map(([k]) => k)
                    .join(", ");
                warnings.push(`CPT ${cpt} unsuitable for age ${age}. Suggested: ${correct}`);
            }
        }
        if (warnings.length) {
            al_showNotification(warnings);
        }
    }

    // Age-based CPT correction (1157F/1158F/1170F/1125F/1126F/1159F/1160F)
    // is handled in computeAnalysis() only — not here.

    function al_deleteUnwantedCodes(done) {
        // Dynamic BP-qualifier cleanup: if I10 is missing, or the
        // "over threshold" tier codes (3077F/3080F) are present, the
        // whole BP qualifier set doesn't belong — delete it. (3077F/3080F
        // are also deleted unconditionally below, since rule 2 never adds
        // them in the first place.)
        const icdCodesPresentAL = Array.from(document.querySelectorAll('#billingTbl2 tbody tr'))
            .map(r => r.querySelector('td:nth-child(3)')?.textContent.trim().toUpperCase());
        const hasI10AL = icdCodesPresentAL.includes('I10');
        const cptCodesPresentAL = Array.from(document.querySelectorAll('#billingTbl4 tbody tr'))
            .map(r => r.querySelector('td:nth-child(2)')?.textContent.trim().toUpperCase());
        const hasHTNMeasureAL = cptCodesPresentAL.includes('3077F') || cptCodesPresentAL.includes('3080F');
        // Parkchester 1.08: a high reading (systolic >=140 or diastolic >=90)
        // means no BP qualifier at all — same rule as Analyze.
        const bpTextAL = snapshotExtract(getEncounterText(), /BP:\s*(\d{2,3}\s*\/\s*\d{2,3})/i).replace(/\s+/g, ''); // 1.10
        const [bpSysAL, bpDiaAL] = bpTextAL ? bpTextAL.split('/').map(n => parseInt(n)) : [NaN, NaN];
        const bpHighAL = (!isNaN(bpSysAL) && bpSysAL >= 140) || (!isNaN(bpDiaAL) && bpDiaAL >= 90);
        const deleteHTNQualifiersAL = !hasI10AL || hasHTNMeasureAL || bpHighAL;

        // 99173 (visual acuity) routing:
        //  Case A — preventive visit (Z00.x well-visit code) present AND
        //           no eye ICD present -> delete 99173 (not needed here).
        //  Case B — NOT a preventive visit, but 99173 is already present:
        //           if an eye ICD is present, leave it (the "eyeExam" CPT
        //           rule in al_linkCPTGeneric links to it). If NOT, add
        //           H53.8 (visual disturbance, unspecified) so there's
        //           something for that same eyeExam rule to link 99173 to.
        const hasPreventiveZ99173AL = icdCodesPresentAL.some(c => AL_PREVENTIVE_Z_CODES_99173.includes(c));
        const hasEyeICD99173AL = icdCodesPresentAL.some(c => al_isEyeICD(c));
        const deleteEyeExam99173AL = hasPreventiveZ99173AL && !hasEyeICD99173AL;
        const has99173PresentAL = cptCodesPresentAL.includes('99173');
        const needsH538AL = !hasPreventiveZ99173AL && has99173PresentAL && !hasEyeICD99173AL;

        // NOTE: G9744 and 3016F are deliberately NOT in this list — G9744
        // is handled exclusively by the Analyze function's MANAGED_CODES
        // (to avoid double-handling), and 3016F is handled exclusively by
        // Analyze's alcohol-screening logic. Age-restricted codes are also
        // handled exclusively by Analyze, not here.
        const cptsToDelete = new Set([
            'G9432', 'G8783', 'G9920', 'S0612', 'G9820', '4013F',
            'G9744', 'G9903', '4000F', '1034F', '3080F', '3077F',
            '82043', '3050F', '3046F', '3061F','3016F', '3062F', '0521F',
            'H0049', '', // 1.08: 3725F no longer deleted (depression screening when G0444 can't be billed)
            ...(deleteHTNQualifiersAL ? ['3074F', '3075F', '3078F', '3079F'] : []),
            ...(deleteEyeExam99173AL ? ['99173'] : [])
        ]);
        const icdsToDelete = new Set([
            'Z09', 'Z02.1', 'Z02.5', 'Z01.00', 'Z01.30', 'Z02.89', 'Z11.3', 'Z11.4', 'Z71.6'
            // 2.10: Z00.129 no longer deleted — Preventive adds it when the
            // chart has no diagnosis.
        ]);
        // Z02.1 (pre-employment exam) can't coexist with the preventive
        // Z00.01/Z00.121, so it's deleted ONLY when a preventive visit code
        // (99381-99397 or Medicare AWV G0402/G0438/G0439) is on the CPT
        // grid. With no preventive code, Z02.1 is left on the chart.
        const AL_Z021_PREVENTIVE_CPTS = new Set([
            '99381', '99382', '99383', '99384', '99385', '99386', '99387',
            '99391', '99392', '99393', '99394', '99395', '99396', '99397',
            'G0402', 'G0438', 'G0439'
        ]);
        const al_hasPreventiveCPT = Array.from(document.querySelectorAll('#billingTbl4 tbody tr')).some(row =>
            AL_Z021_PREVENTIVE_CPTS.has((row.querySelector('td:nth-child(2)')?.textContent || '').trim().toUpperCase())
        );
        if (al_hasPreventiveCPT) icdsToDelete.add('Z02.1');

        // Any CPT starting with '8' gets deleted; if one was actually
        // removed, Z13.88 is added once cleanup finishes.
        let al_deleted8PrefixCode = false;

        function al_getCPTRows() { return Array.from(document.querySelectorAll('#billingTbl4 tbody tr')); }
        function al_getICDRows() { return Array.from(document.querySelectorAll('#billingTbl2 tbody tr')); }

        function findNextCPTToDelete() {
            return al_getCPTRows().find(row => {
                const code = row.querySelector('td:nth-child(2)')?.textContent.trim();
                return code && (cptsToDelete.has(code) || /^8/.test(code));
            });
        }

        function findNextICDToDelete() {
            return al_getICDRows().find(row => {
                const code = row.querySelector('td:nth-child(3)')?.textContent.trim();
                return code && icdsToDelete.has(code);
            });
        }

        function clickAnyYesButton() {
            const yesBtn =
                document.querySelector('button[data-bb-handler="Yes"].btn-yes') ||
                document.querySelector('#balloon-alertMessage-tpl-yes') ||
                document.querySelector('.bootbox .btn-primary') ||
                Array.from(document.querySelectorAll('button')).find(
                    b => b.textContent.trim().toLowerCase() === 'yes'
                );
            if (yesBtn) { yesBtn.click(); return true; }
            return false;
        }

        function waitUntilGone(getter, timeout, callback) {
            const start = Date.now();
            const timer = setInterval(() => {
                if (!getter()) {
                    clearInterval(timer);
                    setTimeout(callback, 250);
                    return;
                }
                if (Date.now() - start > timeout) {
                    clearInterval(timer);
                    setTimeout(callback, 250);
                }
            }, 100);
        }

        function deleteOneCPTRow(row, callback) {
            if (!row || !document.body.contains(row)) { callback(); return; }
            const code = row.querySelector('td:nth-child(2)')?.textContent.trim();
            const delBtn = row.querySelector('button, i.blue-delete, .blue-delete');
            if (!delBtn) { callback(); return; }
            // 2.07: fast delete (falls back to the click below if unavailable).
            const fastCpt = fastDeleteBillingRow('cpt', row, delBtn);
            if (fastCpt) { fastCpt.then(() => callback()); return; }
            delBtn.click();
            const start = Date.now();
            const confirmTimer = setInterval(() => {
                if (clickAnyYesButton()) {
                    clearInterval(confirmTimer);
                    waitUntilGone(() => {
                        return al_getCPTRows().find(r =>
                            r.querySelector('td:nth-child(2)')?.textContent.trim() === code
                        );
                    }, 4000, callback);
                    return;
                }
                if (Date.now() - start > 4000) {
                    clearInterval(confirmTimer);
                    callback();
                }
            }, 100);
        }

        function deleteOneICDRow(row, callback) {
            if (!row || !document.body.contains(row)) { callback(); return; }
            const code = row.querySelector('td:nth-child(3)')?.textContent.trim();
            const delBtn = row.querySelector('button, i.blue-delete, .blue-delete');
            if (!delBtn) { callback(); return; }
            // 2.07: fast delete (falls back to the click below if unavailable).
            const fastIcd = fastDeleteBillingRow('icd', row, delBtn);
            if (fastIcd) { fastIcd.then(() => callback()); return; }
            delBtn.click();
            const start = Date.now();
            const confirmTimer = setInterval(() => {
                if (clickAnyYesButton()) {
                    clearInterval(confirmTimer);
                    waitUntilGone(() => {
                        return al_getICDRows().find(r =>
                            r.querySelector('td:nth-child(3)')?.textContent.trim() === code
                        );
                    }, 4000, callback);
                    return;
                }
                if (Date.now() - start > 4000) {
                    clearInterval(confirmTimer);
                    callback();
                }
            }, 100);
        }

        function deleteAllCPTs(next) {
            const row = findNextCPTToDelete();
            if (!row) { next(); return; }
            const code = row.querySelector('td:nth-child(2)')?.textContent.trim() || '';
            if (/^8/.test(code)) al_deleted8PrefixCode = true;
            deleteOneCPTRow(row, () => {
                setTimeout(() => deleteAllCPTs(next), 50);
            });
        }

        function deleteAllICDs(next) {
            const row = findNextICDToDelete();
            if (!row) { next(); return; }
            deleteOneICDRow(row, () => {
                setTimeout(() => deleteAllICDs(next), 50);
            });
        }

        deleteAllCPTs(() => {
            deleteAllICDs(() => {
                const postDeleteICDs = [];
                if (al_deleted8PrefixCode) postDeleteICDs.push('Z13.88');
                if (needsH538AL) postDeleteICDs.push('H53.8');
                if (postDeleteICDs.length) {
                    // Awaited (not fire-and-forget) — H53.8 needs to exist
                    // in the ICD grid before al_linkCPTGeneric runs, so the
                    // "eyeExam" rule has something to link 99173 to.
                    Promise.resolve(addICDCodesFast(postDeleteICDs)).catch(() => {}).then(() => {
                        if (typeof done === 'function') done();
                    });
                } else {
                    if (typeof done === 'function') done();
                }
            });
        });
    }

    function al_applySLModifierForPedsVaccines() {
        const age = al_getPatientAge();
        if (age === null || age >= 18) return;   // SL for patients under 18 only
        const slModifierCPTs = new Set([
            "90380","90381","90382","90480","90589","90611","90619","90620","90621","90622","90623","90624","90633",
            "90647","90648","90651","90656","90657","90658","90660","90661","90671","90674","90677","90680","90681",
            "90686","90688","90696","90697","90698","90700","90702","90707","90710","90713","90714","90715","90716",
            "90723","90732","90734","90740","90743","90744","90746","90747","90749","91304","91319","91320","91321",
            "91322","91323","96380","96381","90616","90653","90662","90673"
        ]);
        const tbody = document.querySelector("#billingTbl4 tbody");
        if (!tbody) return;
        const rows = Array.from(tbody.querySelectorAll("tr"));
        rows.forEach(row => {
            const cptCode = row.querySelector("td:nth-child(2)")?.textContent.trim();
            if (!cptCode || !slModifierCPTs.has(cptCode)) return;
            try {
                const scope = angular.element(row).scope();
                if (scope) {
                    scope.$applyAsync(() => {
                        if (scope.cpt) scope.cpt.mod1 = "SL";
                    });
                } else {
                    const modInput = row.querySelector('input[data-fieldname="mod1"]') ||
                                     row.querySelector('input[name="mod1"]') ||
                                     row.querySelector('input[id*="mod1"]');
                    if (modInput) {
                        modInput.focus();
                        modInput.value = "SL";
                        modInput.dispatchEvent(new Event("input", { bubbles: true }));
                        modInput.dispatchEvent(new Event("change", { bubbles: true }));
                        modInput.blur();
                    }
                }
            } catch (e) {
                console.error("SL modifier error:", cptCode, e);
            }
        });
        tbody.dispatchEvent(new Event("mouseup", { bubbles: true }));
    }

    // On Link click, a televisit (98012 present) gets modifier 95 on the
    // office-visit code — or 93 for Healthfirst/MetroPlus/Fidelis.
    const AL_OFFICE_VISIT_CODES = new Set(['99211', '99212', '99213', '99214', '99215', '99203']);
    const AL_MOD93_INSURANCES = /health[\s-]*first|metro\s*plus|fidelis/i;

    function al_applyTelevisitModifier() {
        const cptRows = Array.from(document.querySelectorAll('#billingTbl4 tbody tr'));
        const codesPresent = cptRows
            .map(r => r.querySelector('td:nth-child(2)')?.textContent.trim().toUpperCase())
            .filter(Boolean);
        if (!codesPresent.includes('98012')) return; // not a televisit — leave modifiers alone

        let insurance = '';
        try { insurance = parseInsuranceFromPage(getEncounterText()) || ''; } catch (e) { /* ignore */ }
        const modifierValue = AL_MOD93_INSURANCES.test(insurance) ? '93' : '95';

        cptRows.forEach(row => {
            const code = (row.querySelector('td:nth-child(2)')?.textContent.trim() || '').toUpperCase();
            if (!AL_OFFICE_VISIT_CODES.has(code)) return;
            try {
                const scope = angular.element(row).scope();
                if (scope && scope.cpt) {
                    scope.$applyAsync(() => { scope.cpt.mod1 = modifierValue; });
                    return;
                }
            } catch (e) { /* fall through to manual input path */ }
            const modInput = row.querySelector('input[data-fieldname="mod1"]') ||
                             row.querySelector('input[name="mod1"]') ||
                             row.querySelector('input[id*="mod1"]');
            if (modInput) {
                modInput.focus();
                modInput.value = modifierValue;
                modInput.dispatchEvent(new Event('input', { bubbles: true }));
                modInput.dispatchEvent(new Event('change', { bubbles: true }));
                modInput.blur();
            }
        });
    }

    // 96372 modifier: CPT 96372 (therapeutic/prophylactic/diagnostic
    // injection) always needs modifier 59 (distinct procedural service)
    // to avoid a bundling denial. Same Angular-scope-with-DOM-fallback
    // mechanics as al_applyTelevisitModifier above.
    function al_apply59ModifierFor96372() {
        const cptRows = Array.from(document.querySelectorAll('#billingTbl4 tbody tr'));
        cptRows.forEach(row => {
            const code = (row.querySelector('td:nth-child(2)')?.textContent.trim() || '').toUpperCase();
            if (code !== '96372') return;
            try {
                const scope = angular.element(row).scope();
                if (scope && scope.cpt) {
                    scope.$applyAsync(() => { scope.cpt.mod1 = '59'; });
                    return;
                }
            } catch (e) { /* fall through to manual input path */ }
            const modInput = row.querySelector('input[data-fieldname="mod1"]') ||
                             row.querySelector('input[name="mod1"]') ||
                             row.querySelector('input[id*="mod1"]');
            if (modInput) {
                modInput.focus();
                modInput.value = '59';
                modInput.dispatchEvent(new Event('input', { bubbles: true }));
                modInput.dispatchEvent(new Event('change', { bubbles: true }));
                modInput.blur();
            }
        });
    }

    // G0447 modifier rule (ported from Getwell 5.90). The separate "ECW
    // Sorting by HackeRudro" extension puts 25 on the office-visit E&M (and
    // on the preventive code, when one is present) whenever G0447 is on the
    // chart, because it lists G0447 among its "other" services. SmartCoder
    // corrects it here: G0447 itself gets 59, and G0447 no longer justifies
    // a 25 on any other code. A 25 is only removed when HackeRudro's own
    // rules, re-evaluated with G0447 left out, would not have given it; a
    // 25 earned from any other code stays. 99211 is exempt (always 25).
    // Only a value of exactly "25" is ever cleared, so 95/93/SL/etc. are
    // never touched. Must run AFTER the HackeRudro button.
    const G0447_MOD_PREVENTIVE = [
        "99381","99382","99383","99384","99385","99386","99387",
        "99391","99392","99393","99394","99395","99396","99397",
        "99401","99402","99403","99404","G0402","G0438","G0439"
    ];
    const G0447_MOD_NO_MOD_PREVENTIVE = ["G0402","G0438","G0439"];
    // HackeRudro's "others" list with G0447 removed.
    const G0447_MOD_OTHERS_EX_G0447 = [
        "99495","99496","99406","99407","99408","Q0091",
        "90471","90472","90460","90461","93000","96372","20610","99497",
        "G0008","G0009","99484","99483","99409","99173","99172",
        "97804","97803","97802","96374","96373","94762","94761","94760",
        "94012","94011","93018","93017","93016","93015","93010","93005",
        "92270","92265","92260","92250","92242","92240","92235","92230",
        "92229","92228","92227",
        "91322","91321","91320","91319","91318","91310","91304"
    ];

    // Given the CPT codes on the chart (G0447 present), returns which codes
    // must NOT carry 25 — i.e. codes whose 25 came only from G0447.
    function g0447_codesToStrip25(presentCPTs) {
        const has = list => list.some(c => presentCPTs.includes(c));
        const hasOffice = has(OFFICE_VISIT_EM_CODES);
        const hasPreventive = has(G0447_MOD_PREVENTIVE);
        const hasOtherEx = has(G0447_MOD_OTHERS_EX_G0447);
        const strip = new Set();
        // Office visit keeps 25 via Rule A (preventive, no other) or
        // Rule B (any other code except G0447).
        const officeKeeps = hasOffice && (hasPreventive || hasOtherEx);
        if (!officeKeeps) {
            OFFICE_VISIT_EM_CODES.forEach(c => { if (c !== "99211") strip.add(c); });
        }
        // Preventive keeps 25 only via Rule B with a non-G0447 other code.
        const preventiveKeeps = hasOffice && hasOtherEx;
        if (!preventiveKeeps) {
            G0447_MOD_PREVENTIVE.forEach(c => {
                if (!G0447_MOD_NO_MOD_PREVENTIVE.includes(c)) strip.add(c);
            });
        }
        return strip;
    }

    // Auto Link side (billing tab, #billingTbl4).
    function al_applyG0447ModifierRule() {
        const tbody = document.querySelector("#billingTbl4 tbody");
        if (!tbody) return;
        const rows = Array.from(tbody.querySelectorAll("tr"));
        const codeOf = row => (row.querySelector("td:nth-child(2)")?.textContent.trim() || "").toUpperCase();
        const presentCPTs = rows.map(codeOf).filter(Boolean);
        if (!presentCPTs.includes("G0447")) return;
        const strip = g0447_codesToStrip25(presentCPTs);
        rows.forEach(row => {
            const cptCode = codeOf(row);
            if (!cptCode) return;
            const isG0447 = cptCode === "G0447";
            if (!isG0447 && !strip.has(cptCode)) return;
            try {
                const scope = angular.element(row).scope();
                if (scope && scope.cpt) {
                    // Decide inside the callback so earlier queued
                    // $applyAsync writes (e.g. televisit 95) are respected.
                    scope.$applyAsync(() => {
                        if (!scope.cpt) return;
                        if (isG0447) scope.cpt.mod1 = "59";
                        else if (String(scope.cpt.mod1 || "").trim() === "25") scope.cpt.mod1 = "";
                    });
                    return;
                }
            } catch (e) { /* fall through to manual input path */ }
            const modInput = row.querySelector('input[data-fieldname="mod1"]') ||
                             row.querySelector('input[name="mod1"]') ||
                             row.querySelector('input[id*="mod1"]');
            if (!modInput) return;
            if (!isG0447 && modInput.value.trim() !== "25") return;
            modInput.focus();
            modInput.value = isG0447 ? "59" : "";
            modInput.dispatchEvent(new Event("input", { bubbles: true }));
            modInput.dispatchEvent(new Event("change", { bubbles: true }));
            modInput.blur();
        });
        tbody.dispatchEvent(new Event("mouseup", { bubbles: true }));
    }

    // 99211 always gets modifier 25 (unconditional, no matter what else
    // is on the chart). Nothing else is touched by this rule —
    // G0402/G0438/G0439 and the rest of the office-visit family are
    // never given or cleared of modifier 25 here.
    function al_apply25ModifierFor99211() {
        const cptRows = Array.from(document.querySelectorAll('#billingTbl4 tbody tr'));
        cptRows.forEach(row => {
            const code = (row.querySelector('td:nth-child(2)')?.textContent.trim() || '').toUpperCase();
            if (code !== '99211') return;
            try {
                const scope = angular.element(row).scope();
                if (scope && scope.cpt) {
                    scope.$applyAsync(() => { scope.cpt.mod1 = '25'; });
                    return;
                }
            } catch (e) { /* fall through to manual input path */ }
            const modInput = row.querySelector('input[data-fieldname="mod1"]') ||
                             row.querySelector('input[name="mod1"]') ||
                             row.querySelector('input[id*="mod1"]');
            if (modInput) {
                modInput.focus();
                modInput.value = '25';
                modInput.dispatchEvent(new Event('input', { bubbles: true }));
                modInput.dispatchEvent(new Event('change', { bubbles: true }));
                modInput.blur();
            }
        });
    }

    // ─── 99214 eligibility reminder (informational only — Link button) ──
    // Purely a notification/reminder shown on Link click; does not touch
    // any codes. The Analyze function's own 99214 logic (with the 30-day
    // lookback) is what actually adds/corrects the office-visit code.
    const AL_EXCLUDED_ICDS_99214 = new Set([
        "E66.9", "E66.01", "E66.09", "E66.3",   // obesity
        "F17.210", "F17.200", "F17.220",        // smoking
        "E55.9"                                  // vitamin D deficiency
    ]);
    const AL_CHRONIC_PREFIXES_99214 = ["E11", "I10", "E78", "E03"]; // diabetes, hypertension, hyperlipidemia, hypothyroidism

    function al_extractICDCode(rawText) {
        if (!rawText) return null;
        const match = rawText.trim().match(/^([A-Z][0-9A-Z]{1,3}(?:\.[0-9A-Z]{1,4})?)\b/i);
        return match ? match[1].toUpperCase() : null;
    }

    function al_checkChronicDiseaseCountFor99214(icdRows) {
        const codes = new Set();
        icdRows.forEach(row => {
            const rawText = row.querySelector('td:nth-child(3)')?.textContent;
            const code = al_extractICDCode(rawText);
            if (!code) return;
            if (code.startsWith('Z')) return;
            if (AL_EXCLUDED_ICDS_99214.has(code)) return;
            codes.add(code);
        });
        if (codes.size < 4) return;
        const hasChronic = Array.from(codes).some(code =>
            AL_CHRONIC_PREFIXES_99214.some(prefix => code.startsWith(prefix))
        );
        if (hasChronic) al_showNotification(["99214 can be added"], false);
    }

    // ─── L21.x (seborrheic dermatitis) presence reminder ────────────────
    let al_lastL21NotifyTime = 0;
    function al_checkForL21(icdRows) {
        const hasL21 = icdRows.some(row => {
            const rawText = row.querySelector('td:nth-child(3)')?.textContent;
            const code = al_extractICDCode(rawText);
            return code && code.startsWith('L21');
        });
        if (hasL21) {
            const now = Date.now();
            if (now - al_lastL21NotifyTime < 2000) return;
            al_lastL21NotifyTime = now;
            al_showNotification(["L21.x (seborrheic dermatitis) is present on this chart"], false);
        }
    }

    function al_mainFlow() {
        extensionBusy = true;
        // Hard safety net: the delete/add chain above is a long chain of
        // setTimeout-spaced async steps, so if something throws or a step
        // never calls its callback, don't leave extensionBusy stuck true
        // forever (that would make the popup-dismiss helpers permanently
        // deaf to the extension's own dialogs).
        const extensionBusyFallback = setTimeout(() => { extensionBusy = false; }, 20000);
        al_deleteUnwantedCodes(() => {
            try {
                const icdRows = Array.from(document.querySelectorAll("#billingTbl2 tbody tr"));
                const cptRows = Array.from(document.querySelectorAll("#billingTbl4 tbody tr"));
                al_linkCPTGeneric(icdRows, cptRows);
                al_handleUnlistedCPTs(cptRows);
                al_applySLModifierForPedsVaccines();
                al_applyTelevisitModifier();
                al_apply59ModifierFor96372();
                al_applyG0447ModifierRule();
                al_apply25ModifierFor99211();
                al_alertDuplicateICDStart(icdRows);
                al_alertDuplicateCPT(cptRows);
                al_validatePreventiveCPT(cptRows);
                al_checkChronicDiseaseCountFor99214(icdRows);
                al_checkForL21(icdRows);
            } finally {
                clearTimeout(extensionBusyFallback);
                extensionBusy = false;
            }
        });
    }


    // ====================== END IMPORTED MODULE: AUTO LINK ======================

    // ====================== IMPORTED MODULE: CLAIM LINK (Claim tab rules) ======================
    // Ported from the standalone 'ECW Auto-link Claim' script, same isolation
    // approach — every top-level name below is prefixed cl_. Operates on the
    // Claim tab's #icdTable/#cptTable (different page than the billing tab),
    // triggered by the CL quick-action button: links ICDs to CPTs on the
    // claim, flags duplicates/invalid Medicare preventive codes/Medicaid CPT
    // count, and applies telehealth POS + blank-TOS rules per payer.

    // ─── UI notification (same as billing-tab version) ────────────────
    const cl_NOTIFICATION_GAP = 12;
    const cl_activeNotifications = [];

    if (!document.getElementById('ecw-notify-style')) {
        const style = document.createElement('style');
        style.id = 'ecw-notify-style';
        style.textContent = `
            @keyframes ecwNotifySlideIn { from { transform: translateX(120%); opacity: 0; } to { transform: translateX(0); opacity: 1; } }
            @keyframes ecwNotifySlideOut { from { transform: translateX(0); opacity: 1; } to { transform: translateX(120%); opacity: 0; } }
        `;
        document.head.appendChild(style);
    }

    function cl_repositionNotifications() {
        let top = 80;
        cl_activeNotifications.forEach(container => {
            if (!document.body.contains(container)) return;
            container.style.top = top + 'px';
            top += container.offsetHeight + cl_NOTIFICATION_GAP;
        });
    }

    function cl_dismissNotification(container) {
        container.style.animation = 'ecwNotifySlideOut 0.25s ease forwards';
        setTimeout(() => {
            container.remove();
            const idx = cl_activeNotifications.indexOf(container);
            if (idx !== -1) cl_activeNotifications.splice(idx, 1);
            cl_repositionNotifications();
        }, 250);
    }

    function cl_showNotification(messages, colorType = 'red', opts = {}) {
        if (typeof messages === 'string') messages = [messages];
        if (!messages.length) return;
        const key = messages.join('||');
        if (cl_activeNotifications.some(c => c.dataset.msgKey === key)) return;

        const COLOR_MAP = {
            yellow: { accent: '#b45309', bg: '#f59e0b', border: '#d97706', text: '#ffffff', icon: '!' },
            red:    { accent: '#7f1d1d', bg: '#dc2626', border: '#b91c1c', text: '#ffffff', icon: '!' },
            blue:   { accent: '#1e3a8a', bg: '#3b82f6', border: '#2563eb', text: '#ffffff', icon: 'i' }
        };
        const c = COLOR_MAP[colorType] || COLOR_MAP.red;

        const container = document.createElement('div');
        container.dataset.msgKey = key;
        Object.assign(container.style, {
            position: 'fixed', top: '80px', right: '20px', display: 'flex', alignItems: 'flex-start',
            gap: '12px', width: '360px', maxWidth: '90vw', padding: '14px 16px',
            background: c.bg, backdropFilter: 'blur(8px)',
            border: '1px solid ' + c.border, borderLeft: '4px solid ' + c.accent, borderRadius: '12px',
            boxShadow: '0 10px 30px rgba(0,0,0,0.12), 0 2px 8px rgba(0,0,0,0.06)', zIndex: '9999999',
            fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
            fontSize: '13.5px', color: c.text, animation: 'ecwNotifySlideIn 0.3s ease', transition: 'top 0.25s ease'
        });

        const iconBadge = document.createElement('div');
        Object.assign(iconBadge.style, {
            flexShrink: '0', width: '22px', height: '22px', borderRadius: '50%', background: '#ffffff',
            color: c.bg, fontWeight: '700', fontSize: '13px', display: 'flex', alignItems: 'center',
            justifyContent: 'center', marginTop: '1px'
        });
        iconBadge.textContent = c.icon;
        container.appendChild(iconBadge);

        const content = document.createElement('div');
        content.style.flex = '1';
        content.style.minWidth = '0';

        if (messages.length === 1) {
            const p = document.createElement('div');
            p.style.lineHeight = '1.4';
            p.style.fontWeight = '500';
            p.textContent = messages[0];
            content.appendChild(p);
        } else {
            const list = document.createElement('ul');
            list.style.margin = '0';
            list.style.paddingLeft = '18px';
            list.style.lineHeight = '1.5';
            messages.forEach(msg => {
                const li = document.createElement('li');
                li.textContent = msg;
                list.appendChild(li);
            });
            content.appendChild(list);
        }
        container.appendChild(content);

        const closeBtn = document.createElement('button');
        closeBtn.textContent = '\u00d7';
        Object.assign(closeBtn.style, {
            flexShrink: '0', border: 'none', background: 'transparent', color: 'rgba(255,255,255,0.8)',
            fontSize: '18px', lineHeight: '1', cursor: 'pointer', padding: '0', marginLeft: '4px'
        });
        closeBtn.onmouseenter = () => closeBtn.style.color = '#ffffff';
        closeBtn.onmouseleave = () => closeBtn.style.color = 'rgba(255,255,255,0.8)';
        closeBtn.onclick = () => cl_dismissNotification(container);
        container.appendChild(closeBtn);

        document.body.appendChild(container);
        cl_activeNotifications.push(container);
        cl_repositionNotifications();
        // opts.sticky (2.04): stays until the user closes it with x.
        if (!opts.sticky) setTimeout(() => cl_dismissNotification(container), 5000);
    }

    // ─── Claim-tab specific selectors ─────────────────────────────────
    // ICD table lives inside #icdTable, real rows carry ng-repeat="icd in ICDCodes..."
    // CPT table lives inside #cptTable, real rows carry ng-repeat="cpt in CPTCodes..."

    function cl_getICDRows() {
        return Array.from(document.querySelectorAll('#icdTable tbody tr[ng-repeat]'));
    }

    function cl_getCPTRows() {
        return Array.from(document.querySelectorAll('#cptTable tbody tr[ng-repeat]'));
    }

    function cl_getICDRowNumber(row) {
        return row.querySelector('td:nth-child(1)')?.textContent.trim();
    }

    function cl_getICDCode(row) {
        const input = row.querySelector('input[data-fieldname="ClaimICDCode"]');
        return input ? input.value.trim().toUpperCase() : '';
    }

    function cl_getCPTRowNumber(row) {
        return row.querySelector('td:nth-child(1) span')?.textContent.trim();
    }

    function cl_getCPTCode(row) {
        const input = row.querySelector('input[data-fieldname="claimCPTCode"]');
        return input ? input.value.trim() : '';
    }

    function cl_getCPTICDInput(row, slot) {
        return row.querySelector(`input[data-fieldname="ClaimCPTICD${slot}"]`);
    }

    function cl_getCPTMod1Input(row) {
        return row.querySelector('input[data-fieldname="ClaimCPTMOD1"]');
    }

    function cl_getCPTPOSInput(row) {
        return row.querySelector('input[data-fieldname="ClaimCPTPOS"]');
    }

    function cl_getCPTTOSInput(row) {
        return row.querySelector('input[data-fieldname="ClaimCPTTOS"]');
    }

    function cl_getCPTBilledFeeInput(row) {
        return row.querySelector('input[data-fieldname="ClaimCPTBilledFee"]');
    }

    // Billed Fee 0.00 -> 0.01: a $0.00 billed fee causes claim rejection
    // for most payers, so any row showing exactly 0.00 (or blank/0) gets
    // bumped to 0.01. Runs as part of Claim Link.
    function cl_fixZeroBilledFee(cptRows) {
        cptRows.forEach(row => {
            const feeInput = cl_getCPTBilledFeeInput(row);
            if (!feeInput) return;
            // Strip "$" / "," so a formatted fee like "$1,250.00" is never
            // misread as non-numeric and overwritten.
            const raw = (feeInput.value || '').replace(/[$,\s]/g, '');
            const fee = raw === '' ? 0 : parseFloat(raw);
            if (fee === 0) cl_setInputValue(feeInput, '0.01');
        });
    }

    // 96372 modifier: CPT 96372 (therapeutic/prophylactic/diagnostic
    // injection) always needs modifier 59 (distinct procedural service)
    // to avoid a bundling denial. Runs as part of Claim Link.
    function cl_apply59ModifierFor96372(cptRows) {
        cptRows.forEach(row => {
            const code = cl_getCPTCode(row);
            if (code !== '96372') return;
            const modInput = cl_getCPTMod1Input(row);
            if (modInput) cl_setInputValue(modInput, '59');
        });
    }

    // G0447 modifier rule, Claim Link side — same logic as
    // al_applyG0447ModifierRule (see comment there).
    function cl_applyG0447ModifierRule(cptRows) {
        const presentCPTs = cptRows.map(cl_getCPTCode).filter(Boolean);
        if (!presentCPTs.includes('G0447')) return;
        const strip = g0447_codesToStrip25(presentCPTs);
        cptRows.forEach(row => {
            const code = cl_getCPTCode(row);
            const modInput = cl_getCPTMod1Input(row);
            if (!code || !modInput) return;
            if (code === 'G0447') {
                cl_setInputValue(modInput, '59');
            } else if (strip.has(code) && modInput.value.trim() === '25') {
                cl_setInputValue(modInput, '');
            }
        });
    }

    // 99211 always gets modifier 25 (unconditional, no matter what else
    // is on the chart). Nothing else is touched by this rule —
    // G0402/G0438/G0439 and the rest of the office-visit family are
    // never given or cleared of modifier 25 here.
    // On Claim Link click, a televisit (98012 present) gets modifier 95 on
    // the office-visit code — or 93 for Healthfirst/MetroPlus/Fidelis.
    // Reuses the same AL_MOD93_INSURANCES/AL_OFFICE_VISIT_CODES rule as
    // al_applyTelevisitModifier — this was previously Auto-Link-only, so
    // Claim Link never set this modifier at all, for any insurance
    // (Medicaid included).
    function cl_applyTelevisitModifier(cptRows) {
        const codesPresent = cptRows.map(cl_getCPTCode).filter(Boolean);
        if (!codesPresent.includes('98012')) return; // not a televisit — leave modifiers alone

        const insurance = cl_getPrimaryInsuranceName() || '';
        const modifierValue = AL_MOD93_INSURANCES.test(insurance) ? '93' : '95';

        cptRows.forEach(row => {
            const code = cl_getCPTCode(row);
            if (!AL_OFFICE_VISIT_CODES.has(code)) return;
            const modInput = cl_getCPTMod1Input(row);
            if (modInput) cl_setInputValue(modInput, modifierValue);
        });
    }

    function cl_apply25ModifierFor99211(cptRows) {
        cptRows.forEach(row => {
            const code = cl_getCPTCode(row);
            if (code !== '99211') return;
            const modInput = cl_getCPTMod1Input(row);
            if (modInput) cl_setInputValue(modInput, '25');
        });
    }

    // Never billed to insurance (all clients): on Claim Link, the "Bill to
    // Ins" checkbox of these CPT rows is unchecked. The row stays on the
    // claim. Real .click() so Angular's updateBillToIns($index) runs.
    // Replaces the 2.02 98012-only rule; still runs last in cl_mainFlow so
    // the televisit modifier/POS rules see 98012 first.
    const cl_NEVER_BILL_TO_INS_CODES = new Set(['LSM01', 'PD001', 'CP001', 'AST01', '98012']);
    function cl_uncheckNeverBillToInsCodes(cptRows) {
        cptRows.forEach(row => {
            const code = (cl_getCPTCode(row) || '').trim().toUpperCase();
            if (!cl_NEVER_BILL_TO_INS_CODES.has(code)) return;
            const chk = row.querySelector('td:nth-child(2) input[type="checkbox"]');
            if (chk && chk.checked && !chk.disabled) chk.click();
        });
    }

    // "Assign To Patient" checkbox in column 2 — treated as the row's selected state.
    function cl_isCPTRowSelected(row) {
        const chk = row.querySelector('td:nth-child(2) input[type="checkbox"]');
        return !!chk && chk.checked;
    }

    function cl_getClaimLevelPOSInput() {
        return document.querySelector('input[data-fieldname="ClaimPOS"]');
    }

    // Insurance table: tr[ng-repeat="insurance in Insurances..."], primary row's
    // sequence span carries class "lblue-notification" (label "P").
    function cl_getPrimaryInsuranceName() {
        const rows = Array.from(document.querySelectorAll('#billingClaimTbl5 tbody tr[ng-repeat]'));
        const primaryRow = rows.find(row => {
            const seqSpan = row.querySelector('td:nth-child(1) span');
            return seqSpan && seqSpan.classList.contains('lblue-notification');
        });
        if (!primaryRow) return null;
        const nameTd = primaryRow.querySelector('td:nth-child(2)');
        return nameTd ? (nameTd.getAttribute('title') || nameTd.textContent).trim() : null;
    }

    // ── Billing Note vs Primary Insurance (2.04) ──────────────────────
    // If the claim's Billing Notes name a payer (e.g. "MetroPlus") but the
    // PRIMARY insurance on the claim is a different payer (e.g.
    // Healthfirst), show a sticky red alert so the claim can be fixed
    // before submission. Alert only — nothing on the claim is changed.
    // A note naming several payers is fine as long as one of them is the
    // primary (e.g. "changed from MetroPlus to Healthfirst").
    const cl_PAYER_PATTERNS = [
        { name: 'MetroPlus',      re: /metro\s*-?\s*plus/i },
        { name: 'Healthfirst',    re: /health\s*-?\s*first/i },
        { name: 'Fidelis',        re: /fidelis/i },
        { name: 'EmblemHealth',   re: /emblem|\bhip\b|\bghi\b/i },
        { name: 'UnitedHealthcare', re: /\buhc\b|united\s*health|\bunited\b/i },
        { name: 'Aetna',          re: /aetna/i },
        { name: 'Cigna',          re: /cigna/i },
        { name: 'Empire/Anthem',  re: /empire|anthem|\bbcbs\b|blue\s*cross/i },
        { name: 'WellCare',       re: /well\s*care/i },
        { name: 'Oscar',          re: /\boscar\b/i },
        { name: 'Humana',         re: /humana/i },
        { name: 'Affinity',       re: /affinity/i },
        { name: 'Amida Care',     re: /amida/i },
        { name: 'VNS',            re: /\bvns|visiting\s+nurse/i },
        { name: 'Elderplan',      re: /elder\s*plan/i },
        { name: 'Molina',         re: /molina/i },
        { name: '1199',           re: /\b1199\b/ },
        { name: 'NYCE',           re: /\bnyce\b/i },
        { name: 'Medicaid',       re: /medicaid/i },
        { name: 'Medicare',       re: /medicare/i }
    ];

    function cl_findPayers(text) {
        const t = String(text || '');
        return cl_PAYER_PATTERNS.filter(p => p.re.test(t)).map(p => p.name);
    }

    function cl_getBillingNoteText() {
        const el = document.querySelector('textarea[data-fieldname="ClaimBillingNotes"]')
            || document.querySelector('textarea[id^="claimBillingNote"]');
        return el ? (el.value || el.textContent || '').trim() : '';
    }

    function cl_checkBillingNoteInsuranceMismatch() {
        const note = cl_getBillingNoteText();
        if (!note) return;
        const notePayers = cl_findPayers(note);
        if (!notePayers.length) return;
        const primary = cl_getPrimaryInsuranceName();
        if (!primary) return;
        const primaryPayers = cl_findPayers(primary);
        if (notePayers.some(n => primaryPayers.includes(n))) return;
        cl_showNotification([
            `Billing Note mentions ${notePayers.join(', ')}, but the primary insurance on this claim is ${primary}. Check the insurance before submitting.`
        ], 'red', { sticky: true });
    }

    // ─── Helpers ────────────────────────────────────────────────────────
    function cl_setInputValue(inputEl, value) {
        if (!inputEl) return;
        inputEl.focus();
        inputEl.value = value;
        inputEl.dispatchEvent(new Event('input', { bubbles: true }));
        inputEl.dispatchEvent(new Event('change', { bubbles: true }));
        inputEl.blur();
    }

    function cl_getServiceDate() {
        const input = document.querySelector('input[data-fieldname="ClaimServiceDate"]');
        if (!input) return null;
        const raw = (input.value || input.title || '').trim(); // MM/DD/YYYY
        const match = raw.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
        if (!match) return null;
        const [, mm, dd, yyyy] = match;
        const date = new Date(parseInt(yyyy), parseInt(mm) - 1, parseInt(dd));
        return isNaN(date) ? null : date;
    }

    function cl_getPatientAge() {
        const span = document.querySelector(".patient-identifier-span");
        if (!span) return null;
        const text = span.textContent;
        const dobMatch = text.match(/(\w+ \d{1,2},\s*\d{4})/);
        if (!dobMatch) return null;
        const dob = new Date(dobMatch[1]);
        if (isNaN(dob)) return null;

        let serviceDate = cl_getServiceDate();
        if (!serviceDate) serviceDate = new Date();

        let age = serviceDate.getFullYear() - dob.getFullYear();
        const monthDiff = serviceDate.getMonth() - dob.getMonth();
        if (monthDiff < 0 || (monthDiff === 0 && serviceDate.getDate() < dob.getDate())) age--;
        return age;
    }

    // ─── Preventive age rules ──────────────────────────────────────────
    const cl_PREVENTIVE_RULES = {
        "99391": { min: 0, max: 0 }, "99392": { min: 1, max: 4 }, "99393": { min: 5, max: 11 },
        "99394": { min: 12, max: 17 }, "99395": { min: 18, max: 39 }, "99396": { min: 40, max: 64 },
        "99397": { min: 65, max: 999 }, "99381": { min: 0, max: 0 }, "99382": { min: 1, max: 4 },
        "99383": { min: 5, max: 11 }, "99384": { min: 12, max: 17 }, "99385": { min: 18, max: 39 },
        "99386": { min: 40, max: 64 }, "99387": { min: 65, max: 999 }
    };

    // ─── CPT Rules (full parity with billing-tab script) ────────────────
    function cl_buildCPTRules() {
        const rules = {};
        const prevICDs = ["Z00.01", "Z00.121", "Z00.00", "Z00.129", "Z68", "Z71.3", "Z71.82", "Z71.89"];
        const prevCodes = [
            "99391","99392","99393","99394","99395","99396","99397",
            "99381","99382","99383","99384","99385","99386","99387",
            "G0438","G0439","G0402"
        ];
        prevCodes.forEach(c => { rules[c] = { type: "customICDCollector", icdList: prevICDs }; });

        const ecgICDs = ["E78.5","I10","R00.0","R00.1","R00.2","R03.0","R06.02","R07.9"];
        const b12ICDs = ["D51.9","E53.9"];

        Object.assign(rules, {
            "3008F": { type: "customICDCollector", icdList: ["Z00.01","Z00.121","Z00.00","Z00.129","E66.3","E66.9","E66.01","E66.09","R63.6","Z68"] },
            "2010F": { type: "bmiLink" },
            "0503F": { type: "exact", icds: ["Z39.2"], fallback: "cl_officeVisit" },
            "99401": { type: "multiICD", icds: [["Z71.3"], ["Z71.82","Z71.89"]] },
            "99402": { type: "multiICD", icds: [["Z71.3"], ["Z71.82","Z71.89"]] },
            "99406": { type: "multiICD", icds: [["F17"], ["Z71.6"]] },
            "G0447": { type: "multiICD", icds: [["E66.9","E66.01","E66.09"], ["Z68"]] },
            // G8418 / G8417 / G8420 / 2010F are handled by the dedicated
            // 3008F-style branch in cl_linkCPTGeneric (first non-Z ICD row ->
            // slot 1, Z68 BMI row -> slot 2), NOT as customICDCollector or
            // startsWith rules. Registered here with a harmless placeholder
            // type only so they show up in cl_cptRules (needed for
            // cl_handleUnlistedCPTs to not flag them).
            "G8418": { type: "bmiLink" },
            "G8417": { type: "bmiLink" },
            "G8420": { type: "bmiLink" },
            "LSM01": { type: "customICDCollector", icdList: ["Z71.3","Z71.82","Z71.89"], fallback: "cl_officeVisit" },
            "PD001": { type: "customICDCollector", icdList: ["Z71.3","Z71.82","Z71.89"], fallback: "cl_officeVisit" },
            "4013F": { type: "startsWith", icds: ["E78"], fallback: "cl_officeVisit" },
            "G9664": { type: "startsWith", icds: ["E78"], fallback: "cl_officeVisit" },
            "2026F": { type: "startsWith", icds: ["E11"], fallback: "cl_officeVisit" },
            "2033F": { type: "startsWith", icds: ["E11"], fallback: "cl_officeVisit" },
            "4010F": { type: "startsWith", icds: ["I10"], fallback: "cl_officeVisit" },
            "CP001": { type: "exact", icds: ["Z09","Z71.89","Z76.89"], fallback: "cl_officeVisit" },
            "3074F": { type: "startsWith", icds: ["I10"], fallback: "cl_officeVisit" },
            "3075F": { type: "startsWith", icds: ["I10"], fallback: "cl_officeVisit" },
            "3077F": { type: "startsWith", icds: ["I10"], fallback: "cl_officeVisit" },
            "3078F": { type: "startsWith", icds: ["I10"], fallback: "cl_officeVisit" },
            "3079F": { type: "startsWith", icds: ["I10"], fallback: "cl_officeVisit" },
            "3080F": { type: "startsWith", icds: ["I10"], fallback: "cl_officeVisit" },
            "3725F": { type: "exact", icds: ["Z13.31"], fallback: "cl_officeVisit" },
            "G8510": { type: "exact", icds: ["Z13.31"], fallback: "cl_officeVisit" },
            "G0444": { type: "exact", icds: ["Z13.31"], fallback: "cl_officeVisit" },
            "G8431": { type: "exact", icds: ["Z13.31"], fallback: "cl_officeVisit" },
            "1000F": { type: "startsWith", icds: ["F17"], fallback: "cl_officeVisit" },
            "1036F": { type: "startsWith", icds: ["F17"], fallback: "cl_officeVisit" },
            "G9275": { type: "startsWith", icds: ["F17"], fallback: "cl_officeVisit" },
            "G9276": { type: "startsWith", icds: ["F17"], fallback: "cl_officeVisit" },
            "G9622": { type: "exact", icds: ["Z13.89","Z13.9"], fallback: "cl_officeVisit" },
            "G9621": { type: "exact", icds: ["Z13.89","Z13.9"], fallback: "cl_officeVisit" },
            "G0442": { type: "exact", icds: ["Z13.89","Z13.9"], fallback: "cl_officeVisit" },
            "3016F": { type: "exact", icds: ["Z13.89","Z13.9"], fallback: "cl_officeVisit" },
            "H0049": { type: "exact", icds: ["Z13.89","Z13.9"], fallback: "cl_officeVisit" },
            "G0136": { type: "cl_officeVisit" },
            "1100F": { type: "cl_officeVisit" },
            "3288F": { type: "cl_officeVisit" },
            "1101F": { type: "cl_officeVisit" },
            "1125F": { type: "startsWith", icds: ["M"], fallback: "cl_officeVisit" },
            "1126F": { type: "cl_officeVisit" },
            "1157F": { type: "cl_officeVisit" },
            "1160F": { type: "cl_officeVisit" },
            "1170F": { type: "cl_officeVisit" },
            "3048F": { type: "startsWith", icds: ["E78","Z71.2"], fallback: "cl_officeVisit" },
            "3049F": { type: "startsWith", icds: ["E78","Z71.2"], fallback: "cl_officeVisit" },
            "3050F": { type: "startsWith", icds: ["E78","Z71.2"], fallback: "cl_officeVisit" },
            "3044F": { type: "startsWith", icds: ["E11","R73.03","Z71.2"], fallback: "cl_officeVisit" },
            "3051F": { type: "startsWith", icds: ["E11","R73.03","Z71.2"], fallback: "cl_officeVisit" },
            "3052F": { type: "startsWith", icds: ["E11","R73.03","Z71.2"], fallback: "cl_officeVisit" },
            "3046F": { type: "startsWith", icds: ["E11","R73.03","Z71.2"], fallback: "cl_officeVisit" },
            "3060F": { type: "exact", icds: ["Z71.2"], fallback: "cl_officeVisit" },
            "3061F": { type: "exact", icds: ["Z71.2"], fallback: "cl_officeVisit" },
            "Q0091": { type: "exact", icds: ["Z12.4"], fallback: "cl_officeVisit" },
            "G0101": { type: "exact", icds: ["Z12.4"], fallback: "cl_officeVisit" },
            "88150": { type: "exact", icds: ["Z12.4"], fallback: "cl_officeVisit" },
            "88142": { type: "exact", icds: ["Z12.4"], fallback: "cl_officeVisit" },
            "86480": { type: "exact", icds: ["Z11.1"], fallback: "cl_officeVisit" },
            "S0612": { type: "multiICD", icds: [["Z11.51","Z12.4"]], fallback: "cl_officeVisit" },
            "90460": { type: "exact", icds: ["Z23"] },
            "90461": { type: "exact", icds: ["Z23"] },
            "90471": { type: "exact", icds: ["Z23"] },
            "90472": { type: "exact", icds: ["Z23"] },
            "G0008": { type: "exact", icds: ["Z23"] },
            "G0009": { type: "exact", icds: ["Z23"] },
            "G0010": { type: "exact", icds: ["Z23"] },
            "90674": { type: "exact", icds: ["Z23"] },
            "90686": { type: "exact", icds: ["Z23"] },
            "90688": { type: "exact", icds: ["Z23"] },
            "90715": { type: "exact", icds: ["Z23"] },
            "90746": { type: "exact", icds: ["Z23"] },
            "90589": { type: "exact", icds: ["Z23"] },
            "90700": { type: "exact", icds: ["Z23"] },
            "90702": { type: "exact", icds: ["Z23"] },
            "90696": { type: "exact", icds: ["Z23"] },
            "90697": { type: "exact", icds: ["Z23"] },
            "90723": { type: "exact", icds: ["Z23"] },
            "90698": { type: "exact", icds: ["Z23"] },
            "90633": { type: "exact", icds: ["Z23"] },
            "90740": { type: "exact", icds: ["Z23"] },
            "90743": { type: "exact", icds: ["Z23"] },
            "90744": { type: "exact", icds: ["Z23"] },
            "90747": { type: "exact", icds: ["Z23"] },
            "90647": { type: "exact", icds: ["Z23"] },
            "90648": { type: "exact", icds: ["Z23"] },
            "90651": { type: "exact", icds: ["Z23"] },
            "90707": { type: "exact", icds: ["Z23"] },
            "90710": { type: "exact", icds: ["Z23"] },
            "90619": { type: "exact", icds: ["Z23"] },
            "90620": { type: "exact", icds: ["Z23"] },
            "90621": { type: "exact", icds: ["Z23"] },
            "90624": { type: "exact", icds: ["Z23"] },
            "90734": { type: "exact", icds: ["Z23"] },
            "90623": { type: "exact", icds: ["Z23"] },
            "90732": { type: "exact", icds: ["Z23"] },
            "90671": { type: "exact", icds: ["Z23"] },
            "90677": { type: "exact", icds: ["Z23"] },
            "90713": { type: "exact", icds: ["Z23"] },
            "90680": { type: "exact", icds: ["Z23"] },
            "90681": { type: "exact", icds: ["Z23"] },
            "90714": { type: "exact", icds: ["Z23"] },
            "90622": { type: "exact", icds: ["Z23"] },
            "90611": { type: "exact", icds: ["Z23"] },
            "90716": { type: "exact", icds: ["Z23"] },
            "90749": { type: "exact", icds: ["Z23"] },
            "90750": { type: "exact", icds: ["Z23"] },
            "90670": { type: "exact", icds: ["Z23"] },
            "90672": { type: "exact", icds: ["Z23"] },
            "90682": { type: "exact", icds: ["Z23"] },
            "90685": { type: "exact", icds: ["Z23"] },
            "90687": { type: "exact", icds: ["Z23"] },
            "90756": { type: "exact", icds: ["Z23"] },
            "90473": { type: "exact", icds: ["Z23"] },
            "90474": { type: "exact", icds: ["Z23"] },
            "90656": { type: "exact", icds: ["Z23"] },
            "90657": { type: "exact", icds: ["Z23"] },
            "90658": { type: "exact", icds: ["Z23"] },
            "90660": { type: "exact", icds: ["Z23"] },
            "90661": { type: "exact", icds: ["Z23"] },
            "90616": { type: "exact", icds: ["Z23"] },
            "90653": { type: "exact", icds: ["Z23"] },
            "90662": { type: "exact", icds: ["Z23"] },
            "90673": { type: "exact", icds: ["Z23"] },
            "91319": { type: "exact", icds: ["Z23"] },
            "91320": { type: "exact", icds: ["Z23"] },
            "91321": { type: "exact", icds: ["Z23"] },
            "91322": { type: "exact", icds: ["Z23"] },
            "91323": { type: "exact", icds: ["Z23"] },
            "91304": { type: "exact", icds: ["Z23"] },
            "90480": { type: "exact", icds: ["Z23"] },
            "90380": { type: "exact", icds: ["Z23"] },
            "90381": { type: "exact", icds: ["Z23"] },
            "90382": { type: "exact", icds: ["Z23"] },
            "96380": { type: "exact", icds: ["Z23"] },
            "96381": { type: "exact", icds: ["Z23"] },
            "90481": { type: "exact", icds: ["Z23"] },
            "90612": { type: "exact", icds: ["Z23"] },
            "90613": { type: "exact", icds: ["Z23"] },
            "90632": { type: "exact", icds: ["Z23"] },
            "90636": { type: "exact", icds: ["Z23"] },
            "90639": { type: "exact", icds: ["Z23"] },
            "90649": { type: "exact", icds: ["Z23"] },
            "90650": { type: "exact", icds: ["Z23"] },
            "90655": { type: "exact", icds: ["Z23"] },
            "90675": { type: "exact", icds: ["Z23"] },
            "90678": { type: "exact", icds: ["Z23"] },
            "90679": { type: "exact", icds: ["Z23"] },
            "90683": { type: "exact", icds: ["Z23"] },
            "90684": { type: "exact", icds: ["Z23"] },
            "90690": { type: "exact", icds: ["Z23"] },
            "90691": { type: "exact", icds: ["Z23"] },
            "90717": { type: "exact", icds: ["Z23"] },
            "90733": { type: "exact", icds: ["Z23"] },
            "90739": { type: "exact", icds: ["Z23"] },
            "93000": { type: "customICDCollector", icdList: ecgICDs, fallback: "cl_officeVisit", useRowOrder: true },
            "93005": { type: "customICDCollector", icdList: ecgICDs, fallback: "cl_officeVisit", useRowOrder: true },
            "93010": { type: "customICDCollector", icdList: ecgICDs, fallback: "cl_officeVisit", useRowOrder: true },
            "81025": { type: "exact", icds: ["Z32.00","Z32.01","Z32.02"], fallback: "cl_officeVisit" },
            "83014": { type: "exact", icds: ["B96.81"], fallback: "cl_officeVisit" },
            "86580": { type: "exact", icds: ["Z11.1"], fallback: "cl_officeVisit" },
            "87811": { type: "exact", icds: ["Z11.52"], fallback: "cl_officeVisit" },
            "92228": { type: "startsWith", icds: ["E11","E10","E13","E08","E09"], fallback: "cl_officeVisit" },
            "92227": { type: "startsWith", icds: ["E11","E10","E13","E08","E09"], fallback: "cl_officeVisit" },
            "92250": { type: "startsWith", icds: ["E11"], fallback: "cl_officeVisit" },
            "82962": { type: "startsWith", icds: ["E11"], fallback: "cl_officeVisit" },
            "94060": { type: "exact", icds: ["R06.2"], fallback: "cl_officeVisit" },
            "96160": { type: "exact", icds: ["Z71.89"], fallback: "cl_officeVisit" },
            "G9820": { type: "exact", icds: ["Z11.3"], fallback: "cl_officeVisit" },
            "96372": { type: "customICDCollector", icdList: b12ICDs, fallback: "cl_officeVisit" },
            "97802": { type: "customICDCollector", icdList: ["Y93.79","Y93.81"], fallback: "cl_officeVisit" },
            "J3420": { type: "customICDCollector", icdList: b12ICDs, fallback: "cl_officeVisit" },
            "99408": { type: "exact", icds: ["Z13.9"], fallback: "cl_officeVisit" },
            "99173": { type: "exact", icds: ["Z01.00","Z00.01","Z00.121","Z00.00","Z00.129"], fallback: "cl_officeVisit" },
            "82270": { type: "exact", icds: ["Z12.11"], fallback: "cl_officeVisit" },
            "G0108": { type: "startsWith", icds: ["E11"], fallback: "cl_officeVisit" },
            "2028F": { type: "startsWith", icds: ["E11"], fallback: "cl_officeVisit" },
            "2023F": { type: "startsWith", icds: ["E11"], fallback: "cl_officeVisit" },
            "4008F": { type: "startsWith", icds: ["I10"], fallback: "cl_officeVisit" },
            "69209": { type: "startsWith", icds: ["H61"], fallback: "cl_officeVisit" },
            "96210": { type: "startsWith", icds: ["H61"], fallback: "cl_officeVisit" },
            "G0445": { type: "exact", icds: ["Z11.3"], fallback: "cl_officeVisit" },
            "G0328": { type: "exact", icds: ["Z12.11"], fallback: "cl_officeVisit" },
            "G0123": { type: "exact", icds: ["Z12.4"], fallback: "cl_officeVisit" },
            "G2023": { type: "exact", icds: ["Z11.52"], fallback: "cl_officeVisit" },
            "87110": { type: "exact", icds: ["Z11.8"], fallback: "cl_officeVisit" },
            "82950": { type: "exact", icds: ["Z13.1"], fallback: "cl_officeVisit" },
            "95251": { type: "exact", icds: ["E11.9"], fallback: "cl_officeVisit" },
            "95249": { type: "exact", icds: ["Z46.89"], fallback: "cl_officeVisit" },
            "3014F": { type: "exact", icds: ["Z71.2", "Z12.31"], fallback: "cl_officeVisit" },
            "3015F": { type: "exact", icds: ["Z12.4","Z71.2"], fallback: "cl_officeVisit" },
            "3017F": { type: "multiICD", icds: [["Z12.11","Z71.2"]], fallback: "cl_officeVisit" },
            "99211": { type: "cl_officeVisit" },
            "99212": { type: "cl_officeVisit" },
            "99213": { type: "cl_officeVisit" },
            "99214": { type: "cl_officeVisit" },
            "99215": { type: "cl_officeVisit" },
            "99201": { type: "cl_officeVisit" },
            "99202": { type: "cl_officeVisit" },
            "99203": { type: "cl_officeVisit" },
            "99204": { type: "cl_officeVisit" },
            "99205": { type: "cl_officeVisit" },
            "36415": { type: "officeVisitThenZ13" },
            "1111F": { type: "cl_officeVisit" },
            "99051": { type: "cl_officeVisit" },
            "82274": { type: "cl_officeVisit" },
            "99000": { type: "cl_officeVisit" },
            // Advance Care Planning — link to a chronic-disease ICD only,
            // office-visit ICDs only as fallback. See al_buildCPTRules'
            // matching comment for 99497/99498.
            "99497": { type: "customICDCollector", icdList: Array.from(CHRONIC_DISEASE_ICD_CODES), fallback: "cl_officeVisit", useRowOrder: true },
            "99498": { type: "customICDCollector", icdList: Array.from(CHRONIC_DISEASE_ICD_CODES), fallback: "cl_officeVisit", useRowOrder: true }
        });
        return rules;
    }

    const cl_cptRules = cl_buildCPTRules();

    // ─── Core linking functions ─────────────────────────────────────────
    function cl_officeVisit(cptCodes, icdRows, cptRows) {
        const topICDs = [];
        for (const row of icdRows) {
            const val = cl_getICDCode(row);
            if (!val) continue;
            if (val.startsWith('Z')) continue; // skip this Z row, keep scanning further rows
            const firstChar = val[0];
            if (firstChar >= 'A' && firstChar <= 'Y') {
                const rowNum = cl_getICDRowNumber(row);
                if (rowNum) topICDs.push(rowNum);
                if (topICDs.length === 4) break;
            }
        }
        // 2.10: no disease dx -> link to the well-visit Z00.xx row.
        if (!topICDs.length) {
            for (const code of ["Z00.00", "Z00.129", "Z00.01", "Z00.121"]) {
                const r = icdRows.find(row => cl_getICDCode(row) === code);
                const n = r && cl_getICDRowNumber(r);
                if (n) { topICDs.push(n); break; }
            }
        }
        if (!topICDs.length) return;

        cptCodes.forEach(code => {
            const matches = cptRows.filter(row => cl_getCPTCode(row) === code);
            matches.forEach(row => {
                for (let i = 1; i <= 4; i++) cl_setInputValue(cl_getCPTICDInput(row, i), '');
                topICDs.forEach((num, idx) => cl_setInputValue(cl_getCPTICDInput(row, idx + 1), num));
            });
        });
    }

    function cl_matchICDsFromList(icdList, availableICDs) {
        const matched = [];
        icdList.forEach(code => {
            if (code.includes('.')) {
                const exact = availableICDs.find(i => i === code.toUpperCase());
                if (exact) matched.push(exact);
            } else {
                availableICDs.forEach(i => { if (i.startsWith(code.toUpperCase())) matched.push(i); });
            }
        });
        return [...new Set(matched)];
    }

    function cl_linkCPTGeneric(icdRows, cptRows) {
        const allICDs = icdRows.map(cl_getICDCode).filter(Boolean);

        for (const [cpt, rule] of Object.entries(cl_cptRules)) {
            const matches = cptRows.filter(row => cl_getCPTCode(row) === cpt);
            matches.forEach(row => {
                for (let i = 1; i <= 4; i++) cl_setInputValue(cl_getCPTICDInput(row, i), '');

                if (rule.type === "cl_officeVisit") {
                    cl_officeVisit([cpt], icdRows, cptRows);
                    return;
                }

                if (rule.type === "officeVisitThenZ13") {
                    const hasNonZ = icdRows.some(r => {
                        const val = cl_getICDCode(r);
                        return val && !val.startsWith('Z');
                    });
                    if (hasNonZ) {
                        cl_officeVisit([cpt], icdRows, cptRows);
                    } else {
                        const z13Row = icdRows.find(r => cl_getICDCode(r) === 'Z13.0');
                        if (z13Row) {
                            const rowNum = cl_getICDRowNumber(z13Row);
                            if (rowNum) cl_setInputValue(cl_getCPTICDInput(row, 1), rowNum);
                        }
                    }
                    return;
                }

                if (cpt === "3008F" || cpt === "G8420" || cpt === "G8418" || cpt === "G8417" || cpt === "2010F") {
                    let slot = 1;
                    const priorityICDs = ["Z00.01","Z00.121","Z00.00","Z00.129","E66.3","E66.9","E66.01","E66.09","R63.6"];
                    let firstRowNum = null;
                    for (const code of priorityICDs) {
                        const found = icdRows.find(r => cl_getICDCode(r) === code);
                        if (found) { firstRowNum = cl_getICDRowNumber(found); break; }
                    }
                    if (!firstRowNum) {
                        for (const r of icdRows) {
                            const val = cl_getICDCode(r);
                            if (val && !val.startsWith('Z')) { firstRowNum = cl_getICDRowNumber(r); break; }
                        }
                    }
                    if (firstRowNum) { cl_setInputValue(cl_getCPTICDInput(row, 1), firstRowNum); slot = 2; }
                    const z68Row = icdRows.find(r => cl_getICDCode(r).startsWith('Z68'));
                    if (z68Row && slot <= 4) {
                        const z68Num = cl_getICDRowNumber(z68Row);
                        if (z68Num) cl_setInputValue(cl_getCPTICDInput(row, slot), z68Num);
                    }
                    return;
                }

                if (rule.type === "customICDCollector") {
                    let matchedRows = [];
                    if (rule.useRowOrder) {
                        // Preserve the order ICDs appear in the claim's ICD grid,
                        // rather than the order they're listed in rule.icdList.
                        matchedRows = icdRows.filter(r => {
                            const val = cl_getICDCode(r);
                            if (!val) return false;
                            return rule.icdList.some(code =>
                                code.includes('.') ? val === code.toUpperCase() : val.startsWith(code.toUpperCase())
                            );
                        });
                    } else {
                        const matchedICDs = cl_matchICDsFromList(rule.icdList, allICDs);
                        matchedRows = matchedICDs
                            .map(icd => icdRows.find(r => cl_getICDCode(r) === icd))
                            .filter(Boolean);
                    }
                    if (matchedRows.length) {
                        matchedRows.slice(0, 4).forEach((icdRow, idx) => {
                            const rowNum = cl_getICDRowNumber(icdRow);
                            if (rowNum) cl_setInputValue(cl_getCPTICDInput(row, idx + 1), rowNum);
                        });
                    } else if (rule.fallback === "cl_officeVisit") {
                        cl_officeVisit([cpt], icdRows, cptRows);
                    }
                    return;
                }

                if (rule.icds) {
                    const icdGroups = Array.isArray(rule.icds[0]) ? rule.icds : [rule.icds];
                    let foundAny = false;
                    icdGroups.forEach((options, idx) => {
                        let found = null;
                        for (const code of options) {
                            const rowMatch = icdRows.find(r => {
                                const icdVal = cl_getICDCode(r);
                                if (!icdVal) return false;
                                return code.length <= 3 ? icdVal.startsWith(code) : icdVal === code;
                            });
                            if (rowMatch) { found = rowMatch; break; }
                        }
                        if (found) {
                            const rowNum = cl_getICDRowNumber(found);
                            if (rowNum) { cl_setInputValue(cl_getCPTICDInput(row, idx + 1), rowNum); foundAny = true; }
                        }
                    });
                    if (!foundAny && rule.fallback === "cl_officeVisit") {
                        cl_officeVisit([cpt], icdRows, cptRows);
                    }
                }
            });
        }
    }

    function cl_handleUnlistedCPTs(cptRows) {
        const icdRows = cl_getICDRows();
        cptRows.forEach(row => {
            const cptCode = cl_getCPTCode(row);
            if (cptCode && !cl_cptRules[cptCode]) {
                cl_officeVisit([cptCode], icdRows, cptRows);
            }
        });
    }

    function cl_alertDuplicateICDStart(icdRows) {
        const prefixesMap = {};
        for (const row of icdRows) {
            const icdVal = cl_getICDCode(row);
            if (!icdVal || icdVal.length < 3) continue;
            const prefix = icdVal.slice(0, 3);
            if (prefix.startsWith("Z")) continue;
            if (!prefixesMap[prefix]) prefixesMap[prefix] = [];
            prefixesMap[prefix].push(icdVal);
        }
        const duplicates = Object.values(prefixesMap).filter(arr => arr.length > 1);
        if (duplicates.length) {
            const msg = duplicates.map(arr => arr.join(", ")).join(" | ");
            cl_showNotification([`Duplicate ICD prefix conflict: ${msg}`], 'yellow');
        }
    }

    // ─── ICD ordering check: diagnosis (non-Z) code below a Z code ──────
    // Z codes (status/history codes) should generally sit at the bottom of
    // the ICD list. If a real diagnosis code is found below a Z code row,
    // warn — this ordering can cause CPTs to miss ICD linking.
    function cl_checkICDOrderZBeforeDx(icdRows) {
        let seenZ = false;
        const outOfOrder = [];
        for (const row of icdRows) {
            const val = cl_getICDCode(row);
            if (!val) continue;
            if (val.startsWith('Z')) {
                seenZ = true;
                continue;
            }
            if (seenZ) outOfOrder.push(val);
        }
        if (outOfOrder.length) {
            const unique = [...new Set(outOfOrder)];
            cl_showNotification([`Diagnosis code(s) ${unique.join(", ")} found below a Z code — reorder ICD list`], 'yellow');
        }
    }

    function cl_alertDuplicateCPT(cptRows) {
        const cptMap = {};
        for (const row of cptRows) {
            const cptVal = cl_getCPTCode(row);
            if (!cptVal) continue;
            if (!cptMap[cptVal]) cptMap[cptVal] = [];
            cptMap[cptVal].push(cptVal);
        }
        const duplicates = Object.values(cptMap).filter(arr => arr.length > 1);
        if (duplicates.length) {
            const msg = duplicates.map(arr => arr[0]).join(", ");
            cl_showNotification([`Duplicate CPT(s) detected: ${msg}`], 'yellow');
        }
    }

    function cl_validatePreventiveCPT(cptRows) {
        const age = cl_getPatientAge();
        if (age === null) return;

        const warnings = [];
        for (const row of cptRows) {
            const cpt = cl_getCPTCode(row);
            if (!cpt || !cl_PREVENTIVE_RULES[cpt]) continue;
            const { min, max } = cl_PREVENTIVE_RULES[cpt];
            if (age < min || age > max) {
                const correct = Object.entries(cl_PREVENTIVE_RULES)
                    .filter(([k, r]) => age >= r.min && age <= r.max)
                    .map(([k]) => k)
                    .join(", ");
                warnings.push(`CPT ${cpt} unsuitable for age ${age}. Suggested: ${correct}`);
            }
        }
        if (warnings.length) cl_showNotification(warnings, 'red');
    }

    // ─── 99214 eligibility check ───────────────────────────────────────
    const cl_EXCLUDED_ICDS = new Set(["E66.9", "E66.01", "E66.09", "E66.3", "F17.210", "F17.200", "F17.220", "E55.9"]);
    const cl_CHRONIC_PREFIXES = ["E11", "I10", "E78", "E03"];

    function cl_extractICDCode(rawText) {
        if (!rawText) return null;
        const match = rawText.trim().match(/^([A-Z][0-9A-Z]{1,3}(?:\.[0-9A-Z]{1,4})?)\b/i);
        return match ? match[1].toUpperCase() : null;
    }

    function cl_checkChronicDiseaseCountFor99214(icdRows) {
        const codes = new Set();
        icdRows.forEach(row => {
            const code = cl_extractICDCode(cl_getICDCode(row));
            if (!code) return;
            if (code.startsWith('Z')) return;
            if (cl_EXCLUDED_ICDS.has(code)) return;
            codes.add(code);
        });

        console.log('[99214 check] counted codes:', Array.from(codes));
        if (codes.size < 4) return;

        const hasChronic = Array.from(codes).some(code => cl_CHRONIC_PREFIXES.some(prefix => code.startsWith(prefix)));
        if (hasChronic) cl_showNotification(["99214 can be added"], 'blue');
    }

    // ─── L21.x age-appropriateness check ────────────────────────────────
    // Under 18: L21.0 is the expected code — flag L21.9/L21.8 (or any other
    // L21.x) as a mismatch. 18+: L21.9/L21.8 expected — flag L21.0 as a
    // mismatch.
    let lastL21NotifyTime = 0;
    function cl_checkForL21(icdRows) {
        const age = cl_getPatientAge();
        if (age === null) return;

        const l21Codes = icdRows
            .map(row => cl_extractICDCode(cl_getICDCode(row)))
            .filter(code => code && code.startsWith('L21'));
        if (!l21Codes.length) return;

        const uniqueCodes = [...new Set(l21Codes)];
        let mismatched = [];

        if (age < 18) {
            mismatched = uniqueCodes.filter(code => code !== 'L21.0');
            if (mismatched.length) {
                const now = Date.now();
                if (now - lastL21NotifyTime < 2000) return;
                lastL21NotifyTime = now;
                cl_showNotification([`Patient is ${age} (under 18) — use L21.0 instead of ${mismatched.join(", ")}`], 'red');
            }
        } else {
            mismatched = uniqueCodes.filter(code => code === 'L21.0');
            if (mismatched.length) {
                const now = Date.now();
                if (now - lastL21NotifyTime < 2000) return;
                lastL21NotifyTime = now;
                cl_showNotification([`Patient is ${age} (18+) — use L21.9/L21.8 instead of L21.0`], 'red');
            }
        }
    }

    // ─── Flu vaccine CPT presence check (90686 / 90688) ────────────────
    function cl_checkForFluVaccineCPTs(cptRows) {
        const targetCodes = new Set(["90686", "90688"]);
        const present = cptRows
            .map(cl_getCPTCode)
            .filter(code => targetCodes.has(code));
        if (present.length) {
            const unique = [...new Set(present)];
            cl_showNotification([`CPT ${unique.join(", ")} present on this claim`], 'red');
        }
    }

    // ─── Healthfirst: 1159F/1160F never billed to insurance ───────────
    // When primary insurance is Healthfirst, whichever medication-
    // reconciliation code is present (1159F non-Healthfirst, 1160F
    // Healthfirst — see the Healthfirst-specific coding rule in
    // computeAnalysis) gets its "Bill to Ins" checkbox unchecked. Uses a
    // real .click() on the checkbox so Angular's own updateBillToIns
    // ($index) handler runs, rather than flipping the DOM checked
    // property directly.
    function cl_uncheckMedRecBillToInsForHealthfirst(cptRows) {
        const primaryName = cl_getPrimaryInsuranceName();
        if (!primaryName || !/health[\s-]*first\b/i.test(primaryName)) return;
        cptRows.forEach(row => {
            const code = cl_getCPTCode(row);
            if (code !== '1159F' && code !== '1160F') return;
            const chk = row.querySelector('td:nth-child(2) input[type="checkbox"]');
            if (chk && chk.checked && !chk.disabled) chk.click();
        });
    }

    // ─── Telehealth POS rule (Healthfirst / Fidelis / Metroplus) ───────
    // If primary insurance is Healthfirst, Fidelis, or Metroplus, and any
    // CPT row has MOD1 == "93" or "95", set POS to "10" on every CPT row.
    const cl_TELEHEALTH_POS_INSURANCES = ['HEALTHFIRST', 'FIDELIS', 'METROPLUS'];

    function cl_applyHealthfirstTelehealthPOS(cptRows) {
        const primaryName = cl_getPrimaryInsuranceName();
        if (!primaryName) return;
        const upperName = primaryName.toUpperCase();
        const matchesTargetInsurance = cl_TELEHEALTH_POS_INSURANCES.some(name => upperName.includes(name));
        if (!matchesTargetInsurance) return;

        // MOD1 "93" or "95" can appear on any row, not necessarily the first
        const hasTelehealthMod = cptRows.some(row => {
            const modInput = cl_getCPTMod1Input(row);
            const val = modInput && modInput.value.trim();
            return val === '93' || val === '95';
        });
        if (!hasTelehealthMod) return;

        cptRows.forEach(row => {
            const posInput = cl_getCPTPOSInput(row);
            if (posInput) cl_setInputValue(posInput, '10');
        });

        const claimPOSInput = cl_getClaimLevelPOSInput();
        if (claimPOSInput) cl_setInputValue(claimPOSInput, '10');
    }

    // ─── Telehealth POS rule (Medicaid / CenterLight / NYCE PPO) ───────
    // If primary insurance is Medicaid, CenterLight, or NYCE PPO, and any
    // CPT row has MOD1 == "95", set POS to "02" on every CPT row.
    const cl_MEDICAID_TELEHEALTH_POS_INSURANCES = ['MEDICAID', 'CENTERLIGHT', 'NYCE PPO'];

    function cl_applyMedicaidTelehealthPOS(cptRows) {
        const primaryName = cl_getPrimaryInsuranceName();
        if (!primaryName) return;
        const upperName = primaryName.toUpperCase();
        const matchesTargetInsurance = cl_MEDICAID_TELEHEALTH_POS_INSURANCES.some(name => upperName.includes(name));
        if (!matchesTargetInsurance) return;

        // MOD1 "95" can appear on any row
        const hasMod95 = cptRows.some(row => {
            const modInput = cl_getCPTMod1Input(row);
            return modInput && modInput.value.trim() === '95';
        });
        if (!hasMod95) return;

        cptRows.forEach(row => {
            const posInput = cl_getCPTPOSInput(row);
            if (posInput) cl_setInputValue(posInput, '2');
        });

        const claimPOSInput = cl_getClaimLevelPOSInput();
        if (claimPOSInput) cl_setInputValue(claimPOSInput, '2');
    }

    // ─── Telehealth POS rule (any other insurance) ──────────────────────
    // If primary insurance is NOT one of the six named payers above, and any
    // CPT row has MOD1 == "95", set POS to "10" on every CPT row.
    const cl_NAMED_TELEHEALTH_INSURANCES = [
        ...cl_TELEHEALTH_POS_INSURANCES,
        ...cl_MEDICAID_TELEHEALTH_POS_INSURANCES
    ];

    function cl_applyOtherInsuranceTelehealthPOS(cptRows) {
        const primaryName = cl_getPrimaryInsuranceName();
        if (!primaryName) return;
        const upperName = primaryName.toUpperCase();
        const matchesNamedInsurance = cl_NAMED_TELEHEALTH_INSURANCES.some(name => upperName.includes(name));
        if (matchesNamedInsurance) return; // one of the six already handled above

        const hasMod95 = cptRows.some(row => {
            const modInput = cl_getCPTMod1Input(row);
            return modInput && modInput.value.trim() === '95';
        });
        if (!hasMod95) return;

        cptRows.forEach(row => {
            const posInput = cl_getCPTPOSInput(row);
            if (posInput) cl_setInputValue(posInput, '10');
        });

        const claimPOSInput = cl_getClaimLevelPOSInput();
        if (claimPOSInput) cl_setInputValue(claimPOSInput, '10');
    }

    // ─── Medicare preventive CPT rule (9939x / 9938x invalid) ──────────
    // If primary insurance is Medicare and a 9939x or 9938x CPT is present,
    // pop a notification telling the user to add G0438/G0439 instead, since
    // those preventive-medicine CPTs are not valid for Medicare billing.
    function cl_checkMedicarePreventiveCPT(cptRows) {
        const primaryName = cl_getPrimaryInsuranceName();
        if (!primaryName) return;
        if (!primaryName.toUpperCase().includes('MEDICARE')) return;

        const invalidCodes = cptRows
            .map(cl_getCPTCode)
            .filter(code => /^9939\d$/.test(code) || /^9938\d$/.test(code));

        if (!invalidCodes.length) return;

        const unique = [...new Set(invalidCodes)];
        cl_showNotification([`Add G0438/G0439 — ${unique.join(", ")} is invalid for Medicare`], 'red');
    }

    // ─── Medicaid CPT count rule (more than 10 CPTs) ───────────────────
    // If primary insurance is Medicaid and there are more than 10 CPT rows
    // on the claim, pop a warning notification.
    function cl_checkMedicaidCPTCount(cptRows) {
        const primaryName = cl_getPrimaryInsuranceName();
        if (!primaryName) return;
        if (!primaryName.toUpperCase().includes('MEDICAID')) return;

        const validCptCount = cptRows.filter(row => cl_getCPTCode(row) && cl_isCPTRowSelected(row)).length;
        if (validCptCount > 10) {
            cl_showNotification([`Medicaid claim has ${validCptCount} selected CPT codes — exceeds limit of 10`], 'red');
        }
    }

    // ─── TOS default rule ────────────────────────────────────────────
    // If a CPT row's TOS field is empty/blank, fill it with "1".
    function cl_fillBlankTOS(cptRows) {
        cptRows.forEach(row => {
            const tosInput = cl_getCPTTOSInput(row);
            if (tosInput && tosInput.value.trim() === '') {
                cl_setInputValue(tosInput, '1');
            }
        });
    }

    // ─── Main Flow ─────────────────────────────────────────────────────
    function cl_mainFlow() {
        extensionBusy = true;
        try {
            const icdRows = cl_getICDRows();
            const cptRows = cl_getCPTRows();

            cl_linkCPTGeneric(icdRows, cptRows);
            cl_handleUnlistedCPTs(cptRows);
            cl_fixZeroBilledFee(cptRows);
            cl_alertDuplicateICDStart(icdRows);
            cl_checkICDOrderZBeforeDx(icdRows);
            cl_alertDuplicateCPT(cptRows);
            cl_validatePreventiveCPT(cptRows);
            cl_checkChronicDiseaseCountFor99214(icdRows);
            cl_checkForL21(icdRows);
            cl_checkForFluVaccineCPTs(cptRows);
            cl_checkMedicarePreventiveCPT(cptRows);
            cl_checkMedicaidCPTCount(cptRows);
            cl_apply59ModifierFor96372(cptRows);
            cl_applyG0447ModifierRule(cptRows);
            cl_apply25ModifierFor99211(cptRows);
            cl_applyTelevisitModifier(cptRows);
            cl_applyHealthfirstTelehealthPOS(cptRows);
            cl_uncheckMedRecBillToInsForHealthfirst(cptRows);
            cl_applyMedicaidTelehealthPOS(cptRows);
            cl_applyOtherInsuranceTelehealthPOS(cptRows);
            cl_fillBlankTOS(cptRows);
            cl_uncheckNeverBillToInsCodes(cptRows);
            cl_checkBillingNoteInsuranceMismatch();
        } finally {
            extensionBusy = false;
        }
    }


    // ====================== END IMPORTED MODULE: CLAIM LINK ======================

    // ================= WEEKEND RULE (CPT 99051) =================
    // 99051 = services provided on a weekend/holiday. Auto-detected from the
    // current encounter's DOS (Sat/Sun or a listed federal holiday, 2026-2029),
    // but always user-overridable via the toggle next to CURRENT ENCOUNTER.
    // Rule: allowed alongside a plain visit or Smoking (SM) counseling;
    // NEVER allowed alongside Preventive (PV), Preventive Counseling (P/C),
    // or Obesity (OB) — those bundles auto-clear it.
    const WEEKEND_HOLIDAYS = new Set([
        // 2026
        "01/01/2026", "01/19/2026", "02/16/2026", "05/25/2026", "06/19/2026",
        "07/03/2026", "09/07/2026", "10/12/2026", "11/11/2026", "11/26/2026", "12/25/2026",
        // 2027
        "01/01/2027", "01/18/2027", "02/15/2027", "05/31/2027", "06/18/2027",
        "07/05/2027", "09/06/2027", "10/11/2027", "11/11/2027", "11/25/2027", "12/24/2027",
        // 2028 (New Year's Day observed 12/31/2027)
        "12/31/2027", "01/17/2028", "02/21/2028", "05/29/2028", "06/19/2028",
        "07/04/2028", "09/04/2028", "10/09/2028", "11/10/2028", "11/23/2028", "12/25/2028",
        // 2029
        "01/01/2029", "01/15/2029", "02/19/2029", "05/28/2029", "06/19/2029",
        "07/04/2029", "09/03/2029", "10/08/2029", "11/12/2029", "11/22/2029", "12/25/2029",
    ]);

    function getCurrentDOSStr() {
        return document.querySelector("#encDropDownItem")?.title?.match(/\b\d{2}\/\d{2}\/\d{4}\b/)?.[0] || "";
    }

    function isWeekendOrHolidayDOS(dosStr) {
        const m = String(dosStr || "").match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
        if (!m) return false;
        if (WEEKEND_HOLIDAYS.has(dosStr)) return true;
        const day = new Date(+m[3], +m[1] - 1, +m[2]).getDay();
        return day === 0 || day === 6;
    }

    const weekendOverrides = {}; // `${patientKey}_${dos}` -> true/false, manual override only

    function getWeekendKey() {
        const pidKey = (window.__ecwPatientHistory && window.__ecwPatientHistory.getCurrentKey)
            ? (window.__ecwPatientHistory.getCurrentKey() || "")
            : "";
        return `${pidKey}_${getCurrentDOSStr()}`;
    }

    function isWeekendEnabled() {
        const key = getWeekendKey();
        return Object.prototype.hasOwnProperty.call(weekendOverrides, key)
            ? weekendOverrides[key]
            : isWeekendOrHolidayDOS(getCurrentDOSStr());
    }

    function setWeekendOverride(val) {
        weekendOverrides[getWeekendKey()] = val;
    }

    // Auto Link (AL) button: runs on the billing tab (#billingTbl2/#billingTbl4).
    function runAutoLinkAction() {
        if (quickActionRunning || actionRunning || analysisRunning) return;
        al_mainFlow();
    }

    // Claim Link (CL) button: runs on the Claim tab (#icdTable/#cptTable).
    // If you're not on the Claim tab, this simply finds nothing to do.
    function runClaimLinkAction() {
        if (quickActionRunning || actionRunning || analysisRunning) return;
        cl_mainFlow();
    }

    // Same 98012/"televisit" detection computeAnalysis uses (see
    // isTelevisitNote there) — re-derived here so the quick-action buttons
    // can be gated at render time, before any action actually runs.
    // The encounter text is read from document.body.innerText, which also
    // contains SmartCoder's OWN panel. Several of our own messages contain
    // the word "televisit" (e.g. the 99051 Weekend reason "...no blocking
    // code or televisit present", or "...not applicable for a televisit"),
    // so after Analyze rendered one of them the next read saw "televisit"
    // and wrongly treated a normal visit as a televisit (fading OB and
    // deleting G0447/Z68). Strip our own phrases before testing.
    const SMC_OWN_TELEVISIT_PHRASES = /no blocking code or televisit present|not applicable for a televisit|Televisit \(98012 present\)/gi;
    function mentionsTelevisit(text) {
        return /televisit/i.test(String(text || '').replace(SMC_OWN_TELEVISIT_PHRASES, ' '));
    }

    function isTelevisitNow(text) {
        return pkIsTeleVisitType(); // Parkchester 1.08: visit type contains "tele"
    }

    // ── Quick-action button gating (PV / P/C / SM / OB) ─────────────────
    // Computed fresh on every render so a faded/disabled button always
    // reflects the CURRENT chart, insurance, and visit type — same cadence
    // as renderSnapshotBlock() itself (2.5s poll + every action/grid
    // change). Each entry is { disabled, title } — title doubles as the
    // on-hover explanation for why a button is greyed out.
    function computeQuickActionGating(insurance, flags, text) {
        // Parkchester 1.03: visit types that can have a Preventive (annual) visit.
        // Matched on the eCW visit code or its description (whitespace/case ignored).
        const PREVENTIVE_VISIT_TYPES = ['NP', 'NEW PATIENT VISIT', 'CPE EXAM', 'NPCPE', 'ANN', 'ANNUAL VISIT'];
        const isTelevisit = isTelevisitNow(text);
        const established = isEstablishedPatient();
        const dosYear = getCurrentDosYear();
        const PREVENTIVE_ALL_CODES = [...ALL_PREVENTIVE_EM_CODES, ...MEDICARE_AWV_CODES];

        // ---- PV: Preventive ----
        let pv = { disabled: false, title: 'Preventive' };
        // Any Medicare plan (Medicare, Healthfirst Medicare, ...): eligible only
        // if no preventive was billed in the last 365 days (rolling). Every
        // other payer keeps the calendar-year rule.
        if (/medicare/i.test(insurance || '')
            ? PREVENTIVE_ALL_CODES.some(c => codeUsedInLastDays(c, 365, { anyMedicarePlan: true }))
            : PREVENTIVE_ALL_CODES.some(c => codeUsedInYear(c, dosYear))) {
            pv = { disabled: true, title: /medicare/i.test(insurance || '') ? 'Preventive already billed within the last 365 days (Medicare)' : 'Preventive already billed this calendar year' };
        } else if (isTelevisit) {
            pv = { disabled: true, title: 'Preventive not applicable for a televisit' };
        } else if (!PREVENTIVE_VISIT_TYPES.includes((getVisitType() || '').trim().replace(/\s+/g, ' ').toUpperCase())) {
            // Parkchester 1.03: Preventive only for NP / CPE EXAM / NPCPE / ANN visit types.
            const vt = (getVisitType() || '').trim();
            pv = { disabled: true, title: vt ? `Preventive only applies to NP / CPE EXAM / NPCPE / ANN visit types (this visit is ${vt})` : 'Preventive only applies to NP / CPE EXAM / NPCPE / ANN visit types (visit type not found)' };
        }

        // ---- P/C: Preventive Counseling ----
        // P/C also requires at least one chronic disease ICD coded on the
        // CURRENT encounter (checked against the same CHRONIC_DISEASE_ICD_CODES
        // list used for the 99213-vs-99214 complexity rule) — without a
        // chronic condition to counsel on, Preventive Counseling doesn't apply.
        const hasChronicDiseaseThisEncounter = getICDRows().some(r => CHRONIC_DISEASE_ICD_CODES.has((r.code || '').toUpperCase()));
        let pc = { disabled: false, title: 'Preventive Counseling' };
        // Hasan Sheikh only: 99401 is never billed for a capitated plan
        // (Centerlight, Well Care, Ameri Group), and for Healthfirst it
        // needs a 2-month (60-day) gap since it was last billed — a
        // stricter, payer-specific version of the general 30-day gate
        // below, so it's checked first.
        const isHealthfirstForPC = !!insurance && /^health[\s-]*first\b/i.test(insurance.trim());
        if (isCapitatedInsurance(insurance)) {
            pc = { disabled: true, title: `Preventive Counseling (99401) not applicable for capitated insurance (${insurance})` };
        } else if (codeUsedInLastDays('99401', 60)) {
            pc = { disabled: true, title: 'Preventive Counseling (99401) billed in the last 2 months (60-day gap)' };
        } else if (PREVENTIVE_ALL_CODES.some(c => codeUsedInLastDays(c, 30))) {
            pc = { disabled: true, title: 'Preventive billed in the last 30 days' };
        } else if (isPreventiveCounselBlockedIns(insurance)) {
            pc = { disabled: true, title: `Preventive Counseling not applicable for ${insurance || 'this insurance'}` };
        } else if (!hasChronicDiseaseThisEncounter) {
            pc = { disabled: true, title: 'Preventive Counseling requires at least one chronic disease diagnosis in this encounter' };
        } else if (isTelevisit) {
            pc = { disabled: true, title: 'Preventive Counseling not applicable for a televisit' };
        }

        // ---- SM: Smoking Counseling ----
        // 99406 requires the patient to be 18+ — same age-gate pattern as
        // the G0444 (12+) / G0442 (18+) screening G-codes below.
        const smAge = getAgeAtDOS(text);
        let sm = { disabled: false, title: 'Smoking Counseling' };
        if (smAge != null && smAge < 18) {
            sm = { disabled: true, title: `Smoking Counseling not applicable — patient age ${smAge} is under 18` };
        } else if (flags.hasTob !== false) {
            sm = { disabled: true, title: 'Smoking Counseling only applies to a confirmed smoker' };
        } else if (codeUsedInLastDays('99406', 30)) {
            sm = { disabled: true, title: 'Smoking counseling (99406) billed in the last 30 days' };
        } else if (isNycePPOIns(insurance)) {
            sm = { disabled: true, title: 'Smoking Counseling not applicable for NYCE PPO' };
        } else if (isEmblemGroupIns(insurance)) {
            sm = { disabled: true, title: `Smoking Counseling not applicable for ${insurance}` };
        } else if (isTelevisit) {
            sm = { disabled: true, title: 'Smoking Counseling not applicable for a televisit' };
        }

        // ---- OB: Obesity Counseling ----
        // Pediatric (under 18) uses BMI-for-age PERCENTILE, not raw adult
        // BMI — a raw BMI number is meaningless on the adult 30-cutoff
        // scale for a child (e.g. a raw BMI of 22 can be the 95th
        // percentile — obese — for a young child, while reading as
        // "normal" if wrongly compared to the adult threshold). This was
        // wrongly blocking Obesity Counseling for pediatric patients who
        // ARE obese by pediatric standards. Applies at the 95th percentile
        // per CDC pediatric BMI-for-age classification. If a pediatric
        // patient has no BMI percentile documented, BMI doesn't block OB
        // here at all (falls through to the other conditions below)
        // rather than wrongly falling back to the adult scale. Adults keep
        // the existing raw-BMI<30 rule, unchanged.
        const obAge = getAgeAtDOS(text) ?? 0;
        const obBmi = parseFloat(snapshotExtract(text, /BMI:\s*(\d{1,3}(?:\.\d{1,2})?)/i)) || null;
        const obBmiPercentile = parseFloat(snapshotExtract(text, /BMI\s*%:\s*(\d{1,3}(?:\.\d{1,2})?)\s*%/i)) || null;
        const obBmiBlocked = obAge < 18
            ? (obBmiPercentile != null && obBmiPercentile < 95)
            : (obBmi != null && obBmi < 30);
        const obBmiBlockTitle = obAge < 18
            ? `Obesity Counseling not applicable — BMI percentile ${obBmiPercentile}% is under the 95th percentile`
            : `Obesity Counseling not applicable — BMI ${obBmi} is under 30`;
        // BUG FIX: if NO BMI value/percentile is documented at all, the
        // button used to stay enabled (obBmiBlocked short-circuits to
        // false when the value is null) and only failed after being
        // clicked, showing "BMI not found on this page — skipped."
        // instead of fading the button up front like every other missing-
        // prerequisite case. Now checked first so the button fades
        // immediately with a clear reason when BMI genuinely isn't there.
        const obBmiMissing = obAge < 18 ? (obBmiPercentile == null) : (obBmi == null);
        let ob = { disabled: false, title: 'Obesity Counseling' };
        if (obBmiMissing) {
            ob = { disabled: true, title: 'Obesity Counseling requires a documented BMI on this encounter' };
        } else if (obBmiBlocked) {
            ob = { disabled: true, title: obBmiBlockTitle };
        } else if (codeUsedInLastDays('G0447', 30)) {
            ob = { disabled: true, title: 'Obesity counseling (G0447) billed in the last 30 days' };
        } else if (insurance && /medicaid/i.test(insurance.trim())) {
            ob = { disabled: true, title: 'Obesity Counseling not applicable for Medicaid' };
        } else if (isNycePPOIns(insurance)) {
            ob = { disabled: true, title: 'Obesity Counseling not applicable for NYCE PPO' };
        } else if (isEmblemGroupIns(insurance)) {
            ob = { disabled: true, title: `Obesity Counseling not applicable for ${insurance}` };
        } else if (isTelevisit) {
            ob = { disabled: true, title: 'Obesity Counseling not applicable for a televisit' };
        }

        // ---- New patient: only Preventive is relevant — force the other
        // three faded regardless of what their own rules would say. ----
        if (!established) {
            const reason = 'New patient — only Preventive applies';
            if (!pc.disabled) pc = { disabled: true, title: reason };
            if (!sm.disabled) sm = { disabled: true, title: reason };
            if (!ob.disabled) ob = { disabled: true, title: reason };
        }

        // ---- No vitals documented: none of the four bundles apply ----
        // Preventive/Preventive Counseling/Smoking Counseling/Obesity
        // Counseling all require at least one vital sign (BP, weight,
        // height, pulse, temp, resp rate, O2 sat) documented this
        // encounter. With no vitals at all, every one of the four is
        // faded regardless of what its own rule above would otherwise
        // allow — this check runs last so it always wins.
        if (!isVitalsDocumented(text)) {
            pv = { disabled: true, title: "No vitals documented — Preventive can't be applied" };
            pc = { disabled: true, title: "No vitals documented — Preventive Counseling can't be applied" };
            sm = { disabled: true, title: "No vitals documented — Smoking Counseling can't be applied" };
            ob = { disabled: true, title: "No vitals documented — Obesity Counseling can't be applied" };
        }

        // ---- TCM on chart (99495/99496): P/C, Smoking, and Obesity
        // Counseling never apply alongside a TCM code — only Preventive
        // (PV) can still be used, if its own rules above allow it. Runs
        // last so it always wins, same as the no-vitals check above. ----
        if (getCPTRows().some(r => { const c = (r.querySelector('td:nth-child(2)')?.textContent.trim() || '').toUpperCase(); return c === '99495' || c === '99496'; })) {
            const tcmReason = 'TCM code (99495/99496) is on the chart — only Preventive applies, not Preventive/Smoking/Obesity Counseling';
            pc = { disabled: true, title: tcmReason };
            sm = { disabled: true, title: tcmReason };
            ob = { disabled: true, title: tcmReason };
        }

        // Healthfirst Medicaid: 99401 / 99406 / G0447 are not billed, so the
        // P/C, SM and OB quick actions are blocked (Analyze also removes them).
        if (isHfMedicaidIns(insurance)) {
            const hfReason = 'Healthfirst Medicaid — 99401/99406/G0447 not billed for this payer';
            pc = { disabled: true, title: hfReason };
            sm = { disabled: true, title: hfReason };
            ob = { disabled: true, title: hfReason };
        }

        return { pv, pc, sm, ob };
    }

    async function runPreventiveAction() {
        if (quickActionRunning || actionRunning || analysisRunning) return;
        {
            // isEstablishedPatient() can't tell "genuinely no history" apart
            // from "history hasn't finished loading yet" — both look like
            // an empty getData(). Since the established/new determination
            // here picks the actual CPT billed (99381-99387 vs 99391-99397,
            // or G0438 vs G0439), guessing "new" while history is still
            // loading risks billing a wrong/duplicate code for a genuinely
            // established patient. Block and ask the user to retry once
            // loading finishes, rather than silently defaulting to "new".
            const historyApi = window.__ecwPatientHistory;
            if (historyApi && historyApi.isLoading && historyApi.isLoading()) {
                showQuickNotice("Preventive: patient history is still loading — wait a moment for it to finish, then try again.");
                return;
            }
            const text0 = getEncounterText();
            const gating = computeQuickActionGating(parseInsuranceFromPage(text0), extractClinicalFlags(text0), text0);
            if (gating.pv.disabled) { showQuickNotice(`Preventive: ${gating.pv.title}.`); return; }
        }
        quickActionRunning = true;
        try {
            const text = getEncounterText();
            const age = getAgeAtDOS(text);
            if (age == null) { alert("Could not determine patient age — Preventive action aborted."); return; }
            const gender = getGenderFromDOM();
            const bmi = parseFloat(snapshotExtract(text, /BMI:\s*(\d{1,3}(?:\.\d{1,2})?)/i)) || null;
            const ccText = getChiefComplaintTextFast(text);
            const icdEntries = getICDGridEntriesFast();

            const codes = [];
            // 2.10: no diagnosis on the chart (no non-Z ICD) -> well visit
            // WITHOUT abnormal findings: Z00.00 (18+) / Z00.129 (<18), and
            // Z00.01/Z00.121 are deleted. Otherwise Z00.01/Z00.121 and the
            // no-findings pair is deleted.
            const hasDxForPV = icdEntries.some(e => !/^Z/i.test(e.code));
            const wellVisitCode = hasDxForPV
                ? (age >= 18 ? "Z00.01" : "Z00.121")
                : (age >= 18 ? "Z00.00" : "Z00.129");
            const wellVisitStale = ["Z00.01", "Z00.121", "Z00.00", "Z00.129"].filter(c => c !== wellVisitCode);
            codes.push(wellVisitCode);
            const z68 = mapBMIToZ68(bmi, age);
            if (z68) codes.push(z68);
            codes.push("Z71.3");
            const z71Code = determineZ71CodeFast(age, gender, ccText, icdEntries);
            const z71Opposite = z71Code === "Z71.89" ? "Z71.82" : "Z71.89";
            codes.push(z71Code);

            const established = isEstablishedPatient();
            const emCode = mapAgeToPreventiveCPT(age, established);
            const insurance = parseInsuranceFromPage(text);
            const isVNS = isVNSChoiceIns(insurance);
            const isMedicare = isAnyMedicareIns(insurance);

            // Delete first, then add — matches how eCW itself expects it,
            // and avoids stale codes interfering with the new additions.
            prefetchICDLookups(codes);
            if (isVNS || isMedicare) {
                prefetchCPTLookups([{ code: established ? 'G0439' : 'G0438', isEm: false }]);
            } else if (emCode) {
                prefetchCPTLookups([{ code: emCode, isEm: true }]);
            }
            await clearOtherQuickActionBundles('pv');
            await deleteICDCodesByCode([z71Opposite, ...wellVisitStale]);
            await addICDCodesFast(codes);

            if (isVNS || isMedicare) {
                // VNS Choice and any other Medicare are treated the same:
                // directly add G0438/G0439. Never G0402 (retired).
                const medicareAwvCode = established ? 'G0439' : 'G0438';
                await deleteCPTCodesByCode(ALL_PREVENTIVE_EM_CODES);
                await deleteCPTCodesByCode(MEDICARE_AWV_CODES.filter(c => c !== medicareAwvCode));
                const result = await addSingleCPT(medicareAwvCode);
                const payerLabel = isVNS ? 'VNS Choice' : 'Medicare';
                showQuickNotice(result.ok
                    ? `${payerLabel} — added ${medicareAwvCode} (${established ? 'Established' : 'New'} Patient).`
                    : `${payerLabel} — could not add ${medicareAwvCode} automatically (${result.message}).`);
            } else if (emCode) {
                await deleteCPTCodesByCode(MEDICARE_AWV_CODES);
                await deleteCPTCodesByCode(ALL_PREVENTIVE_EM_CODES.filter(c => c !== emCode));
                const emResult = await addEMTreeCode(emCode, 'Preventive Medicine', !established);
                if (emResult.ok) {
                    showQuickNotice(`Added preventive E&M ${emCode} (${established ? 'Established' : 'New'} Patient, age ${age}).`);
                } else {
                    showQuickNotice(`Could not add E&M ${emCode} automatically (${emResult.message}) — add it manually.`);
                }
            } else {
                showQuickNotice("Could not determine new/established status or age — add the preventive E&M code manually.");
            }
        } finally {
            quickActionRunning = false;            renderSnapshotBlock();
        }
    }

    // Preventive Counseling can't be applied for these payers: MetroPlus,
    // Medicaid, straight/plain Medicare (not VNS Choice — that's handled
    // separately via the Medicare AWV codes elsewhere), UHC/United
    // Healthcare, and Nyce PPO.
    // Preventive Counsel is never applicable for these payers. "Medicare"
    // means straight Medicare specifically — the insurance name must
    // START with "Medicare". A Medicare-branded plan administered by
    // another payer (e.g. "Healthfirst Medicare Plan") is NOT straight
    // Medicare and CAN have Preventive Counsel.
    function isPreventiveCounselBlockedIns(insurance) {
        if (!insurance) return false;
        const name = insurance.trim();
        if (/metro\s*plus/i.test(name)) return true;
        if (/medicaid/i.test(name)) return true;
        if (isUHCInsurance(name)) return true;
        if (isNycePPOIns(name)) return true;
        if (isEmblemGroupIns(name)) return true;
        if (/^medicare\b/i.test(name)) return true; // straight Medicare = starts with "Medicare"
        return false;
    }

    // NYCE PPO — its own payer, used above and by the SM/OB gating and
    // the preventive-visit/office-visit exclusivity rule.
    function isNycePPOIns(insurance) {
        return !!insurance && /nyce/i.test(insurance) && /ppo/i.test(insurance);
    }

    // EmblemHealth group — Emblem Health, GHI, HIP, HealthCare Partners.
    // Same rules as NYCE PPO: no Preventive Counseling (99401), Smoking
    // Counseling (99406) or Obesity Counseling (G0447), and no office-visit
    // E/M code alongside a Preventive visit.
    function isEmblemGroupIns(insurance) {
        return !!insurance && /emblem|\bghi\b|\bhip\b|health\s*care\s*partners/i.test(insurance);
    }

    // Parkchester 1.16: commercial payers (same list as Getwell's
    // isGetwellCommercialInsurance) — no office-visit E/M code alongside a
    // Preventive visit. Emblem group and NYCE PPO are checked separately.
    function isPkCommercialInsurance(insurance) {
        if (!insurance) return false;
        if (isUHCInsurance(insurance)) return true; // United Healthcare, UMR, Oxford...
        const name = insurance.trim().toLowerCase()
            .replace(/[.,]/g, '')
            .replace(/[\s-]+/g, ' ')
            .trim()
            .replace(/^the\s+/, '');
        if (/^(?:aetna|cigna|anthem|bcbs|empire)\b/.test(name)) return true;
        if (/^blue\s+cross\b/.test(name)) return true;
        if (/\bempire\b/.test(name) && /\bbcbs\b/.test(name)) return true;
        return false;
    }

    // Capitated plans (Hasan Sheikh only) — 99401 Preventive Counseling is
    // never billed for any of these, regardless of anything else.
    function isCapitatedInsurance(insurance) {
        if (!insurance) return false;
        const name = insurance.trim();
        if (/center\s*light/i.test(name)) return true;
        if (/well\s*care/i.test(name)) return true;
        if (/ameri\s*group/i.test(name)) return true;
        return false;
    }

    // ── Preventive Counsel: Z71.3, Z71.82/89, CPT 99401 ──
    async function runPreventiveCounselAction() {
        if (quickActionRunning || actionRunning || analysisRunning) return;
        const blockingCode = getHighLevelBlockingCode();
        if (blockingCode) {
            showQuickNotice(`Preventive Counsel: ${blockingCode} is present — counseling codes can't be applied alongside it.`);
            return;
        }
        {
            const text0 = getEncounterText();
            const gating = computeQuickActionGating(parseInsuranceFromPage(text0), extractClinicalFlags(text0), text0);
            if (gating.pc.disabled) { showQuickNotice(`Preventive Counsel: ${gating.pc.title}.`); return; }
        }
        quickActionRunning = true;
        try {
            const text = getEncounterText();
            const insurance = parseInsuranceFromPage(text);
            if (isPreventiveCounselBlockedIns(insurance)) {
                alert(`Preventive counseling cannot be applied for ${insurance || 'this insurance'}`);
                return;
            }
            const age = getAgeAtDOS(text);
            if (age == null) { alert("Could not determine patient age — Preventive Counsel aborted."); return; }
            const gender = getGenderFromDOM();
            const ccText = getChiefComplaintTextFast(text);
            const icdEntries = getICDGridEntriesFast();

            const z71Code = determineZ71CodeFast(age, gender, ccText, icdEntries);
            const z71Opposite = z71Code === "Z71.89" ? "Z71.82" : "Z71.89";
            const codes = ["Z71.3", z71Code];
            // Delete first, then add. Clears PV/SM/OB's bundles (keeps
            // Z71.3/82/89 since P/C needs those itself).
            prefetchICDLookups(codes);
            prefetchCPTLookups([{ code: '99401', isEm: false }]);
            await clearOtherQuickActionBundles('pc');
            await deleteICDCodesByCode([z71Opposite]);
            await addICDCodesFast(codes);
            await addSingleCPT("99401");
        } finally {
            quickActionRunning = false;            renderSnapshotBlock();
        }
    }

    // ── Smoking: F17.210 + CPT 99406, only for a confirmed smoker ──
    async function runSmokingAction() {
        if (quickActionRunning || actionRunning || analysisRunning) return;
        const blockingCode = getHighLevelBlockingCode();
        if (blockingCode) {
            showQuickNotice(`Smoking: ${blockingCode} is present — counseling codes can't be applied alongside it.`);
            return;
        }
        {
            const text0 = getEncounterText();
            const gating = computeQuickActionGating(parseInsuranceFromPage(text0), extractClinicalFlags(text0), text0);
            if (gating.sm.disabled) { showQuickNotice(`Smoking: ${gating.sm.title}.`); return; }
        }
        quickActionRunning = true;
        try {
            const text = getEncounterText();
            const flags = extractClinicalFlags(text);
            if (flags.hasTob !== false) {
                showQuickNotice("Smoking: patient is not a confirmed smoker — skipped.");
                return;
            }
            prefetchICDLookups(["F17.210"]);
            prefetchCPTLookups([{ code: '99406', isEm: false }]);
            await clearOtherQuickActionBundles('sm');
            await addICDCodesFast(["F17.210"]);
            await addSingleCPT("99406");
        } finally {
            quickActionRunning = false;            renderSnapshotBlock();
        }
    }

    // ── Obesity: E66.9, Z68.xx, CPT G0447 ──
    async function runObesityAction() {
        if (quickActionRunning || actionRunning || analysisRunning) return;
        const blockingCode = getHighLevelBlockingCode();
        if (blockingCode) {
            showQuickNotice(`Obesity: ${blockingCode} is present — counseling codes can't be applied alongside it.`);
            return;
        }
        {
            const text0 = getEncounterText();
            const gating = computeQuickActionGating(parseInsuranceFromPage(text0), extractClinicalFlags(text0), text0);
            if (gating.ob.disabled) { showQuickNotice(`Obesity: ${gating.ob.title}.`); return; }
        }
        quickActionRunning = true;
        try {
            const text = getEncounterText();
            // Obesity counseling can't be applied for Medicaid.
            const insurance = parseInsuranceFromPage(text);
            if (insurance && /medicaid/i.test(insurance.trim())) {
                showQuickNotice(`Obesity Counseling not applicable for Medicaid (${insurance}) — skipped.`);
                return;
            }
            const age = getAgeAtDOS(text);
            const bmi = parseFloat(snapshotExtract(text, /BMI:\s*(\d{1,3}(?:\.\d{1,2})?)/i)) || null;
            // Same defense-in-depth check as computeQuickActionGating's OB
            // gate: pediatric (under 18) uses BMI-for-age PERCENTILE, not
            // raw adult BMI — a raw BMI reading "normal" on the adult scale
            // can still be the 95th percentile (obese) for a child. Applies
            // at the 95th percentile per CDC pediatric BMI-for-age
            // classification. Adults keep the existing raw-BMI<30 rule.
            if (age != null && age < 18) {
                const bmiPercentile = parseFloat(snapshotExtract(text, /BMI\s*%:\s*(\d{1,3}(?:\.\d{1,2})?)\s*%/i)) || null;
                if (bmiPercentile == null) { showQuickNotice("Obesity: BMI percentile not found on this page — skipped."); return; }
                if (bmiPercentile < 95) { showQuickNotice(`Obesity: BMI percentile ${bmiPercentile}% is under the 95th percentile — obesity code not applicable, skipped.`); return; }
            } else {
                if (bmi == null) { showQuickNotice("Obesity: BMI not found on this page — skipped."); return; }
                if (bmi < 30) { showQuickNotice(`Obesity: BMI ${bmi} is under 30 — obesity code not applicable, skipped.`); return; }
            }

            // Same BMI-threshold rule Analyze uses to correct an existing
            // obesity code: 30-39.99 -> E66.9, 40+ -> E66.01.
            let obesityCode = 'E66.9';
            if (bmi >= 40) obesityCode = 'E66.01';

            const codes = [obesityCode];
            // Under 18: BMI-for-age percentile Z68.51-Z68.54 (same bands
            // Analyze uses). Gate above already guarantees >= 95th -> Z68.54.
            let z68;
            if (age != null && age < 18) {
                const pedPct = parseFloat(snapshotExtract(text, /BMI\s*%:\s*(\d{1,3}(?:\.\d{1,2})?)\s*%/i));
                z68 = isNaN(pedPct) ? null : (pedPct < 5 ? 'Z68.51' : pedPct < 85 ? 'Z68.52' : pedPct < 95 ? 'Z68.53' : 'Z68.54');
            } else {
                z68 = mapBMIToZ68(bmi, age);
            }
            if (z68) codes.push(z68);

            prefetchICDLookups(codes);
            prefetchCPTLookups([{ code: 'G0447', isEm: false }]);
            await clearOtherQuickActionBundles('ob');
            await addICDCodesFast(codes);
            await addSingleCPT("G0447");
        } finally {
            quickActionRunning = false;            renderSnapshotBlock();
        }
    }

    function runAnalysis() {
        if (analysisRunning || actionRunning) return;
        analysisRunning = true;
        renderSnapshotBlock();
        setTimeout(async () => {
            try { await hfEnsureInsuranceInfo(); } catch (e) { /* ignore */ }
            try {
                analysisState = appendCaseFixItems(computeAnalysis());
            } catch (err) {
                analysisState = { toAdd: [], toDelete: [] };
            }
            analysisRunning = false;
            renderSnapshotBlock();
        }, 250);
    }

    // 5.99: plain CPT / vaccine-admin items collected during the Apply loop
    // are added in ONE batch here (units set afterwards), then logged exactly
    // like the one-by-one path did.
    async function applyDeferredCPTBatch(items, logMessage) {
        if (!items.length) return;
        const results = await addCPTCodesBatch(items.map(i => i.code));
        for (const item of items) {
            const r = results.get(injNorm(item.code)) || { ok: !!getCPTRowByCode(item.code), message: null };
            let ok = !!r.ok;
            let message = logMessage || r.message || undefined;
            if (item.kind === 'vaxadmin' && ok && item.units) {
                const unitsResult = await setCPTUnitsByCode(item.code, item.units);
                if (!unitsResult.ok) message = 'Added, but could not set Units — set it manually';
            }
            actionLog.push({ code: item.code, action: 'add', kind: 'cpt', status: ok ? 'success' : 'fail', message });
        }
        renderSnapshotBlock();
    }

    async function applyAnalysis() {
        if (!analysisState || actionRunning) return;
        actionRunning = true;
        actionLog = [];
        renderSnapshotBlock();
        // Rows the coder unchecked in the preview are not applied (neither in the
        // main pass nor in the recheck pass below).
        const selToDelete = analysisState.toDelete.filter(i => !i.skipped);
        const selToAdd = analysisState.toAdd.filter(i => !i.skipped);
        const skippedAddCodes = new Set(analysisState.toAdd.filter(i => i.skipped).map(i => i.code));
        const skippedDelCodes = new Set(analysisState.toDelete.filter(i => i.skipped).map(i => i.code));
        prefetchAnalysisLookups(selToAdd);

        // 2.08: delete everything in one batch first; only the items the
        // batch couldn't handle go through the one-by-one delete below.
        let batchDeleteResults = null;
        try { batchDeleteResults = await batchDeleteBillingCodes(selToDelete); }
        catch (e) { console.warn('SmartCoder batch delete failed — using one-by-one delete', e); batchDeleteResults = null; }

        for (const item of selToDelete) {
            let result = batchDeleteResults ? batchDeleteResults.get(item) : null;
            if (!result) {
                if (item.kind === 'icd') {
                    result = await deleteICDRowWithRetry(item.code);
                } else {
                    result = await new Promise(resolve => deleteOneCPTRow(item.row, item.code, resolve));
                }
            }
            actionLog.push({
                code: item.code,
                action: 'delete',
                kind: item.kind || 'cpt',
                status: result.ok ? 'success' : 'fail',
                message: result.blocked
                    ? "eCW won't allow deleting this from here (it's mapped/tracked elsewhere, e.g. Patient Tracking) — remove it manually if it shouldn't be there."
                    : undefined
            });
            if (!(result && result.batch)) renderSnapshotBlock();
        }
        renderSnapshotBlock();

        const deferredCPT = [];
        for (const item of selToAdd) {
            if (isCPTBatchEnabled() && item.kind !== 'icd' && item.kind !== 'em') { deferredCPT.push(item); continue; }
            if (item.kind === 'icd') {
                const results = await addICDCodesFast([item.code]);
                const ok = !!results[0]?.ok;
                actionLog.push({ code: item.code, action: 'add', kind: 'icd', status: ok ? 'success' : 'fail' });
            } else if (item.kind === 'em') {
                const result = await addEMTreeCode(item.code, item.emCategory, item.emIsNewPatient);
                actionLog.push({ code: item.code, action: 'add', kind: 'cpt', status: result.ok ? 'success' : 'fail', message: result.message });
            } else if (item.kind === 'vaxadmin') {
                let ok = true, message;
                if (!getCPTRowByCode(item.code)) {
                    const result = await addSingleCPT(item.code);
                    ok = result.ok; message = result.message;
                }
                if (ok && item.units) {
                    const unitsResult = await setCPTUnitsByCode(item.code, item.units);
                    if (!unitsResult.ok) message = 'Added, but could not set Units — set it manually';
                }
                actionLog.push({ code: item.code, action: 'add', kind: 'cpt', status: ok ? 'success' : 'fail', message });
            } else {
                const result = await addSingleCPT(item.code);
                actionLog.push({ code: item.code, action: 'add', kind: 'cpt', status: result.ok ? 'success' : 'fail', message: result.message });
            }
            renderSnapshotBlock();
        }
        await applyDeferredCPTBatch(deferredCPT);

        // eCW sometimes shows a row instantly then silently removes it a
        // moment later (duplicate/modifier/insurance rule rejection). Polls
        // each "success" entry until stable (2 matching reads) or timeout,
        // correcting the log if it didn't stick. Runs in parallel across
        // entries so total wait = slowest single item, not the sum.
        async function pollUntilStable(checkFn, totalMs, intervalMs) {
            let last = checkFn();
            let stableCount = 1;
            const start = Date.now();
            while (Date.now() - start < totalMs) {
                await new Promise(r => setTimeout(r, intervalMs));
                const cur = checkFn();
                if (cur === last) {
                    stableCount++;
                    if (stableCount >= 2) return cur;
                } else {
                    stableCount = 1;
                    last = cur;
                }
            }
            return last;
        }

        await Promise.all(actionLog.filter(e => e.status === 'success').map(async entry => {
            const checkFn = entry.kind === 'icd'
                ? () => !!findICDRowByCodeFast(entry.code)
                : () => !!getCPTRowByCode(entry.code);
            const stillPresent = await pollUntilStable(checkFn, 4500, 400);
            if (entry.action === 'add' && !stillPresent) {
                entry.status = 'fail';
                entry.message = 'Row disappeared after a moment — likely rejected by a background check (duplicate, modifier, or insurance rule). Not actually added.';
            } else if (entry.action === 'delete' && stillPresent) {
                entry.status = 'fail';
                entry.message = 'Row reappeared after a moment — deletion did not actually stick.';
            }
        }));
        renderSnapshotBlock();

        // ---- Second-pass crosscheck ----
        // Re-run the analysis fresh against the chart as it stands now.
        // Catches anything the first pass missed, and — importantly — if a
        // fresh recompute says a code we just deleted is actually still
        // needed, it gets re-added here instead of silently staying gone.
        let recheck = null;
        try { recheck = appendCaseFixItems(computeAnalysis()); } catch (err) { recheck = null; }

        if (recheck) {
            for (const item of recheck.toDelete) {
                if (skippedDelCodes.has(item.code)) continue;
                if (actionLog.some(e => e.code === item.code && e.action === 'delete' && e.status === 'success')) continue;
                let result;
                if (item.kind === 'icd') {
                    const ok = await new Promise(resolve => deleteOneICDRow(item.row, item.code, resolve));
                    result = { ok };
                } else {
                    result = await new Promise(resolve => deleteOneCPTRow(item.row, item.code, resolve));
                }
                actionLog.push({
                    code: item.code, action: 'delete', kind: item.kind || 'cpt',
                    status: result.ok ? 'success' : 'fail',
                    message: 'Found on recheck pass'
                });
                renderSnapshotBlock();
            }
            const recheckAdds = recheck.toAdd.filter(i => !skippedAddCodes.has(i.code));
            prefetchAnalysisLookups(recheckAdds);
            const deferredRecheckCPT = [];
            for (const item of recheckAdds) {
                if (actionLog.some(e => e.code === item.code && e.action === 'add')) continue;
                if (isCPTBatchEnabled() && item.kind !== 'icd' && item.kind !== 'em') { deferredRecheckCPT.push(item); continue; }
                if (item.kind === 'icd') {
                    const results = await addICDCodesFast([item.code]);
                    actionLog.push({ code: item.code, action: 'add', kind: 'icd', status: results[0]?.ok ? 'success' : 'fail', message: 'Found on recheck pass' });
                } else if (item.kind === 'em') {
                    const result = await addEMTreeCode(item.code, item.emCategory, item.emIsNewPatient);
                    actionLog.push({ code: item.code, action: 'add', kind: 'cpt', status: result.ok ? 'success' : 'fail', message: 'Found on recheck pass' });
                } else if (item.kind === 'vaxadmin') {
                    let ok = true, message = 'Found on recheck pass';
                    if (!getCPTRowByCode(item.code)) {
                        const result = await addSingleCPT(item.code);
                        ok = result.ok;
                    }
                    if (ok && item.units) {
                        await setCPTUnitsByCode(item.code, item.units);
                    }
                    actionLog.push({ code: item.code, action: 'add', kind: 'cpt', status: ok ? 'success' : 'fail', message });
                } else {
                    const result = await addSingleCPT(item.code);
                    actionLog.push({ code: item.code, action: 'add', kind: 'cpt', status: result.ok ? 'success' : 'fail', message: 'Found on recheck pass' });
                }
                renderSnapshotBlock();
            }
            await applyDeferredCPTBatch(deferredRecheckCPT, 'Found on recheck pass');
        }

        actionRunning = false;
        analysisState = null;
        renderSnapshotBlock();
    }

    function renderAnalysisSection() {
        if (actionLog.length && !actionRunning) {
            const items = actionLog.map(l => {
                const icon = l.status === 'success' ? (l.action === 'add' ? '✅ Added' : '🗑 Removed') : '❌ Failed';
                return `<div class="ecs-log-row"><b>${escapeHtml(l.code)}</b> — ${icon}${l.message ? ' (' + escapeHtml(l.message) + ')' : ''}</div>`;
            }).join('');
            return `<div class="ecs-analysis">
                <div class="ecs-analysis-title">Action Results</div>
                <div class="ecs-analysis-scroll">
                    ${items || '<div class="ecs-diff-empty">No changes were needed.</div>'}
                </div>
                <div class="ecs-analysis-actions">
                    <button id="ecsDoneBtn" class="ecs-btn ecs-btn-primary">Done</button>
                </div>
            </div>`;
        }

        if (actionRunning) {
            return `<div class="ecs-analysis">
                <div class="ecs-spinner-row"><div class="ecs-mini-spin"></div> Applying changes…</div>
            </div>`;
        }

        if (analysisRunning) {
            return `<div class="ecs-analysis">
                <div class="ecs-spinner-row"><div class="ecs-mini-spin"></div> Analyzing chart…</div>
            </div>`;
        }

        if (analysisState) {
            const { toAdd, toDelete } = analysisState;
            // Per-row checkbox: uncheck to skip that suggestion.
            const skipBox = (list, i) => `<input type="checkbox" class="ecs-skip-cb" data-list="${list}" data-idx="${i}" title="Uncheck to skip this code" style="margin:0 6px 0 0;vertical-align:middle;cursor:pointer;"${(list === 'add' ? toAdd : toDelete)[i].skipped ? '' : ' checked'}>`;
            const rowStyle = x => x.skipped ? ' style="opacity:.45;text-decoration:line-through;"' : '';
            const addRows = toAdd.length
                ? toAdd.map((a, i) => `<div class="ecs-diff-row ecs-diff-add"${rowStyle(a)}>${skipBox('add', i)}+ <b>${escapeHtml(a.code)}</b><span>${escapeHtml(a.reason)}</span></div>`).join('')
                : '<div class="ecs-diff-empty">Nothing to add</div>';
            const delRows = toDelete.length
                ? toDelete.map((d, i) => `<div class="ecs-diff-row ecs-diff-del"${rowStyle(d)}>${skipBox('del', i)}− <b>${escapeHtml(d.code)}</b><span>${escapeHtml(d.reason)}</span></div>`).join('')
                : '<div class="ecs-diff-empty">Nothing to remove</div>';
            const disabled = (!toAdd.some(x => !x.skipped) && !toDelete.some(x => !x.skipped)) ? 'disabled' : '';
            return `<div class="ecs-analysis">
                <div class="ecs-analysis-title">Proposed changes</div>
                <div class="ecs-analysis-scroll">
                    <div class="ecs-diff-group"><div class="ecs-diff-label">To add</div>${addRows}</div>
                    <div class="ecs-diff-group"><div class="ecs-diff-label">To remove</div>${delRows}</div>
                </div>
                <div class="ecs-analysis-actions">
                    <button id="ecsApplyBtn" class="ecs-btn ecs-btn-primary" ${disabled}>▶ Start Action</button>
                    <button id="ecsCancelBtn" class="ecs-btn ecs-btn-ghost">Cancel</button>
                </div>
            </div>`;
        }

        return `<div class="ecs-analysis">
            <button id="ecsAnalyzeBtn" class="ecs-btn ecs-btn-primary" style="width:100%;">🔍 Analyze Codes</button>
        </div>`;
    }

    // ====================== RENDER ======================
    function renderSnapshotBlock() {
        const text = getEncounterText();

        const gender = getGenderFromDOM();
        let insurance = parseInsuranceFromPage(text);

        const ccRaw = text.match(/Chief Complaint\(s\)\s*:?\s*([\s\S]+?)(?=\n\s*\n|\n\s*(?:Subjective|Objective|HPI|History|Assessment|Plan|Review|Physical|Vital|Social|Family|Medical|Surgical)\b|$)/i);
        const ccLines = ccRaw ? ccRaw[1].split(/\r?\n/).map(l => l.replace(/^[\s•\-\*·]+/, '').trim()).filter(Boolean) : [];

        const bp = snapshotExtract(text, /BP:\s*(\d{2,3}\s*\/\s*\d{2,3})/i).replace(/\s+/g, ''); // 1.10: "123 /88" allowed
        let bmi = snapshotExtract(text, /BMI:\s*(\d{1,3}(?:\.\d{1,2})?)/i);
        let bmiPercentile = snapshotExtract(text, /BMI\s*%:\s*(\d{1,3}(?:\.\d{1,2})?)\s*%/i);

        const age = getAgeAtDOS(text);
        const isPediatric = age != null && age > 0 && age < 18;

        let bmiClass = "";
        let bmiDisplayLabel = "BMI";
        let bmiDisplayValue = bmi;
        if (isPediatric && bmiPercentile) {
            bmiDisplayLabel = "BMI%";
            bmiDisplayValue = bmiPercentile;
            const pctNum = parseFloat(bmiPercentile);
            if (pctNum >= 95) bmiClass = "bmi-red";
            else if (pctNum >= 85) bmiClass = "bmi-orange";
        } else if (bmi) {
            const bmiNum = parseFloat(bmi);
            if (bmiNum >= 30) bmiClass = "bmi-red";
            else if (bmiNum >= 26) bmiClass = "bmi-orange";
        }

        let bmiCode = "";
        if (isPediatric && bmiPercentile) {
            const pctNum = parseFloat(bmiPercentile);
            const gCode = pctNum < 5 ? "G8418" : (pctNum < 85 ? "G8420" : "G8417");
            bmiCode = `3008F, ${gCode}`;
        } else if (bmi && !isPediatric) {
            const bmiNum = parseFloat(bmi);
            let gCode = "";
            if (bmiNum < 18) gCode = "G8418";
            else if (bmiNum >= 18 && bmiNum < 26) gCode = "G8420";
            else if (bmiNum >= 26) gCode = "G8417";
            bmiCode = gCode ? `3008F, ${gCode}` : "3008F";
        } else if (bmi) {
            bmiCode = "3008F"; // pediatric with a raw BMI but no percentile documented — no G-code guess
        }

        let bpClass = "";
        let sysCode = "";
        let diaCode = "";
        if (bp) {
            const [sys, dia] = bp.split('/').map(n => parseInt(n));
            if (sys > 139 || dia > 89) bpClass = "bp-red";

            if (!isNaN(sys)) {
                if (sys <= 129) sysCode = "3074F";
                else if (sys >= 130 && sys <= 139) sysCode = "3075F";
                else if (sys >= 140) sysCode = "3077F";
            }
            if (!isNaN(dia)) {
                if (dia <= 79) diaCode = "3078F";
                else if (dia >= 80 && dia <= 89) diaCode = "3079F";
                else if (dia >= 90) diaCode = "3080F";
            }
            // Medicare BP codes (G8752-G8755) retired — not shown here.
            // Parkchester 1.08: a high reading means no BP codes at all.
            if ((!isNaN(sys) && sys >= 140) || (!isNaN(dia) && dia >= 90)) { sysCode = ""; diaCode = ""; }
        }

        const flags = extractClinicalFlags(text);
        const { hasDep, hasTob, hasAlc, hasSocialNeeds } = flags;

        const historyBlock = renderHistoryIntegration(insurance);
        const qaGating = computeQuickActionGating(insurance, flags, text);

        let html = `
            <div class="qa-row link-btn-row">
                <button id="ecsAutoLinkBtn" class="link-btn link-btn-al" title="Auto-link ICD/CPT on the billing tab">🔗 Auto Link</button>
                <button id="ecsClaimLinkBtn" class="link-btn link-btn-cl" title="Claim Link rules on the Claim tab">📋 Claim Link</button>
            </div>
            <div class="snapshot-header">
                CURRENT ENCOUNTER
                <label class="weekend-toggle" title="Weekend rule (99051)">
                    <span class="weekend-label">Weekend</span>
                    <input type="checkbox" id="ecsWeekendToggle" ${isWeekendEnabled() ? 'checked' : ''}>
                    <span class="weekend-slider"></span>
                </label>
            </div>
            ${insurance ? `<div class="ins-line">🏥 ${escapeHtml(insurance)}</div>` : ''}
            <div class="top-info">
                <span><b>Age:</b> ${age != null ? age + ' y' : '—'}</span>
                <span><b>Sex:</b> ${gender ? genderLabel(gender) : '—'}</span>
            </div>
            <div class="cc-area">
                <strong>Chief Complaint</strong><br>
                ${ccLines.length ? ccLines.map(l => `• ${escapeHtml(l)}`).join('<br>') : '—'}
            </div>
            <div class="vitals">
                ${bp ? `<span class="chip"><b>BP</b> <span class="${bpClass}">${bp}</span>${(sysCode || diaCode) ? `<span class="code-tag">${[sysCode, diaCode].filter(Boolean).join('/')}</span>` : ''}</span>` : ''}
                ${bmiDisplayValue ? `<span class="chip ${bmiClass}"><b>${bmiDisplayLabel}</b> ${bmiDisplayValue}${bmiDisplayLabel === 'BMI%' ? '%' : ''}${bmiCode ? `<span class="code-tag">${bmiCode}</span>` : ''}</span>` : ''}
            </div>
            <div style="display:flex;gap:6px;justify-content:center;flex-wrap:wrap;margin-top:8px;">
                <span class="flag ${hasDep===null?'flag-grey':hasDep?'flag-good':'flag-bad'}">${hasDep===null?'–':hasDep?'✓':'✗'} Dep</span>
                <span class="flag ${hasTob===null?'flag-grey':hasTob?'flag-good':'flag-bad'}">${hasTob===null?'–':hasTob?'✓':'✗'} Tob</span>
                <span class="flag ${hasAlc===null?'flag-grey':hasAlc?'flag-good':'flag-bad'}">${hasAlc===null?'–':hasAlc?'✓':'✗'} Alc</span>
                <span class="flag ${hasSocialNeeds?'flag-good':'flag-grey'}">${hasSocialNeeds?'✓':'–'} SCN</span>
            </div>
            ${historyBlock}
            <div class="qa-row">
                <button id="ecsPreventiveBtn" class="qa-btn qa-prev" title="${escapeHtml(qaGating.pv.title)}" ${(quickActionRunning || qaGating.pv.disabled) ? 'disabled' : ''}>PV</button>
                <button id="ecsPreventiveCounselBtn" class="qa-btn qa-counsel" title="${escapeHtml(qaGating.pc.title)}" ${(quickActionRunning || qaGating.pc.disabled) ? 'disabled' : ''}>P/C</button>
                <button id="ecsSmokingBtn" class="qa-btn qa-smoke" title="${escapeHtml(qaGating.sm.title)}" ${(quickActionRunning || qaGating.sm.disabled) ? 'disabled' : ''}>SM</button>
                <button id="ecsObesityBtn" class="qa-btn qa-obesity" title="${escapeHtml(qaGating.ob.title)}" ${(quickActionRunning || qaGating.ob.disabled) ? 'disabled' : ''}>OB</button>
            </div>
            ${renderAnalysisSection()}
            <div class="ecs-script-version" title="Version of this client script currently loaded in this browser">v${SCRIPT_VERSION}</div>
        `;

        const body = document.getElementById('ecsBody');
        if (body) {
            // Periodic re-renders (checkAndUpdate's setInterval, action progress,
            // etc.) rebuild this innerHTML wholesale, which was resetting the
            // Proposed-changes list back to the top mid-scroll. Snapshot the
            // scroll position beforehand and restore it after.
            const prevScroller = body.querySelector('.ecs-analysis-scroll');
            const prevScrollTop = prevScroller ? prevScroller.scrollTop : null;

            body.innerHTML = html;

            if (prevScrollTop != null) {
                const newScroller = body.querySelector('.ecs-analysis-scroll');
                if (newScroller) newScroller.scrollTop = prevScrollTop;
            }
        }
    }

    function escapeHtml(str) {
        return String(str || "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#039;");
    }

    function isPatientChart() {
        // .innerText forces the browser to compute full page layout — a
        // genuinely expensive operation — and this was running every 2.5s
        // unconditionally from the very first page load, even on pages
        // that obviously aren't a patient chart (login, dashboard, etc.).
        // Cheap pre-check first: if neither the encounter dropdown nor
        // either billing grid exists at all, we're definitely not in a
        // chart/coding context, so skip the expensive scan entirely.
        const hasEncDropdown = !!document.getElementById('encDropDownItem');
        const hasBillingGrid = !!document.getElementById('billingTbl2') || !!document.getElementById('billingTbl4');
        if (!hasEncDropdown && !hasBillingGrid) {
            return false;
        }

        // SOAP-note text means we're on the progress-note view. The billing
        // grids (#billingTbl2 ICD / #billingTbl4 CPT) mean we're on the
        // ICD/CPT coding tab — which doesn't have any "Chief Complaint(s)/
        // HPI:/Assessment:/Plan:" text on it at all, so without this check
        // the panel (and the Proposed changes list on it) was being hidden
        // the moment the user switched into the coding tab.
        const liveText = document.body.innerText || "";
        const hasSoapText = /Chief Complaint\(s\)|HPI:|Assessment:|Plan:/i.test(liveText);

        // Drop the cached note text if we've moved to a different
        // patient/encounter, so the billing tab never shows stale data
        // left over from someone else's chart.
        const key = (window.__ecwPatientHistory && window.__ecwPatientHistory.getCurrentKey)
            ? (window.__ecwPatientHistory.getCurrentKey() || "")
            : "";
        if (key !== cachedEncounterKey) {
            cachedEncounterText = "";
            cachedEncounterKey = key;
        }
        if (hasSoapText) cachedEncounterText = liveText;

        return hasSoapText || hasBillingGrid;
    }

    // The stable "what does the note say" text: the cached copy from the
    // last time the SOAP note was actually visible, falling back to a live
    // read only if nothing has been cached yet (e.g. panel opened for the
    // first time while already sitting on the billing tab).
    function getEncounterText() {
        return cachedEncounterText || (document.body.innerText || "");
    }

    // ====================== TAB (minimized state, Y-axis drag only) ======================
    function getSavedTabTop() {
        try {
            const v = parseInt(localStorage.getItem(TAB_TOP_KEY));
            return isNaN(v) ? 220 : Math.min(Math.max(v, 10), window.innerHeight - 60);
        } catch { return 220; }
    }

    function createTab() {
        if (tab) return;
        tab = document.createElement('button');
        tab.id = 'ecwSnapshotTab';
        tab.type = 'button';
        tab.title = 'Coding Snapshot';
        tab.style.top = getSavedTabTop() + 'px';
        tab.innerHTML = `
            <span class="ecs-tab-icon">
                <svg viewBox="0 0 24 24">
                    <path d="M9 11l3 3L22 4"></path>
                    <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"></path>
                </svg>
            </span>
            <span class="ecs-tab-text">Coding Snapshot</span>
        `;
        document.body.appendChild(tab);

        tab.addEventListener('mousedown', (e) => {
            isDraggingTab = true;
            tabDragged = false;
            tabStartY = e.clientY;
            tabStartTop = tab.getBoundingClientRect().top;
            tab.classList.add('dragging');
            e.preventDefault();
        });

        document.addEventListener('mousemove', (e) => {
            if (!isDraggingTab || !tab) return;
            const dy = e.clientY - tabStartY;
            if (Math.abs(dy) > 4) tabDragged = true;
            let newTop = tabStartTop + dy;
            newTop = Math.min(Math.max(newTop, 6), window.innerHeight - 48);
            tab.style.top = newTop + 'px';
        });

        document.addEventListener('mouseup', () => {
            if (!isDraggingTab) return;
            isDraggingTab = false;
            if (tab) tab.classList.remove('dragging');
            if (tabDragged) {
                try { localStorage.setItem(TAB_TOP_KEY, Math.round(tab.getBoundingClientRect().top)); } catch {}
            } else {
                openPanel();
            }
        });
    }

    function showTab() {
        if (!tab) createTab();
        else tab.style.display = 'flex';
    }

    function hideTab() {
        if (tab) tab.style.display = 'none';
    }

    // ====================== PANEL (open state, free drag) ======================
    function getSavedPanelPos() {
        try {
            const raw = localStorage.getItem(PANEL_POS_KEY);
            if (!raw) return null;
            const pos = JSON.parse(raw);
            if (typeof pos.left === 'number' && typeof pos.top === 'number') return pos;
        } catch {}
        return null;
    }

    function createPanel() {
        if (panel) return;
        panel = document.createElement('div');
        panel.id = 'ecwCodingSnapshot';
        panel.style.display = 'none';

        const saved = getSavedPanelPos();
        const tabRect = tab ? tab.getBoundingClientRect() : null;
        const startLeft = saved ? saved.left : (tabRect ? tabRect.right + 8 : 70);
        const startTop = saved ? saved.top : (tabRect ? Math.max(10, tabRect.top - 10) : 90);
        panel.style.left = Math.min(startLeft, window.innerWidth - PANEL_WIDTH - 10) + 'px';
        panel.style.top = Math.min(startTop, window.innerHeight - 100) + 'px';

        panel.innerHTML = `
            <div id="ecsHeader">
                <span>Coding Snapshot</span>
                <span id="ecsHeaderBtns">
                    <span id="ecsMinimize" title="Minimize">−</span>
                    <span id="ecsClose" title="Close">×</span>
                </span>
            </div>
            <div id="ecsBody">Loading snapshot...</div>
        `;
        document.body.appendChild(panel);

        const header = document.getElementById('ecsHeader');
        const minimizeBtn = document.getElementById('ecsMinimize');
        const closeBtn = document.getElementById('ecsClose');

        header.addEventListener('mousedown', (e) => {
            if (e.target === minimizeBtn || e.target === closeBtn) return;
            isDraggingPanel = true;
            const rect = panel.getBoundingClientRect();
            panelOffsetX = e.clientX - rect.left;
            panelOffsetY = e.clientY - rect.top;
            e.preventDefault();
        });

        document.addEventListener('mousemove', (e) => {
            if (!isDraggingPanel || !panel) return;
            let left = e.clientX - panelOffsetX;
            let top = e.clientY - panelOffsetY;
            left = Math.min(Math.max(left, 0), window.innerWidth - 60);
            top = Math.min(Math.max(top, 0), window.innerHeight - 40);
            panel.style.left = left + 'px';
            panel.style.top = top + 'px';
        });

        document.addEventListener('mouseup', () => {
            if (!isDraggingPanel) return;
            isDraggingPanel = false;
            try {
                localStorage.setItem(PANEL_POS_KEY, JSON.stringify({
                    left: parseInt(panel.style.left) || 0,
                    top: parseInt(panel.style.top) || 0
                }));
            } catch {}
        });

        minimizeBtn.addEventListener('click', closePanelToTab);
        closeBtn.addEventListener('click', closePanelToTab);

        const body = document.getElementById('ecsBody');
        if (body && !body._ecsWired) {
            body._ecsWired = true;
            body.addEventListener('click', (e) => {
                if (e.target.closest('#ecsAnalyzeBtn')) runAnalysis();
                else if (e.target.closest('#ecsApplyBtn')) applyAnalysis();
                else if (e.target.closest('#ecsCancelBtn')) { analysisState = null; renderSnapshotBlock(); }
                else if (e.target.closest('#ecsDoneBtn')) { analysisState = null; actionLog = []; renderSnapshotBlock(); }
                else if (e.target.closest('#ecsPreventiveBtn')) runPreventiveAction();
                else if (e.target.closest('#ecsPreventiveCounselBtn')) runPreventiveCounselAction();
                else if (e.target.closest('#ecsSmokingBtn')) runSmokingAction();
                else if (e.target.closest('#ecsObesityBtn')) runObesityAction();
                else if (e.target.closest('#ecsAutoLinkBtn')) runAutoLinkAction();
                else if (e.target.closest('#ecsClaimLinkBtn')) runClaimLinkAction();
            });
            body.addEventListener('change', (e) => {
                const skipCb = e.target.closest('.ecs-skip-cb');
                if (skipCb && analysisState && !actionRunning) {
                    const list = skipCb.dataset.list === 'add' ? analysisState.toAdd : analysisState.toDelete;
                    const item = list[Number(skipCb.dataset.idx)];
                    if (item) item.skipped = !skipCb.checked;
                    renderSnapshotBlock();
                    return;
                }
                if (e.target.closest('#ecsWeekendToggle')) {
                    setWeekendOverride(!!e.target.checked);
                    renderSnapshotBlock();
                }
            });
        }
    }

    function openPanel() {
        hideTab();
        if (!panel) createPanel();
        analysisState = null;
        actionLog = [];
        analysisRunning = false;
        actionRunning = false;
        panel.style.display = 'block';
        renderSnapshotBlock();
    }

    function closePanelToTab() {
        if (panel) panel.style.display = 'none';
        showTab();
    }

    function isPanelOpen() {
        return !!(panel && panel.style.display !== 'none');
    }

    // ====================== MAIN LOOP ======================
    function checkAndUpdate() {
        // Skip the (relatively expensive) innerText-based scan entirely
        // while the page itself is still loading — no point competing with
        // the page's own render work, and there's nothing meaningful to
        // detect yet anyway.
        if (document.readyState !== 'complete') return;

        const onChart = isPatientChart();

        if (onChart) {
            if (!isPanelOpen()) showTab();
            if (isPanelOpen()) renderSnapshotBlock();
        } else {
            hideTab();
            if (panel) panel.style.display = 'none';
        }
    }

    // Auto-dismisses eCW's "Associated CPT Codes" popup (always click No —
    // our own logic decides what CPTs belong on the chart). Matched only by
    // the modal's title text, not by id — ids like billingLink29 get reused
    // elsewhere in eCW's markup and clicking the wrong match was spam-firing
    // clicks on an unrelated element every cycle.
    function dismissAssociatedCPTModalIfPresent() {
        // Only ever act while the extension itself is mid-action (Auto
        // Link / Claim Link / a quick action / Start Action) — this modal
        // is a side effect of OUR OWN ICD add/delete steps, so it must
        // never fire while the user is doing something manually.
        if (!quickActionRunning && !actionRunning && !extensionBusy) return false;

        const title = Array.from(document.querySelectorAll('.modal-title'))
            .find(el => el.offsetParent !== null && /Associated CPT Codes/i.test(el.textContent || ''));
        if (!title) return false;

        const modal = title.closest('.modal, .modal-content, [role="dialog"]') || document;
        const noLink = Array.from(modal.querySelectorAll('a, button')).find(
            b => b.offsetParent !== null && b.textContent.trim().toLowerCase() === 'no'
        );
        if (noLink) { noLink.click(); return true; }

        const closeBtn = modal.querySelector('.close, [data-dismiss="modal"]');
        if (closeBtn) { closeBtn.click(); return true; }
        return false;
    }

    setInterval(dismissAssociatedCPTModalIfPresent, 1800);

    // eCW also shows a plain "eClinicalWorks"-titled dialog with just an OK
    // button for errors like "Could not add ICD: ...". Left open, its
    // backdrop blocks every click after it (that's what "stuck" looked
    // like) — dismiss it whenever it appears, and surface the message so a
    // failed add isn't silently swallowed.
    let lastEcwErrorShown = "";
    function dismissEcwErrorPopup() {
        // Same reasoning as dismissAssociatedCPTModalIfPresent above — only
        // act while the extension itself is mid-action. A manual delete
        // confirmation (e.g. "Are you sure you want to remove this ICD?")
        // reuses this exact same generic "eClinicalWorks" modal title, so
        // without this guard a manual action could get its own confirm
        // popup silently closed out from under it every ~1.8s.
        if (!quickActionRunning && !actionRunning && !extensionBusy) return false;

        const title = Array.from(document.querySelectorAll('.modal-title'))
            .find(el => el.offsetParent !== null && el.textContent.trim() === 'eClinicalWorks');
        if (!title) return false;

        const modal = title.closest('.modal, .modal-content, [role="dialog"]') || document;

        // The E&M picker (opened via billingBtn2, confirmed via billingBtn29)
        // shares this same generic "eClinicalWorks" modal title — don't
        // treat it as an error dialog and auto-close it out from under an
        // in-progress code selection (this was closing the E&M tree every
        // ~1.8s before the user/script could finish picking a code).
        if (modal.querySelector('#billingBtn29')) return false;

        // SAFETY (belt-and-suspenders on top of the extensionBusy gate
        // above): never touch a real Yes/No confirmation dialog, even one
        // that happens to appear while extensionBusy is true.
        const hasYesNoButtons = Array.from(modal.querySelectorAll('button, a')).some(
            b => b.offsetParent !== null && ['yes', 'no'].includes(b.textContent.trim().toLowerCase())
        );
        if (hasYesNoButtons) return false;

        const bodyText = (modal.textContent || '').replace(title.textContent, '').trim();

        if (bodyText && bodyText !== lastEcwErrorShown) {
            lastEcwErrorShown = bodyText;
            showQuickNotice(`eCW reported: ${bodyText.slice(0, 200)}`);
        }

        const okBtn = Array.from(modal.querySelectorAll('button')).find(
            b => b.offsetParent !== null && b.textContent.trim().toLowerCase() === 'ok'
        );
        if (okBtn) { okBtn.click(); return true; }

        const closeBtn = modal.querySelector('.close, [data-dismiss="modal"], .icon-cancel');
        if (closeBtn) { closeBtn.click(); return true; }
        return false;
    }
    setInterval(dismissEcwErrorPopup, 1800);

    // ─── Auto-dismiss "Associated CPT Codes" popup ───────────────────
    // eCW sometimes shows this modal mid-way through an ICD add/delete
    // (its close button has ng-click="assocCPTCancle()"). Separate from
    // dismissEcwErrorPopup above since its title isn't "eClinicalWorks".
    // It can appear in the middle of any of this script's ICD add/delete
    // sequences (quick actions, Analyze/Apply, Auto Link, Claim Link) and
    // would otherwise sit there blocking the rest of the sequence.
    // Clicking the × only cancels the associated-CPT prompt — it doesn't
    // undo the ICD change itself — so it's safe to auto-dismiss.
    function dismissAssocCPTModalIfPresent() {
        const closeBtn = document.querySelector('button[ng-click="assocCPTCancle()"]');
        if (closeBtn && closeBtn.offsetParent !== null) {
            closeBtn.click();
            return true;
        }
        return false;
    }
    setInterval(dismissAssocCPTModalIfPresent, 800);

    // Give the page more time to actually finish loading/rendering before
    // our own (heavier) checkAndUpdate starts scanning the DOM — running
    // it the instant the script loads was competing with the page's own
    // initial render, which is exactly when things already feel slow.
    setInterval(checkAndUpdate, 2500);
    setTimeout(checkAndUpdate, 3000);
})();

// ====================== LOADER UPDATE NOTICE ======================
// Loader 1.2.9+ sets window.__smartCoderLoaderVersion before running this
// script; 1.2.8 and older don't. When this script was started by an older
// loader (its saved registry exists but the flag is missing), show a small
// notice whose Update button opens the loader file — Tampermonkey then shows
// its own update page and the user clicks Update there. Hidden for the rest
// of the browser session once clicked or closed. Same snippet in all clients.
(function () {
    var LOADER_URL = "https://raw.githubusercontent.com/atiqueenam/ecw-smartcoder/main/loader/SmartCoder-Loader.user.js";
    var DISMISS_KEY = "ecw_smartcoder_loader_notice_dismissed";
    try {
        if (window.__smartCoderLoaderVersion) return;
        if (!localStorage.getItem("ecw_smartcoder_registry")) return;
        if (sessionStorage.getItem(DISMISS_KEY)) return;
    } catch (e) { return; }
    function show() {
        if (!document.body || document.getElementById("ecwScLoaderNotice")) return;
        var btn = "border:0;border-radius:5px;cursor:pointer;font:inherit;";
        var box = document.createElement("div");
        box.id = "ecwScLoaderNotice";
        box.style.cssText = "position:fixed;left:12px;bottom:12px;z-index:2147483647;display:flex;align-items:center;gap:8px;padding:8px 10px;border-radius:8px;background:#0f766e;color:#fff;font:600 12px/1.3 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;box-shadow:0 6px 18px rgba(15,23,42,.25);";
        box.innerHTML = '<span>SmartCoder loader update available</span>' +
            '<button type="button" data-act="update" style="' + btn + 'padding:4px 10px;background:#fff;color:#0f766e;">Update</button>' +
            '<button type="button" data-act="close" title="Hide for now" style="' + btn + 'padding:2px 6px;background:transparent;color:#fff;font-size:15px;line-height:1;">&times;</button>';
        box.addEventListener("click", function (e) {
            var act = e.target && e.target.getAttribute ? e.target.getAttribute("data-act") : null;
            if (!act) return;
            if (act === "update") window.open(LOADER_URL, "_blank");
            try { sessionStorage.setItem(DISMISS_KEY, "1"); } catch (_) {}
            box.remove();
        });
        document.body.appendChild(box);
    }
    if (document.body) show(); else document.addEventListener("DOMContentLoaded", show, { once: true });
})();
