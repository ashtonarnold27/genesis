import { ACTIVITIES, type Citizen, type Option, REASONS } from '@genesis/protocol';
import { describe, expect, it } from 'vitest';
import { agoText, character, considerations, dayText, momentText, optionName } from './words';

const option = (
  activity: (typeof ACTIVITIES)[number],
  goal: [number, number] = [0, 0],
): Option => ({
  activity: ACTIVITIES.indexOf(activity),
  goal,
  weights: REASONS.map(() => 0),
});

const citizen = {
  places: [
    { spot: [20, 0], seen: 0, bounty: 2, water: 1, people: 0, toldBy: { id: 8, name: 'Neva' } },
    { spot: [0, 10], seen: 0, bounty: 2, water: 1, people: 0, toldBy: null },
  ],
} as unknown as Citizen;

describe('words about people', () => {
  it('says where a journey leads and how they know of the place', () => {
    const name = (goal: [number, number]) => optionName(option('travel', goal), citizen, [0, 0]);
    expect(name([20, 0])).toBe('Walk 40 km to a place Neva told them about');
    expect(name([0, 10])).toBe('Walk 20 km to a place they remember');
    expect(name([3, 0])).toBe('Join someone here');
    expect(name([30, 40])).toBe('Follow someone 100 km away');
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
