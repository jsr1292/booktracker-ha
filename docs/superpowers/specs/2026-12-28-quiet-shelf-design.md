# Quiet shelf: redesign

Approved by the owner on 2026-12-28 from mockups ("go with quiet shelf plus the page slider").

## Why

3.8.1 has good materials but still feels like a website in a frame: one shared logo header on every
screen, bordered boxes everywhere, gold used for everything, emoji where covers should be, five
dropdowns before the first book. It should feel like a proper app, minimalist and modern.

## Approaches considered

- **Quiet shelf (picked).** Plain background, covers carry the colour, one accent. Depends on covers
  being good, so missing covers need a designed fallback.
- **Cover light.** Home lit by the blurred cover. Rejected: since iOS 26.1 the status bar strip is one
  flat colour, so the glow would bring back the seam removed in 3.8.1. Its page slider was kept.
- **Reading journal.** Type only. Rejected: no covers, reads like a document.

## Principles

1. Covers are the only decoration. No emoji as icons, no ambient glow, no gradients on controls.
2. Gold means progress, rating or the one main action. Links, tabs, counts and headings are neutral.
3. No boxes around content. Space and type separate things; hairlines only between list rows.
4. Every screen has its own large title and its own buttons.
5. Nothing is removed. Every feature of 3.8.1 is reachable (see the map below).

## Navigation

Four tabs: Home, Library, Discover, Stats. The add button sits beside the tab capsule, same height.
It opens the Add book form, which has a Scan button next to the title search.

| 3.8.1 | Now |
|---|---|
| Header logo, app name | Gone; each screen has a large title |
| Header Scan | Scan button inside Add book |
| Header ✓ sync mark | Shows only when offline or failing; last sync time is in the account sheet |
| ⋮ menu | Account sheet behind the person button (Home, Discover, Stats) |
| Home: goal counter | Home: shelf of covers, "7 of 12 books", tap to change the goal |
| Home: stats row, charts, year review, next awards, finished list | Stats |
| Awards tab, Timeline tab | Stats → Awards, Stats → Finished → See all |
| Library: five dropdowns | One filter sheet |
| Library: rows with swipe actions | "List" view in the filter sheet; Covers is the default |
| Book sheet with Edit / Delete buttons | Full page; Edit and Delete in its ••• menu |
| Banners at the top | Toasts above the tab bar |

## Screens

**Home** ("Reading"). The book in progress that changed last: cover 134×201, title, author, page number,
then the page slider at full width. Other books in progress as rows (cover 42×63, thin bar, "41 of 304").
"Up next": planned covers. The year: heading "2026", "7 of 12 books", the shelf.

**Page slider.** Drag anywhere on the slider strip; the thumb moves with the finger from where it was
(it never jumps to the finger). The number updates while dragging and saves on release. A toast says
"Page 163" with Undo. Tapping the number turns it into a field for an exact page. At the last page a
"Mark as finished" button appears. Without a page count there is no slider, only the number.

**Goal shelf.** One slot per book in the goal, 12 per row; finished reads show their cover in date
order, the rest are empty slots. Goals over 24 show a progress bar and the last 12 covers instead.

**Library.** Search, status tabs, three-column cover grid. Under each cover: title, then a progress bar
(reading), stars (finished), or the status word. Books in progress come first, then the chosen sort.

**Book.** Slides in from the right over everything, tab bar included. Cover 172×258, title, author,
progress or stars, one main action by status, facts as one line of text, description, notes, tags,
reading history, more by the author. The iPhone edge swipe and the back button close it.

**Stats.** The current year: shelf, books / pages / average rating, pages by month, then rows for pace,
streak, year in review, awards, all charts, then the last finished books.

**Discover, Add book, sign-in.** Same content, new look.

## Non-goals

No server or data changes. No new statistics. No drag-to-reorder of the up-next list. No release: the
owner looks first.

## Constraints

iPhone 12 Pro (390×844) is the main device, also 320 px wide phones, iPad and desktop. Dark and light.
WCAG AA contrast. 44 px touch targets. Reduced motion and reduced transparency. `html` and the top of
the screen must be exactly `--bg`, or iOS shows a seam under the status bar.
