// Game data: difficulties, vessel classes and the 24 levels.
// Pure data, no DOM: also imported by the node tests.

import { N_ } from './i18n.js';

export const DIFFICULTIES = [
  { id: 'supereasy', name: N_('Super easy'), lives: 5, detect: 0.45, accuracy: 0.35, damage: 0.45, torpedoes: 26, enemySpeed: 0.75, assist: 2, dud: 0, scoreMul: 0.5, decoys: 5, battery: 0.55 },
  { id: 'easy', name: N_('Easy'), lives: 4, detect: 0.65, accuracy: 0.55, damage: 0.7, torpedoes: 20, enemySpeed: 0.87, assist: 2, dud: 0, scoreMul: 0.75, decoys: 4, battery: 0.75 },
  { id: 'normal', name: N_('Normal'), lives: 3, detect: 1.0, accuracy: 0.8, damage: 1.0, torpedoes: 16, enemySpeed: 1.0, assist: 1, dud: 0.02, scoreMul: 1, decoys: 3, battery: 1 },
  { id: 'hard', name: N_('Hard'), lives: 3, detect: 1.25, accuracy: 1.0, damage: 1.25, torpedoes: 14, enemySpeed: 1.1, assist: 1, dud: 0.05, scoreMul: 1.5, decoys: 3, battery: 1.15 },
  { id: 'superhard', name: N_('Super hard'), lives: 2, detect: 1.55, accuracy: 1.2, damage: 1.55, torpedoes: 12, enemySpeed: 1.2, assist: 0, dud: 0.08, scoreMul: 2, decoys: 2, battery: 1.3 },
  { id: 'insane', name: N_('Insane'), lives: 1, detect: 1.95, accuracy: 1.4, damage: 2.0, torpedoes: 10, enemySpeed: 1.32, assist: 0, dud: 0.1, scoreMul: 3, decoys: 1, battery: 1.5 },
];

export function difficulty(id) {
  return DIFFICULTIES.find((d) => d.id === id) || DIFFICULTIES[2];
}

// Vessel classes. len/draft/height in world units (1 unit = 1 m on the HUD).
// hp = torpedo hits to sink. escort: has sonar and depth charges.
export const SHIPS = {
  coaster:   { name: N_('Coaster'), len: 70, draft: 7, height: 26, tons: 1400, hp: 1, speed: 24, kind: 'merchant', points: 0 },
  freighter: { name: N_('Freighter'), len: 128, draft: 11, height: 40, tons: 5200, hp: 2, speed: 20, kind: 'merchant' },
  tanker:    { name: N_('Tanker'), len: 150, draft: 12, height: 30, tons: 8400, hp: 2, speed: 18, kind: 'merchant', burns: true },
  reefer:    { name: N_('Reefer'), len: 112, draft: 10, height: 38, tons: 4200, hp: 1, speed: 26, kind: 'merchant' },
  liner:     { name: N_('Troop liner'), len: 190, draft: 13, height: 58, tons: 16800, hp: 3, speed: 24, kind: 'merchant' },
  trawler:   { name: N_('Armed trawler'), len: 52, draft: 5, height: 28, tons: 600, hp: 1, speed: 26, kind: 'escort', sonar: 380, charges: 3, points: 1200, gun: 1 },
  corvette:  { name: N_('Corvette'), len: 72, draft: 6, height: 32, tons: 950, hp: 1, speed: 36, kind: 'escort', sonar: 470, charges: 5, points: 1800, gun: 1 },
  destroyer: { name: N_('Destroyer'), len: 104, draft: 6, height: 34, tons: 1700, hp: 1, speed: 52, kind: 'escort', sonar: 540, charges: 7, points: 2600, gun: 2, rams: true },
  frigate:   { name: N_('Frigate'), len: 94, draft: 6, height: 34, tons: 1400, hp: 1, speed: 42, kind: 'escort', sonar: 620, charges: 6, points: 2400, gun: 2, hedgehog: true },
  launch:    { name: N_('Motor launch'), len: 34, draft: 2, height: 14, tons: 80, hp: 1, speed: 58, kind: 'escort', sonar: 300, charges: 2, points: 900, gun: 1, small: true },
};

export const PLANES = {
  patrol: { name: N_('Patrol flying boat'), speed: 70, bombs: 2, radar: 0, points: 1500, hp: 3 },
  bomber: { name: N_('Radar bomber'), speed: 95, bombs: 3, radar: 900, points: 2000, hp: 3 },
  blimp:  { name: N_('Patrol airship'), speed: 22, bombs: 2, radar: 600, points: 2500, hp: 6 },
};

// Theatre presets: palette and weather. Renderers derive everything else.
export const THEATRES = {
  northsea:  { name: N_('North Sea'),       water: ['#3f7f8f', '#16404d', '#061923'], sky: 'day' },
  kattegat:  { name: N_('Kattegat'),        water: ['#3d7d84', '#164247', '#07191c'], sky: 'day' },
  atlantic:  { name: N_('North Atlantic'),  water: ['#2f6f9a', '#0f3557', '#030c1a'], sky: 'day' },
  arctic:    { name: N_('Arctic Sea'),      water: ['#4f8aa0', '#1a4459', '#04121b'], sky: 'day', ice: true },
  biscay:    { name: N_('Bay of Biscay'),   water: ['#2a7aa8', '#0d3a63', '#021022'], sky: 'day' },
  southern:  { name: N_('Southern Ocean'),  water: ['#2a8fa6', '#0b4a66', '#03141f'], sky: 'day' },
};

// What the time of day and the weather are called on screen.
export const TIMES = { dawn: N_('dawn'), day: N_('day'), dusk: N_('dusk'), night: N_('night') };
export const WEATHERS = { clear: N_('clear'), overcast: N_('overcast'), rain: N_('rain'), storm: N_('storm'), fog: N_('fog'), snow: N_('snow') };

// Waves: each entry is a convoy group spawned when the previous one is
// thinned out or after `at` seconds. Ship lists use class ids.
// time: dawn | day | dusk | night; weather: clear | overcast | rain | storm | fog | snow
export const LEVELS = [
  // --- Operation 1: Kattegatt (training) -------------------------------------------
  { name: N_('First Patrol'), op: N_('Kattegatt'), theatre: 'kattegat', time: 'day', weather: 'clear', sea: 0.35, width: 3600, seabed: 220, thermo: 0, quota: 0.5,
    brief: N_('Lone merchants hug the coast. No escorts reported. Get close, lead your shots, and learn the boat.'),
    waves: [{ ships: ['coaster', 'freighter'] }, { ships: ['freighter', 'coaster'] }, { ships: ['reefer'] }], divers: 3 },
  { name: N_('Coastal Traffic'), op: N_('Kattegatt'), theatre: 'kattegat', time: 'day', weather: 'overcast', sea: 0.45, width: 4000, seabed: 230, thermo: 0, quota: 0.5,
    brief: N_('An armed trawler now shepherds the coasters. Stay deep and quiet when it starts pinging.'),
    waves: [{ ships: ['coaster', 'freighter'], escorts: ['trawler'] }, { ships: ['freighter', 'coaster', 'coaster'] }, { ships: ['tanker'], escorts: ['trawler'] }], divers: 3 },
  { name: N_('Harbour Mouth'), op: N_('Kattegatt'), theatre: 'kattegat', time: 'dusk', weather: 'clear', sea: 0.3, width: 4200, seabed: 200, thermo: 0, quota: 0.5, mines: 8,
    brief: N_('Moored mines guard the approaches. Watch the chains and pick your way through the field.'),
    waves: [{ ships: ['freighter', 'reefer'], escorts: ['trawler'] }, { ships: ['tanker', 'coaster'], escorts: ['trawler'] }, { ships: ['freighter', 'freighter'] }], divers: 4 },
  { name: N_('Night Crossing'), op: N_('Kattegatt'), theatre: 'kattegat', time: 'night', weather: 'clear', sea: 0.4, width: 4400, seabed: 240, thermo: 0, quota: 0.55,
    brief: N_('Darkness hides you on the surface - and them. Their searchlights sweep the water; stay out of the beams.'),
    waves: [{ ships: ['freighter', 'coaster', 'reefer'], escorts: ['corvette'] }, { ships: ['tanker', 'freighter'], escorts: ['trawler'] }, { ships: ['liner'], escorts: ['corvette'] }], divers: 4 },

  // --- Operation 2: Skagerrak ---------------------------------------------------------
  { name: N_('Skagerrak Gate'), op: N_('Skagerrak'), theatre: 'northsea', time: 'day', weather: 'overcast', sea: 0.55, width: 4600, seabed: 300, thermo: 160, quota: 0.55,
    brief: N_('Deeper water and a thermal layer at 160 m. Below it their sonar goes half deaf.'),
    waves: [{ ships: ['freighter', 'freighter', 'coaster'], escorts: ['corvette'] }, { ships: ['tanker', 'reefer'], escorts: ['corvette', 'trawler'] }, { ships: ['freighter', 'tanker'], escorts: ['corvette'] }], divers: 4 },
  { name: N_('Eyes in the Sky'), op: N_('Skagerrak'), theatre: 'northsea', time: 'day', weather: 'clear', sea: 0.45, width: 4800, seabed: 300, thermo: 150, quota: 0.55, planes: { type: 'patrol', every: 40 },
    brief: N_('Flying boats patrol the strait. A surfaced boat is a target. Man the deck gun, or dive.'),
    waves: [{ ships: ['freighter', 'reefer', 'coaster'], escorts: ['corvette'] }, { ships: ['tanker', 'tanker'], escorts: ['corvette'] }, { ships: ['liner', 'freighter'], escorts: ['corvette', 'trawler'] }], divers: 4 },
  { name: N_('Fog Bank'), op: N_('Skagerrak'), theatre: 'northsea', time: 'dawn', weather: 'fog', sea: 0.35, width: 5000, seabed: 280, thermo: 150, quota: 0.55, mines: 6,
    brief: N_('Thick fog. Nobody sees far - use the sonar strip and trust your stopwatch.'),
    waves: [{ ships: ['freighter', 'coaster', 'coaster'], escorts: ['corvette'] }, { ships: ['tanker', 'freighter', 'reefer'], escorts: ['destroyer'] }, { ships: ['freighter', 'freighter'], escorts: ['corvette'] }], divers: 5 },
  { name: N_('Destroyer Screen'), op: N_('Skagerrak'), theatre: 'northsea', time: 'dusk', weather: 'rain', sea: 0.6, width: 5200, seabed: 320, thermo: 170, quota: 0.6,
    brief: N_('Fast destroyers screen a troop liner. They ram what they find on the surface.'),
    waves: [{ ships: ['freighter', 'tanker'], escorts: ['destroyer'] }, { ships: ['liner', 'reefer', 'coaster'], escorts: ['destroyer', 'corvette'] }, { ships: ['tanker', 'freighter'], escorts: ['destroyer'] }], divers: 5 },

  // --- Operation 3: North Atlantic ---------------------------------------------------
  { name: N_('Western Approaches'), op: N_('North Atlantic'), theatre: 'atlantic', time: 'day', weather: 'overcast', sea: 0.7, width: 5600, seabed: 420, thermo: 180, quota: 0.55,
    brief: N_('Open ocean and a big convoy. Long swells push the periscope under - mind your trim.'),
    waves: [{ ships: ['freighter', 'freighter', 'tanker', 'reefer'], escorts: ['corvette', 'corvette'] }, { ships: ['liner', 'freighter', 'coaster'], escorts: ['destroyer'] }, { ships: ['tanker', 'tanker', 'freighter'], escorts: ['corvette', 'destroyer'] }], divers: 5 },
  { name: N_('Wolf Night'), op: N_('North Atlantic'), theatre: 'atlantic', time: 'night', weather: 'clear', sea: 0.6, width: 5800, seabed: 440, thermo: 180, quota: 0.6, planes: { type: 'patrol', every: 55 },
    brief: N_('Attack surfaced under the stars. Escorts fire star shells when alarmed.'),
    waves: [{ ships: ['freighter', 'tanker', 'freighter', 'coaster'], escorts: ['corvette', 'destroyer'] }, { ships: ['liner', 'reefer'], escorts: ['destroyer', 'corvette'] }, { ships: ['tanker', 'freighter', 'freighter'], escorts: ['corvette', 'corvette'] }], divers: 5 },
  { name: N_('Gale Force'), op: N_('North Atlantic'), theatre: 'atlantic', time: 'day', weather: 'storm', sea: 1.0, width: 6000, seabed: 450, thermo: 200, quota: 0.55,
    brief: N_('A full gale. Torpedoes porpoise in heavy seas, but the escorts can barely hear you.'),
    waves: [{ ships: ['freighter', 'tanker', 'reefer'], escorts: ['corvette', 'trawler'] }, { ships: ['liner', 'freighter', 'freighter'], escorts: ['destroyer', 'corvette'] }, { ships: ['tanker', 'tanker'], escorts: ['destroyer'] }], divers: 5 },
  { name: N_('Hunter Group'), op: N_('North Atlantic'), theatre: 'atlantic', time: 'dawn', weather: 'clear', sea: 0.55, width: 6000, seabed: 460, thermo: 190, quota: 0.6, hunters: ['frigate', 'frigate'], planes: { type: 'bomber', every: 50 },
    brief: N_('A hunter-killer group is out looking for YOU. Frigates throw ahead-firing bomb patterns.'),
    waves: [{ ships: ['freighter', 'tanker', 'freighter'], escorts: ['corvette'] }, { ships: ['liner', 'tanker'], escorts: ['destroyer', 'corvette'] }, { ships: ['freighter', 'reefer', 'freighter', 'coaster'], escorts: ['corvette', 'destroyer'] }], divers: 6 },

  // --- Operation 4: Arctic convoy ----------------------------------------------------
  { name: N_('Ice Edge'), op: N_('Arctic Run'), theatre: 'arctic', time: 'day', weather: 'snow', sea: 0.5, width: 6000, seabed: 380, thermo: 140, quota: 0.6, ice: 0.25,
    brief: N_('Pack ice drifts on the surface. You cannot surface under a floe - plan where to breathe.'),
    waves: [{ ships: ['freighter', 'freighter', 'tanker'], escorts: ['corvette', 'trawler'] }, { ships: ['reefer', 'freighter', 'coaster'], escorts: ['destroyer'] }, { ships: ['tanker', 'freighter', 'liner'], escorts: ['corvette', 'destroyer'] }], divers: 5 },
  { name: N_('Polar Night'), op: N_('Arctic Run'), theatre: 'arctic', time: 'night', weather: 'snow', sea: 0.6, width: 6200, seabed: 400, thermo: 150, quota: 0.6, ice: 0.3,
    brief: N_('Weeks without sunrise. The aurora lights the sea; the escorts light the rest.'),
    waves: [{ ships: ['freighter', 'tanker', 'freighter'], escorts: ['destroyer', 'corvette'] }, { ships: ['liner', 'freighter'], escorts: ['destroyer', 'trawler'] }, { ships: ['tanker', 'tanker', 'reefer'], escorts: ['corvette', 'corvette'] }], divers: 6 },
  { name: N_('Bear Island'), op: N_('Arctic Run'), theatre: 'arctic', time: 'dusk', weather: 'clear', sea: 0.45, width: 6400, seabed: 360, thermo: 140, quota: 0.6, ice: 0.2, mines: 10, planes: { type: 'patrol', every: 45 },
    brief: N_('Minefields, aircraft and ice. The convoy routes north of the island; so do you.'),
    waves: [{ ships: ['freighter', 'freighter', 'coaster', 'tanker'], escorts: ['corvette', 'destroyer'] }, { ships: ['liner', 'reefer'], escorts: ['destroyer', 'destroyer'] }, { ships: ['tanker', 'freighter', 'freighter'], escorts: ['corvette', 'frigate'] }], divers: 6 },
  { name: N_('Frozen Gauntlet'), op: N_('Arctic Run'), theatre: 'arctic', time: 'night', weather: 'storm', sea: 0.85, width: 6600, seabed: 420, thermo: 160, quota: 0.6, ice: 0.3, hunters: ['frigate'],
    brief: N_('Storm, ice and a hunter frigate. Survive it and the fleet will remember your name.'),
    waves: [{ ships: ['freighter', 'tanker', 'liner'], escorts: ['destroyer', 'corvette'] }, { ships: ['tanker', 'freighter', 'freighter', 'reefer'], escorts: ['frigate', 'corvette'] }, { ships: ['liner', 'tanker'], escorts: ['destroyer', 'destroyer'] }], divers: 6 },

  // --- Operation 5: Bay of Biscay -----------------------------------------------------
  { name: N_('Transit'), op: N_('Biscay'), theatre: 'biscay', time: 'day', weather: 'clear', sea: 0.4, width: 6400, seabed: 480, thermo: 200, quota: 0.55, planes: { type: 'bomber', every: 35 },
    brief: N_('The bay is an aircraft hunting ground. Radar bombers find a surfaced boat from far away.'),
    waves: [{ ships: ['freighter', 'reefer', 'coaster'], escorts: ['launch', 'corvette'] }, { ships: ['tanker', 'freighter'], escorts: ['destroyer', 'launch'] }, { ships: ['liner', 'freighter', 'tanker'], escorts: ['corvette', 'destroyer'] }], divers: 6 },
  { name: N_('Airship Watch'), op: N_('Biscay'), theatre: 'biscay', time: 'dawn', weather: 'overcast', sea: 0.5, width: 6600, seabed: 500, thermo: 210, quota: 0.6, planes: { type: 'blimp', every: 60 }, hunters: ['frigate'],
    brief: N_('A slow airship circles above the convoy route, calling in the hunters. Shoot it down or stay deep.'),
    waves: [{ ships: ['freighter', 'tanker', 'freighter'], escorts: ['corvette', 'launch'] }, { ships: ['liner', 'reefer', 'coaster'], escorts: ['destroyer', 'corvette'] }, { ships: ['tanker', 'tanker', 'freighter'], escorts: ['frigate', 'launch'] }], divers: 6 },
  { name: N_('Searchlight'), op: N_('Biscay'), theatre: 'biscay', time: 'night', weather: 'rain', sea: 0.6, width: 6800, seabed: 500, thermo: 220, quota: 0.6, planes: { type: 'bomber', every: 40 },
    brief: N_('Night bombers with searchlights. Motor launches dash about - too shallow for torpedoes, use the gun.'),
    waves: [{ ships: ['freighter', 'freighter', 'tanker', 'coaster'], escorts: ['launch', 'launch', 'corvette'] }, { ships: ['liner', 'tanker'], escorts: ['destroyer', 'frigate'] }, { ships: ['freighter', 'reefer', 'tanker'], escorts: ['corvette', 'destroyer'] }], divers: 6 },
  { name: N_('Black May'), op: N_('Biscay'), theatre: 'biscay', time: 'dusk', weather: 'storm', sea: 0.9, width: 7000, seabed: 520, thermo: 220, quota: 0.6, mines: 8, hunters: ['frigate', 'destroyer'], planes: { type: 'bomber', every: 38 },
    brief: N_('The hunters have the upper hand now. Every attack must count.'),
    waves: [{ ships: ['freighter', 'tanker', 'freighter'], escorts: ['corvette', 'destroyer'] }, { ships: ['liner', 'liner'], escorts: ['frigate', 'destroyer'] }, { ships: ['tanker', 'freighter', 'reefer', 'freighter'], escorts: ['corvette', 'frigate'] }], divers: 6 },

  // --- Operation 6: Southern Ocean ----------------------------------------------------
  { name: N_('Trade Winds'), op: N_('Southern Ocean'), theatre: 'southern', time: 'day', weather: 'clear', sea: 0.5, width: 7000, seabed: 520, thermo: 230, quota: 0.6, planes: { type: 'patrol', every: 45 },
    brief: N_('Clear tropical water: you can see them, and they can see you from the air.'),
    waves: [{ ships: ['freighter', 'reefer', 'tanker', 'freighter'], escorts: ['corvette', 'destroyer'] }, { ships: ['liner', 'tanker', 'coaster'], escorts: ['destroyer', 'frigate'] }, { ships: ['tanker', 'tanker', 'freighter'], escorts: ['corvette', 'destroyer'] }], divers: 6 },
  { name: N_('Coral Shoals'), op: N_('Southern Ocean'), theatre: 'southern', time: 'dusk', weather: 'clear', sea: 0.35, width: 7200, seabed: 260, thermo: 0, quota: 0.6, mines: 12, hunters: ['frigate'],
    brief: N_('Shallow reefs, no thermal layer and a dense minefield. Nowhere to hide - be quick.'),
    waves: [{ ships: ['freighter', 'freighter', 'coaster'], escorts: ['launch', 'corvette'] }, { ships: ['liner', 'reefer', 'tanker'], escorts: ['destroyer', 'launch'] }, { ships: ['tanker', 'freighter', 'freighter'], escorts: ['frigate', 'corvette'] }], divers: 6 },
  { name: N_('Monsoon'), op: N_('Southern Ocean'), theatre: 'southern', time: 'night', weather: 'storm', sea: 1.0, width: 7400, seabed: 540, thermo: 240, quota: 0.6, hunters: ['frigate', 'frigate'], planes: { type: 'bomber', every: 40 },
    brief: N_('Lightning shows them where you are, then hides you again.'),
    waves: [{ ships: ['tanker', 'freighter', 'liner'], escorts: ['destroyer', 'corvette'] }, { ships: ['freighter', 'freighter', 'reefer', 'tanker'], escorts: ['frigate', 'destroyer'] }, { ships: ['liner', 'tanker', 'tanker'], escorts: ['destroyer', 'destroyer'] }], divers: 6 },
  { name: N_('Last Patrol'), op: N_('Southern Ocean'), theatre: 'southern', time: 'dawn', weather: 'clear', sea: 0.6, width: 8000, seabed: 560, thermo: 240, quota: 0.65, mines: 10, hunters: ['frigate', 'destroyer', 'frigate'], planes: { type: 'blimp', every: 50 },
    brief: N_('Everything they have, against one boat. Bring her home.'),
    waves: [{ ships: ['liner', 'tanker', 'freighter'], escorts: ['destroyer', 'frigate'] }, { ships: ['tanker', 'tanker', 'freighter', 'reefer'], escorts: ['frigate', 'corvette', 'launch'] }, { ships: ['liner', 'liner', 'freighter'], escorts: ['destroyer', 'destroyer', 'frigate'] }], divers: 7 },
];

// Total tonnage of a level's convoys.
export function levelTonnage(lv) {
  let t = 0;
  for (const w of lv.waves) for (const s of w.ships) t += SHIPS[s].tons;
  return t;
}

// Quota in tons, rounded to 100.
export function levelQuota(lv) {
  return Math.round((levelTonnage(lv) * lv.quota) / 100) * 100;
}
