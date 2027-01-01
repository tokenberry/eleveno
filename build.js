#!/usr/bin/env node
/* Eleveno static site build.
   Sources in src/, rendered HTML written to the repo root.
   No dependencies — run with `node build.js` (or `npm run build`).

   Templating is deliberately tiny:
     {{> name}}   include src/partials/name.html
     {{var}}      substitute a value from the page's meta block or globals
   Navigation is generated from src/data/nav.json so it is defined once and
   every page's links resolve correctly relative to that page. */

const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const SRC = path.join(ROOT, 'src');
const read = p => fs.readFileSync(p, 'utf8');

const nav = JSON.parse(read(path.join(SRC, 'data', 'nav.json')));
const site = JSON.parse(read(path.join(SRC, 'data', 'site.json')));
const memberships = JSON.parse(read(path.join(SRC, 'data', 'memberships.json')));
const calendar = JSON.parse(read(path.join(SRC, 'data', 'events.json')));
const leagues = JSON.parse(read(path.join(SRC, 'data', 'leagues.json')));
const reviews = JSON.parse(read(path.join(SRC, 'data', 'reviews.json')));
const visit = JSON.parse(read(path.join(SRC, 'data', 'visit.json')));
const ask = JSON.parse(read(path.join(SRC, 'data', 'ask.json')));
const events = JSON.parse(read(path.join(SRC, 'data', 'private-events.json')));
const pickleball = JSON.parse(read(path.join(SRC, 'data', 'pickleball.json')));
const estimator = JSON.parse(read(path.join(SRC, 'data', 'estimator.json')));
const partners = JSON.parse(read(path.join(SRC, 'data', 'partners.json')));
const menus = {
  food: JSON.parse(read(path.join(SRC, 'data', 'menu-food.json'))),
  drinks: JSON.parse(read(path.join(SRC, 'data', 'menu-drinks.json'))),
};

/* Resolve a nav entry to an href that works from the page being rendered,
   whether it is opened over http or straight off disk. Same-page entries stay
   bare fragments so the browser scrolls instead of reloading. */
function href(entry, slug) {
  // "@booking" resolves to site.bookingUrl so the destination lives in one place
  if (entry.href === '@booking') return site.bookingUrl;
  if (entry.href) return entry.href;                       // literal / placeholder
  const hash = entry.hash ? '#' + entry.hash : '';
  if (entry.page === slug) return hash || '#top';
  return entry.page + '.html' + hash;
}

/* Program anchors are derived from the program name so the footer links and
   the section ids can never drift apart. */
const slugify = s => String(s).toLowerCase().replace(/&amp;/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function renderPrimaryNav(slug) {
  return nav.primary
    .map(e => {
      const current = e.page === slug && !e.hash ? ' aria-current="page"' : '';
      return `        <a href="${esc(href(e, slug))}"${current}>${e.label}</a>`;
    })
    .join('\n');
}

// The CTA renders outside the link list so the mobile bar can keep it visible
// while the rest of the nav collapses behind the menu button.
function renderNavCta(slug) {
  const c = nav.cta;
  return `<a class="nav__cta" href="${esc(href(c, slug))}">${c.label}</a>`;
}

function renderFooterNav(slug) {
  return nav.footer.map(col => {
    const links = col.links
      .map(e => {
        const current = e.page === slug && !e.hash ? ' aria-current="page"' : '';
        return `<a href="${esc(href(e, slug))}"${current}>${e.label}</a>`;
      })
      .join('');
    return `          <div class="footer__col"><h3>${col.heading}</h3>${links}</div>`;
  }).join('\n');
}

/* Privacy and terms sit in the footer bar beside the copyright, not in the
   link columns — they are obligations, not things we are inviting people to do. */
function renderLegalNav(slug) {
  return nav.legal
    .map(e => {
      const current = e.page === slug ? ' aria-current="page"' : '';
      return `<a href="${esc(href(e, slug))}"${current}>${e.label}</a>`;
    })
    .join(' &bull; ');
}

/* Expand {{> partial}} first (recursively), then {{vars}}. */
function expand(tpl, vars, depth = 0) {
  if (depth > 10) throw new Error('partial include depth exceeded — cycle?');
  const withPartials = tpl.replace(/\{\{>\s*([\w-]+)\s*\}\}/g, (_, name) => {
    const p = path.join(SRC, 'partials', name + '.html');
    if (!fs.existsSync(p)) throw new Error(`missing partial: ${name}`);
    return expand(read(p), vars, depth + 1);
  });
  return withPartials.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (m, key) => {
    const val = key.split('.').reduce((o, k) => (o == null ? undefined : o[k]), vars);
    if (val === undefined) throw new Error(`unknown template variable: {{${key}}}`);
    return val;
  });
}

/* Each page begins with <!--meta { ...json... }-->
   Values are substituted into HTML verbatim, so any & < > " in meta strings
   must already be written as entities (&amp;, &lt;, ...) in the JSON. */
function parsePage(file) {
  const raw = read(file);
  const m = raw.match(/^<!--meta\s*([\s\S]*?)-->\s*/);
  if (!m) throw new Error(`${path.basename(file)} is missing its <!--meta {...}--> block`);
  let meta;
  try { meta = JSON.parse(m[1]); }
  catch (e) { throw new Error(`${path.basename(file)} has invalid meta JSON: ${e.message}`); }
  for (const k of ['slug', 'title', 'description']) {
    if (!meta[k]) throw new Error(`${path.basename(file)} meta is missing "${k}"`);
  }
  return { meta, body: raw.slice(m[0].length) };
}

/* Config is authored as plain text in the CMS, so escape it on the way into
   HTML. Editors type "June – August", not "June &ndash; August". Escaping the
   ampersand is also what makes query-string URLs valid inside an href. */
/* Anything escapeDeep touches is escaped on the way into HTML, so an entity
   written in the JSON gets escaped a second time and ships as literal
   "&amp;amp;". This has bitten three separate data files; fail the build
   instead of finding it in a screenshot. */
function assertNoEntities(name, value, path) {
  path = path || name;
  if (typeof value === 'string') {
    const m = value.match(/&(?:[a-zA-Z][a-zA-Z0-9]+|#\d+|#x[0-9a-fA-F]+);/);
    if (m) {
      throw new Error(
        `${name}: "${m[0]}" at ${path} is an HTML entity in a file that gets escaped.\n` +
        `  Write the character itself (& — é) — the build escapes it for you.`);
    }
    return;
  }
  if (Array.isArray(value)) return value.forEach((v, i) => assertNoEntities(name, v, `${path}[${i}]`));
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) assertNoEntities(name, v, `${path}.${k}`);
  }
}

function escapeDeep(value) {
  if (typeof value === 'string') return esc(value);
  if (Array.isArray(value)) return value.map(escapeDeep);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = escapeDeep(v);
    return out;
  }
  return value;
}

/* Money formats with decimals only when it actually has them: $295, $98.33. */
function money(amount, currency) {
  const n = Number(amount);
  if (!isFinite(n)) throw new Error(`not a number: ${amount}`);
  return currency + (Number.isInteger(n) ? String(n) : n.toFixed(2));
}
/* Expose display strings alongside the raw numbers the page's script needs. */
assertNoEntities('memberships', memberships);
Object.assign(memberships, escapeDeep(memberships));

(function decorate() {
  const cur = memberships.pricing.currency;
  for (const plan of Object.values(memberships.plans)) {
    /* A season plan can be sold as one price with no monthly equivalent.
       Deriving a per-month figure anyway put a "/month" on a card that has no
       monthly option, which reads as a subscription. Absent here means absent
       in the template too: a page still asking for {{...monthly}} fails the
       build rather than printing a price nobody can actually pay. */
    if (plan.monthlyAmount != null) plan.monthly = money(plan.monthlyAmount, cur);
    plan.total = money(plan.totalAmount, cur);
  }
  memberships.pricing.prorateAttr = memberships.pricing.prorate ? 'true' : 'false';
})();

/* Dated events and promo cards carry `ends`, their last day (YYYY-MM-DD).
   Anything whose last day is before today, on the club's clock, is left out of
   the build, so a finished event never ships. Between builds the browser hides
   the same items from their data-ends attribute (assets/nav.js), so the site
   stays current even on a day nobody deploys. */
const TODAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());
function checkEnds(where, items) {
  for (const i of items || []) {
    if (i.ends != null && !/^\d{4}-\d{2}-\d{2}$/.test(i.ends))
      throw new Error(`${where}: "ends" must be YYYY-MM-DD, got "${i.ends}" (${i.title || i.heading})`);
  }
}
const current = i => !i.ends || i.ends >= TODAY;
const endsAttr = i => i.ends ? ` data-ends="${i.ends}"` : '';
checkEnds('events.json', calendar.events);
calendar.events = (calendar.events || []).filter(current);
if (site.promo) {
  checkEnds('site.json promo', site.promo.items);
  site.promo.items = (site.promo.items || []).filter(current);
}

assertNoEntities('events.json', calendar);
Object.assign(calendar, escapeDeep(calendar));
assertNoEntities('reviews', reviews);
Object.assign(reviews, escapeDeep(reviews));
assertNoEntities('visit', visit);
Object.assign(visit, escapeDeep(visit));
assertNoEntities('ask', ask);
Object.assign(ask, escapeDeep(ask));
assertNoEntities('pickleball', pickleball);
Object.assign(pickleball, escapeDeep(pickleball));
assertNoEntities('estimator', estimator);
Object.assign(estimator, escapeDeep(estimator));
assertNoEntities('partners', partners);
Object.assign(partners, escapeDeep(partners));

/* The schedule's time column is a fixed width, so a long "when" wraps onto a
   second line and breaks the alignment down the whole list. Space Mono is
   monospaced, so the character count predicts the width exactly: at 15px each
   glyph advances 9.18px, and the 292px column holds 31 before it spills.
   Failing the build is better than shipping a ragged column nobody notices. */
(function checkScheduleWhen() {
  const CHARS = 31;
  const over = (calendar.events || [])
    .filter(e => [...(e.when || '')].length > CHARS)
    .map(e => `  "${e.when}" is ${[...e.when].length} characters (${e.title})`);
  if (over.length) {
    throw new Error(`schedule "when" too long for the ${CHARS}-character time column:\n`
      + over.join('\n')
      + `\nShorten it, or widen .sched__when in src/styles.css and raise CHARS to match.`);
  }
})();

/* The estimator quotes the same numbers the packages page publishes. Catch a
   drift between the two files at build time rather than in front of a customer. */
(function checkEstimatorPrices() {
  /* The estimator and the private events page publish the same numbers from the
     2026 sales kit. Parse the published strings and hold the two in step, so a
     price can never be changed in one place only. */
  const pub = {};
  for (const grp of events.packages) {
    for (const it of grp.items) {
      const p = String(it.price);
      const perHour = p.match(/\$(\d+)\/pp per hour/);
      if (perHour) { pub[it.name.toLowerCase()] = { pph: Number(perHour[1]) }; continue; }
      const byDur = [...p.matchAll(/\$(\d+)\s*\/\s*(\d)hr/g)];
      if (byDur.length) {
        const rates = {};
        for (const m of byDur) rates[m[2]] = Number(m[1]);
        pub[it.name.toLowerCase()] = { rates };
      }
    }
  }

  for (const opt of estimator.food) {
    const key = opt.label.toLowerCase();
    if (!pub[key] || !pub[key].rates) throw new Error(`estimator food "${opt.label}" has no published per-duration price on the private events page`);
    for (const [hours, rate] of Object.entries(opt.rates)) {
      if (pub[key].rates[hours] !== rate) {
        throw new Error(`price drift: estimator has ${opt.label} at $${rate} for ${hours}hr, the private events page says $${pub[key].rates[hours]}`);
      }
    }
  }

  for (const opt of estimator.beverage) {
    if (opt.pph == null) continue;                 // quoted, nothing to check
    const key = opt.label.toLowerCase();
    if (!pub[key] || pub[key].pph == null) throw new Error(`estimator bar "${opt.label}" has no published hourly price on the private events page`);
    if (pub[key].pph !== opt.pph) {
      throw new Error(`price drift: estimator has ${opt.label} at $${opt.pph}/hr, the private events page says $${pub[key].pph}/hr`);
    }
  }
})();

/* The response-time badge is a promise, so it renders only when both halves are
   filled in — an empty value hides it rather than showing a blank pill. */
function renderAskBadge() {
  if (!ask.badgeValue || !ask.badgeLabel) return '';
  return `        <p class="ask__badge"><span class="ask__badge-v">${ask.badgeValue}</span>` +
         `<span class="ask__badge-l">${ask.badgeLabel}</span></p>`;
}

function renderHours() {
  const list = Array.isArray(visit.hours) ? visit.hours : [];
  if (!list.length) throw new Error('visit.json has no hours');
  return list.map(h => {
    if (!h.days || !h.time) throw new Error('every hours row needs days and time');
    return `            <li><span class="hours__d">${h.days}</span><span class="hours__t">${h.time}</span></li>`;
  }).join('\n');
}

/* Google reviews. The text is quoted verbatim from the reviewer, so it is only
   ever escaped, never reflowed or trimmed. A star row is decorative once the
   rating is in the label, so the glyphs are hidden from assistive tech. */
/* Reviewers write in paragraphs; collapsing them into one block would be a
   silent edit of how they wrote it. Blank line starts a paragraph, a single
   newline is a line break. */
function paragraphs(text) {
  return String(text).trim().split(/\n{2,}/)
    .map(para => `<p>${para.split(/\n/).map(l => l.trim()).join('<br>')}</p>`)
    .join('');
}

function renderReviews() {
  const list = Array.isArray(reviews.items) ? reviews.items : [];
  if (!list.length) throw new Error('reviews.json has no items');
  return list.map(r => {
    const n = Number(r.stars);
    if (!Number.isInteger(n) || n < 1 || n > 5) throw new Error(`review by ${r.name}: stars must be 1-5, got ${r.stars}`);
    if (!r.text || !r.name) throw new Error('every review needs a name and text');
    const stars = '&#9733;'.repeat(n);
    const initial = r.name.trim().charAt(0).toUpperCase();
    const when = r.when ? `<span class="review__when">${r.when}</span>` : '';
    return `          <li class="review">
            <div class="review__head">
              <span class="review__avatar" aria-hidden="true">${initial}</span>
              <span class="review__who"><span class="review__name">${r.name}</span>${when}</span>
            </div>
            <p class="review__stars" role="img" aria-label="${n} out of 5 stars"><span aria-hidden="true">${stars}</span></p>
            <div class="review__textwrap"><blockquote class="review__text">${paragraphs(r.text)}</blockquote></div>
          </li>`;
  }).join('\n');
}

/* The strip scrolls one half of the track and loops, so a half has to be wider
   than the widest screen or the tail leaves a visible gap — the same bug the
   keyword marquee had. Four sets means a half is two sets wide. Only the first
   set is real content; the copies are hidden from assistive tech. */
const REVIEW_SETS = 4;
function renderReviewTrack() {
  const items = renderReviews();
  return Array.from({ length: REVIEW_SETS }, (_, i) =>
    `        <ul class="reviews__set"${i ? ' aria-hidden="true"' : ''}>\n${items}\n        </ul>`
  ).join('\n');
}

/* ---------- partners strip ---------- */

/* Logos are third-party artwork of unknown size, so read the real pixel
   dimensions off the file and write them onto the <img>. Without width/height
   the strip reflows as each logo decodes — nine of them, right above the fold
   of the community band. PNG and SVG cover everything we have; anything else
   ships without the attributes rather than guessing wrong. */
function imageSize(rel) {
  const abs = path.join(ROOT, 'assets', rel);
  if (!fs.existsSync(abs)) throw new Error(`assets/${rel} does not exist`);
  const buf = fs.readFileSync(abs);
  if (buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
  }
  /* JPEG: walk the segment chain to the start-of-frame, which is the only
     place the real pixel dimensions live. */
  if (buf[0] === 0xFF && buf[1] === 0xD8) {
    let i = 2;
    while (i < buf.length - 9) {
      if (buf[i] !== 0xFF) { i++; continue; }
      const m = buf[i + 1];
      /* Standalone markers carry no length field. Treating them as if they did
         reads two bytes of unrelated data as a segment length and walks the
         pointer into the middle of the file — which is how a 2048px photo
         reported itself as 25111x46430. */
      if (m === 0xFF || m === 0x01 || (m >= 0xD0 && m <= 0xD9)) { i += 2; continue; }
      if (m >= 0xC0 && m <= 0xCF && m !== 0xC4 && m !== 0xC8 && m !== 0xCC) {
        return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
      }
      const len = buf.readUInt16BE(i + 2);
      if (len < 2) break;                       // malformed; stop rather than loop
      i += 2 + len;
    }
  }
  /* WebP: a RIFF container whose dimensions live in the VP8 chunk, and the three
     variants store them three different ways. Without this a .webp logo renders
     with no width/height and shifts the row as it decodes. */
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
    const chunk = buf.toString('ascii', 12, 16);
    if (chunk === 'VP8 ') return { w: buf.readUInt16LE(26) & 0x3fff, h: buf.readUInt16LE(28) & 0x3fff };
    if (chunk === 'VP8L') {
      const bits = buf.readUInt32LE(21);
      return { w: (bits & 0x3fff) + 1, h: ((bits >> 14) & 0x3fff) + 1 };
    }
    if (chunk === 'VP8X') return { w: buf.readUIntLE(24, 3) + 1, h: buf.readUIntLE(27, 3) + 1 };
  }
  if (/\.svg$/i.test(rel)) {
    const head = buf.toString('utf8', 0, 2000);
    const box = head.match(/viewBox\s*=\s*["']\s*[-\d.]+\s+[-\d.]+\s+([\d.]+)\s+([\d.]+)/i);
    if (box) return { w: Math.round(+box[1]), h: Math.round(+box[2]) };
  }
  return null;
}
function logoSize(file) { return imageSize(path.join('partners', file)); }

/* A partner with no artwork yet renders as a wordmark rather than a gap, so
   the strip is never waiting on a file to look finished. */
function renderPartners() {
  const list = Array.isArray(partners.items) ? partners.items : [];
  return list.map(p => {
    const inner = p.logo
      ? (function () {
          const size = logoSize(p.logo);
          const dims = size ? ` width="${size.w}" height="${size.h}"` : '';
          return `<img src="assets/partners/${p.logo}" alt="${p.name}" loading="lazy" decoding="async"${dims}>`;
        }())
      : `<span class="plogo__word">${p.name}</span>`;
    const body = p.url
      ? `<a class="plogo__link" href="${p.url}" rel="noopener noreferrer">${inner}</a>`
      : inner;
    const kind = p.logo ? '' : ' plogo--word';
    return `        <li class="plogo${kind}">${body}</li>`;
  }).join('\n');
}

/* Two partners in a strip sized for nine reads like something failed to load.
   Fewer logos get a bigger box so the row still carries the width. */
function partnersMod() {
  const n = (partners.items || []).length;
  return n && n <= 4 ? ' plogos--few' : '';
}

/* The "Now Playing" rows. Authored in src/data/events.json so events can be
   added and removed without touching markup. */
function schedRow(e) {
  const feature = e.featured ? ' sched__row--feature' : '';
  const ctaClass = e.featured ? 'sched__cta sched__cta--gold' : 'sched__cta';
  const star = e.featured ? ' <span>&#9733;</span>' : '';
  const label = (e.ctaLabel || 'Sign Up').toUpperCase();
  // an event with no link yet still renders, just without a button
  const cta = e.url ? `\n          <a class="${ctaClass}" href="${e.url}">${label}</a>` : '';
  return `        <div class="sched__row${feature}"${endsAttr(e)}>\n` +
         `          <span class="sched__when">${e.when}</span>\n` +
         `          <span class="sched__what">${e.title}</span>` +
         `${cta}\n        </div>`;
}

assertNoEntities('leagues', leagues);
Object.assign(leagues, escapeDeep(leagues));

/* The leagues page lists every event in the Leagues category, grouped by its
   `group` in the order the groups first appear. `showLeagues: false` in
   leagues.json swaps the cards for a short note between seasons. */
function renderLeagues() {
  if (leagues.showLeagues === false) return `        <p class="lgempty">${leagues.soonText}</p>`;
  const list = (calendar.events || []).filter(e => e.category === 'Leagues');
  if (!list.length) return `        <p class="lgempty">New league seasons are being set up. <a href="${leagues.allLeaguesUrl}">See leagues on the app &rarr;</a></p>`;
  const groups = [...new Set(list.map(e => e.group || 'Leagues'))];
  return groups.map(g => `        <section class="lggroup" aria-label="${g}">
          <h3 class="lggroup__h">${g}</h3>
          <div class="lgcards">
${list.filter(e => (e.group || 'Leagues') === g).map(e => {
    const [day, ...time] = String(e.when).split('·').map(x => x.trim());
    const cta = e.url ? `
              <a class="lgcard__cta" href="${e.url}">${e.ctaLabel || 'Sign Up'} &rarr;</a>` : '';
    return `            <article class="lgcard"${endsAttr(e)}>
              <p class="lgcard__day">${day}</p>
              <h4 class="lgcard__name">${e.title}</h4>
              <p class="lgcard__time">${time.join(' · ')}</p>${cta}
            </article>`;
  }).join('\n')}
          </div>
        </section>`).join('\n');
}

function renderCorporate() {
  const c = leagues.corporate;
  const size = imageSize(c.photo);
  return `      <div class="corp__frame">
        <img class="corp__img" src="assets/${c.photo}" alt="${c.photoAlt}" width="${size.w}" height="${size.h}" loading="lazy" decoding="async">
        <div class="corp__copy">
          <h2 id="corporate-h">${c.heading}</h2>
${c.paragraphs.map(p => `          <p>${p}</p>`).join('\n')}
          <a class="corp__cta" href="${c.ctaPage}"><span aria-hidden="true"></span>${c.ctaLabel}</a>
        </div>
      </div>`;
}

function emptyRow() {
  return '        <div class="sched__row sched__row--empty">\n' +
         '          <span class="sched__what">Nothing on the calendar right now — check back soon.</span>\n' +
         '        </div>';
}

/* The home page carries a short spread, not the whole programme — the section
   says "this week" and links to the calendar for the rest. */
function renderEvents() {
  const list = (calendar.events || []).filter(e => e.home);
  return list.length ? list.map(schedRow).join('\n') : emptyRow();
}

/* The calendar page shows everything, grouped. Twenty-six rows in one list is a
   wall, so each category is its own panel and the chips above show one at a
   time. Every row stays in the markup either way: the filtering is a class on
   the wrapper, so with no JavaScript all six panels are simply visible. */
function renderCalendar() {
  const list = calendar.events || [];
  if (!list.length) return emptyRow();
  const order = calendar.categoryOrder || [];
  const cats = order.filter(c => list.some(e => e.category === c))
    .concat([...new Set(list.map(e => e.category))].filter(c => !order.includes(c)));

  const chips = ['        <div class="calfilter" id="calfilter" hidden>',
    `          <button class="calchip is-on" type="button" data-cat="all">All <span>${list.length}</span></button>`]
    .concat(cats.map(c => {
      const n = list.filter(e => e.category === c).length;
      return `          <button class="calchip" type="button" data-cat="${slugify(c)}">${c} <span>${n}</span></button>`;
    }))
    .concat('        </div>').join('\n');

  const groups = cats.map(c => {
    const rows = list.filter(e => e.category === c).map(schedRow).join('\n');
    return `        <section class="calgroup" data-cat="${slugify(c)}" aria-labelledby="cal-${slugify(c)}">\n` +
           `          <h3 class="calgroup__h" id="cal-${slugify(c)}">${c}</h3>\n` +
           `          <div class="sched">\n${rows}\n          </div>\n        </section>`;
  }).join('\n');

  return chips + '\n' + `        <div class="calgroups" id="calgroups">\n${groups}\n        </div>`;
}


for (const k of Object.keys(menus)) { assertNoEntities(`menu-${k}`, menus[k]); menus[k] = escapeDeep(menus[k]); }
assertNoEntities('private-events', events);
Object.assign(events, escapeDeep(events));

const DIET = {
  veg:   ['V',  'vegetarian'],
  vegan: ['VE', 'vegan'],
  gf:    ['GF', 'gluten-free'],
  gfa:   ['GFA','gluten-free available'],
  ht:    ['✓', 'Healthy Truth — plant based'],
};

/* The menus are laid out the way the printed Paddle Down menu is: a menu is a
   list of `sheets` (the printed pages), a sheet is a list of `rows`, and a row
   is either one full-width block or `{ cols: [[...], [...]] }` for the two
   printed columns, which stack on a phone. A block is a section, a `rule`
   (the gold stripe or dash between sections) or a `feature` (a handwritten
   title beside a short list — the Wing Bar, The Bar). The data files'
   _comment fields list every option a section and an item take. */

/* Every item on a menu, wherever it sits, for the legend and the checks. */
function menuItems(menu) {
  const blocks = menu.sheets.flatMap(s => s.rows.flatMap(r => r.cols ? r.cols.flat() : [r]));
  return blocks.flatMap(b => [...(b.items || []), ...(b.groups || []).flatMap(g => g.items || [])]);
}

function renderMenu(menu) {
  const badges = d => (d || []).map(code => {
    const b = DIET[code];
    if (!b) throw new Error(`unknown diet code: ${code}`);
    return ` <span class="mdiet" title="${b[1]}" aria-label="${b[1]}">${b[0]}</span>`;
  }).join('');
  const price = p => p ? `<span class="mi__price">${p}</span>` : '';

  /* The ball in its gold corner brackets, pinned to the corner of the boxed
     and gold sections as on the printed menu. Decorative, so no alt text. */
  const ball = '<img class="msec__ball" src="assets/menu-ball.svg" alt="" width="64" height="64">';

  const item = (i, sec) => {
    const detail = i.detail ? ` <span class="mi__detail">${i.detail}</span>` : '';
    const pill = i.badge ? ` <span class="mbadge">${i.badge}</span>` : '';
    const right = sec.columns
      ? `<span class="mi__prices">${i.prices.map(p => `<span>${p}</span>`).join('')}</span>`
      : price(i.price);
    const desc = i.desc ? `\n            <p class="mi__desc">${i.desc}</p>` : '';
    return `          <li class="mi">
            <p class="mi__top"><span class="mi__name">${i.name}${detail}${badges(i.diet)}${pill}</span>${right}</p>${desc}
          </li>`;
  };
  const list = (items, sec, cls) =>
    `        <ul class="mlist${cls ? ' mlist--' + cls : ''}">\n${items.map(i => item(i, sec)).join('\n')}\n        </ul>`;

  /* The draft list: number, beer, style, tasting note, in four columns. */
  const draft = items => `        <ol class="mdraft">\n${items.map((i, n) => `          <li class="mdraft__row">
            <span class="mdraft__n" aria-hidden="true">${n + 1}</span>
            <span class="mdraft__name">${i.name}</span>
            <span class="mdraft__meta">${i.meta || ''}</span>
            <span class="mdraft__desc">${i.desc || ''}</span>
          </li>`).join('\n')}\n        </ol>`;

  const rows = items => `<ul class="mrows">${items.map(i =>
    `<li><span>${i.name}</span>${price(i.price)}</li>`).join('')}</ul>`;

  const section = sec => {
    const style = sec.style ? ` msec--${sec.style}` : '';
    const head = [
      `<h2 class="msec__h${sec.script ? ' msec__h--script' : ''}">${sec.name}</h2>`,
      sec.subtitle ? `<span class="msec__sub">${sec.subtitle}</span>` : '',
      sec.tag ? `<span class="msec__tag">${sec.tag}</span>` : '',
      sec.aside ? `<span class="msec__aside">${sec.aside}</span>` : '',
      sec.columns ? `<span class="msec__cols" aria-hidden="true">${sec.columns.map(c => `<span>${c}</span>`).join('')}</span>` : '',
    ].join('');
    const out = [];
    if (sec.style === 'box' || sec.style === 'gold') out.push(`        ${ball}`);
    out.push(`        <div class="msec__head">${head}</div>`);
    if (sec.lead) out.push(`        <p class="msec__lead">${sec.lead}</p>`);
    if (sec.layout === 'table') out.push(draft(sec.items));
    else if (sec.layout === 'grid') {
      out.push(`        <div class="mgrid">\n${sec.groups.map(g =>
        `          <div><p class="mgroup">${g.name}</p>${rows(g.items)}</div>`).join('\n')}\n        </div>`);
    } else if (sec.layout === 'pairs') out.push(`        <div class="mpairs">${rows(sec.items)}</div>`);
    else {
      /* Price columns (glass, bottle) read across a ruled line, as compact does. */
      const cls = sec.layout || (sec.columns ? 'compact' : '');
      if (sec.items) out.push(list(sec.items, sec, cls));
      for (const g of sec.groups || []) {
        out.push(`        <p class="mgroup">${g.name}</p>`);
        out.push(list(g.items, sec, cls));
      }
    }
    if (sec.footnote) {
      const label = sec.footnoteLabel ? `<b>${sec.footnoteLabel}</b> ` : '';
      out.push(`        <p class="msec__foot">${label}${sec.footnote}</p>`);
    }
    return `      <section class="msec${style}">\n${out.join('\n')}\n      </section>`;
  };

  const feature = f => {
    const foot = f.footnote ? `\n          <p class="mfeat__foot">${f.footnote}</p>` : '';
    const link = f.link ? `\n          <a class="mfeat__link" href="${f.link}">See the bar list</a>` : '';
    return `      <section class="mfeat">
        <h2 class="mfeat__h">${f.feature}</h2>
        <div class="mfeat__body">
${list(f.items, f)}${foot}${link}
        </div>
      </section>`;
  };

  const block = b => {
    if (b.rule) {
      if (!['stripe', 'dash'].includes(b.rule)) throw new Error(`unknown menu rule: ${b.rule}`);
      return `      <hr class="mrule mrule--${b.rule}">`;
    }
    return b.feature ? feature(b) : section(b);
  };

  const footer = f => {
    if (!f) return '';
    const lines = [];
    if (f.legend) lines.push(`<p>${renderLegend(menu)}</p>`);
    for (const l of f.lines || []) lines.push(`<p>${l}</p>`);
    return `    <footer class="msheet__foot">
      ${f.tag ? `<span class="msheet__tag">${f.tag}</span>` : ''}<p class="msheet__script">${f.script}</p>
      <div class="msheet__lines">${lines.join('')}</div>${f.price ? `\n      <span class="msheet__price">${f.price}</span>` : ''}
    </footer>`;
  };

  return menu.sheets.map(sheet => {
    const head = sheet.title
      ? `    <div class="msheet__head"><p class="msheet__title">${sheet.title}</p>${sheet.eyebrow ? `<p class="msheet__eyebrow">${sheet.eyebrow}</p>` : ''}</div>\n`
      : '';
    const body = sheet.rows.map(r => r.cols
      ? `    <div class="msheet__cols">\n${r.cols.map(c => `     <div class="msheet__col">\n${c.map(block).join('\n')}\n     </div>`).join('\n')}\n    </div>`
      : block(r)).join('\n');
    return `  <article class="msheet${sheet.title ? '' : ' msheet--untitled'}">
    <div class="msheet__tab"><img src="assets/logo-white.png" alt="ELEVENO Pickleball" width="900" height="345" loading="lazy"><p>Paddle Down · Bar &amp; Grill</p></div>
${head}${body}
${footer(sheet.footer)}
  </article>`;
  }).join('\n\n');
}

/* The diet key, set as the printed footer has it ("V vegetarian · GF
   gluten-free"). It lists only the codes the menu actually uses, in DIET
   declaration order, so editing the menu never leaves a stale key behind. */
function renderLegend(menu) {
  const used = new Set(menuItems(menu).flatMap(i => i.diet || []));
  for (const c of used) if (!DIET[c]) throw new Error(`unknown diet code: ${c}`);
  return Object.keys(DIET).filter(c => used.has(c))
    .map(c => `<b>${DIET[c][0]}</b> ${DIET[c][1]}`).join(' · ');
}

/* --- pickleball page fragments --- */
/* Programs deliberately carry no times or prices: the booking system owns
   those, and a second copy here would drift out of date within a season. */
/* Anything leaving eleveno.com gets rel="noopener noreferrer": the tournament
   entries live on pickleballtournaments.com. */
function progLink(l) {
  if (!l.url) {
    return `              <span class="prog__info"><b>${l.label}</b> ${l.note}</span>`;
  }
  const offsite = !/^https?:\/\/(eleveno\.com|[\w.-]*\.?eleveno\.podplay\.app)/.test(l.url);
  const rel = offsite ? ' rel="noopener noreferrer"' : '';
  return `              <a class="prog__btn" href="${l.url}"${rel}>${l.label} &rarr;</a>`;
}

function renderPrograms() {
  return pickleball.programs.map((p, i) => {
    /* One call to action, or a row of them. A program with several events has
       nothing sensible to put in a single button. */
    const actions = p.links
      ? `            <div class="prog__btns">\n${p.links.map(progLink).join('\n')}\n            </div>`
      : `            <a class="prog__cta" href="${p.ctaUrl}">${p.ctaLabel} &rarr;</a>`;
    return `        <article class="prog" id="${slugify(p.name)}">
          <p class="prog__n" aria-hidden="true">${String(i + 1).padStart(2, '0')}</p>
          <div class="prog__body">
            <h3>${p.name}</h3>
            <p class="prog__lead">${p.lead}</p>
            <p class="prog__text">${p.body}</p>
${actions}
          </div>
        </article>`;
  }).join('\n');
}
/* A coach with no headshot yet renders without one rather than leaving a hole,
   so someone can go up before their photo is taken. Dimensions come off the
   file; the three we have are 0.67 and 0.87, and a hardcoded pair would be
   wrong for at least one of them. */
/* A full-bleed pair between two content sections — a breath, not a gallery, so
   it carries no captions. The photos are described rather than hidden: they
   show the courts and the gear, which is worth having if you cannot see them. */
function renderStrip() {
  return (pickleball.strip || []).map(x => {
    const size = imageSize(x.photo);
    return `      <img class="pstrip__img" src="assets/${x.photo}" alt="${x.alt}"`
      + ` width="${size.w}" height="${size.h}" loading="lazy" decoding="async">`;
  }).join('\n');
}

function renderCoaches() {
  return pickleball.coaches.map(c => {
    let photo = '';
    if (c.photo) {
      const s = imageSize(path.join('coaches', c.photo));
      const focus = c.focus ? ` style="object-position:${c.focus}"` : '';
      photo = `            <div class="coach__photo">\n`
        + `              <img src="assets/coaches/${c.photo}" alt="${c.name}"`
        + ` width="${s.w}" height="${s.h}"${focus} loading="lazy" decoding="async">\n`
        + `            </div>\n`;
    }
    return `          <article class="coach">\n${photo}`
      + `            <div class="coach__body">\n`
      + `              <p class="coach__name">${c.name}</p>\n`
      + `              <p class="coach__spec"><span>Specializes in</span> ${c.specialty}</p>\n`
      + `              <a class="coach__cta" href="${pickleball.lessonsUrl}">Book a lesson &rarr;</a>\n`
      + `            </div>\n          </article>`;
  }).join('\n');
}
function renderFaqs() {
  return pickleball.faqs.map(f => `          <div class="faq">
            <h3 class="faq__q">${f.q}</h3>
            ${paragraphs(f.a).replace(/\n/g, '\n            ')}
          </div>`).join('\n');
}
function renderEtiquette() {
  return pickleball.etiquette.map((e, i) => `          <article class="etq">
            <p class="etq__n" aria-hidden="true">${i + 1}</p>
            <h3>${e.name}</h3>
            <p>${e.body}</p>
          </article>`).join('\n');
}

/* The fall perks arrive as two named groups rather than one list, so the card
   mirrors the flyer: pickleball on one side, food and drink on the other. */
/* Dated banners, rendered only while site.json carries a promo block. Taking
   one down is deleting its item; taking the band down is deleting the block.
   Either way there is no markup to find, and nothing left behind advertising
   a date that has passed. */
/* Live countdown in the home page hero, driven by site.heroCountdown. The
   numbers are filled in at build time so it reads sensibly with JavaScript
   off; assets/home.js ticks them every second and swaps in liveText once the
   moment arrives. Past its `ends` day the build leaves it out and nav.js hides
   it, like any other dated item. */
function renderHeroCountdown() {
  const c = site.heroCountdown;
  if (!c) return '';
  const at = new Date(c.at);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?([+-]\d{2}:\d{2}|Z)$/.test(c.at || '') || isNaN(at))
    throw new Error(`site.json heroCountdown: "at" must be an ISO date-time with offset, e.g. 2026-12-04T19:00:00-05:00`);
  checkEnds('site.json heroCountdown', [c]);
  if (!current(c)) return '';
  const left = Math.max(0, Math.floor((at - Date.now()) / 1000));
  const parts = [['d', 'Days', Math.floor(left / 86400)], ['h', 'Hrs', Math.floor(left % 86400 / 3600)],
                 ['m', 'Min', Math.floor(left % 3600 / 60)], ['s', 'Sec', left % 60]];
  const units = parts.map(([k, label, n]) =>
    `          <span class="countdown__unit"><span class="countdown__n" data-cd="${k}">${String(n).padStart(2, '0')}</span><span class="countdown__l">${label}</span></span>`).join('\n');
  return `      <aside class="countdown"${endsAttr(c)} aria-labelledby="countdown-h">
        <p class="countdown__eyebrow" id="countdown-h">${c.eyebrow}</p>
        <p class="countdown__when">${c.when}</p>
        <div class="countdown__tiles" data-countdown="${c.at}" data-live-text="${c.liveText || ''}" role="timer" aria-label="Time until the ${c.eyebrow}">
${units}
        </div>${c.ctaUrl ? `\n        <a class="countdown__cta" href="${c.ctaUrl}">${c.ctaLabel || 'RSVP'} &rarr;</a>` : ''}
      </aside>
`;
}

function renderPromo() {
  const p = site.promo;
  if (!p || !(p.items || []).length) return '';
  const card = i => {
    const size = imageSize(i.image);
    return `        <article class="promo__card"${endsAttr(i)}>
          <a class="promo__art" href="${i.ctaUrl}">
            <img src="assets/${i.image}" alt="${i.imageAlt}" width="${size.w}" height="${size.h}" loading="lazy" decoding="async">
          </a>
          <div class="promo__copy">
            <h3>${i.heading}</h3>
            <p class="promo__body">${i.body}</p>
            <a class="btn btn--gold" href="${i.ctaUrl}">${i.ctaLabel} &rarr;</a>
          </div>
        </article>`;
  };
  return `  <section class="promo" aria-labelledby="promo-h">
    <div class="shell">
      <div class="section-head">
        <p class="eyebrow eyebrow--gold">${p.eyebrow}</p>
        <h2 id="promo-h">What&#39;s on</h2>
      </div>
      <div class="promo__grid${p.items.length === 1 ? ' promo__grid--one' : ''}">
${p.items.map(card).join('\n')}
      </div>${p.note ? `\n      <p class="promo__note">${p.note}</p>` : ''}
    </div>
  </section>

`;
}

/* Modal promotion, driven entirely by site.popup. A page gets one only if its
   slug is listed there, and it ships closed: the UA stylesheet hides a <dialog>
   that has no [open], so with JS off nothing appears and nothing has to be
   hidden by hand. The dismissal window and the delay ride on data- attributes
   so they stay editable in site.json rather than in the script. */
function renderPopup(meta) {
  const p = site.popup;
  if (!p || !(p.pages || []).includes(meta.slug)) return '';
  const size = imageSize(p.image);
  /* The artwork twinkles, and a prefers-reduced-motion query inside an SVG is
     ignored once that SVG is an <img>. The page can evaluate the preference
     though, so a <picture> hands those visitors a still cut of the same
     drawing. Named off the image rather than configured: the pair is a
     property of the file, not a choice site.json should have to make. */
  const still = p.image.replace(/\.svg$/, '-still.svg');
  if (!fs.existsSync(path.join(ROOT, 'assets', still)))
    throw new Error(`popup image "${p.image}" has no still companion at assets/${still}`);
  const note = p.footnoteLead
    ? `\n      <p class="popup__note">${p.footnoteLead} <a href="tel:${site.phoneHref}">${site.phone}</a></p>`
    : '';
  return `<dialog class="popup" aria-labelledby="popup-h" data-popup-id="${p.id}" data-popup-delay="${p.delayMs}" data-popup-days="${p.dismissDays}">
  <div class="popup__inner">
    <form method="dialog">
      <button class="popup__x" value="close" aria-label="Close">&times;</button>
    </form>
    <picture class="popup__pic">
      <source srcset="assets/${still}" media="(prefers-reduced-motion: reduce)" type="image/svg+xml">
      <img class="popup__art" src="assets/${p.image}" alt="" width="${size.w}" height="${size.h}">
    </picture>
    <div class="popup__stripe" aria-hidden="true"></div>
    <div class="popup__body">
      <p class="eyebrow eyebrow--gold">${p.eyebrow}</p>
      <h2 id="popup-h">${p.heading}</h2>
      <p class="popup__lead">${p.body}</p>
      <a class="btn btn--gold popup__cta" href="${p.ctaUrl}">${p.ctaLabel} &rarr;</a>${note}
    </div>
  </div>
</dialog>
`;
}

function renderPlanPerks(plan) {
  return plan.perkGroups.map(g => `            <section class="perkgrp">
              <h4>${g.name}</h4>
              <ul>
${g.items.map(i => `                <li><span>${i.new ? '<b class="perk-new">New</b> ' : ''}${i.t}</span>${i.d ? `<small>${i.d}</small>` : ''}</li>`).join('\n')}
              </ul>
            </section>`).join('\n');
}

/* The membership FAQ, set like the pickleball page's. */
function renderMembershipFaqs() {
  return (memberships.faqs || []).map(f => `          <div class="faq">
            <h3 class="faq__q">${f.q}</h3>
            ${paragraphs(f.a)}
          </div>`).join('\n');
}

/* The plan's Get Membership button. Until the season's signup link exists in
   the booking system, `subscribeUrl` stays empty and the button calls the
   front desk instead, rather than pointing at a checkout for another offer. */
function renderPlanCta(plan) {
  return plan.subscribeUrl
    ? `<a class="plan__cta" href="${plan.subscribeUrl}">Get Membership</a>
          <p class="plan__alt">Or join at the front desk, ${site.addressLine1}, or call <a href="tel:${site.phoneHref}">${site.phone}</a>.</p>`
    : `<a class="plan__cta" href="tel:${site.phoneHref}">Call ${site.phone} to join</a>
          <p class="plan__alt">Or join at the front desk, ${site.addressLine1}.</p>`;
}

/* Virtual Credit Deals. The bonus and the per-session price are worked out
   here, never typed, and a deal that gives nothing extra fails the build. */
const usd = n => '$' + n.toLocaleString('en-US');
function creditDeals() {
  return (memberships.credits.deals || []).filter(x => x.show !== false);
}
/* What a deal gets you and what that is worth, derived once. Shared with the
   email build below: the page and the newsletter quote the same deals, so they
   had better work the numbers out the same way. */
function creditDealFacts(x) {
  if (x.sessions) {
    const per = x.price / x.sessions;
    return {
      get: `${x.sessions} open play sessions`,
      tag: `${usd(Math.round(per * 100) / 100)} a session`,
    };
  }
  const bonus = x.value - x.price;
  if (!(bonus > 0)) throw new Error(`credit deal "${x.name}": ${usd(x.price)} for ${usd(x.value)} gives no bonus`);
  return { get: `${usd(x.value)} in credits`, tag: `${usd(bonus)} free` };
}
function renderCredits() {
  return creditDeals().map(x => {
    const { get, tag } = creditDealFacts(x);
    const cta = x.cta === 'contact'
      ? `<a class="deal__cta" href="mailto:${site.email}?subject=Corporate%20credits">Contact us</a>`
      : `<a class="deal__cta" href="${site.orderingUrl}">Buy now</a>`;
    return `        <article class="deal">
          <p class="deal__tag">${tag}</p>
          <h3>${x.name}</h3>
          <p class="deal__price">${usd(x.price)}</p>
          <p class="deal__get">gets you ${get}</p>
          <p class="deal__body">${x.body}</p>
          <p class="deal__covers"><b>Covers</b> ${x.covers}</p>
          ${cta}
        </article>`;
  }).join('\n');
}

/* --- estimator fragments ---
   Every control is rendered up front, all four steps at once. The script hides
   the steps you are not on; with no script the whole form is simply visible and
   still submits. Netlify parses the built HTML for fields, so they must all be
   present at build time regardless. */
function estCards(list, name, cls) {
  return list.map((o, i) => `            <label class="${cls}">
              <input type="radio" name="${name}" value="${o.value}"${o.minGuests ? ` data-min="${o.minGuests}"` : ''}${o.hours ? ` data-hours="${o.hours}"` : ''}${i === 0 ? ' checked' : ''}>
              <span>${o.label}${o.desc ? `<small>${o.desc}</small>` : ''}</span>
            </label>`).join('\n');
}
function estChecks(list, name) {
  return list.map(o => {
    /* An add-on may open a panel of its own (swag does). Marking the control
       here rather than matching on its label keeps the wiring in the data. */
    const ex = o.expands ? ` data-expands="${o.expands}"` : '';
    const label = `            <label class="echk">
              <input type="checkbox" name="${name}" value="${o.value || o}"${ex}>
              <span>${o.label || o}</span>
            </label>`;
    return o.expands ? label + '\n' + renderSwagPanel() : label;
  }).join('\n');
}

/* The swag panel captures what goes in the bag, not what it costs — it is
   quoted like every other add-on and feeds nothing into the total. Rendered
   inline and visible with no JavaScript; the script hides it until the parent
   box is ticked. Custom Ink pay to be here, so their mark is part of the panel
   rather than a footnote under it. */
function renderSwagPanel() {
  const s = estimator.swag;
  const rows = s.items.map(i => `                <label class="eswag__row">
                  <input type="checkbox" name="swag" value="${i.value}">
                  <span class="eswag__name">${i.label}</span>
                </label>`).join('\n');
  const by = s.poweredBy;
  return `            <div class="eswag" id="e-swag-panel">
              <p class="eswag__h">${s.heading}</p>
              <p class="eswag__note">${s.note}</p>
              <div class="eswag__rows">
${rows}
              </div>
              <p class="eswag__by">
                <span>${by.label}</span>
                <img src="assets/partners/${by.logo}" alt="${by.name}" width="490" height="182" loading="lazy" decoding="async">
              </p>
            </div>`;
}
/* Food is priced per person by duration, the bar per person per hour, so the
   card carries a rate per duration (data-pp2, data-pp3 …) or one hourly rate.
   A duration the kit does not publish simply has no attribute, and the script
   quotes rather than inventing a number. The visible price shows the shortest
   booking so the card has something concrete on it; the live figure in the
   sidebar is what actually reflects their choices. */
function estPkgCards(list, name) {
  return list.map((o, i) => {
    let attrs = '', price;
    if (o.rates) {
      attrs = Object.entries(o.rates).map(([h, v]) => ` data-pp${h}="${v}"`).join('');
      /* "from" because this is the shortest booking's rate — with JavaScript on,
         the script rewrites it to the rate for the duration they actually chose. */
      const low = Math.min(...Object.values(o.rates));
      price = `from $${low}<small>/pp</small>`;
    } else if (o.pph != null) {
      attrs = ` data-pph="${o.pph}"`;
      price = `$${o.pph}<small>/pp/hr</small>`;
    } else {
      price = 'On inquiry';
    }
    return `            <label class="epkg${o.popular ? ' epkg--popular' : ''}">
              <input type="radio" name="${name}" value="${o.value}"${attrs}${i === 0 ? ' checked' : ''}>
              <span class="epkg__body">
                <span class="epkg__name">${o.label}</span>
                <span class="epkg__desc">${o.desc}</span>
              </span>
              <span class="epkg__price">${price}</span>
            </label>`;
  }).join('\n');
}
function renderAddonGroups() {
  return estimator.addonGroups.map(g => `          <div class="eaddg">
            <p class="eaddg__h">${g.name}</p>
${estChecks(g.items, 'addons')}
          </div>`).join('\n');
}
function renderReceive() {
  return estimator.receive.map(r => `            <li><strong>${r.name}</strong><span>${r.body}</span></li>`).join('\n');
}
function renderStepDots() {
  return estimator.steps.map((s, i) => `          <li data-step="${i}"><span>${i + 1}</span>${s.label}</li>`).join('\n');
}

/* --- private events page fragments --- */

/* The page rebuilt from the 2026 sales kit mockups. Every list below is data,
   so copy and photos change in private-events.json rather than in markup. */
function peNav(active) {
  return events.nav.map(n => {
    const on = n.hash === active ? ' pestep--on' : '';
    return `        <a class="pestep${on}" href="#${n.hash}"><b>${n.n}</b> ${n.label}</a>`;
  }).join('\n');
}
function pePillars() {
  return events.hero.pillars.map(x => `          <article class="pepillar pepillar--${x.tone}">
            <h3>${x.name}</h3>
            <p>${x.body}</p>
          </article>`).join('\n');
}
function peStats() {
  return events.hero.stats.map(x => `          <p class="pestat"><span class="pestat__n pestat__n--${x.tone}">${x.n}</span><span class="pestat__l">${x.l}</span></p>`).join('\n');
}
function peSteps() {
  return events.steps.items.map((x, i) => `          <article class="pecard${i === 0 ? ' pecard--on' : ''}">
            <span class="pecard__n" aria-hidden="true">${i + 1}</span>
            <p class="pecard__label">${x.label}</p>
            <h3>${x.name}</h3>
          </article>`).join('\n');
}
function pePerfectFor() {
  return events.steps.perfectFor.map(x => `          <li>${x}</li>`).join('\n');
}
function peTiers() {
  return events.foodSection.tiers.map(t => {
    const size = imageSize(t.photo);
    return `        <article class="petier${t.popular ? ' petier--popular' : ''}">
          ${t.popular ? '<span class="petier__flag">Most Popular</span>\n          ' : ''}<img class="petier__img" src="assets/${t.photo}" alt="" width="${size.w}" height="${size.h}" loading="lazy" decoding="async">
          <div class="petier__body">
            <h3>${t.name}</h3>
            <p class="petier__desc">${t.body}</p>
            <p class="petier__price"><span class="petier__n petier__n--${t.tone}">${t.two}</span></p>
            <p class="petier__dur">2HR &middot; <b>${t.three}</b> / 3HR</p>
          </div>
        </article>`;
  }).join('\n');
}
function peGallery() {
  const g = events.gallery;
  const f = imageSize(g.feature.photo);
  const feature = `        <figure class="peshot peshot--feature">
          <img src="assets/${g.feature.photo}" alt="${g.feature.alt}" width="${f.w}" height="${f.h}" loading="lazy" decoding="async">
          <figcaption>
            <h3>${g.feature.tag}</h3>
            <p>${g.feature.body}</p>
          </figcaption>
        </figure>`;
  const tiles = g.tiles.map(t => {
    const s = imageSize(t.photo);
    return `        <figure class="peshot">
          <img src="assets/${t.photo}" alt="${t.alt}" width="${s.w}" height="${s.h}" loading="lazy" decoding="async">
          <figcaption class="peshot__tag peshot__tag--${t.tone}">${t.tag}</figcaption>
        </figure>`;
  }).join('\n');
  return feature + '\n' + tiles;
}


/* The narrative sections below are generalised from a client proposal: they
   describe the shape of an evening and carry no prices, so they can never
   contradict the package list or the estimator. */
function renderActs() {
  return events.evening.acts.map((a, i) => `        <article class="act">
          <p class="act__n" aria-hidden="true">${String(i + 1).padStart(2, '0')}</p>
          <div>
            <p class="act__label">${a.label}</p>
            <h3>${a.name}</h3>
            <p>${a.body}</p>
          </div>
        </article>`).join('\n');
}
function renderRunOfShow() {
  return events.runOfShow.rows.map(r => `          <li class="ros">
            <p class="ros__when">${r.when}</p>
            <div><h3>${r.name}</h3><p>${r.body}</p></div>
          </li>`).join('\n');
}
function renderSampleMenu() {
  return events.sampleMenu.parts.map(part => `        <article class="smenu">
          <h3>${part.name}</h3>
          <p class="smenu__when">${part.when}</p>
${part.groups.map(g => `          <p class="smenu__group">${g.name}</p>
          <ul class="smenu__list">
${g.items.map(i => `            <li>${i}</li>`).join('\n')}
          </ul>`).join('\n')}
        </article>`).join('\n');
}
function renderSpace() {
  return events.space.items.map(i => `        <article class="spc">
          <h3>${i.name}</h3>
          <p>${i.body}</p>
        </article>`).join('\n');
}
function renderSwag() {
  return events.swag.items.map((i, n) => `        <article class="swag">
          <p class="swag__n" aria-hidden="true">${String(n + 1).padStart(2, '0')}</p>
          <h3>${i.name}</h3>
          <p>${i.body}</p>
          ${i.price ? `<p class="swag__price">${i.price} <span>per guest</span></p>` : ''}
        </article>`).join('\n');
}

/* A group can sit in the data without appearing here. The food prices are still
   the estimator's reference — the build cross-checks the two — so they stay in
   packages[] even though this section no longer shows them.
   showPrices:false drops the price column and the dotted leader with it; a
   leader running to nothing reads as a missing value rather than a deliberate
   omission. */
function renderPackages() {
  return events.packages.filter(p => p.publish !== false).map(p => {
    const row = i => {
      const name = `<span class="pkgcard__name">${i.name}${i.desc ? ` <small>${i.desc}</small>` : ''}</span>`;
      if (p.showPrices === false) return `            <li class="pkgcard__row--bare">${name}</li>`;
      return `            <li>${name}<span class="pkgcard__dots" aria-hidden="true"></span>`
        + `<span class="pkgcard__price">${i.price}</span></li>`;
    };
    return `        <article class="pkgcard">
          <h3>${p.name}</h3>
          <p class="pkgcard__lead">${p.lead}</p>
          <ul class="pkgcard__list">
${p.items.map(row).join('\n')}
          </ul>
          <p class="pkgcard__note">${p.note}</p>
        </article>`;
  }).join('\n');
}

/* Dormant until the photo lands: an empty string keeps the card centred on its
   own rather than sitting in half of a two-column grid. */
function renderDrinkShot() {
  const d = events.drinks;
  if (!d.photo) return '';
  const s = imageSize(d.photo);
  return `        <img class="pkgshot" src="assets/${d.photo}" alt="${d.photoAlt}"`
    + ` width="${s.w}" height="${s.h}" loading="lazy" decoding="async">`;
}
/* One line of copy and two photographs, rather than the two text panels this
   section used to carry: the enhancements are things you look at, and a list
   of them reads shorter than it sounds. */
function renderUpgrades() {
  const u = events.upgrades;
  const shots = u.photos.map(p => {
    const s = imageSize(p.file);
    return `          <img class="upshot" src="assets/${p.file}" alt="${p.alt}"`
      + ` width="${s.w}" height="${s.h}" loading="lazy" decoding="async">`;
  }).join('\n');
  return `        <p class="upgrade__lead">${u.lead}</p>\n`
    + `        <div class="upgrade__shots">\n${shots}\n        </div>`;
}
function renderVenueFeatures() {
  return events.venue.features.map(f => `          <li>${f}</li>`).join('\n');
}
function renderEnhancements() {
  return events.enhancements.groups.map(g => `        <article class="enh">
          <p class="enh__script">${g.script}</p>
          <h3>${g.name}</h3>
          <ul class="enh__list">
${g.items.map(i => `            <li>${i}</li>`).join('\n')}
          </ul>${g.note ? `\n          <p class="enh__note">*${g.note}</p>` : ''}
        </article>`).join('\n');
}
function renderOptions(list) {
  return list.map(o => `            <option value="${o}">${o}</option>`).join('\n');
}

/* The marquee scrolls one half of the track and loops. That only reads as
   continuous if a half is wider than the viewport, so the keyword list is
   repeated until it comfortably exceeds any screen. */
function renderMarquee() {
  const words = site.marquee || [];
  if (!words.length) return '';
  const set = words.map(w =>
    `<span>${w}</span><span class="marquee__dot">&#9679;</span>`).join('');
  const half = set.repeat(2);          // one half, wide enough for ultrawide displays
  return `      <div class="marquee__half">${half}</div>\n      <div class="marquee__half" aria-hidden="true">${half}</div>`;
}

/* ---------- stylesheet: route background images through Netlify Image CDN ----------
   Thirteen of the fifteen photographs are CSS backgrounds, so there is no
   srcset to reach for. Netlify's image endpoint resizes on demand and picks
   AVIF or WebP from the request's Accept header, which is where most of the
   saving comes from. Widths below are the measured maximum CSS size each image
   renders at, plus headroom, capped at the source's own width so we never ask
   the CDN to upscale.

   The endpoint only exists on Netlify. Opening a built page straight off disk
   shows no photographs — use the Netlify deploy or the bundled preview. */
/* A number is one width for every screen. An object adds a narrow-viewport
   width for the three full-bleed images, where a phone was otherwise pulling
   the desktop-sized file: the hero alone was 153 KB on a 390px screen that
   needs 58 KB. Reach for the mobile variant from source CSS by writing
   url('name.jpg@mobile') inside a max-width media query. */
const IMG_WIDTH = {
  /* the photo is 1280px wide, so 2x of a 640px slot is exactly the source */
  'hero-group.jpg': { w: 1440, mobile: 700 },
  /* the source is only 820px wide, so asking for more just gets 820 back */
  'block-party.jpg': { w: 820, mobile: 430 },
  'community-champs.jpg': { w: 1500, mobile: 600 },
  'winter-skate.jpg': { w: 1200, mobile: 600 },
  'eat-table.jpg': { w: 1500, mobile: 600 },
  'courts-flag.jpg': 1000,
  'event-venue.jpg': 1000,
  'event-inquiry.jpg': 800,
  'pkg-1.jpg': 700,
  'pkg-2.jpg': 700,
  'pkg-3.jpg': 700,
  'start-beginners.jpg': 700,
  'start-social.jpg': 700,
  'start-competitive.jpg': 700,
};

/* A page names its own LCP background image. It is a CSS background, so the
   preloader cannot see it until the stylesheet has parsed — on a throttled
   phone that delayed the request by ~800ms and made it the whole LCP. The
   densities here must match the image-set the stylesheet emits, or the browser
   fetches the file twice. */
function renderPreload(meta) {
  if (!meta.preloadImage) return '';
  const file = meta.preloadImage;
  const wide = widthsFor(file, false);
  const narrow = widthsFor(file, true);
  /* imagesizes lets the preloader pick the same file the media query will:
     without it a phone preloads the desktop image and then fetches the mobile
     one as well. The 700px breakpoint must match the stylesheet's. */
  return `<link rel="preload" as="image" fetchpriority="high"\n`
    + `      imagesizes="(max-width: 700px) ${narrow.one}px, ${wide.one}px"\n`
    + `      imagesrcset="${cdnUrl(file, narrow.one)} ${narrow.one}w, ${cdnUrl(file, narrow.two)} ${narrow.two}w, `
    + `${cdnUrl(file, wide.one)} ${wide.one}w, ${cdnUrl(file, wide.two)} ${wide.two}w">`;
}

function cdnUrl(file, w) {
  return `/.netlify/images?url=/assets/${file}&w=${w}`;
}

/* Widths for one background reference. Netlify clamps to the source's own
   width, so the 2x entry can never fetch an upscale — but on mobile a full 2x
   would land back at the desktop file, so that one steps up by half instead. */
function widthsFor(file, mobile) {
  const spec = IMG_WIDTH[file];
  if (!spec) throw new Error(`no width set for background image "${file}" — add it to IMG_WIDTH in build.js`);
  if (typeof spec === 'number') return { one: spec, two: Math.min(spec * 2, 2400) };
  if (!mobile) return { one: spec.w, two: Math.min(spec.w * 2, 2400) };
  if (!spec.mobile) throw new Error(`"${file}@mobile" used but IMG_WIDTH has no mobile width for it`);
  /* Exactly double, so the preload's `sizes` can state the real slot width and
     still resolve to the same candidate the image-set picks. A 1.5x step made
     a 2x phone preload one file and then paint another. */
  return { one: spec.mobile, two: spec.mobile * 2 };
}

function buildStylesheet() {
  const src = read(path.join(SRC, 'styles.css'));
  const seen = new Set();
  const out = src.replace(/url\('([\w.-]+\.(?:jpg|jpeg|png))(@mobile)?'\)/g, (whole, file, mobile) => {
    // PNGs are the logo and the watermark: small, and they need their alpha.
    if (!/\.jpe?g$/i.test(file)) return whole;
    const { one, two } = widthsFor(file, !!mobile);
    seen.add(file);
    // image-set lets a retina screen ask for the denser file and everyone else skip it
    return `image-set(url('${cdnUrl(file, one)}') 1x, url('${cdnUrl(file, two)}') 2x)`;
  });
  const unused = Object.keys(IMG_WIDTH).filter(f => !seen.has(f));
  if (unused.length) throw new Error(`IMG_WIDTH lists images the stylesheet never uses: ${unused.join(', ')}`);
  fs.writeFileSync(path.join(ROOT, 'assets', 'styles.css'), out);
  return { count: seen.size, bytes: out.length };
}

/* /assets/* is served with a seven-day cache and the filenames never change,
   so a returning visitor could get last week's stylesheet against today's
   markup — which is exactly how the membership card rendered unstyled after
   its rebuild. A content hash in the query string makes a changed file a
   changed URL, while leaving the long cache in place for files that have not
   changed. */
const assetHash = file => require('crypto').createHash('sha1')
  .update(fs.readFileSync(path.join(ROOT, 'assets', file))).digest('hex').slice(0, 8);

const layout = read(path.join(SRC, 'layouts', 'base.html'));
const pageFiles = fs.readdirSync(path.join(SRC, 'pages')).filter(f => f.endsWith('.html')).sort();
if (!pageFiles.length) throw new Error('no pages found in src/pages');

/* Before the pages, not after: the pages carry a content hash of the
   stylesheet in their link tag, and hashing a file this build has not written
   yet fingerprints the previous build's CSS — so the one change that needs
   busting is the one that would not bust. */
const css = buildStylesheet();
console.log(`assets/styles.css: ${css.count} background image(s) routed through Netlify Image CDN`);

const written = [];
for (const f of pageFiles) {
  const { meta: rawMeta, body } = parsePage(path.join(SRC, 'pages', f));
  /* A meta value may reference config, e.g. "{{menus.food.intro}}" as the
     description. The layout is filled in a single pass, so such a reference
     would otherwise survive into the output verbatim — two menu pages shipped
     a literal "{{menus.food.intro}}" to Google that way. Resolve meta against
     the data first; an unknown key still fails the build. */
  const metaSources = { ...site, memberships, calendar, menus, events, reviews, visit, ask };
  const meta = Object.fromEntries(Object.entries(rawMeta).map(
    ([k, v]) => [k, typeof v === 'string' ? expand(v, metaSources) : v]));
  /* Resolved up here because two vars depend on it: the markup itself, and
     whether this page needs the popup script at all. */
  const popupHtml = renderPopup(meta);
  const vars = {
    ...site,
    memberships,
    calendar,
    menus,
    events,
    pickleball,
    programs: renderPrograms(),
    pickleballStrip: renderStrip(),
    coaches: renderCoaches(),
    faqs: renderFaqs(),
    etiquette: renderEtiquette(),
    acts: renderActs(),
    runOfShow: renderRunOfShow(),
    sampleMenu: renderSampleMenu(),
    spaceItems: renderSpace(),
    swagItems: renderSwag(),
    estimator,
    estStepDots: renderStepDots(),
    estVenueEnv: estCards(estimator.venue.environments, 'venue-environment', 'ecard'),
    estVenueSpace: estCards(estimator.venue.spaces, 'venue-space', 'ecard'),
    estEventTypes: estCards(estimator.eventTypes, 'event-type', 'ecard'),
    estTimes: estChecks(estimator.times, 'preferred-time'),
    estDurations: estCards(estimator.durations, 'duration', 'epill'),
    estExperience: estCards(estimator.experience, 'experience', 'echip'),
    estFood: estPkgCards(estimator.food, 'food'),
    estBeverage: estPkgCards(estimator.beverage, 'beverage'),
    estAddons: renderAddonGroups(),
    estReceive: renderReceive(),
    peNavSpace: peNav("space"),
    peNavFood: peNav("food"),
    peNavDrinks: peNav("drinks"),
    peNavExtras: peNav("extras"),
    pePillars: pePillars(),
    peStats: peStats(),
    peSteps: peSteps(),
    pePerfectFor: pePerfectFor(),
    peTiers: peTiers(),
    peGallery: peGallery(),
    eventPackages: renderPackages(),
    eventDrinkShot: renderDrinkShot(),
    eventUpgrades: renderUpgrades(),
    venueFeatures: renderVenueFeatures(),
    eventEnhancements: renderEnhancements(),
    eventTypeOptions: renderOptions(events.form.eventTypes),
    referralOptions: renderOptions(events.form.referrals),
    /* An empty string when the menu has no notice, so the banner is present
       or absent with the data rather than needing the markup edited too. */
    foodNotice: menus.food.notice
      ? `      <p class="phero__notice">${menus.food.notice}</p>` : '',
    foodMenu: renderMenu(menus.food),
    drinksMenu: renderMenu(menus.drinks),
    foodNotes: menus.food.notes.map(n => `        <p>${n}</p>`).join('\n'),
    drinksNotes: menus.drinks.notes.map(n => `        <p>${n}</p>`).join('\n'),
    eventRows: renderEvents(),
    calendarRows: renderCalendar(),
    creditDeals: renderCredits(),
    leagues,
    leagueGroups: renderLeagues(),
    corporateLeague: renderCorporate(),
    marqueeTrack: renderMarquee(),
    partners,
    partnerLogos: renderPartners(),
    partnersMod: partnersMod(),
    reviews,
    reviewTrack: renderReviewTrack(),
    visit,
    hoursRows: renderHours(),
    ask,
    askBadge: renderAskBadge(),
    /* read off the file: the markup used to hardcode 1200x1400, which was wrong
       for the photo that was there and wrong again for the one that replaced it */
    askPhotoW: imageSize(ask.photo).w,
    askPhotoH: imageSize(ask.photo).h,
    viewAllUrl: calendar.viewAllUrl || site.bookingUrl,
    ...meta,
    // sensible derivations so each page's meta block stays to the essentials
    canonical: meta.canonical || site.baseUrl + (meta.slug === 'index' ? '' : meta.slug + '.html'),
    ogTitle: meta.ogTitle || meta.title,
    ogDescription: meta.ogDescription || meta.description,
    // Open Graph needs an absolute URL — a relative one yields no preview image
    ogImage: meta.ogImage || site.baseUrl + 'assets/hero-group.jpg',
    // pages that exist only as a destination (form confirmations) stay out of
    // search results but still pass link equity through
    robots: meta.noindex ? 'noindex, follow' : 'index, follow',
    preload: renderPreload(meta),
    homeHref: meta.slug === 'index' ? '#top' : 'index.html',
    // a page opts into a script by name; every other page ships none
    promoSection: renderPromo(),
    heroCountdown: renderHeroCountdown(),
    popup: popupHtml,
    planPerks: renderPlanPerks(memberships.plans.winter),
    planCta: renderPlanCta(memberships.plans.winter),
    /* The home page card links straight to the same checkout; with no link yet
       it points at the memberships page instead, which explains the front desk. */
    homePlanCta: memberships.plans.winter.subscribeUrl
      ? `          <a class="btn btn--navy mcard__cta" href="${memberships.plans.winter.subscribeUrl}">Sign up now &rarr;</a>`
      : `          <a class="btn btn--navy mcard__cta" href="membership-bundles.html">See the membership &rarr;</a>`,
    membershipFaqs: renderMembershipFaqs(),
    scriptTag: ['nav'].concat(meta.script ? [meta.script] : [])
      // the popup's script ships only on the pages that actually get a popup
      .concat(popupHtml ? ['popup'] : [])
      .map(name => `<script src="assets/${name}.js?v=${assetHash(name + '.js')}" defer></script>`).join('\n'),
    /* A page may ask for Google Fonts beyond the site's own — the menus set in
       the printed menu's faces — so the other pages don't download them. */
    pageFonts: meta.fonts
      ? `<link href="https://fonts.googleapis.com/css2?${meta.fonts}&amp;display=swap" rel="stylesheet">` : '',
    stylesheetHref: `assets/styles.css?v=${assetHash('styles.css')}`,
    primaryNav: renderPrimaryNav(meta.slug),
    navCta: renderNavCta(meta.slug),
    footerNav: renderFooterNav(meta.slug),
    legalNav: renderLegalNav(meta.slug),
    content: '',
  };
  vars.content = expand(body, vars);
  const html = expand(layout, vars);
  /* The ported legal text arrived with blanks the business still has to fill
     (cancellation window, governing state). Shipping "[Insert State]" on a live
     terms page is worse than not shipping the page, so fail loudly instead. */
  const blanks = html.match(/\[(?:Insert [^\]]+|24\/48|Business Address|City, State, ZIP|Email Address|Phone Number)\]/g);
  if (blanks && !process.env.ALLOW_LEGAL_BLANKS) {
    throw new Error(
      `${meta.slug}.html still has unfilled legal blanks: ${[...new Set(blanks)].join(', ')}\n` +
      `  Fill them in src/pages/${meta.slug}.html, or set ALLOW_LEGAL_BLANKS=1 to build a draft anyway.`);
  }

  const out = path.join(ROOT, meta.slug + '.html');
  fs.writeFileSync(out, html);
  written.push({ file: meta.slug + '.html', bytes: html.length, canonical: vars.canonical, noindex: !!meta.noindex });
}


/* robots.txt and sitemap.xml are generated rather than hand-kept so they can
   never fall out of step with the page list. */
const indexable = written.filter(w => !w.noindex)
  .sort((a, b) => (a.file === 'index.html' ? -1 : b.file === 'index.html' ? 1 : a.file.localeCompare(b.file)));
if (!indexable.length) throw new Error('every page is noindex — refusing to write an empty sitemap');

const sitemap = '<?xml version="1.0" encoding="UTF-8"?>\n' +
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
  indexable.map(w => `  <url><loc>${esc(w.canonical)}</loc></url>`).join('\n') +
  '\n</urlset>\n';
fs.writeFileSync(path.join(ROOT, 'sitemap.xml'), sitemap);

// /admin is the CMS, not content, and /emails/ is campaign source that Netlify
// happens to publish — a newsletter must not compete with the real pages in
// search. Keep both out of the index.
const robotsTxt = [
  'User-agent: *',
  'Allow: /',
  'Disallow: /admin/',
  'Disallow: /emails/',
  '',
  'Sitemap: ' + site.baseUrl + 'sitemap.xml',
  '',
].join('\n');
fs.writeFileSync(path.join(ROOT, 'robots.txt'), robotsTxt);
console.log(`sitemap.xml: ${indexable.length} url(s); ${written.length - indexable.length} noindex page(s) excluded`);

console.log('built ' + written.length + ' page(s):');
for (const w of written) console.log('  ' + w.file.padEnd(20) + (w.bytes / 1024).toFixed(1) + ' KB');

/* ---------- email campaigns ----------
   Mailchimp campaigns are built from the same JSON the site is, so a price, a
   season or a schedule can never say one thing on the page and another in the
   inbox. Sources live in src/emails/, the shell in src/layouts/email.html, and
   the rendered file lands in emails/<slug>.html — open it in a browser to
   proof it, then paste it into Mailchimp's Code view.

   Email is not the web. There is no stylesheet (Gmail strips <style> on a
   forward), no flexbox, no grid and no JavaScript: layout is nested tables,
   styling is inline, and every URL has to be absolute because a mail client has
   no origin to resolve a relative path against. The checks at the bottom of
   this section enforce the last of those, which is the one that silently ships
   a dead link. */

const abs = rel => site.baseUrl + String(rel).replace(/^\//, '');

/* Email has no CSS to size or crop an image with — no background-size, no
   object-fit, and width/height have to be attributes on the tag. So both jobs
   move server-side, to the same Netlify Image CDN the stylesheet already routes
   its backgrounds through: it takes a width, an optional height and a fit, and
   hands back a file already framed and already sized for a 600px column rather
   than shipping the full 1890px original to every inbox.

   Ask for 2x the display size — retina phones are most of the opens, and
   Netlify clamps to the source's own width, so this can never upscale.

   Pass `ratio` to crop. hero-bar.jpg is the case that needs it: the site zooms
   to 120% at center 42% to keep the bar scene and drop the dark run of netting
   along the bottom, and an email that shows the whole frame gets that band. A
   cover crop to the wider ratio takes the middle of the photo instead. */
function emailImage(file, width, ratio) {
  const size = imageSize(file);
  if (!size) throw new Error(`could not read the dimensions of assets/${file}`);
  const h = Math.round(ratio ? width / ratio : width * size.h / size.w);
  const base = site.baseUrl.replace(/\/$/, '') + `/.netlify/images?url=/assets/${file}&w=${width * 2}`;
  // esc() for the ampersands: a bare & in an href is invalid HTML, and some
  // clients rewrite the URL when they normalise it.
  return { url: esc(ratio ? `${base}&h=${h * 2}&fit=cover&position=center` : base), w: width, h };
}

/* One programme per row: time and title on the left, Sign Up on the right, on a
   white card. The 10px spacer row is how tables do a gap — margin between <tr>s
   does not exist. */
function emailEventRow(e) {
  const label = (e.ctaLabel || 'Sign Up').toUpperCase();
  const cta = e.url
    ? `<a href="${e.url}" style="display:inline-block;padding:11px 20px;background-color:#F5B70E;border-radius:6px;font-family:'Anton',Impact,'Arial Narrow',Arial,sans-serif;font-size:14px;line-height:16px;letter-spacing:1px;text-transform:uppercase;color:#0E2350;text-decoration:none;">${label}</a>`
    : `<span style="font-family:Archivo,Arial,Helvetica,sans-serif;font-size:13px;line-height:16px;color:#5a5c66;">Ask at the desk</span>`;
  return `  <tr>
    <td class="pad" style="background-color:#DCEAF6;padding:0 32px;">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background-color:#ffffff;border-radius:10px;">
        <tr>
          <td class="stack" valign="middle" style="padding:16px 18px;">
            <p style="margin:0 0 3px 0;font-family:'Space Mono',Consolas,monospace;font-size:11px;line-height:16px;letter-spacing:1px;color:#1D3F94;">${e.when}</p>
            <p style="margin:0;font-family:Archivo,Arial,Helvetica,sans-serif;font-size:16px;line-height:22px;font-weight:600;color:#14161C;">${e.title}</p>
          </td>
          <td class="stack-right" valign="middle" align="right" width="130" style="padding:16px 18px 16px 0;">${cta}</td>
        </tr>
      </table>
    </td>
  </tr>
  <tr><td style="background-color:#DCEAF6;font-size:10px;line-height:10px;height:10px;">&nbsp;</td></tr>`;
}

function renderEmailEvents() {
  const list = (calendar.events || []).filter(e => e.home);
  if (!list.length) {
    return `  <tr>
    <td class="pad" style="background-color:#DCEAF6;padding:0 32px 10px 32px;">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background-color:#ffffff;border-radius:10px;">
        <tr><td style="padding:18px;font-family:Archivo,Arial,Helvetica,sans-serif;font-size:16px;line-height:22px;color:#5a5c66;">Nothing on the calendar right now — check back soon.</td></tr>
      </table>
    </td>
  </tr>`;
  }
  return list.map(emailEventRow).join('\n');
}

function renderEmailCredits() {
  return creditDeals().map(x => {
    const { get, tag } = creditDealFacts(x);
    return `  <tr>
    <td class="pad" style="background-color:#F5F0E4;padding:10px 32px 0 32px;">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background-color:#ffffff;border-radius:10px;">
        <tr>
          <td class="stack" valign="middle" style="padding:16px 18px;">
            <p style="margin:0 0 3px 0;font-family:'Anton',Impact,'Arial Narrow',Arial,sans-serif;font-size:22px;line-height:24px;letter-spacing:1px;color:#0E2350;">${x.name.toUpperCase()}</p>
            <p style="margin:0 0 3px 0;font-family:Archivo,Arial,Helvetica,sans-serif;font-size:14px;line-height:20px;color:#5a5c66;">Gets you ${get} &mdash; ${tag}</p>
            <p style="margin:0;font-family:Archivo,Arial,Helvetica,sans-serif;font-size:13px;line-height:19px;color:#5a5c66;"><b>Covers</b> ${x.covers}</p>
          </td>
          <td class="stack-right" valign="middle" align="right" width="130" style="padding:16px 18px 16px 0;font-family:Archivo,Arial,Helvetica,sans-serif;">
            <span style="font-size:22px;line-height:24px;font-weight:700;color:#0E2350;">${usd(x.price)}</span>
          </td>
        </tr>
      </table>
    </td>
  </tr>`;
  }).join('\n');
}

function renderEmailHours() {
  return (visit.hours || []).map(h =>
    `              <tr>
                <td style="font-family:Archivo,Arial,Helvetica,sans-serif;font-size:14px;line-height:24px;color:#9FB0CE;">${h.days}</td>
                <td align="right" style="font-family:Archivo,Arial,Helvetica,sans-serif;font-size:14px;line-height:24px;color:#DCE3F0;">${h.time}</td>
              </tr>`).join('\n');
}

/* Same shape as parsePage, different required fields: an email has a subject
   line and a preheader rather than a title and a meta description. */
function parseEmail(file) {
  const raw = read(file);
  const m = raw.match(/^<!--meta\s*([\s\S]*?)-->\s*/);
  if (!m) throw new Error(`${path.basename(file)} is missing its <!--meta {...}--> block`);
  let meta;
  try { meta = JSON.parse(m[1]); }
  catch (e) { throw new Error(`${path.basename(file)} has invalid meta JSON: ${e.message}`); }
  for (const k of ['slug', 'subject', 'preheader']) {
    if (!meta[k]) throw new Error(`${path.basename(file)} meta is missing "${k}"`);
  }
  return { meta, body: raw.slice(m[0].length) };
}

const emailDir = path.join(SRC, 'emails');
const emailFiles = fs.existsSync(emailDir)
  ? fs.readdirSync(emailDir).filter(f => f.endsWith('.html')).sort() : [];

if (emailFiles.length) {
  const emailLayout = read(path.join(SRC, 'layouts', 'email.html'));
  const outDir = path.join(ROOT, 'emails');
  fs.mkdirSync(outDir, { recursive: true });

  /* 600x280 is not an arbitrary shape. Cover-cropping the 1890x1244 original to
     it keeps the middle 14.6%-85.4% of the frame: above the run of dark mesh
     that starts at about 87%, below most of the ceiling, and with the three
     subjects (40-55%) well clear of both edges. A taller hero reaches the mesh
     and ships a black band across the top of the email. */
  const hero = emailImage('hero-bar.jpg', 600, 600 / 280);
  const logo = emailImage('logo-white.png', 150);
  const sent = [];

  for (const f of emailFiles) {
    const { meta, body } = parseEmail(path.join(emailDir, f));

    /* Campaign artwork is declared by the campaign, not hardcoded here: every
       entry in the meta block's `images` is framed and sized by the Image CDN
       and handed to the template as {{imgNameUrl/Width/Height}}. One month's
       flyers are not the builder's business, and a slug that is deleted takes
       its art wiring with it. */
    const art = {};
    for (const [name, spec] of Object.entries(meta.images || {})) {
      const im = emailImage(spec.file, spec.width, spec.ratio);
      const key = 'img' + name[0].toUpperCase() + name.slice(1);
      art[key + 'Url'] = im.url;
      art[key + 'Width'] = im.w;
      art[key + 'Height'] = im.h;
    }

    const vars = {
      ...site,
      memberships,
      calendar,
      menus,
      visit,
      heroUrl: hero.url,
      heroHeight: hero.h,
      logoUrl: logo.url,
      logoHeight: logo.h,
      mapLinkUrl: visit.mapLinkUrl,
      calendarUrl: abs(calendar.viewAllUrl || 'calendar.html'),
      kitchenIntro: menus.food.intro,
      membershipName: memberships.plans.winter.name,
      membershipTotal: memberships.plans.winter.total,
      /* The membership button follows the data exactly as the plan card on the
         site does: with no `subscribeUrl` in memberships.json there is no
         checkout to send anyone to, so the button calls the front desk instead
         of shipping an empty href. Paste the link in and it becomes "Get
         membership" again, in the email and on the page together. */
      membershipUrl: memberships.plans.winter.subscribeUrl || `tel:${site.phoneHref}`,
      membershipCtaLabel: memberships.plans.winter.subscribeUrl
        ? 'Get membership'
        : `Call ${site.phone} to join`,
      seasonLabel: memberships.season.label,
      /* What the membership costs someone joining today is a pricing rule, not
         a sentence: main switched `prorate` off to sell the season flat, and a
         campaign still promising "you only pay for the days that are left"
         would have been advertising a discount the checkout no longer gives.
         So the claim follows the flag, and flipping it back rewrites the line. */
      membershipPricingLine: memberships.pricing.prorate
        ? 'One price for the whole season, and joining late costs less &mdash; the price is prorated to the days that are actually left, so there is no penalty for signing up mid-season.'
        : 'One price for the whole season, however far into it you join, good right through the end of the season.',
      creditsLead: memberships.credits.lead,
      creditsEyebrow: memberships.credits.eyebrow,
      creditsHeading: memberships.credits.heading,
      /* Credits are sold through online ordering, so the button goes straight
         there. `buyUrl` on credits in memberships.json overrides it if the
         checkout ever moves; with neither, the button falls back to the page
         that lists the deals rather than promising a checkout. */
      creditsCtaUrl: memberships.credits.buyUrl || site.orderingUrl || abs('membership-bundles.html'),
      creditsCtaLabel: (memberships.credits.buyUrl || site.orderingUrl) ? 'Buy credits' : 'See the deals',
      emailEvents: renderEmailEvents(),
      emailCredits: renderEmailCredits(),
      emailHours: renderEmailHours(),
      ...meta,
      ...art,
      content: '',
    };
    vars.content = expand(body, vars);
    const html = expand(emailLayout, vars);

    /* A relative href is fine on the site and dead in an inbox: there is no
       origin to resolve it against, so the subscriber gets a broken link and we
       find out from a reply. Absolute, mailto:, tel: and Mailchimp's own merge
       tags are the only things allowed through. */
    const bad = [...html.matchAll(/(?:href|src)="([^"]*)"/g)]
      .map(m => m[1])
      .filter(u => !/^(https?:\/\/|mailto:|tel:|\*\|)/.test(u));
    if (bad.length) {
      throw new Error(`${meta.slug}: ${bad.length} relative link(s) in an email — they resolve to nothing in a mail client:\n`
        + [...new Set(bad)].map(u => '  ' + u).join('\n'));
    }
    /* Mailchimp rejects a campaign with no way out of the list, and it is the
       law besides. Cheaper to catch here than in the send dialog. */
    if (!html.includes('*|UNSUB|*')) {
      throw new Error(`${meta.slug}: no *|UNSUB|* merge tag — Mailchimp will not send a campaign without an unsubscribe link`);
    }

    const outFile = path.join(outDir, meta.slug + '.html');
    fs.writeFileSync(outFile, html);
    sent.push({ file: 'emails/' + meta.slug + '.html', bytes: html.length, subject: meta.subject });
  }

  console.log(`built ${sent.length} email(s):`);
  for (const s of sent) {
    console.log('  ' + s.file.padEnd(38) + (s.bytes / 1024).toFixed(1) + ' KB');
    console.log('  ' + ' '.repeat(38) + '"' + s.subject + '"');
  }
}
