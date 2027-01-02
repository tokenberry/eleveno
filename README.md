# ELEVENO — Home Page

Static implementation of the **Eleveno Home** design from Claude Design.

```
src/pages/*.html            page content — one file per page
src/partials/*.html         header and footer, defined once
src/layouts/base.html       the HTML shell every page is poured into
src/data/nav.json           navigation, defined once
src/data/site.json          address, phone, email and other shared values
build.js                    the build (no dependencies)

index.html                  GENERATED — do not edit by hand
assets/styles.css           all styling (extracted from the design's inline styles)
assets/*.jpg, *.png         web-optimized imagery
design/Eleveno Home.dc.html original design source (canvas format)
design/support.js           Claude Design canvas runtime, for opening the source

src/emails/*.html           newsletter content — one file per campaign
src/layouts/email.html      the email shell every campaign is poured into
emails/*.html               GENERATED — paste into Mailchimp, do not edit by hand
```

## Building

```sh
npm run build     # or: node build.js
```

Requires Node; installs nothing. Rendered HTML is written to the repo root and
committed, so the site can be opened straight off disk and served by GitHub
Pages with no configuration. Files in the root carry a "generated" banner —
edit the matching file under `src/` and rebuild.

The templating is deliberately small: `{{> name}}` includes
`src/partials/name.html`, and `{{var}}` substitutes a value from the page's
meta block or `src/data/site.json`. Each page begins with a
`<!--meta {...}-->` block carrying at least `slug`, `title` and `description`.
Meta values land in HTML verbatim, so write `&amp;` rather than a bare `&`.
The build fails loudly on a missing partial, unknown variable or absent
required meta field, rather than emitting a broken page.

`site.json` also holds `bookingUrl`. A nav entry with `"href": "@booking"`
resolves to it, and pages reach it as `{{bookingUrl}}`, so the booking
destination is defined once and every Book a Court button follows.

**Navigation lives in `src/data/nav.json`.** A nav entry names a `page` slug
and an optional `hash`; the build resolves the href relative to whichever page
is being rendered, so a link to the home page's `#play` anchor stays a bare
fragment on the home page and becomes `index.html#play` everywhere else. Add a
page to that file once and every page's header and footer pick it up.

## The marquee

`site.json` holds the `marquee` keywords. The strip animates one half of a
two-half track and loops, which only reads as continuous while a half is wider
than the viewport — so the build repeats the keyword list until a half clears
any realistic screen. Adding or removing keywords is safe; the repeat count
does the work.

## The calendar

`src/data/events.json` holds the "Now Playing" list on the home page. Each
event carries its day and time, name, sign-up link, button text and whether to
highlight it; they render in the order listed. An event with no link renders
without a button, and an empty list renders a "nothing on right now" row rather
than an empty rule. `/admin` edits this as a drag-to-reorder list.

A one-off event can carry `ends`, its last day as `YYYY-MM-DD` (the home page
promo cards in `site.json` take it too). From the day after, the build leaves
it out, and `assets/nav.js` hides it in the browser on days nobody deploys —
so a finished event never lingers. Weekly programmes leave it off.

The calendar page (`calendar.html`) repeats the same list at the top, then
offers three "start here" routes into the booking system by player level.

## Private events

`src/data/private-events.json` holds the food and beverage packages, the venue
facts, the enhancement lists and the inquiry form's dropdown options.

The inquiry form is a plain HTML form marked `data-netlify="true"`, so Netlify
captures submissions and lists them under Forms — no server, no JavaScript. It
carries a honeypot field for spam and redirects to `thanks.html` on success.

Two things this depends on, both configured in Netlify rather than in code:

- **Form detection must be on** (Project configuration → Forms). Netlify parses
  forms at deploy time, so switching it on only takes effect from the next
  deploy onward — a redeploy is needed before the form is registered at all.
- **Notifications must be added** (Forms → Form notifications). Submissions land
  in the dashboard silently otherwise.

## The menus

`src/data/menu-food.json` and `src/data/menu-drinks.json` hold the two menus,
transcribed from the Paddle Down menu PDF and laid out the way it prints:
white sheets with the logo tab in the corner, gold-outlined and gold-filled
panels, striped rules and a gold strip along the foot. A menu is a list of
`sheets` (the printed pages); a sheet is a list of `rows`; a row is one
full-width block or `{ "cols": [[...], [...]] }` for the two printed columns,
which stack on a phone. Each file's `_comment` lists every option a section
and an item take (box/gold panels, script headings, the draft table, wine
glass/bottle columns, the cooler grid and so on).

Items carry `diet` codes (`veg`, `gf`, `gfa`); the build renders the badges and
the footer's diet key from the same table, so the two cannot disagree. The
cover art (`assets/menu-cover.jpg`) and the corner ball
(`assets/menu-ball.svg`) come from the same PDF. The menu pages load Outfit and
Unbounded through their `fonts` meta, so no other page downloads them.

## The membership season

`src/data/memberships.json` holds everything that changes between seasons —
the season's start and end dates, its label, and each plan's monthly price,
total, and subscription link. Editing that one file and rebuilding updates the
eyebrow, both plan cards, the day counts and both Get Membership buttons.

Prices are prorated: someone joining mid-season pays for the days that are
left, rounded to whole dollars. `pricing.prorate` turns that off, in which case
the full season price shows regardless of the join date.

The day count ("$295 for 8 days starting today") is the one piece of runtime
JavaScript on the site, in `assets/season.js`, loaded only by the membership
page. It has to run in the browser: a number baked in at build time would be
wrong the next day. The markup ships a correct static line ("$295 · June –
August") and the script only replaces it while the season is actually open, so
the page still reads correctly with JavaScript disabled, before the season
opens, and after it closes.

Pages opt into a script with `"script": "name"` in their meta block, which
loads `assets/name.js`. Every other page ships none.

## The newsletter

`src/emails/` holds Mailchimp campaigns, built by the same `node build.js` that
builds the site and poured into `src/layouts/email.html`. Each one renders to
`emails/<slug>.html`.

They are built from the same JSON the pages are — `memberships.json` for the
season and its price, `events.json` for the schedule, `menu-food.json` for the
kitchen, `visit.json` for the hours — so a campaign cannot quote a price the
site has stopped charging. Change the data, rebuild, and both follow.

To send one:

1. `npm run build`, then open `emails/<slug>.html` in a browser to proof it.
2. In Mailchimp, create a campaign and choose **Code your own → Paste in code**.
3. Paste the whole file, and set the subject line from the `subject` in the
   file's meta block. `preheader` is the grey line beside it in the inbox;
   Mailchimp reads it from the markup, so leave its own preview field empty.
4. Send a test to yourself before scheduling.

Each campaign begins with a `<!--meta {...}-->` block carrying `slug`, `subject`
and `preheader`, and the build fails on a missing one — same contract as a page.

**Writing one is not writing a page.** There is no stylesheet (Gmail drops
`<style>` when a subscriber forwards the mail), no flexbox or grid, and no
JavaScript. Layout is nested tables, every rule is an inline `style`, and
spacing between rows is a spacer `<tr>` rather than a margin. Two things the
build checks, because both fail silently in an inbox rather than loudly here:

- **Every URL must be absolute.** A mail client has no origin to resolve
  `menu-food.html` against, so the subscriber gets a dead link. Write
  `{{baseUrl}}menu-food.html`; the build rejects anything that is not
  `https://`, `mailto:`, `tel:` or a Mailchimp merge tag.
- **`*|UNSUB|*` must survive.** It is in the footer of the shell. Mailchimp
  will not send a campaign without it, and the law is not optional either.

Images go through the same Netlify Image CDN the stylesheet uses, sized to twice
the display width for retina and cropped server-side — email has no
`background-size` or `object-fit`, so `emailImage()` in `build.js` takes a ratio
and Netlify does the cropping. The hero needs it: `hero-bar.jpg` carries a run of
dark mesh along the bottom that the site's 120% zoom crops out and a full-frame
email would show as a black band.

Campaigns are published by Netlify along with everything else, so `robots.txt`
disallows `/emails/` — a newsletter must not turn up in search competing with
the real pages. Mailchimp's own `*|ARCHIVE|*` link is the one for subscribers who
want it in a browser.

## How this maps to the design

The design source is a Claude Design canvas file: markup wrapped in `<x-dc>`,
with a `<helmet>` block that `support.js` hoists into `<head>` at render time.
That runtime is authoring scaffolding, so the implementation drops it and
ships plain HTML instead.

Two deliberate changes were made in translation:

**Styles were extracted to a stylesheet.** The design carries every rule in
`style="..."` attributes. Inline styles can't be targeted by media queries, so
they were moved into classes in `assets/styles.css`. Desktop rendering is
unchanged.

**Responsive behavior was added.** The design is a fixed-width desktop artboard
with no media queries and hard-coded multi-column grids. Breakpoints at 1080px,
860px and 520px were added so the page works on tablets and phones; the layout
is pixel-faithful to the design at >=1240px. The nav wraps to a second row on
small screens rather than collapsing into a menu, so no JavaScript is needed.

Also added, none of which alter the design: semantic landmarks and heading
structure, alt text, `:focus-visible` outlines, a `prefers-reduced-motion`
block that stops the marquee and floating animations, intrinsic `width`/`height`
on images to prevent layout shift, `loading="lazy"` below the fold, and page
metadata (title, description, Open Graph).

## Imagery

Source photography from the design bundle was camera/print resolution — about
10MB across six files, including a 5468px JPEG and an 8630px logo displayed at
40px tall. One file, `community-champs.jpg`, was actually a PNG behind a `.jpg`
extension. All were resized and re-encoded for web delivery, bringing the page
to roughly 970KB of imagery.

`hero-net.jpg` was already correctly sized and is the untouched original.

Originals live in the design project, not in this repo.

## Hosting and the admin editor

The site deploys to Netlify. `netlify.toml` sets the build to `node build.js`
and publishes the repo root; nothing is installed at build time.

`/admin` runs Decap CMS, which edits `src/data/memberships.json` through a form
— the season's three months, the pricing rules, and each plan's Get Membership
link — and commits the change back to the branch. That commit triggers a
Netlify rebuild, so the site updates without anyone touching code.

Setting it up on Netlify, once:

1. **Add new site → Import an existing project**, and pick this repo. The build
   command and publish directory come from `netlify.toml`.
2. In the new site, open **Site configuration → Access & identity → OAuth**,
   **Install provider**, choose **GitHub**, and authorise it. This is what lets
   `/admin` sign editors in; without it the editor loads but cannot log in.
3. Visit `https://<site>.netlify.app/admin` and sign in with GitHub. Anyone who
   can push to the repo can edit.

`admin/config.yml` names the branch it writes to (`main`). It must match
Netlify's **production branch**, or an editor's save commits to a branch
Netlify is not watching: the CMS reports success and the site never updates.
If you ever change one, change both.

## Content notes

Copy, pricing and schedule are transcribed verbatim from the design and should
be confirmed against current operations before launch.

Every link now has a real destination — no `href="#"` placeholders remain.
Booking, the three Start Here pathways, memberships and the two bundles go to
PodPlay; gift cards and online ordering go to Toast. The design's About,
Partners and Careers entries were dropped rather than wired, so those pages do
not exist here; anyone reaching `/about` or `/partners` from an old link or a
search result will get a 404 unless a redirect is added.

In the footer's social row only Instagram is a link. Facebook and LinkedIn stay
plain text until those URLs exist — matching the design, which had no links
there at all.
