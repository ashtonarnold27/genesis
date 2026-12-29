import { ACTIVITIES, type Citizen, MOTIVES, NEWS, type Option, REASONS } from '@genesis/protocol';
import { describe, expect, it } from 'vitest';
import {
  agoText,
  annalText,
  cargoText,
  causeText,
  character,
  civicsText,
  commerceText,
  considerations,
  cropText,
  dayText,
  doing,
  ideasText,
  livelihood,
  momentText,
  motives,
  optionName,
  policyText,
  priceLevel,
  priceText,
  realmTitle,
  sizeName,
  storeText,
  tributeText,
  trustText,
  unrestText,
} from './words';

const option = (
  activity: (typeof ACTIVITIES)[number],
  goal: [number, number] = [0, 0],
): Option => ({
  activity: ACTIVITIES.indexOf(activity),
  goal,
  weights: REASONS.map(() => 0),
});

const citizen = {
  aboard: 0,
  crafts: [0, 0, 0, 0],
  cargo: null,
  home: null,
  places: [
    {
      spot: [20, 0],
      seen: 0,
      bounty: 2,
      water: 1,
      people: 0,
      toldBy: { id: 8, name: 'Neva' },
      name: null,
    },
    { spot: [0, 10], seen: 0, bounty: 2, water: 1, people: 0, toldBy: null, name: 'Orrin' },
  ],
} as unknown as Citizen;

describe('words about towns', () => {
  it('names a place by its size', () => {
    expect([3, 40, 100, 300].map(sizeName)).toEqual(['Hamlet', 'Village', 'Town', 'City']);
  });

  it('says what stands and what is being built', () => {
    expect(civicsText([0, 0, 0, 0, 0])).toBeNull();
    expect(civicsText([0.4, 0, 0, 0, 0])).toBe('Granary 40% built');
    expect(civicsText([1, 0, 1, 0, 0])).toBe('Granary and wells');
    expect(civicsText([1, 1, 1, 0.134, 0])).toBe(
      'Granary, market hall and wells. Temple 13% built',
    );
  });

  it('says who feeds whom', () => {
    expect(tributeText(0.3)).toBeNull();
    expect(tributeText(1200)).toBe('Its realm sent it 1,200 days of food last month.');
    expect(tributeText(-1)).toBe('Sent 1 day of food to its capital last month.');
  });

  it('tells of buildings in lives and in the annals', () => {
    expect(momentText(22, null, 1)).toBe('Finished a market hall for the town');
    const news = NEWS.indexOf('raised');
    const annal = { day: 0, news, who: 'Orrin', whom: null, idea: 2, spot: [0, 0], place: 'Vale' };
    expect(annalText(annal as Parameters<typeof annalText>[0])).toBe(
      'Vale finished the wells, the first in the world.',
    );
  });
});

describe('words about people', () => {
  it('says where a journey leads and how they know of the place', () => {
    const name = (goal: [number, number]) => optionName(option('travel', goal), citizen, [0, 0]);
    expect(name([20, 0])).toBe('Go 40 km to a place Neva told them about');
    expect(name([0, 10])).toBe('Go 20 km to a place they remember');
    expect(name([3, 0])).toBe('Join someone here');
    expect(name([30, 40])).toBe('Follow someone 100 km away');
  });

  it('knows the way home', () => {
    const settled = { ...citizen, home: { spot: [0, 10], name: 'Kemwick' } } as Citizen;
    expect(optionName(option('travel', [0, 10]), settled, [0, 0])).toBe('Go 20 km home to Kemwick');
  });

  it('says where someone lives and who taught them to farm', () => {
    const life = (home: Citizen['home'], farming: number, taughtBy: Citizen['taughtBy']) =>
      livelihood({ ...citizen, home, farming, taughtBy });
    expect(life(null, 0, null)).toBeNull();
    expect(life({ spot: [0, 0], name: 'Kemwick' }, 0.9, { id: 8, name: 'Neva' })).toBe(
      'Lives in Kemwick. A skilled farmer, taught by Neva.',
    );
    expect(life(null, 0.4, null)).toBe('Knows how to farm, self-taught.');
  });

  it('knows a sailor from a walker', () => {
    const at = (name: string, goal: [number, number], more: Partial<Citizen> = {}) =>
      doing({ ...citizen, aboard: 2, activity: ACTIVITIES.indexOf(name as never), goal, ...more });
    expect(at('fish', [3, 3])).toBe('Fishing from a boat');
    expect(at('travel', [0, 10])).toBe('Sailing to Orrin');
    expect(at('trade', [0, 10], { cargo: { good: 3, units: 6 } })).toBe(
      'Shipping 6 tools to Orrin',
    );
    expect(at('explore', [9, 9])).toBe('Sailing to an unknown shore');
    expect(causeText('sea')).toBe('shipwreck');
  });

  it('follows goods out and home again', () => {
    const home: Citizen['home'] = { spot: [0, 0], name: 'Kemwick' };
    const trade = ACTIVITIES.indexOf('trade');
    const trader = { ...citizen, home, activity: trade, cargo: { good: 3, units: 6.2 } };
    expect(doing({ ...trader, goal: [0, 10] })).toBe('Taking 6 tools to Orrin');
    expect(doing({ ...trader, goal: [0, 0] })).toBe('Coming home with 6 tools');
    expect(optionName(option('trade', [0, 10]), trader, [0, 0])).toBe('Take goods 20 km to Orrin');
    expect(cargoText({ good: 0, units: 44.7 })).toBe('45 days of food');
    expect(cargoText({ good: 4, units: 1 })).toBe('1 load of cloth');
  });

  it('names the craft that someone is best at', () => {
    expect(livelihood({ ...citizen, farming: 0, crafts: [0.3, 0, 0.7, 0] })).toBe(
      'A master smith.',
    );
  });

  it('compares prices with the usual ones', () => {
    expect(priceText({ worth: 9, usual: 9 })).toBe('fair');
    expect(priceText({ worth: 72, usual: 9 })).toBe('very dear');
    expect(priceLevel({ worth: 9, usual: 9 })).toBe(0.5);
    expect(priceLevel({ worth: 72, usual: 9 })).toBe(1);
  });

  it('says what a settlement sells and buys', () => {
    const market = [-90, 0, 4, 20, 0].map((balance) => ({ stock: 1, worth: 1, usual: 1, balance }));
    expect(commerceText(market)).toBe('Sells food, and buys tools.');
    expect(commerceText(market.slice(1, 3))).toBeNull();
  });

  it('describes fields and stores', () => {
    expect(cropText({ sown: 0, growth: 0 })).toBe('bare');
    expect(cropText({ sown: 40, growth: 1 })).toBe('ready to harvest');
    expect(storeText({ store: 0, people: 12 })).toBe('Empty');
    expect(storeText({ store: 900, people: 10 })).toBe('4 months');
    expect(storeText({ store: 50, people: 0 })).toBe('Left behind');
  });

  it('tells the news of the realms', () => {
    const news = (name: (typeof NEWS)[number], place: string | null = null, idea = 0) =>
      annalText({
        day: 0,
        news: NEWS.indexOf(name),
        who: 'Anwick',
        whom: 'Belham',
        idea,
        place,
        spot: [0, 0],
      });
    expect(news('war', 'Corford')).toBe('Anwick went to war with Belham over Corford.');
    expect(news('captured', 'Corford')).toBe('Anwick took Corford from Belham.');
    expect(news('captured', 'Belham')).toBe('Anwick conquered Belham.');
    expect(news('idea', 'Corford', 3)).toBe(
      'The loom was thought of for the first time, in Corford.',
    );
    // Every kind of news has words of its own.
    expect(new Set(NEWS.slice(1).map((name) => news(name))).size).toBe(NEWS.length - 1);
  });

  it('describes a realm and what its ruler wants', () => {
    expect(realmTitle({ form: 2, name: 'Anwick' })).toBe('Kingdom of Anwick');
    expect(policyText({ policy: 1, about: 'Belham' })).toBe('Make a pact with Belham');
    const weights = MOTIVES.map((name) => ({ Trust: 0.2, Risk: -0.6 })[name as string] ?? 0);
    expect(motives({ weights }).map(({ name }) => name)).toEqual(['Risk', 'Trust']);
    expect([trustText(0.9), trustText(0), trustText(-0.9)]).toEqual([
      'close friends',
      'wary',
      'bitter',
    ]);
    expect(unrestText(0.1)).toBeNull();
    expect(unrestText(0.9)).toBe('Close to breaking away');
    expect(ideasText([0, 3, 7])).toBe('Pottery, the loom and writing');
  });

  it('lists considerations by strength and leaves out empty ones', () => {
    const weighed = option('hunt');
    weighed.weights[REASONS.indexOf('Food')] = 0.4;
    weighed.weights[REASONS.indexOf('Danger')] = -0.5;
    expect(considerations(weighed).map(({ name }) => name)).toEqual(['Danger', 'Food']);
  });

  it('describes character by what stands out', () => {
    expect(character([0.5, 0.5, 0.5, 0.5, 0.5])).toBe('Even-tempered');
    expect(character([0.95, 0.5, 0.2, 0.5, 0.5])).toBe('Curious and cautious');
  });

  it('tells time in plain words', () => {
    expect(agoText(0)).toBe('today');
    expect(agoText(90)).toBe('3 months ago');
    expect(dayText(-5)).toBe('Before year 1');
    expect(dayText(0)).toBe('Year 1, early spring');
    expect(momentText(5, 'Neva')).toBe('Lost Neva');
  });
});
