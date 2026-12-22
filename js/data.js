/* STARWEFT data.js - every rule-bearing table and tuning number. DOM-free.
   World flavour lives in atlas.js, events and dialogue in stories.js. */
// @ts-check

const D = (() => {
  const VERSION = 4;
  const TICK_MS = 400;
  const SPEEDS = [0, 1, 3, 9];
  const TICKS_PER_DAY = 10;

  /** @type {Record<GoodId, GoodDef>} */
  const GOODS = {
    ORE:     { name: 'Ore',     icon: '▦', base: 8,   cls: 'raw',  hue: 28,  desc: 'Crushed rock with something worth keeping in it.' },
    GAS:     { name: 'Gas',     icon: '◌', base: 10,  cls: 'raw',  hue: 195, desc: 'Skimmed from giants. Becomes fuel.' },
    BIO:     { name: 'Biomass', icon: '❀', base: 7,   cls: 'raw',  hue: 95,  desc: 'Grown things. Food, cloth and medicine begin here.' },
    CRYSTAL: { name: 'Crystal', icon: '◆', base: 24,  cls: 'raw',  hue: 285, desc: 'Lattice-grade. Labs quarrel over it.' },
    ALLOY:   { name: 'Alloy',   icon: '▣', base: 24,  cls: 'made', hue: 215, desc: 'Hulls, struts, and everything you build.' },
    FUEL:    { name: 'Fuel',    icon: '▲', base: 28,  cls: 'made', hue: 45,  desc: 'Every port burns it. No port has enough.' },
    FOOD:    { name: 'Food',    icon: '✦', base: 20,  cls: 'made', hue: 70,  desc: 'The oldest cargo.' },
    CLOTH:   { name: 'Cloth',   icon: '≋', base: 34,  cls: 'made', hue: 330, desc: 'Station-woven. Warm, bright, and never the same twice.' },
    MEDS:    { name: 'Meds',    icon: '✚', base: 50,  cls: 'fine', hue: 150, desc: 'Small crates. Large consequences.' },
    TECH:    { name: 'Tech',    icon: '⬡', base: 62,  cls: 'fine', hue: 175, desc: 'Parts nobody makes locally any more.' },
    RELIC:   { name: 'Relic',   icon: '✺', base: 140, cls: 'rare', hue: 255, desc: 'Loomkeeper work. Found, never made.' },
    SHINE:   { name: 'Shine',   icon: '☾', base: 70,  cls: 'rare', hue: 305, desc: 'Moon-still liquor. Contraband in tidy places.', illegal: ['vigil', 'helix', 'synod'] },
  };
  const GOOD_IDS = /** @type {GoodId[]} */ (Object.keys(GOODS));

  /** @type {Record<HullId, HullDef>} */
  const HULLS = {
    sparrow:     { name: 'Sparrow',     line: 'trade',   cargo: 14,  speed: 1.00, hp: 40,  guns: 4,  shield: 6,  survey: 1.0, berths: 1,  slots: 1, cost: 500,   fuel: 1,  rank: ['trade', 0],   desc: 'A plucky pebble with an engine. Where everyone starts.' },
    courier:     { name: 'Courier',     line: 'trade',   cargo: 26,  speed: 1.25, hp: 56,  guns: 5,  shield: 9,  survey: 1.0, berths: 4,  slots: 2, cost: 2200,  fuel: 2,  rank: ['trade', 1],   desc: 'Quick, roomy, four bolted-in berths and one good chair.' },
    freighter:   { name: 'Freighter',   line: 'trade',   cargo: 64,  speed: 0.88, hp: 110, guns: 8,  shield: 14, survey: 0.6, berths: 4,  slots: 3, cost: 7400,  fuel: 5,  rank: ['trade', 2],   desc: 'The backbone of any serious weave.' },
    liner:       { name: 'Liner',       line: 'trade',   cargo: 20,  speed: 1.15, hp: 95,  guns: 6,  shield: 16, survey: 1.0, berths: 24, slots: 3, cost: 9200,  fuel: 5,  rank: ['trade', 2],   desc: 'Rows of warm windows and a galley that almost apologises.' },
    superhauler: { name: 'Superhauler', line: 'trade',   cargo: 170, speed: 0.72, hp: 230, guns: 14, shield: 26, survey: 0.5, berths: 6,  slots: 4, cost: 32000, fuel: 13, rank: ['trade', 4],   desc: 'A cathedral of cargo.' },
    pathfinder:  { name: 'Pathfinder',  line: 'explore', cargo: 9,   speed: 1.55, hp: 38,  guns: 4,  shield: 9,  survey: 2.0, berths: 1,  slots: 2, cost: 1300,  fuel: 1,  rank: ['explore', 0], desc: 'Mostly antenna. Reads a world before breakfast.' },
    surveyor:    { name: 'Surveyor',    line: 'explore', cargo: 22,  speed: 1.35, hp: 85,  guns: 9,  shield: 20, survey: 3.4, berths: 3,  slots: 3, cost: 8600,  fuel: 3,  rank: ['explore', 2], desc: 'A travelling observatory with a rock hammer.' },
    corvette:    { name: 'Corvette',    line: 'combat',  cargo: 14,  speed: 1.20, hp: 90,  guns: 13, shield: 20, survey: 0.8, berths: 2,  slots: 2, cost: 3400,  fuel: 3,  rank: ['combat', 0],  desc: 'An escort hull. Scarred, courteous, armed.' },
    lancer:      { name: 'Lancer',      line: 'combat',  cargo: 18,  speed: 1.10, hp: 190, guns: 30, shield: 42, survey: 0.8, berths: 3,  slots: 4, cost: 17500, fuel: 7,  rank: ['combat', 3],  desc: 'One long blade and the crew that carries it.' },
  };
  const HULL_IDS = /** @type {HullId[]} */ (Object.keys(HULLS));

  /** @type {Record<ModuleId, ModuleDef>} */
  const MODULES = {
    racks:     { name: 'Outrigger Racks', icon: '▤', cost: 700,  strand: 'trade',   desc: 'Cargo strapped to the outside. +12 hold.', add: { cargo: 12 } },
    berths:    { name: 'Bunk Module',     icon: '▥', cost: 900,  strand: 'trade',   desc: 'Six more berths and a rota for the shower.', add: { berths: 6 } },
    torch:     { name: 'Torch Drive',     icon: '➤', cost: 1200, strand: 'trade',   desc: 'Hotter, louder, 25% faster.', add: { speedPct: 0.25 } },
    falsehold: { name: 'False Hold',      icon: '◫', cost: 1100, strand: 'trade',   desc: 'Inspectors see a wall. Shine rides behind it.', add: { hide: 1 } },
    kitchen:   { name: 'Proper Kitchen',  icon: '♨', cost: 600,  strand: 'trade',   desc: 'Everyone you meet leaves fed. Friendships form twice as fast.', add: { charm: 1 } },
    array:     { name: 'Survey Array',    icon: '⌖', cost: 1000, strand: 'explore', desc: 'Reads worlds faster and further down.', add: { survey: 1.4 } },
    ramscoop:  { name: 'Ramscoop',        icon: '◠', cost: 1500, strand: 'explore', desc: 'Drinks the dark. 15% faster, tougher hull.', add: { speedPct: 0.15, hp: 15 } },
    medbay:    { name: 'Tinker Bay',      icon: '✢', cost: 1000, strand: 'explore', desc: 'The hull mends itself between ports.', add: { mend: 1 } },
    lattice:   { name: 'Shield Lattice',  icon: '⬢', cost: 1300, strand: 'combat',  desc: 'Woven light. +16 shield.', add: { shield: 16 } },
    lance:     { name: 'Long Lance',      icon: '╱', cost: 1600, strand: 'combat',  desc: 'One careful line of light. +9 guns.', add: { guns: 9 } },
    flak:      { name: 'Flak Skirt',      icon: '✶', cost: 900,  strand: 'combat',  desc: 'Keeps boarders honest. +4 guns, +15 hull.', add: { guns: 4, hp: 15 } },
    decoys:    { name: 'Decoy Kites',     icon: '◇', cost: 700,  strand: 'combat',  desc: 'Three paper ships. Much easier to slip away.', add: { escape: 0.25 } },
  };
  const MODULE_IDS = /** @type {ModuleId[]} */ (Object.keys(MODULES));

  /** Player-built infrastructure. One of each per port.
   *  @type {Record<WorkId, WorkDef>} */
  const WORKS = {
    teahouse: { name: 'Tea House', icon: '♨', cost: 900, alloy: 3,  desc: 'Somewhere to sit. Mood rises, and people tell you things.' },
    garden:   { name: 'Garden',    icon: '❀', cost: 1200, alloy: 4,  desc: 'Food and biomass grow here now, whatever the lanes are doing.' },
    depot:    { name: 'Depot',     icon: '▤', cost: 1600, alloy: 7, desc: 'Deeper markets: prices move far less when you trade.' },
    relay:    { name: 'Relay',     icon: '⌁', cost: 1800, alloy: 6,  desc: 'Live prices across the sector, and earlier word of the Fray.' },
    refinery: { name: 'Workshop',  icon: '⚙', cost: 2400, alloy: 9, desc: 'What this port makes, it makes more of.' },
    yard:     { name: 'Shipyard',  icon: '⚓', cost: 3200, alloy: 12, desc: 'Buy, fit and mend ships here.' },
    bastion:  { name: 'Bastion',   icon: '⛨', cost: 3200, alloy: 12, desc: 'Pirates go around. The Fray cannot enter while any lane here stays clean.' },
  };
  const WORK_IDS = /** @type {WorkId[]} */ (Object.keys(WORKS));

  /** @type {Record<FactionId, FactionDef>} */
  const FACTIONS = {
    free:     { name: 'Unaligned',        short: 'Free',     hue: 210, creed: 'We manage.',                  desc: 'Nobody in particular. Most people.', likes: [] },
    helix:    { name: 'Helix Combine',    short: 'Helix',    hue: 195, creed: 'Measure it, then mean it.',   desc: 'Standards, contracts, very good lighting.', likes: ['TECH', 'ALLOY'] },
    mariners: { name: 'Mariner Commons',  short: 'Mariners', hue: 38,  creed: 'Everyone gets to leave.',     desc: 'Haulers, families, and the right to go.', likes: ['FUEL', 'FOOD'] },
    vigil:    { name: 'The Vigil',        short: 'Vigil',    hue: 350, creed: 'Someone has to stay awake.',  desc: 'A watch kept so long it became a people.', likes: ['ALLOY', 'MEDS'] },
    synod:    { name: 'Stellar Synod',    short: 'Synod',    hue: 268, creed: 'Remember it properly.',       desc: 'Archivists with bells.', likes: ['RELIC', 'CRYSTAL'] },
    severed:  { name: 'The Severed',      short: 'Severed',  hue: 12,  creed: 'You cut us off. We kept the knife.', desc: 'Inked off the maps, still flying.', likes: ['MEDS', 'SHINE'] },
    farspun:  { name: 'The Farspun',      short: 'Farspun',  hue: 150, creed: 'We were not lost.',           desc: 'They adapted. They would like to be asked.', likes: ['CLOTH', 'BIO'] },
  };
  const FACTION_IDS = /** @type {FactionId[]} */ (Object.keys(FACTIONS));

  /** @type {Record<StarId, StarDef>} */
  const STARS = {
    M:       { name: 'Red dwarf',     weight: 30, tint: '#ff9d6f', size: 0.7,  heat: 0.55, bodies: [2, 6], danger: 0,    desc: 'Small, thrifty, in no hurry.' },
    K:       { name: 'Orange dwarf',  weight: 18, tint: '#ffc37d', size: 0.85, heat: 0.8,  bodies: [3, 7], danger: 0,    desc: 'Steady as a lamp left on.' },
    G:       { name: 'Yellow star',   weight: 13, tint: '#ffe9b8', size: 1.0,  heat: 1.0,  bodies: [3, 8], danger: 0,    desc: 'The kind people get homesick for.' },
    F:       { name: 'White star',    weight: 8,  tint: '#fbf6ff', size: 1.1,  heat: 1.2,  bodies: [2, 7], danger: 0,    desc: 'Bright mornings, short summers.' },
    A:       { name: 'Blue-white star', weight: 5, tint: '#cfdcff', size: 1.25, heat: 1.45, bodies: [1, 5], danger: 0.03, desc: 'Fast, young, a little vain.' },
    B:       { name: 'Blue star',     weight: 3,  tint: '#a9c4ff', size: 1.5,  heat: 1.8,  bodies: [1, 4], danger: 0.05, desc: 'Burning the furniture to keep warm.' },
    O:       { name: 'Blue giant',    weight: 1,  tint: '#8fb0ff', size: 1.9,  heat: 2.2,  bodies: [0, 3], danger: 0.1,  desc: 'It will not be here long. Nothing near it will.' },
    GIANT:   { name: 'Red giant',     weight: 6,  tint: '#ff8a55', size: 2.2,  heat: 1.5,  bodies: [1, 4], danger: 0.04, desc: 'It has eaten its nearest worlds and is sorry.' },
    DWARF:   { name: 'White dwarf',   weight: 5,  tint: '#e6f0ff', size: 0.45, heat: 0.45, bodies: [0, 4], danger: 0,    desc: 'A dead sun\'s heart, cooling for ever.' },
    BROWN:   { name: 'Brown dwarf',   weight: 5,  tint: '#b3645a', size: 0.5,  heat: 0.3,  bodies: [0, 4], danger: 0.05, desc: 'Never quite caught.' },
    PROTO:   { name: 'Protostar',     weight: 2,  tint: '#ff7f8e', size: 1.3,  heat: 1.1,  bodies: [1, 4], danger: 0.08, desc: 'Still deciding.' },
    CARBON:  { name: 'Carbon star',   weight: 2,  tint: '#ff4f45', size: 1.7,  heat: 1.2,  bodies: [1, 4], danger: 0.04, desc: 'Sooty, crimson, faintly theatrical.' },
    NEUTRON: { name: 'Pulsar',        weight: 1.6, tint: '#bfe6ff', size: 0.35, heat: 0.7, bodies: [0, 3], danger: 0.15, desc: 'A city-sized bell, struck eleven times a second.' },
    HOLE:    { name: 'Black hole',    weight: 1,  tint: '#ffb46b', size: 0.8,  heat: 0.5,  bodies: [0, 3], danger: 0.2,  desc: 'Quiet as a debt.' },
  };
  const STAR_IDS = /** @type {StarId[]} */ (Object.keys(STARS));

  /** hab: how readily people settle. life: chance of native creatures.
   *  @type {Record<BodyTypeId, BodyTypeDef>} */
  const BODIES = {
    molten:   { name: 'Molten world',   weight: 5, band: ['hot'],                 size: [0.4, 1.3], palette: ['#2a0f0a', '#7a2310', '#ff7a2e'], hab: 0.05, life: 0,    goods: ['ORE'],            desc: 'Weather made of stone.' },
    barren:   { name: 'Barren world',   weight: 9, band: ['hot', 'warm', 'cold'], size: [0.2, 0.9], palette: ['#3b3a3d', '#6e6a68', '#a39d96'], hab: 0.25, life: 0,    goods: ['ORE'],            desc: 'Every footprint is still here.' },
    desert:   { name: 'Desert world',   weight: 7, band: ['hot', 'warm'],         size: [0.4, 1.4], palette: ['#5a3420', '#b87843', '#e8c08a'], hab: 0.5,  life: 0.2,  goods: ['ORE', 'CRYSTAL'], desc: 'Dry, wide, honest.' },
    terran:   { name: 'Terran world',   weight: 4, band: ['warm'],                size: [0.7, 1.4], palette: ['#123a5c', '#3f7a45', '#d9d2b0'], hab: 1.0,  life: 0.8,  goods: ['BIO', 'FOOD'],    desc: 'Blue, and suspiciously welcoming.' },
    ocean:    { name: 'Ocean world',    weight: 4, band: ['warm'],                size: [0.8, 1.8], palette: ['#0a2a4a', '#1d6f93', '#a8e0e6'], hab: 0.7,  life: 0.7,  goods: ['BIO', 'FOOD'],    desc: 'No coast, no harbour, a great deal of weather.' },
    jungle:   { name: 'Jungle world',   weight: 3, band: ['warm'],                size: [0.7, 1.5], palette: ['#0f2c1a', '#2f7d3a', '#c6d86a'], hab: 0.6,  life: 0.95, goods: ['BIO'],            desc: 'Everything here is eating something.' },
    tundra:   { name: 'Tundra world',   weight: 5, band: ['warm', 'cold'],        size: [0.5, 1.3], palette: ['#3a4a50', '#7f9290', '#e2e8e4'], hab: 0.55, life: 0.45, goods: ['BIO', 'ORE'],     desc: 'Short grass, long shadows.' },
    ice:      { name: 'Ice world',      weight: 7, band: ['cold'],                size: [0.3, 1.2], palette: ['#4a6b84', '#a5c8da', '#f2fbff'], hab: 0.3,  life: 0.2,  goods: ['GAS'],            desc: 'A frozen lid on a dark sea.' },
    toxic:    { name: 'Toxic world',    weight: 5, band: ['hot', 'warm'],         size: [0.6, 1.4], palette: ['#3d3a12', '#a39a2f', '#e8e07a'], hab: 0.15, life: 0.15, goods: ['GAS'],            desc: 'Handsome from orbit. Stay in orbit.' },
    carbon:   { name: 'Carbon world',   weight: 3, band: ['hot', 'warm', 'cold'], size: [0.5, 1.4], palette: ['#0d0e12', '#33343c', '#7d8391'], hab: 0.2,  life: 0.05, goods: ['CRYSTAL', 'ORE'], desc: 'Graphite plains, diamond hills.' },
    crystal:  { name: 'Crystal world',  weight: 2, band: ['warm', 'cold'],        size: [0.3, 0.9], palette: ['#2b1d4a', '#8a5fd0', '#e6d4ff'], hab: 0.2,  life: 0.15, goods: ['CRYSTAL'],        desc: 'It rings when the sun comes up.' },
    gas:      { name: 'Gas giant',      weight: 7, band: ['warm', 'cold'],        size: [5, 12],    palette: ['#6b4a33', '#c79a6b', '#f0dcb8'], hab: 0.35, life: 0.12, goods: ['GAS'],            desc: 'A storm with no floor.' },
    icegiant: { name: 'Ice giant',      weight: 5, band: ['cold'],                size: [3, 5],     palette: ['#1b4a6b', '#4f9fb8', '#c0ecf0'], hab: 0.3,  life: 0.05, goods: ['GAS'],            desc: 'Cold, blue, and full of slow lightning.' },
    belt:     { name: 'Asteroid belt',  weight: 5, band: ['warm', 'cold'],        size: [0.5, 0.5], palette: ['#4a4540', '#7b7269', '#b3a899'], hab: 0.45, life: 0.02, goods: ['ORE', 'CRYSTAL'], desc: 'A world that never agreed to be one.' },
    station:  { name: 'Station',        weight: 0, band: [],                      size: [0.3, 0.3], palette: ['#23262d', '#5a6370', '#ffd9a0'], hab: 1.0,  life: 0,    goods: ['ALLOY'],          desc: 'Somebody built this, and somebody sweeps it.' },
    relic:    { name: 'Loom structure', weight: 0, band: [],                      size: [0.8, 1.6], palette: ['#15131f', '#5d5488', '#c9b8ff'], hab: 0,    life: 0,    goods: ['RELIC'],          desc: 'Woven, not welded. Nobody knows by whom.' },
  };

  /** makes/eats weights shape each market's resting level (see eco.js).
   *  @type {Record<PortKindId, PortKindDef>} */
  const PORTS = {
    capital:    { name: 'Capital',     icon: '◉', makes: { TECH: 0.6 },              eats: { FOOD: 1, MEDS: 0.9, FUEL: 0.8, CLOTH: 1, RELIC: 0.6 },   pop: [6, 14], desc: 'Hungry, loud, and convinced it is the centre.' },
    mine:       { name: 'Mine',        icon: '▦', makes: { ORE: 1, CRYSTAL: 0.8 },   eats: { FOOD: 1, FUEL: 0.8, CLOTH: 0.6 },                       pop: [1, 4],  desc: 'Down is where the money is.' },
    farm:       { name: 'Farmstead',   icon: '❀', makes: { BIO: 1, FOOD: 1 },        eats: { FUEL: 0.8, TECH: 0.8, CLOTH: 0.5 },                     pop: [2, 6],  desc: 'Feeds people it will never meet.' },
    skimmer:    { name: 'Skimmer rig', icon: '◌', makes: { GAS: 1 },                 eats: { FOOD: 0.9, ALLOY: 0.8, MEDS: 0.7 },                     pop: [0.5, 2], desc: 'Fishing for weather.' },
    refinery:   { name: 'Refinery',    icon: '▲', makes: { FUEL: 1 },                eats: { GAS: 1, FOOD: 0.8, ALLOY: 0.5 },                        pop: [1, 4],  desc: 'You can smell it from orbit.' },
    foundry:    { name: 'Foundry',     icon: '▣', makes: { ALLOY: 1 },               eats: { ORE: 1, FUEL: 0.9, FOOD: 0.7 },                         pop: [2, 6],  desc: 'Day shift, night shift, and the one that counts.' },
    lab:        { name: 'Laboratory',  icon: '✚', makes: { MEDS: 1, TECH: 0.8 },     eats: { BIO: 0.9, CRYSTAL: 1, RELIC: 0.8, FOOD: 0.5 },          pop: [1, 3],  desc: 'Do not touch the blue one.' },
    weavery:    { name: 'Weavery',     icon: '≋', makes: { CLOTH: 1 },               eats: { BIO: 1, CRYSTAL: 0.5, MEDS: 0.6, FUEL: 0.4 },           pop: [1, 4],  desc: 'Looms the size of docks.' },
    waystation: { name: 'Waystation',  icon: '○', makes: {},                         eats: { FOOD: 0.7, FUEL: 0.7, ALLOY: 0.6, SHINE: 0.6 },         pop: [0.2, 1.5], desc: 'Beds, soup, gossip.' },
    haven:      { name: 'Haven',       icon: '☾', makes: { SHINE: 1 },               eats: { MEDS: 1, TECH: 0.8, FOOD: 0.7, RELIC: 0.7 },            pop: [0.5, 3], desc: 'Not on your chart. That is the point.' },
  };
  const PORT_IDS = /** @type {PortKindId[]} */ (Object.keys(PORTS));

  /** @type {Record<ArchetypeId, ArchetypeDef>} */
  const ARCHETYPES = {
    courier: {
      name: 'Courier', icon: '▸', strand: 'trade', hull: 'courier', credits: 900, cargo: {},
      bend: 'Each contract kept in a row pays 10% more, up to +50%.', liability: 'Break one and the chain snaps to nothing.',
      first: 'Buy ore at the Belt. Carry it home.', mods: { chain: 1 },
    },
    cartographer: {
      name: 'Cartographer', icon: '⌖', strand: 'explore', hull: 'pathfinder', credits: 800, cargo: {},
      bend: 'The first survey of any world also brings home a sample of what it holds.', liability: 'Instruments fill the hold: cargo -25%.',
      first: 'Read the nearest unknown world, then sell what you learned.', mods: { firstFruits: 1, survey: 0.25, cargo: -0.25 },
    },
    stationwright: {
      name: 'Stationwright', icon: '▦', strand: 'trade', hull: 'sparrow', credits: 1650, cargo: { ALLOY: 8 },
      bend: 'Every third contract kept leaves something standing: a free Work at that port.', liability: 'You are paid in gratitude: contracts pay 15% less.',
      first: 'Carry alloy to a place that needs a permanent answer.', mods: { imprint: 1, workCost: -0.3, jobPay: -0.15 },
    },
    envoy: {
      name: 'Envoy', icon: '◇', strand: 'trade', hull: 'courier', credits: 700, cargo: { MEDS: 4 },
      bend: 'Ports that like you sell to you for 15% less.', liability: 'Broken promises cost double standing.',
      first: 'Carry what a neighbour asked for. Learn what they will return.', mods: { reciprocal: 1, rep: 0.5 },
    },
    warden: {
      name: 'Warden', icon: '⛨', strand: 'combat', hull: 'corvette', credits: 700, cargo: { ALLOY: 3 },
      bend: 'Every fight won in a system makes it safer for good.', liability: 'Trouble finds you: 25% more pirates.',
      first: 'Take the lane that may not stay safe.', mods: { bulwark: 1, pirates: 0.25 },
    },
  };
  const ARCHETYPE_IDS = /** @type {ArchetypeId[]} */ (Object.keys(ARCHETYPES));

  /** slack: how many times the Guild will lend you a ship after you lose your last.
   *  @type {Record<PressureId, PressureDef>} */
  const PRESSURES = {
    guided:   { name: 'Guided',   desc: 'More runway, gentler consequences, every system present.', slack: 4, score: 0.7, mods: { fraySpeed: -0.35, pirates: -0.35, jobTime: 0.35, startCredits: 500 } },
    standard: { name: 'Standard', desc: 'The intended clock, economy and margin for error.',        slack: 2, score: 1.0, mods: {} },
    severe:   { name: 'Severe',   desc: 'Lean purse, early Fray, little room for a broken promise.', slack: 0, score: 1.6, mods: { fraySpeed: 0.35, pirates: 0.4, jobTime: -0.15, startCredits: -300, frayStart: -0.3 } },
  };

  /** Run mutators. Up to three.
   *  @type {Record<string, ConditionDef>} */
  const CONDITIONS = {
    fatPurse:    { name: 'Fat Purse',      icon: '¤', tone: 'good', score: -0.15, desc: 'Begin with 1,500 more credits.', mods: { startCredits: 1500 } },
    goldenAge:   { name: 'Golden Age',     icon: '✸', tone: 'good', score: -0.15, desc: 'Ports are cheerful and contracts pay 20% more.', mods: { mood: 10, jobPay: 0.2 } },
    openSkies:   { name: 'Open Skies',     icon: '✧', tone: 'good', score: -0.1,  desc: 'Survey data sells for half as much again.', mods: { dataValue: 0.5 } },
    quietYear:   { name: 'The Quiet Year', icon: '❍', tone: 'good', score: -0.15, desc: 'The Fray wakes much later.', mods: { frayStart: 0.8 } },
    boomBust:    { name: 'Boom and Bust',  icon: '↯', tone: 'odd',  score: 0.05,  desc: 'World events come twice as often and prices never sit still.', mods: { events: 1, volatility: 1 } },
    pilgrimTide: { name: 'Pilgrim Tide',   icon: '⚑', tone: 'odd',  score: 0.05,  desc: 'Everyone is going somewhere. Passengers crowd every dock.', mods: { passengers: 1.5 } },
    glassHulls:  { name: 'Glass Hulls',    icon: '◈', tone: 'odd',  score: 0.15,  desc: 'Your ships are 30% faster and 35% more fragile.', mods: { speed: 0.3, hull: -0.35 } },
    pirateTithe: { name: 'Pirate Tithe',   icon: '☠', tone: 'bad',  score: 0.2,   desc: 'Twice the pirates, half again the salvage.', mods: { pirates: 1, salvage: 0.5 } },
    thinMargins: { name: 'Thin Margins',   icon: '▽', tone: 'bad',  score: 0.2,   desc: 'Brokers take a real cut of every sale.', mods: { spread: 0.08 } },
    hungryFray:  { name: 'Hungry Fray',    icon: '≷', tone: 'bad',  score: 0.3,   desc: 'The Fray wakes early and moves 50% faster.', mods: { fraySpeed: 0.5, frayStart: -0.4 } },
    ironThread:  { name: 'Iron Thread',    icon: '⛓', tone: 'bad',  score: 0.35,  desc: 'No loans. Lose your last ship and the thread ends.', mods: { slack: -9 } },
  };

  /** The Astrolabe: seven nodes per strand on four rings. A node needs any node
   *  on the ring inside it, in the same strand.
   *  @type {Record<string, NodeDef>} */
  const NODES = {
    clamps:    { name: 'Magnetic Clamps', strand: 'trade',   ring: 1, slot: 0, cost: 1, desc: '+25% hold on every ship.', mods: { cargo: 0.25 } },
    ledger:    { name: 'Open Ledger',     strand: 'trade',   ring: 1, slot: 1, cost: 1, desc: 'See live prices at every port you have visited.', mods: { remotePrices: 1 } },
    loops:     { name: 'Standing Orders', strand: 'trade',   ring: 2, slot: 0, cost: 2, desc: 'Every ship may run a trade loop, not just one.', mods: { loops: 1 } },
    brokers:   { name: 'Honest Brokers',  strand: 'trade',   ring: 2, slot: 1, cost: 2, desc: 'Sell for 8% more, everywhere.', mods: { sell: 0.08 } },
    smart:     { name: 'Reading the Room', strand: 'trade',  ring: 3, slot: 0, cost: 3, desc: 'Looping ships choose the best cargo at each stop themselves.', mods: { smartLoop: 1 } },
    guild:     { name: 'Guild Seal',      strand: 'trade',   ring: 3, slot: 1, cost: 3, desc: 'Contracts pay 30% more and you may hold two more of them.', mods: { jobPay: 0.3, jobSlots: 2 } },
    exchange:  { name: 'The Exchange',    strand: 'trade',   ring: 4, slot: 0, cost: 4, desc: 'Your trades move prices half as much.', mods: { depth: 1 } },
    optics:    { name: 'Long Optics',     strand: 'explore', ring: 1, slot: 0, cost: 1, desc: 'Surveys finish 60% faster.', mods: { survey: 0.6 } },
    charts:    { name: 'Fair Copies',     strand: 'explore', ring: 1, slot: 1, cost: 1, desc: 'Survey data is worth 40% more.', mods: { dataValue: 0.4 } },
    wander:    { name: 'Wandering Orders', strand: 'explore', ring: 2, slot: 0, cost: 2, desc: 'Ships may survey on their own, world after world.', mods: { autoSurvey: 1 } },
    landers:   { name: 'Good Boots',      strand: 'explore', ring: 2, slot: 1, cost: 2, desc: '+15% to every uncertain choice on an expedition.', mods: { odds: 0.15 } },
    slipstream:{ name: 'Slipstream',      strand: 'explore', ring: 3, slot: 0, cost: 3, desc: 'Your whole fleet flies 25% faster.', mods: { speed: 0.25 } },
    deepear:   { name: 'Deep Ear',        strand: 'explore', ring: 3, slot: 1, cost: 3, desc: 'Hear where the Fray will go long before it moves, and slow it by 20%.', mods: { deepEar: 1, fraySpeed: -0.2 } },
    weft:      { name: 'Weftlines',       strand: 'explore', ring: 4, slot: 0, cost: 4, desc: 'Weave a new lane between any two systems you have visited.', mods: { weaveLanes: 1 } },
    lattice:   { name: 'Woven Light',     strand: 'combat',  ring: 1, slot: 0, cost: 1, desc: '+40% shields.', mods: { shield: 0.4 } },
    gunnery:   { name: 'Gunnery School',  strand: 'combat',  ring: 1, slot: 1, cost: 1, desc: '+30% guns.', mods: { guns: 0.3 } },
    patrols:   { name: 'Night Watch',     strand: 'combat',  ring: 2, slot: 0, cost: 2, desc: 'Armed ships may patrol a system, hunting whatever enters.', mods: { patrol: 1 } },
    tractor:   { name: 'Salvage Rights',  strand: 'combat',  ring: 2, slot: 1, cost: 2, desc: '+60% salvage, and bounties pay a third more.', mods: { salvage: 0.6, bounty: 0.34 } },
    drill:     { name: 'Drilled Crews',   strand: 'combat',  ring: 3, slot: 0, cost: 3, desc: 'One more order every round of battle.', mods: { orders: 1 } },
    plating:   { name: 'Spaced Plating',  strand: 'combat',  ring: 3, slot: 1, cost: 3, desc: '+35% hull, and repairs cost half.', mods: { hull: 0.35, repair: -0.5 } },
    loomlight: { name: 'Loomlight',       strand: 'combat',  ring: 4, slot: 0, cost: 4, desc: 'Purging a nest also takes 60 off the Fray in every neighbouring system.', mods: { loomlight: 1 } },
  };

  /** Charters are drafted one of three and bend a rule. Each has a catch.
   *  @type {Record<string, CharterDef>} */
  const CHARTERS = {
    ghostManifest: { name: 'Ghost Manifest', strand: 'trade',   line: 'Contracts five or more lanes away pay 70% more.', catch: 'Anything nearer than two lanes pays a third less.', mods: { ghostManifest: 1 } },
    shortageSense: { name: 'Shortage Sense', strand: 'trade',   line: 'Selling a good a port has nearly run out of pays 25% over the odds.', catch: 'Selling into a full market pays 15% under.', mods: { shortageSense: 1 } },
    livingCargo:   { name: 'Living Cargo',   strand: 'trade',   line: 'Pirates let ships with passengers aboard pass unharmed.', catch: 'Passengers eat: departures cost double with anyone aboard.', mods: { livingCargo: 1, passengers: 0.5 } },
    backhaul:      { name: 'Backhaul',       strand: 'trade',   line: 'Ships with an empty hold fly 60% faster.', catch: 'Full ones fly 10% slower.', mods: { backhaul: 1 } },
    breadcrumbs:   { name: 'Breadcrumbs',    strand: 'explore', line: 'Every lane you have flown once is 30% quicker for ever after.', catch: 'First crossings take 15% longer.', mods: { breadcrumbs: 1 } },
    quietWake:     { name: 'Quiet Wake',     strand: 'explore', line: 'Ships with an empty hold are never intercepted.', catch: 'Your laden ships are a fifth likelier to be.', mods: { quietWake: 1 } },
    firstFruits:   { name: 'First Fruits',   strand: 'explore', line: 'The first survey of a world brings home six units of what it holds.', catch: 'Survey data sells for 20% less.', mods: { firstFruits: 1, dataValue: -0.2 } },
    nameTheDark:   { name: 'Name the Dark',  strand: 'explore', line: 'Charting a system earns an extra 60 credits and double experience.', catch: 'Ships cost 15% more. Reputation has a price.', mods: { surveyXp: 1, shipCost: 0.15 } },
    scabwork:      { name: 'Scabwork',       strand: 'combat',  line: 'Winning a fight mends 35% of your hull.', catch: 'Maximum hull is 15% lower.', mods: { scabwork: 1, hull: -0.15 } },
    openHand:      { name: 'Open Hand',      strand: 'combat',  line: 'A pirate below half hull always accepts a hail, and tells its friends you were fair.', catch: 'Salvage is 25% lower.', mods: { openHand: 1, salvage: -0.25 } },
    firstLight:    { name: 'First Light',    strand: 'combat',  line: 'Two extra orders in the first round of every fight.', catch: 'Shields start at half.', mods: { firstLight: 1 } },
    longWatch:     { name: 'The Long Watch', strand: 'combat',  line: 'An armed ship at rest keeps pirates off your ships in its system and every neighbour.', catch: 'Armed ships cost double to move.', mods: { longWatch: 1 } },
    guildGrace:    { name: 'Guild Grace',    strand: 'any',     line: 'One broken contract in three is quietly forgiven.', catch: 'Contracts pay 10% less.', mods: { guildGrace: 1, jobPay: -0.1 } },
    fifthSeal:     { name: 'The Fifth Seal', strand: 'any',     line: 'Every fifth contract kept pays triple.', catch: 'You may hold one fewer at a time.', mods: { fifthSeal: 1, jobSlots: -1 } },
    slowWeave:     { name: 'Slow Weave',     strand: 'any',     line: 'Contracts allow 50% more time.', catch: 'Your ships fly 8% slower.', mods: { jobTime: 0.5, speed: -0.08 } },
    mutualSpares:  { name: 'Mutual Spares',  strand: 'any',     line: 'Your ships mend for free at every port they dock at.', catch: 'Works cost 20% more.', mods: { mutualSpares: 1, workCost: 0.2 } },
    smallTable:    { name: 'Small Table',    strand: 'any',     line: 'Unhappy ports pay double for contracts.', catch: 'Happy ones pay a fifth less.', mods: { smallTable: 1 } },
    commonHold:    { name: 'Common Hold',    strand: 'any',     line: 'Every delivery lifts a port\'s mood twice as far.', catch: 'Holds are 10% smaller.', mods: { cheer: 1, cargo: -0.1 } },
  };

  /** @type {Record<FoeId, FoeDef>} */
  const FOES = {
    corsair:   { name: 'Corsair',       hp: 38,  guns: 7,  shield: 4,  speed: 1.1, kind: 'pirate', intents: { fire: 5, board: 3, guard: 1, flee: 1 },          loot: 140,  xp: 12, desc: 'One hull, four people, a great deal of confidence.' },
    raider:    { name: 'Raider',        hp: 70,  guns: 11, shield: 10, speed: 1.0, kind: 'pirate', intents: { fire: 5, heavy: 2, board: 3, guard: 2 },         loot: 230,  xp: 22, desc: 'A crew that does this for a living.' },
    reaver:    { name: 'Reaver',        hp: 130, guns: 16, shield: 20, speed: 1.0, kind: 'pirate', intents: { fire: 4, heavy: 3, board: 2, guard: 2, call: 1 }, loot: 520,  xp: 45, desc: 'Has a name, a price, and a following.' },
    privateer: { name: 'Privateer',     hp: 105, guns: 14, shield: 24, speed: 1.1, kind: 'pirate', intents: { fire: 5, heavy: 2, guard: 3, mend: 1 },          loot: 360,  xp: 34, desc: 'Piracy with paperwork.' },
    cutter:    { name: 'Vigil cutter',  hp: 90,  guns: 12, shield: 22, speed: 1.2, kind: 'law',    intents: { fire: 5, board: 4, guard: 2 },                   loot: 120,  xp: 14, desc: 'They would rather not. They will.' },
    frayling:  { name: 'Frayling knot', hp: 52,  guns: 10, shield: 0,  speed: 0.9, kind: 'fray',   intents: { fire: 6, heavy: 2, mend: 2 },                    loot: 90,   xp: 20, desc: 'Loose ends, looking for something to be loose from.' },
    weaver:    { name: 'Unweaver',      hp: 150, guns: 17, shield: 12, speed: 0.8, kind: 'fray',   intents: { fire: 4, heavy: 4, mend: 2, call: 1 },           loot: 260,  xp: 60, desc: 'It takes ships apart very gently.' },
    selvage:   { name: 'The Selvage',   hp: 280, guns: 22, shield: 24, speed: 0.6, kind: 'fray',   intents: { fire: 4, heavy: 5, mend: 1, guard: 2, call: 1 }, loot: 2000, xp: 150, desc: 'The edge of the cloth, coming the other way.' },
  };

  /** @type {ActDef[]} */
  const ACTS = [
    { id: 0, name: 'The Wake',      scale: 'One system',   need: 0, line: 'Learn the work.' },
    { id: 1, name: 'Ignition',      scale: 'Your sector',  need: 3, line: 'Tie three knots and the home sector holds.' },
    { id: 2, name: 'Reach',         scale: 'Many sectors', need: 4, line: 'Tie four knots beyond the edge of the map you know.' },
    { id: 3, name: 'Commit',        scale: 'The galaxy',   need: 4, line: 'Tie four knots while there is still a galaxy to tie them in.' },
    { id: 4, name: 'The Lattice',   scale: 'One place',    need: 0, line: 'Finish the Starbridge. Hold it through the storm.' },
    { id: 5, name: 'After',         scale: 'Everywhere',   need: 0, line: 'The work goes on.' },
  ];

  /** Goals count from the start of their act in a campaign, and from the start of
   *  the run in Free Play. Level stats (happyPorts, works...) are absolute.
   *  @type {KnotDef[]} */
  const KNOTS = [
    { id: 'purse',    act: 1, strand: 'trade',   name: 'A Working Purse',    stat: 'profit',     goal: 2500,  line: 'Clear 2,500 credits of trading profit.' },
    { id: 'words',    act: 1, strand: 'trade',   name: 'Good Word',          stat: 'jobsKept',   goal: 7,     line: 'Keep seven contracts.' },
    { id: 'shuttle',  act: 1, strand: 'trade',   name: 'The Shuttle Moves',  stat: 'loopTrips',  goal: 10,    line: 'Complete ten trips on standing loops.' },
    { id: 'eyes',     act: 1, strand: 'explore', name: 'Eyes Open',          stat: 'surveyed',   goal: 22,    line: 'Survey twenty-two worlds.' },
    { id: 'lamps',    act: 1, strand: 'explore', name: 'Lamps Lit',          stat: 'charted',    goal: 11,    line: 'Visit eleven new systems.' },
    { id: 'boots',    act: 1, strand: 'explore', name: 'Boots on Ground',    stat: 'landings',   goal: 7,     line: 'Lead seven expeditions.' },
    { id: 'teeth',    act: 1, strand: 'combat',  name: 'Teeth Shown',        stat: 'battles',    goal: 4,     line: 'Win four fights.' },
    { id: 'price',    act: 1, strand: 'combat',  name: 'Names and Prices', stat: 'bounties',   goal: 2,     line: 'Collect two bounties.' },
    { id: 'quiet',    act: 1, strand: 'combat',  name: 'Quiet Lanes',        stat: 'battles',    goal: 9,     line: 'Win nine fights.' },

    { id: 'house',    act: 2, strand: 'trade',   name: 'A Trading House',    stat: 'profit',     goal: 9000,  line: 'Clear 9,000 credits of trading profit.' },
    { id: 'ports',    act: 2, strand: 'trade',   name: 'Known at the Dock',  stat: 'portsTraded', goal: 14,   line: 'Trade at fourteen different ports.' },
    { id: 'happy',    act: 2, strand: 'trade',   name: 'Fed and Warm',       stat: 'happyPorts', goal: 6,     line: 'Have six ports you serve above 70 mood.' },
    { id: 'word2',    act: 2, strand: 'trade',   name: 'Kept Promises',      stat: 'jobsKept',   goal: 20,    line: 'Keep twenty contracts.' },
    { id: 'atlas',    act: 2, strand: 'explore', name: 'A Decent Atlas',     stat: 'surveyed',   goal: 80,    line: 'Survey eighty worlds.' },
    { id: 'edges',    act: 2, strand: 'explore', name: 'Past the Edge',      stat: 'sectors',    goal: 6,     line: 'Set foot in six sectors.' },
    { id: 'wonder',   act: 2, strand: 'explore', name: 'Something Vast',     stat: 'wonders',    goal: 1,     line: 'Survey a wonder.' },
    { id: 'shelf',    act: 2, strand: 'explore', name: 'A Full Shelf',       stat: 'relics',     goal: 5,     line: 'Recover five relics. Ruins, vaults and Fray ships hold them.' },
    { id: 'lanes',    act: 2, strand: 'combat',  name: 'The Long Patrol',    stat: 'battles',    goal: 22,    line: 'Win twenty-two fights.' },
    { id: 'prices',   act: 2, strand: 'combat',  name: 'The Short List',     stat: 'bounties',   goal: 6,     line: 'Collect six bounties.' },
    { id: 'nests',    act: 2, strand: 'combat',  name: 'Loose Ends',         stat: 'purged',     goal: 4,     line: 'Purge four Fray nests.' },
    { id: 'safe',     act: 2, strand: 'combat',  name: 'Doors Unlocked',     stat: 'safeSystems', goal: 5,    line: 'Make five inhabited systems safe.' },

    { id: 'empire',   act: 3, strand: 'trade',   name: 'The Whole Cloth',    stat: 'profit',     goal: 25000, line: 'Clear 25,000 credits of trading profit.' },
    { id: 'works',    act: 3, strand: 'trade',   name: 'Things That Stay',   stat: 'works',      goal: 8,     line: 'Have eight Works standing.' },
    { id: 'joy',      act: 3, strand: 'trade',   name: 'Festival Weather',   stat: 'joyPorts',   goal: 5,     line: 'Have five ports you serve above 85 mood.' },
    { id: 'relief',   act: 3, strand: 'trade',   name: 'Nothing Crosses Alone', stat: 'relieved', goal: 5,    line: 'Answer five relief contracts.' },
    { id: 'survey3',  act: 3, strand: 'explore', name: 'The Great Chart',    stat: 'surveyed',   goal: 80,    line: 'Survey eighty more worlds.' },
    { id: 'wonders',  act: 3, strand: 'explore', name: 'Impossible Things', stat: 'wonders', goal: 3,    total: true, line: 'Survey three wonders in all.' },
    { id: 'lore',     act: 3, strand: 'explore', name: 'The Story So Far',   stat: 'fragments',  goal: 10,    line: 'Piece together ten fragments.' },
    { id: 'woven',    act: 3, strand: 'explore', name: 'Your Own Lanes',     stat: 'woven',      goal: 2,     line: 'Weave two new lanes.' },
    { id: 'purge3',   act: 3, strand: 'combat',  name: 'Hold the Hem',       stat: 'purged',     goal: 8,     line: 'Purge eight Fray nests.' },
    { id: 'weavers',  act: 3, strand: 'combat',  name: 'Unweavers Unmade',   stat: 'weavers',    goal: 3,     line: 'Defeat three Unweavers.' },
    { id: 'cleanse',  act: 3, strand: 'combat',  name: 'Clean Thread',       stat: 'cleansed',   goal: 4,     line: 'Clear the Fray from four systems.' },
    { id: 'fleet',    act: 3, strand: 'combat',  name: 'Every Name on the Board', stat: 'bounties', goal: 9,  line: 'Collect nine bounties.' },
  ];
  /** Stats that describe the present rather than accumulate.
   *  @type {StatKey[]} */
  const LEVEL_STATS = ['happyPorts', 'joyPorts', 'works', 'safeSystems', 'portsTraded', 'sectors', 'fragments'];

  /** What each piece of the Starbridge accepts, per strand (progress per unit).
   *  Any strand can finish any piece; the needs are totals of 100. */
  const BRIDGE = { need: 100, ALLOY: 0.8, TECH: 1.6, CLOTH: 1.1, RELIC: 12, insight: 14, purge: 20, survey: 2 };

  const SIZES = { small: 90, medium: 150, large: 240, vast: 360 };

  const TUNE = {
    spacing: 17,             // typical lane length in map units
    fuelCost: 0.22,          // credits per map unit per point of hull fuel
    hopTicks: [4, 11],       // in-system hop duration, nearest to farthest
    ecoEvery: 5, ecoPull: 0.04,
    priceHi: 2.2, priceLo: 0.2, spread: 0.04,
    surveyTicks: 30, dataBase: 11, dataPrice: 3.2, surveyEbb: 5,
    rank: [40, 120, 260, 480, 800],
    jobSlots: 4, jobOffers: 26,
    craft: 0.55, craftMax: 130, pirateEvery: 46,
    intercept: 0.2,
    frayWake: 1500, frayGrow: 0.9, fraySpread: 280, fraySeed: 14, frayWarn: 120,
    wakeTicks: 2400, wakeProfit: 4000, // the tutorial lets go of anyone who lingers
    charterEvery: 4,         // free play: total ranks between drafts
    dailyTicks: 2400,
  };

  return {
    VERSION, TICK_MS, SPEEDS, TICKS_PER_DAY, GOODS, GOOD_IDS, HULLS, HULL_IDS, MODULES, MODULE_IDS, WORKS, WORK_IDS, FACTIONS, FACTION_IDS,
    STARS, STAR_IDS, BODIES, PORTS, PORT_IDS, ARCHETYPES, ARCHETYPE_IDS, PRESSURES, CONDITIONS, NODES, CHARTERS, FOES, ACTS, KNOTS, LEVEL_STATS,
    BRIDGE, SIZES, TUNE,
  };
})();
