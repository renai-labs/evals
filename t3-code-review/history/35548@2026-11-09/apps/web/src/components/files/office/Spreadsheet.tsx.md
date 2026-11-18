# apps/web/src/components/files/office/Spreadsheet.tsx

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past bot comments:
- Lines changed later. Medium. Clicking the displayed sheet while another sheet switch is pending leaves that request active, so its later reply can switch the view away from the user's latest choice. Reply: A sheet click now aborts the pending switch before returning for the displayed sheet.
- Lines changed later. High. Dragging a column header after scrolling changes the focus row from `0` to the hit-tested row (for example, `49`), so copying the selection omits rows 1–49; horizontal scrolling similarly truncates whole-row selections. Reply: Header drags retain their selection mode and keep the orthogonal focus coordinate at zero; select-all drags retain the full range.
- Lines changed later. Medium. Cross-sheet hyperlinks open the destination sheet at its saved position with the selection reset to A1, rather than selecting and revealing the linked cell. Reply: Cross-sheet navigation now carries the destination cell into the loaded grid, selects it, and reveals it.
