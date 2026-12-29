import { BIOMES, CELL_KM, type Frame, GOODS, type Site, type WorldData } from '@genesis/protocol';
import { UserRound, X } from 'lucide-react';
import type { Session } from '../state/session';
import { type Selection, useStore } from '../state/store';
import css from './app.module.css';
import { positionOf } from './person';
import { RealmBanner } from './realm';
import {
  civicsText,
  commerceText,
  cropText,
  dayText,
  ideasText,
  priceLevel,
  priceText,
  realmTitle,
  sizeName,
  soilText,
  storeText,
  tributeText,
  unrestText,
} from './words';

/** Rivers smaller than this are streams, and are not drawn on the map. */
const RIVER_DISCHARGE = 9;

const whole = (value: number) => Math.round(value).toLocaleString();
const degrees = (value: number) => `${Math.round(value).toLocaleString().replace('-', '−')} °C`;

export function Inspector({ session }: { session: Session }) {
  const selection = useStore((s) => s.selection);
  const world = useStore((s) => s.world);
  const frame = useStore((s) => s.frame);
  if (!selection || !world || !frame) return null;

  const { title, today, facts } = describe(world, frame, selection);
  const { site } = frame;
  return (
    <aside
      data-covers="right"
      className={`${css.panel} ${css.right} ${css.place}`}
      aria-label="Selected place"
    >
      <div className={css.placeHead}>
        <h2>{site?.name ?? title}</h2>
        <button
          type="button"
          className={css.button}
          aria-label="Close"
          onClick={() => void session.select(null)}
        >
          <X aria-hidden />
        </button>
      </div>
      <p className={css.today}>
        {site?.name && `${sizeName(site.people)}, ${title.toLowerCase()}, `}
        {today}
      </p>
      {site && <Settlement session={session} site={site} frame={frame} />}
      <dl className={css.facts}>
        {facts.map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </aside>
  );
}

/** What people have built here, and who to ask about it. */
function Settlement({ session, site, frame }: { session: Session; site: Site; frame: Frame }) {
  const { founder, founded, elder, band, leader } = site;
  const realm = useStore((s) => s.realms.find(({ id }) => id === site.realm));
  const unrest = realm ? unrestText(site.unrest) : null;
  const facts: [string, string][] = [['People', whole(site.people)]];
  if (site.homes >= 0.5) facts.push(['Homes', whole(site.homes)]);
  if (site.farmers > 0) facts.push(['Know how to farm', whole(site.farmers)]);
  if (site.fields >= 1) {
    facts.push(['Fields', `${whole(site.fields)} plots, ${cropText(site)}`]);
    facts.push(['Soil', soilText(site.wear)]);
    facts.push(['Food in store', storeText(site)]);
  }
  const built = civicsText(site.civics);
  if (built) facts.push(['For everyone', built]);
  if (leader) facts.push(['Led by', leader.name]);
  if (site.ideas.length > 0) {
    facts.push(['Known here', ideasText(site.ideas)]);
  }
  const tribute = realm ? tributeText(site.tribute) : null;
  const alive = founder !== null && positionOf(frame.people, founder.id) !== null;
  return (
    <div className={css.settlement}>
      {realm && (
        <button
          type="button"
          className={css.allegiance}
          onClick={() => session.selectRealm(realm.id)}
        >
          <RealmBanner realm={realm} />
          {realmTitle(realm)}
        </button>
      )}
      {tribute && <p className={css.note}>{tribute}</p>}
      {unrest && <p className={css.note}>{unrest}.</p>}
      <dl className={css.facts}>
        {facts.map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {site.market.length > 0 && <Market session={session} site={site} />}
      {founder && founded !== null && (
        <p className={css.note}>
          Founded by{' '}
          {alive ? (
            <button
              type="button"
              className={css.link}
              onClick={() => session.selectPerson(founder.id, true)}
            >
              {founder.name}
            </button>
          ) : (
            founder.name
          )}{' '}
          of the {band} people. {dayText(founded)}.
          {site.firstName && ` They called it ${site.firstName}.`}
        </p>
      )}
      {elder && (
        <button
          type="button"
          className={css.meet}
          onClick={() => session.selectPerson(elder.id, true)}
        >
          <UserRound aria-hidden />
          Meet {elder.name}, the eldest
        </button>
      )}
    </div>
  );
}

/** What there is of each good, what it is worth here, and who they trade with. */
function Market({ session, site }: { session: Session; site: Site }) {
  const trades = commerceText(site.market);
  return (
    <section className={css.market} aria-label="Market">
      <h3>
        Market<small>cheap to dear</small>
      </h3>
      <ul>
        {site.market.map((ware, i) => (
          <li key={GOODS[i]}>
            <span>{GOODS[i]}</span>
            <span>{whole(ware.stock)}</span>
            <i
              role="img"
              aria-label={`${GOODS[i]} is ${priceText(ware)}`}
              title={`Worth ${ware.worth.toFixed(1)} days of food each. ${ware.usual.toFixed(1)} is usual.`}
            >
              <b style={{ left: `${priceLevel(ware) * 100}%` }} />
            </i>
          </li>
        ))}
      </ul>
      {trades && <p className={css.note}>{trades}</p>}
      {site.partners.length > 0 && (
        <p className={css.note}>
          Trades with{' '}
          {site.partners.map(({ spot, name }, i) => (
            <span key={spot.join()}>
              {i > 0 && (i === site.partners.length - 1 ? ' and ' : ', ')}
              <button
                type="button"
                className={css.link}
                onClick={() =>
                  session.visitPlace({ x: Math.floor(spot[0]), y: Math.floor(spot[1]) })
                }
              >
                {name ?? 'a deserted village'}
              </button>
            </span>
          ))}
          .
        </p>
      )}
    </section>
  );
}

function describe(world: WorldData, frame: Frame, place: Selection) {
  const cell = place.y * world.width + place.x;
  const biome = world.biome[cell] ?? 0;
  const elevation = world.elevation[cell] ?? 0;
  const temperature = world.temperature[cell] ?? 0;
  const discharge = world.discharge[cell] ?? 0;

  const region =
    Math.floor((place.y * frame.regionsHigh) / world.height) * frame.regionsWide +
    Math.floor((place.x * frame.regionsWide) / world.width);
  const weather = (channel: number) => (frame.weather[region * 4 + channel] ?? 0) / 255;
  const now = temperature + (weather(3) - 0.5) * 80;
  const isWater = biome < 2;

  const hazard = (channel: number) => (frame.hazards[region * 4 + channel] ?? 0) / 255;

  let ground = '';
  if (!isWater) {
    if (hazard(0) > 0.02) ground = ', on fire';
    else if (hazard(1) > 0.4) ground = ', burnt ground';
    else if (weather(0) > 0.35 && now < 4) ground = ', snow on the ground';
    else if (weather(2) < 0.1) ground = ', parched soil';
    else if (weather(1) > 0.6) ground = ', in full leaf';
  }

  const facts: [string, string][] = [];
  const ill = Math.round(hazard(2) * 25.5);
  if (ill > 0) facts.push(['Ill with the plague', whole(ill)]);
  for (const { days, warmth, rain, reach } of spellsOf(frame.spells)) {
    if (Math.hypot(place.x - reach.x, place.y - reach.y) > reach.radius) continue;
    const name = warmth < -4 ? 'Deep cold' : rain > 1 ? 'Long rain' : 'Drought';
    facts.push([name, `${whole(Math.max(1, days / 30))} months left`]);
  }
  if (biome === 0) {
    facts.push(['Depth', `${whole(-elevation)} m`]);
  } else {
    facts.push(['Elevation', `${whole(elevation)} m`]);
  }
  facts.push(['Yearly average', degrees(temperature)]);
  if (biome !== 0) {
    facts.push(['Rainfall', `${whole(world.rainfall[cell] ?? 0)} mm a year`]);
    if (discharge >= RIVER_DISCHARGE) facts.push(['River flow', `${whole(discharge)} m³/s`]);
    if (place.route) facts.push(['Downstream to the sea', `${whole(routeKm(place.route))} km`]);
  }

  const name = BIOMES[biome] ?? 'Unknown';
  return {
    title: discharge >= 150 && biome > 1 ? `River in ${name.toLowerCase()}` : name,
    today: `${degrees(now)} today${ground}`,
    facts,
  };
}

function spellsOf(spells: Float32Array) {
  return Array.from({ length: spells.length / 6 }, (_, i) => {
    const [x = 0, y = 0, radius = 0, days = 0, warmth = 0, rain = 1] = spells.subarray(i * 6);
    return { reach: { x, y, radius }, days, warmth, rain };
  });
}

function routeKm(route: Float32Array): number {
  let cells = 0;
  for (let i = 2; i < route.length; i += 2) {
    const [ax = 0, ay = 0, bx = 0, by = 0] = route.subarray(i - 2, i + 2);
    cells += Math.hypot(bx - ax, by - ay);
  }
  return cells * CELL_KM;
}
