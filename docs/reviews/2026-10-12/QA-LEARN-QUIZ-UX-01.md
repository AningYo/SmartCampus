# LEARN-QUIZ-UX-01 independent QA

后续PO页面反馈LQ-08–15的精确源码26dc8a5独立审查另见 [本轮补充报告](QA-LEARN-QUIZ-UX-01-REFINEMENT.md)；下文保留首轮事实。之后PO快速背景LQ-16按要求不新增测试/QA，不能把26dc8a5结论扩展到该次背景。

Reviewer: /root/quiz_independent_qa. Date: 2026-10-12, Asia/Hong_Kong.
Final reviewed source HEAD: 18a6528ade35bef0e1097f04b0b4d5929e6a9327. Earlier full-source and browser review: c832b2e448c2930cb5ccd028c31a089f162fc268. Base: 731bfd97d96abf38454aecc76c86d853f719bd30. Task/PM/design input v1.0 read with actual AGENTS.md and project/design authorities. No reviewed source/docs modified; no delegation, supplier calls, push, merge or integration.

Conclusion: engineering QA PASS for the tested and reviewed scope, with no open P1/P2 findings. This is not PO acceptance, online grading accuracy validation, HOME-FIRST semantic acceptance or CI approval.

## Independent executed checks

- Full JS 339/339 on 5c4393; final full JS 341/341 on c832b2, log backend/.runtime/qa-quiz-js-final.log. No skips/failures.
- Full Python 693/693 on 5c4393 (127.09 seconds), log backend/.runtime/qa-quiz-python.log. Final backend delta consists only of QZ identifier correction plus one added test; independently read the two-file diff and ran test_assessment_home.py 10/10 on 4666b303. This maps the independently run distinct Python coverage to 694 tests; the full 694 suite was not independently rerun at final HEAD.
- Final booking tests 45/45. Edited JS node --check, final app/booking syntax, git diff --check PASS. Final Worktree clean when checked.
- 13/13 avatar PNG SHA-256 compared directly with original main planning directory and manifest, identical. No avatar/token/auth-core/old DB store/learning-backend changes in task delta. No added tracked private YAML, SQLite/runtime/upload/venv paths. Limited edited-source credential-pattern scan had no matches; this is not a repository-wide secret audit.
- Independent automated temporary-SQLite/API checks exercised ownership, CSRF, plain Staff denial, class/group binding and change-class continued owned attempts, frozen revisions, time boundaries, timeout/no autosubmit, same-key post-deadline replay, concurrent single start/submission, restart persistence, reference failure/invalid JSON/rubric evidence, no zero on failure, late AI vs human review, minimal supplier payload and independent budget guard. Fake provider/HTTP only; no supplier traffic.

## Reviewer personally operated actual browser

Only the dedicated 4240 synthetic database/cookie was used. No 4238/4234/4235 user cookies, records or drafts operated. Screenshots below are in backend/.runtime/verification/.

1. quiz-admin created an original three-question quiz (single 20, multiple 20, short 60) bound to actual Programming and Data Structures and 2026 CS 1. Explicit publish confirmation froze inputs.
2. quiz-student resolved the exact quiz from homepage text, explicitly began, answered all shapes, saved to server, moved to full page, refreshed and reopened. Original answers and effective deadline 20:40 remained, saved timestamp visible. Explicit review and final confirmation returned read-only pending result. qa-student-submitted.png.
3. Transaction learning category and search "独立QA" opened the owned quiz detail; returning preserved category/search. quiz-other from another class queried the same named result and saw true empty state, not the prior student's content.
4. quiz-admin explicitly requested the free fixed reference: objective 40, short reference 42, rubric evidence and non-online label visible. Manually entered short 50 and synthetic review feedback; explicitly confirmed publication. quiz-student homepage displayed 90/100, own feedback and fully disabled answer controls, with synthetic-school-grade disclaimer. qa-student-published.png.
5. Normal motion: quick learning → service-directory → transactions route changes did not restore an older route. Classification/search survived return. In an additional seed attempt, focused short-answer text stayed unchanged and focused across a countdown change from 19:45 to 19:14. Full page → homepage real candidate → same attempt retained unsaved text, then explicit server save. No final submission of that extra attempt.
6. Created a synthetic next-day badminton booking. Reloaded directly into progress before mounting the booking module, opened owned detail and cancel review successfully. On final fix, Escape restored BUTTON transactions-record with exact booking ID and search "羽毛". Actual explicit cancellation closed the modal, restored the record control and displayed 已取消; classification/search remained. qa-modal-close-after.json/png and qa-cold-booking-cancelled.png.

Keyboard Enter and Escape were used through these journeys. Both normal and motion=off were actually operated. No viewport overrides were made by this reviewer. A full-page screenshot capture failed once as a tool capture; the subsequent viewport capture succeeded and actual result was independently read. Role/label ambiguity/timeouts were resolved from current DOM and are not product defects.

## Findings and closure

- P2: booking detail → second cancel confirmation → Escape formerly restored MAIN instead of the originating transaction record. Reproduced twice on 00f80b52; evidence qa-modal-close-before.json. Cause: app.js replaced dialogOpener with a soon-detached modal child, and transaction replacement was not searched. c832b2 captures only the first modal opener, scopes queued focus and searches transaction action/kind/ID. Independent actual repeat restores the original visible record control; CLOSED.
- P3: home assessment identifier regex used QS while real records use QZ. Root corrected in 4666b303; independent owned-ID and unknown-ID 10/10 checks passed. CLOSED.
- Root-discovered cold transaction cancellation cache/close issues: independent 45 booking tests, actual cold cancel review and explicit cancellation on c832b2 verified; CLOSED. Distinguish root discovery from reviewer discovery.

## Acceptance mapping and limits

| ID | Independent evidence | Result |
| --- | --- | --- |
| LQ-01 | actual three types/create/publish/frozen UI; SQL/API class/permission/revision checks | PASS |
| LQ-02 | actual begin/save/full-page/refresh/confirm submission; SQL time/concurrency/replay/restart/timeout; countdown focused input | PASS |
| LQ-03 | actual free reference/manual publication/student read-only result; API secrecy/failure/late-response/guard checks | Engineering PASS; real online quality NOT RUN |
| LQ-04 | actual exact owned homepage query/start/result and shared attempt/draft; readonly matching and rejection tests | PASS for current server-rule scope; not broad online semantic validation |
| LQ-05 | actual learning and booking operations/search/return; independent four-domain source/error/filter/ownership tests and static distinct renderers | PASS for tested scope; repair/material full UI journey referenced from root evidence, not reviewer-operated |
| LQ-06 | actual normal/off rapid routes, focused countdown, modal-close fix; independent lifecycle checks; root mobile/home/published screenshots reviewed | PASS for tested scope; reviewer did NOT operate every route at every width or system OS reduced preference |
| LQ-07 | full independent JS/Python mapping, real isolated persistent API/browser and final exact-delta review | PASS with explicit unrun exclusions |

Screenshot review only: root-grade-published-final.png and root-home-375-normal.png were independently visually inspected, with readable layout and preserved design/avatars. Root 375/800/1280 and further four-domain responsive evidence must be archived under root operations/review, not reclassified as reviewer operations.

Unrun: live paid grading/quiz recognition, supplier accuracy evaluation, OS-level reduced-motion manual check, independent full-matrix route × viewport UI coverage, deployed CI/production/school integration and PO acceptance. HOME-FIRST-02 online gate remains separately NOT PASS and frozen corpus is untouched. Local synthetic results are not official school grades. No push/PR/main update approved or performed by QA.

## Final CSS-only follow-up: 18a6528

Root discovered that the outer booking section and each booking article both carried transaction-booking; the unqualified row grid selector incorrectly made the section a grid and collapsed the desktop place area. The only delta after c832b2 is dist/transactions.css: three booking grid selectors now explicitly target article.transaction-booking (default, homepage and mobile). Independent read of the complete delta and transactions tests 12/12, diff check PASS. No JS/Python/permissions or business rule changed, so earlier executed business checks map unchanged.

Root subsequently recaptured all six 375/800/1280 normal/off cases. Reviewer independently read root-transactions-final-layouts.json: all six sectionDisplay=block, overflow=false; booking place widths 192.4,429.2,724.4 px by width, same in both motion modes. Reviewer visually inspected root-transactions-final-375-normal.png and root-transactions-final-1280-off.png in full: place name/time and operations are legible, categories and four domain layouts no longer collapse. Layout finding CLOSED based on source review plus root actual browser/computed evidence independently inspected.

Reviewer attempted a fresh 4240 browser check after the prior QA turn, but its browser binding was unavailable; listBrowsers returned an empty inventory and creating an IAB tab also failed. Therefore this final CSS layout check is root-operated and reviewer evidence review, NOT a newly reviewer-operated responsive browser check. No failure of the application is inferred from the browser tool unavailability. Root reports final full Python694 and JS341 PASS; those final full runs are root evidence, distinct from the independent runs/mapping above.

Final conclusion remains engineering QA PASS on 18a6528 with the above explicit coverage limitations and no open P1/P2; online grading/recognition/HF gate conclusions remain unchanged.
