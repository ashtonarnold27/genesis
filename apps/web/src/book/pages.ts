import {
  type Citizen,
  CONCEPTS,
  dateFromTick,
  type Language,
  type Realm,
  type Spot,
} from '@genesis/protocol';
import { causesOf, roundUp, type Year } from '../state/analytics';
import {
  causeText,
  character,
  considerations,
  dayText,
  doing,
  livelihood,
  momentText,
  optionName,
  realmTitle,
  shareText,
} from '../ui/words';
import type { Chapter } from './chapters';
import { highlights, number, plural, story, titlesOf } from './prose';

/** Everything a book is made of. Pictures are addresses that hold the picture itself. */
export interface Material {
  seed: string;
  /** Where the same world can be grown again. */
  link: string;
  /** How often somebody changed the climate or did something to this world. */
  deeds: number;
  years: Year[];
  /** The year that the last picture was taken in, which may not be over. */
  now: number;
  chapters: Chapter[];
  /** One for the end of each chapter. */
  views: (string | null)[];
  realmsView: string | null;
  languagesView: string | null;
  /** With the address of a picture of each banner. */
  realms: { realm: Realm; banner: string }[];
  languages: { language: Language; colour: string }[];
  alive: number;
  witness: { citizen: Citizen; at: Spot; view: string | null } | null;
}

const EVENTS = 7;

/** Names come from links and files, so nothing gets into the page as it is. */
export const safe = (text: string) =>
  text.replace(/[&<>"']/g, (letter) => `&#${letter.charCodeAt(0)};`);

const picture = (source: string, alt: string) => `<img src="${safe(source)}" alt="${safe(alt)}">`;

/** Puts a history onto pages that need nothing but themselves. */
export function toPages(material: Material): string {
  const { seed, years, chapters, views, alive } = material;
  const titles = titlesOf(chapters);
  const [cover, last] = [views.at(-1), years.length];
  const contents = titles
    .map((title, i) => {
      const { from = 0, to = 0 } = chapters[i] ?? {};
      return `<li><b>${i + 1}</b><a href="#chapter-${i + 1}">${title}</a><span>${span(from, to)}</span></li>`;
    })
    .join('');
  const parts = [
    `<header>${cover ? picture(cover, `The world in year ${material.now}`) : ''}
<h1>A history of ${safe(seed)}</h1>
<p>${last === 1 ? 'Its first year' : `Its first ${number(last)} years`}, and the ${number(alive)} people alive at the end of them</p></header>`,
    `<section class="contents"><ol>${contents}</ol>${chart(years, chapters)}</section>`,
    ...chapters.map((chapter, i) => chapterPage(material, chapter, titles[i] ?? '', i)),
    realmsPage(material),
    languagesPage(material),
    witnessPage(material),
    deathsPage(years),
    colophon(material),
  ];
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>A history of ${safe(seed)}</title>
<style>${STYLE}</style>
</head>
<body>
<main>
${parts.filter((part) => part !== '').join('\n')}
</main>
</body>
</html>
`;
}

const span = (from: number, to: number) =>
  to - from === 1 ? `Year ${to}` : `Years ${from + 1} to ${to}`;

function chapterPage(
  { years, chapters, views, now }: Material,
  chapter: Chapter,
  title: string,
  i: number,
) {
  const told = highlights(chapter.annals, EVENTS)
    .map(({ year, text }, k, all) => {
      const again = all[k - 1]?.year === year;
      return `<li><b>${again ? '' : year}</b>${safe(text)}</li>`;
    })
    .join('');
  const view = views[i];
  const taken = i === chapters.length - 1 ? now : chapter.to;
  const text = story(chapter, chapters[i - 1]).map((line) => `<p>${safe(line)}</p>`);
  return `<section class="chapter" id="chapter-${i + 1}">
<div class="head"><h2>${title}</h2><p>${span(chapter.from, chapter.to)}</p>${spark(years, chapter)}</div>
${view ? `<figure>${picture(view, `The world in year ${taken}`)}<figcaption>Year ${taken}. Every light is people.</figcaption></figure>` : ''}
<div class="told${told ? '' : ' alone'}"><div>${text.join('')}</div>${told ? `<ol>${told}</ol>` : ''}</div>
</section>`;
}

const SIZE = { width: 900, height: 210 };

/** A point for every year, as an SVG path. */
function curve(years: Year[], width: number, height: number, top: number): string {
  const step = width / Math.max(1, years.length - 1);
  return years
    .map(({ alive }, i) => {
      const y = height * (1 - alive / Math.max(1, top));
      return `${i === 0 ? 'M' : 'L'}${(i * step).toFixed(1)} ${y.toFixed(1)}`;
    })
    .join('');
}

const most = (years: Year[]) => Math.max(1, ...years.map(({ alive }) => alive));

/** How many people there were, with the chapters marked. */
function chart(years: Year[], chapters: Chapter[]): string {
  if (years.length < 2) return '';
  const { width, height } = SIZE;
  const top = roundUp(most(years));
  const at = (year: number) => (year * width) / (years.length - 1);
  const marks = chapters
    .map(({ from, to }, i) => {
      const line = from > 0 ? `<path class="cut" d="M${at(from).toFixed(1)} 0V${height}"/>` : '';
      const middle = (at(from) + at(Math.min(to, years.length - 1))) / 2;
      return `${line}<text x="${middle.toFixed(1)}" y="${height + 8}" text-anchor="middle">${i + 1}</text>`;
    })
    .join('');
  const line = curve(years, width, height, top);
  return `<figure class="chart"><svg viewBox="0 -8 ${width} ${height + 34}" role="img" aria-label="People alive in each year, at most ${most(years)}">
<path class="grid" d="M0 0H${width}M0 ${height / 2}H${width}M0 ${height}H${width}"/>
${marks}
<path class="fill" d="${line}V${height}H0Z"/><path class="line" d="${line}"/>
<text x="0" y="4">${top.toLocaleString('en')} people</text><text x="0" y="${height / 2 + 4}">${(top / 2).toLocaleString('en')}</text>
</svg><figcaption>People alive in each year. Chapters begin where the record changes course.</figcaption></figure>`;
}

/** The whole history again, small, with one part of it dark. */
function spark(years: Year[], { from, to }: Chapter): string {
  if (years.length < 2) return '';
  const [width, height] = [160, 34];
  const step = width / (years.length - 1);
  const line = curve(years, width, height, most(years));
  const [left, right] = [from * step, Math.min(width, to * step)];
  return `<svg class="spark" viewBox="0 0 ${width} ${height}" aria-hidden="true"><rect class="fill" x="${left.toFixed(1)}" width="${(right - left).toFixed(1)}" height="${height}"/><path class="faint" d="${line}V${height}H0Z"/></svg>`;
}

const swatch = (colour: string) => `<i style="background:${safe(colour)}"></i>`;

function realmsPage({ realms, realmsView, now }: Material): string {
  if (realms.length === 0) return '';
  const rows = realms
    .toSorted((a, b) => b.realm.people - a.realm.people)
    .slice(0, 12)
    .map(({ realm, banner }) => {
      const { ruler, line, founded } = realm;
      const family = line > 0 ? `, ${number(line + 1)} in one family` : '';
      return `<tr><th scope="row"><img class="banner" src="${safe(banner)}" alt="">${safe(realmTitle(realm))}</th><td>${realm.people.toLocaleString('en')}</td><td>${realm.towns}</td><td>${ruler ? safe(ruler.name + family) : 'Nobody'}</td><td>${dayText(founded)}</td></tr>`;
    });
  return `<section><h2>The realms at the end</h2>
${realmsView ? `<figure>${picture(realmsView, 'A map of the realms')}<figcaption>Whose land it is in year ${now}.</figcaption></figure>` : ''}
<div class="wide"><table><thead><tr><th scope="col">Realm</th><th scope="col">People</th><th scope="col">Towns</th><th scope="col">Ruler</th><th scope="col">Since</th></tr></thead><tbody>${rows.join('')}</tbody></table></div></section>`;
}

function languagesPage({ languages, languagesView, alive }: Material): string {
  if (languages.length === 0) return '';
  const rows = languages
    .slice(0, 10)
    .map(
      ({ language, colour }) =>
        `<tr><th scope="row">${swatch(colour)}${safe(language.name)}<small>${shareText(language.speakers, alive)}</small></th>${language.words.map(({ text }) => `<td>${safe(text)}</td>`).join('')}</tr>`,
    );
  return `<section><h2>How they speak</h2>
<p>${languages.length === 1 ? 'Everybody speaks one language.' : `There are ${number(languages.length)} languages.`} Nobody designed ${languages.length === 1 ? 'it' : 'them'}: children learn from their parents, get a little wrong, and pick up what they hear.</p>
${languagesView && languages.length > 1 ? `<figure>${picture(languagesView, 'A map of the languages')}<figcaption>What is spoken where.</figcaption></figure>` : ''}
<div class="wide"><table class="words"><thead><tr><th scope="col">Language</th>${CONCEPTS.map((concept) => `<th scope="col">${concept}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div></section>`;
}

/** Somebody who is alive at the end, as the page shows them: with the numbers behind what they do. */
function witnessPage({ witness }: Material): string {
  if (!witness) return '';
  const { citizen, at, view } = witness;
  const { who, age, band, traits, options, events } = citizen;
  const [chosen] = options;
  const reasons = chosen ? considerations(chosen).slice(0, 6) : [];
  const strongest = Math.max(...reasons.map(({ weight }) => Math.abs(weight)), 0.01);
  const bars = reasons
    .map(({ name, weight }) => {
      const width = ((Math.abs(weight) / strongest) * 50).toFixed(1);
      const side = weight < 0 ? 'right' : 'left';
      return `<li><span>${name}</span><u><s style="${side}:50%;width:${width}%"${weight < 0 ? ' class="against"' : ''}></s></u><b>${weight < 0 ? '−' : '+'}${Math.abs(weight).toFixed(2)}</b></li>`;
    })
    .join('');
  const life = events
    .map(({ day, moment, other, idea }) => {
      const text = momentText(moment, other?.name ?? null, idea);
      return `<li><b>${day < 0 ? '' : dateFromTick(day).year}</b>${safe(text)}</li>`;
    })
    .join('');
  const lives = livelihood(citizen);
  return `<section class="witness"><h2>One of them: ${safe(who.name)}</h2>
${view ? `<figure>${picture(view, `Where ${who.name} is`)}</figure>` : ''}
<p>${safe(who.name)} is ${age} years old and of the ${safe(band)} people. ${safe(character(traits))}. ${lives ? safe(lives) : ''}</p>
<div class="told"><div><h3>Right now</h3><p>${safe(doing(citizen))}.</p>
${chosen ? `<h3>Why</h3><p>“${safe(optionName(chosen, citizen, at))}” was the best of ${plural(options.length, 'thing', 'things')} that came to mind. These numbers decided it:</p><ul class="why">${bars}</ul>` : ''}</div>
${life ? `<ol class="life">${life}</ol>` : ''}</div></section>`;
}

function deathsPage(years: Year[]): string {
  const causes = causesOf(years);
  const all = causes.reduce((sum, { count }) => sum + count, 0);
  if (all === 0) return '';
  const top = causes[0]?.count ?? 1;
  const rows = causes
    .map(
      ({ cause, count }) =>
        `<li><span>${causeText(cause)}</span><u><s style="left:0;width:${((100 * count) / top).toFixed(1)}%"></s></u><b>${count.toLocaleString('en')}</b></li>`,
    )
    .join('');
  const born = years.reduce((sum, { births }) => sum + births, 0);
  return `<section><h2>All of them</h2>
<p>${born.toLocaleString('en')} people were born in this time, and ${all.toLocaleString('en')} died. This is what they died of.</p><ul class="why causes">${rows}</ul></section>`;
}

function colophon({ seed, link, deeds }: Material): string {
  const touched =
    deeds === 0
      ? 'Nobody interfered with it.'
      : `Somebody interfered with it ${deeds === 1 ? 'once' : `${number(deeds)} times`}, which the link does not repeat.`;
  return `<footer><p>This world grew in <a href="${safe(link)}" target="_blank" rel="noopener">Genesis</a>, from the word “${safe(seed)}”. ${touched} Every person in it decided for themselves, and every sentence here was worked out from the record of what they did. Nothing was made up, and no language model was involved.</p></footer>`;
}

const STYLE = `
:root{color-scheme:light;--ink:#16191d;--quiet:#5d6670;--line:#d9dde1;--people:#a86008;--soft:#f3dcbb}
*{box-sizing:border-box}
body{margin:0;background:#fff;color:var(--ink);font:18px/1.6 Charter,"Bitstream Charter","Iowan Old Style",Georgia,serif;font-variant-numeric:oldstyle-nums}
main{max-width:980px;margin:0 auto;padding:0 32px 80px}
img{display:block;width:100%;height:auto;border-radius:3px}
h1,h2,h3{line-height:1.12;text-wrap:balance;font-weight:700;margin:0}
h1{font-size:clamp(38px,7vw,76px);letter-spacing:-.022em;margin-top:44px}
h2{font-size:clamp(28px,4.4vw,42px);letter-spacing:-.012em}
h3{font-size:18px;margin:22px 0 4px}
p{margin:0 0 .8em;text-wrap:pretty}
a{color:inherit;text-decoration-color:var(--people);text-underline-offset:3px}
header{padding-top:32px}
header p{font-size:22px;color:var(--quiet);margin-top:12px}
section{margin-top:96px}
section>h2{margin-bottom:22px}
section>p{max-width:64ch}
figure{margin:0 0 28px}
figcaption,small{font-size:15px;color:var(--quiet)}
figcaption{margin-top:8px}
ol,ul{list-style:none;margin:0;padding:0}
.contents{margin-top:56px}
.contents ol{margin-bottom:44px;border-top:1px solid var(--line)}
.contents li{display:flex;gap:4px;padding:9px 0;border-bottom:1px solid var(--line)}
.contents span,.contents b,.head p{color:var(--quiet);font-weight:400}
.contents b{width:28px}.contents span{margin-left:auto}
svg{display:block;width:100%;height:auto;overflow:visible}
svg text{font-size:14px;dominant-baseline:hanging;fill:var(--quiet);font-variant-numeric:lining-nums}
.grid,.cut{stroke:var(--line);fill:none}
.cut{stroke-dasharray:3 4;stroke:#aab1b8}
.fill{fill:var(--soft)}.faint{fill:#16191d;fill-opacity:.16}
.line{fill:none;stroke:var(--people);stroke-width:2;stroke-linejoin:round}
.head{display:grid;grid-template-columns:1fr 160px;align-items:end;gap:2px 24px;margin-bottom:20px}
.head p{grid-column:1;margin:0}
.spark{grid-column:2;grid-row:1/3}
.told{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,1fr);gap:20px 48px}
.told.alone{display:block;max-width:64ch}
.told ol{font-size:16px;line-height:1.45}
.told li{display:grid;grid-template-columns:44px 1fr;padding:6px 0;border-bottom:1px solid var(--line)}
.told li b{font-weight:400;color:var(--quiet)}
.wide{overflow-x:auto}
table{width:100%;border-collapse:collapse;font-size:16px}
th,td{text-align:left;padding:8px 14px 8px 0;border-bottom:1px solid var(--line);vertical-align:baseline}
thead th{font-weight:400;color:var(--quiet);font-size:15px}
tbody th{font-weight:700;white-space:nowrap}
.words{font-size:15px}.words td{font-style:italic}
th small{margin-left:8px;font-weight:400}
th .banner{display:inline-block;height:26px;width:auto;margin:-6px 9px -6px 0;vertical-align:middle;print-color-adjust:exact;-webkit-print-color-adjust:exact}
th i{display:inline-block;width:11px;height:11px;border-radius:2px;margin-right:9px}
.why li{display:grid;grid-template-columns:110px 1fr 56px;align-items:center;gap:12px;font-size:16px;padding:2px 0}
.why u{position:relative;height:12px;text-decoration:none}
.why s{position:absolute;top:0;bottom:0;background:var(--people);border-radius:2px}
.why .against{background:#7a8590}
.why b{font-weight:400;text-align:right;font-variant-numeric:lining-nums tabular-nums}
.causes{max-width:640px}
footer{margin-top:96px;padding-top:20px;border-top:1px solid var(--line);color:var(--quiet);max-width:64ch}
@media(max-width:640px){svg text{font-size:34px}.chart figcaption{margin-top:18px}main{padding:0 18px 60px}body{font-size:17px}.told{grid-template-columns:1fr}.head{grid-template-columns:1fr 96px}section{margin-top:72px}}
@media print{body{font-size:11pt}main{max-width:none;padding:0}section{margin-top:0;padding-top:24pt}section:not(.contents){break-before:page}h2,h3,.head{break-after:avoid}h1{margin-top:20pt;font-size:40pt}.contents{margin-top:0;padding-top:16pt}.contents li{padding:2pt 0}.contents ol{margin-bottom:18pt}header{padding-top:0}.chart svg{height:92pt}th,td{padding:3.5pt 10pt 3.5pt 0;font-size:10pt}.told li{padding:3pt 0}figure,tr,li{break-inside:avoid}.fill,.faint,s,i{print-color-adjust:exact;-webkit-print-color-adjust:exact}@page{margin:16mm}}
`;
