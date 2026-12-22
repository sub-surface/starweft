/* STARWEFT stories.js: everything the galaxy says. World events, vignettes, campaign
   letters, spoken lines, endings, epitaphs, news and the tutorial voice.
   Data only: no state is touched here. World.apply() turns an Fx into consequences
   and renders its numbers, so prose never repeats a figure the result lines show.

   House rules for editing:
   - A label states the action and its cost. Flat credit costs also carry need.credits.
   - Every vignette keeps at least one choice with no need and no take (the clock is
     stopped while a scene is open, so a fully locked scene would hang the game).
   - Placeholders by place: lane and arrive scenes have no {PORT} or {BODY}; site and
     orbit scenes have {BODY}; port scenes have {PORT}; letters use {FRAY}, and frayWakes {SYS}, where it woke.
     The storm letter opens at the Lattice, which has no port, so it has no mood effects.
     Events: sector targets fill {SECTOR} only, galaxy targets fill nothing.
     News: {PORT} {GOOD} {SYS} {FACTION} as used in each list.
   - A `job` may find no need and a `reveal` no dark star, so neither is ever a choice's
     only effect.
   - Chains: a flag is set in one scene and read in another through since(). */
// @ts-check

const Stories = (() => {
  'use strict';

  /** Ticks since a story flag was set, or -1 if it never was.
   *  @param {State} s @param {string} flag @returns {number} */
  const since = (s, flag) => (s.flags[flag] === undefined ? -1 : Math.max(0, s.t - s.flags[flag]));

  /** True when the scene's system is fraying and still has people in it.
   *  @param {State} s @param {Ctx} c @returns {boolean} */
  const frayingHere = (s, c) => {
    const sys = c.sys >= 0 ? s.systems[c.sys] : undefined;
    return !!sys && s.fray.on && sys.fray >= 25 && sys.bodies.some((b) => !!b.port && !b.port.silent);
  };

  /** Someone is living in the scene's system.
   *  @param {State} s @param {Ctx} c @returns {boolean} */
  const settledHere = (s, c) => c.sys >= 0 && s.systems[c.sys].bodies.some((b) => !!b.port && !b.port.silent);

  /** The Fray has a hold on the scene's system.
   *  @param {State} s @param {Ctx} c @returns {boolean} */
  const frayed = (s, c) => s.fray.on && c.sys >= 0 && s.systems[c.sys].fray >= 10;

  /** The world a scene is happening at, if there is one.
   *  @param {State} s @param {Ctx} c @returns {WorldBody | undefined} */
  const worldAt = (s, c) => (c.sys >= 0 ? s.systems[c.sys].bodies.find((b) => b.id === c.body) : undefined);

  /** Worlds with ground to stand on and a shore to walk along. @type {BodyTypeId[]} */
  const SHORES = ['terran', 'ocean', 'jungle', 'tundra'];
  /** Worlds with no surface. @type {BodyTypeId[]} */
  const GASEOUS = ['gas', 'icegiant'];

  // ------------------------------------------------------------- world events

  /** `speed` multiplies lane speed; `data` and `danger` add; `mood` is per 10 ticks.
   *  @type {WorldEventDef[]} */
  const EVENTS = [
    // ---- trade
    {
      id: 'festival', name: 'Festival of Lanterns', icon: '\u273F', tone: 'good', weight: 8, target: 'port:happy', dur: [180, 320], again: 900,
      headline: '{PORT} hangs its lanterns early this year',
      body: 'Every street in {PORT} is strung with paper lanterns, and some are shaped like your ships. The kitchens are already short of food, cloth and anything that pours.',
      end: 'The last lantern at {PORT} came down with a ladder and some regret.',
      fx: { eq: { FOOD: -0.35, CLOTH: -0.3, SHINE: -0.3 }, mood: 3 },
    },
    {
      id: 'famine', name: 'Failed Harvest', icon: '\u2698', tone: 'bad', weight: 6, target: 'port:farm', dur: [260, 460], again: 1200,
      headline: 'Blight takes the terraces at {PORT}',
      body: 'Three terraces went grey in a week. {PORT} feeds its neighbours, so the queue is longer than the town. Food and biomass sell dear, and people will remember who came.',
      end: 'New shoots at {PORT}. Somebody has put a small fence around them.',
      fx: { eq: { FOOD: -0.5, BIO: -0.4 }, mood: -3, job: 'relief' },
    },
    {
      id: 'crystal_rush', name: 'Crystal Rush', icon: '\u2756', tone: 'good', weight: 7, target: 'port:mine', dur: [240, 420], again: 1200,
      headline: 'A miner at {PORT} trips over a fortune',
      body: 'She was looking for her lunch. Now half the sector is digging at {PORT}: crystal is cheap by the crate, and picks, pumps and hot meals are not.',
      end: 'The rush at {PORT} is over. The lunch was never found.',
      fx: { eq: { CRYSTAL: 0.5, ORE: 0.3, FOOD: -0.3, ALLOY: -0.3 }, danger: 0.1, spawn: { kind: 'hauler', n: 3 } },
    },
    {
      id: 'plague', name: 'Grey Cough', icon: '\u271A', tone: 'bad', weight: 6, target: 'port', dur: [240, 420], again: 1400,
      headline: '{PORT} asks for medicine, politely, then again',
      body: 'The clinic at {PORT} has moved into the ballroom. The cough is slow and treatable, provided there is something to treat it with. Medicine and clean cloth are nearly gone.',
      end: 'The ballroom at {PORT} is a ballroom again. The floor needed waxing.',
      fx: { eq: { MEDS: -0.5, CLOTH: -0.25 }, mood: -4, job: 'relief' },
    },
    {
      id: 'quarantine', name: 'Quarantine', icon: '\u2298', tone: 'bad', weight: 4, target: 'port', dur: [140, 240], again: 1600,
      headline: 'Yellow flags go up over {PORT}',
      body: 'Nobody lands at {PORT} until the doctors say so. Shelves are going bare, smugglers are trying the fence, and somebody has to stop them. The first hold through the gate will name its price.',
      end: 'The flags are down at {PORT}. The gate squeaks from lack of use.',
      fx: { eq: { FOOD: -0.4, MEDS: -0.35, FUEL: -0.2 }, mood: -2, danger: 0.1, closed: true, spawn: { kind: 'pirate', n: 1 }, job: 'bounty', onEnd: 'calm' },
    },
    {
      id: 'strike', name: 'Tools Down', icon: '\u2692', tone: 'bad', weight: 7, target: 'port:unhappy', dur: [160, 320], again: 1000,
      headline: 'Workers at {PORT} put down tools and take up soup',
      body: 'The furnaces at {PORT} are cold and the picket has a very good cook. Alloy and tech are running out. The strikers would think well of anyone who brought food.',
      end: '{PORT} is back at work. The soup stays on the menu.',
      fx: { eq: { ALLOY: -0.4, TECH: -0.35, FOOD: -0.2 }, mood: -2, onEnd: 'calm' },
    },
    {
      id: 'market_panic', name: 'Market Panic', icon: '\u2248', tone: 'bad', weight: 5, target: 'sector', dur: [140, 260], again: 1500,
      headline: 'Panic buying empties shelves across {SECTOR}',
      body: 'A clerk in {SECTOR} misplaced a decimal point and everyone believed it. Fuel, food and medicine are being hoarded in bathtubs. Relics are going cheap to anyone with a clear head.',
      end: 'The decimal point has been found. {SECTOR} returns its bathtubs to normal use.',
      fx: { eq: { FUEL: -0.35, FOOD: -0.35, MEDS: -0.3, RELIC: 0.4 }, mood: -1 },
    },
    {
      id: 'fashion', name: 'The Yellow Hat', icon: '\u2702', tone: 'odd', weight: 7, target: 'sector', dur: [200, 360], again: 1000,
      headline: 'All of {SECTOR} suddenly needs a yellow hat',
      body: 'It began with one hat on one singer. Now nobody in {SECTOR} will be seen without yards of yellow cloth, and the weavers are asleep at their looms.',
      end: 'Yellow is over in {SECTOR}. Nobody will say who decided.',
      fx: { eq: { CLOTH: -0.5, CRYSTAL: -0.2 }, mood: 1 },
    },
    {
      id: 'wedding', name: 'The Rival Wedding', icon: '\u2665', tone: 'good', weight: 5, target: 'port:happy', dur: [160, 280], again: 1500,
      headline: '{PORT} marries into the family it has been suing',
      body: 'The bride is from {PORT}. The groom is from the port next door, which has not spoken to it in forty years. Both mothers are catering. Neither will run out first.',
      end: 'The couple left {PORT} quietly by the kitchen door. The dancing continued.',
      fx: { eq: { FOOD: -0.4, CLOTH: -0.35, SHINE: -0.4 }, mood: 4, spawn: { kind: 'pilgrim', n: 2 }, job: 'passage' },
    },
    {
      id: 'bakeoff', name: 'The Great Bake-Off', icon: '\u2668', tone: 'good', weight: 6, target: 'port', dur: [140, 240], again: 1200,
      headline: '{PORT} closes its courts for a pie dispute',
      body: 'Two bakers at {PORT} each claim the original plum pie. The matter will be settled with ovens. Food and biomass are being bought by the crate, and everyone is a judge.',
      end: 'It was a tie at {PORT}. The bakers have agreed to be furious together.',
      fx: { eq: { FOOD: -0.4, BIO: -0.45 }, mood: 3 },
    },
    {
      id: 'bumper', name: 'Bumper Harvest', icon: '\u2618', tone: 'good', weight: 7, target: 'port:farm', dur: [220, 400], again: 1000,
      headline: '{PORT} runs out of places to put turnips',
      body: 'The silos at {PORT} are full, and so are the school, the chapel and one of the swimming baths. Food is cheap there and hungry worlds are not far.',
      end: 'The swimming baths at {PORT} have reopened. They smell faintly of turnip.',
      fx: { eq: { FOOD: 0.5, BIO: 0.45 }, mood: 2 },
    },
    {
      id: 'refinery_fire', name: 'Refinery Fire', icon: '\u2632', tone: 'bad', weight: 5, target: 'port:refinery', dur: [200, 340], again: 1300,
      headline: 'Refinery Four at {PORT} is on fire, on purpose',
      body: 'Everyone got out. The raiders who lit it are still in the system, selling {PORT} its own fuel by the bucket. Chase them off, or bring your own and undercut them.',
      end: 'Refinery Four is relit, by the usual people, in the usual way.',
      fx: { eq: { FUEL: -0.5, GAS: 0.35, ALLOY: -0.3 }, mood: -2, danger: 0.15, spawn: { kind: 'pirate', n: 2 }, job: 'bounty' },
    },
    {
      id: 'relic_auction', name: 'The Quiet Auction', icon: '\u2696', tone: 'good', weight: 5, target: 'port:capital', dur: [160, 280], again: 1500,
      headline: 'Collectors gather at {PORT}, pretending not to know each other',
      body: 'Eleven collectors have taken eleven separate hotel rooms at {PORT}. All of them want relics and none will say so aloud. Prices are being passed on folded paper.',
      end: 'The collectors have left {PORT} by eleven separate shuttles, on one lane.',
      fx: { eq: { RELIC: -0.5, CRYSTAL: -0.25 }, mood: 1 },
    },
    {
      id: 'boomtown', name: 'Boomtown', icon: '\u2302', tone: 'good', weight: 5, target: 'port:waystation', dur: [260, 460], again: 1800,
      headline: '{PORT} builds a second street and argues over its name',
      body: 'People stopped at {PORT} for fuel and forgot to leave. They need alloy for walls and food for everybody. If it holds together, it will be a proper town.',
      end: 'The second street at {PORT} is called Second Street. It was a long meeting.',
      fx: { eq: { ALLOY: -0.45, FOOD: -0.35, CLOTH: -0.2 }, mood: 2, spawn: { kind: 'colonist', n: 2 }, job: 'haul', onEnd: 'boom' },
    },
    {
      id: 'comet_harvest', name: 'Comet Harvest', icon: '\u2604', tone: 'good', weight: 6, target: 'sys', dur: [180, 320], again: 1300,
      headline: 'A fat comet swings through {SYS}, and nobody owns it',
      body: 'Skimmers are out over {SYS} with nets, buckets and one bathtub. Gas and biomass will be cheap in every port here while the tail lasts.',
      end: 'The comet has left {SYS}. It is due back in four thousand years.',
      fx: { eq: { GAS: 0.45, BIO: 0.35 }, mood: 1, data: 0.2, spawn: { kind: 'hauler', n: 2 } },
    },
    {
      id: 'election', name: 'Election Season', icon: '\u2713', tone: 'odd', weight: 6, target: 'port', dur: [180, 300], again: 1500,
      headline: 'Seven candidates at {PORT}, one of them a goat',
      body: '{PORT} is voting on whose flag to fly. Banners need cloth and speeches need something in the glass. The goat is polling well with dockers.',
      end: 'The votes at {PORT} are counted. The goat has conceded with dignity.',
      fx: { eq: { CLOTH: -0.35, SHINE: -0.35 }, mood: 1, onEnd: 'flip' },
    },
    // ---- explore
    {
      id: 'solar_flare', name: 'Solar Flare', icon: '\u2600', tone: 'odd', weight: 7, target: 'sys', dur: [120, 220], again: 900,
      headline: 'The star at {SYS} clears its throat',
      body: 'A flare has lit up every rock in {SYS} like a photographer. Engines are sluggish and the radio is mostly hiss, but surveys taken now will be the best in years.',
      end: 'The star at {SYS} has settled. The laundry took no harm.',
      fx: { data: 0.6, speed: 0.8, danger: 0.05 },
    },
    {
      id: 'whales', name: 'Whale Migration', icon: '\u223F', tone: 'good', weight: 6, target: 'sys', dur: [200, 340], again: 1300,
      headline: 'Whales are passing through {SYS}. Please drive slowly',
      body: 'A pod of lane whales is crossing {SYS} with calves. Schools are closed so the children can look. Their song carries for hours and does something useful to survey arrays.',
      end: 'The last calf has cleared {SYS}. School resumes, over objections.',
      fx: { mood: 3, data: 0.35, spawn: { kind: 'whale', n: 4 } },
    },
    {
      id: 'nova', name: 'Star About to Go', icon: '\u2739', tone: 'bad', weight: 3, target: 'sys:giant', dur: [420, 600], again: 2500,
      headline: 'The giant at {SYS} is dying, and has given notice',
      body: 'Every instrument agrees: the star at {SYS} will go nova. There is time to get people out, and time to take readings nobody will ever be able to take again.',
      end: 'The star at {SYS} is gone. It was seen from everywhere.',
      fx: { eq: { FUEL: -0.5, FOOD: -0.3 }, mood: -4, data: 0.8, danger: 0.1, spawn: { kind: 'colonist', n: 4 }, job: 'passage', onEnd: 'nova' },
      when: (s) => s.t > 900,
    },
    {
      id: 'founding', name: 'New Colony', icon: '\u2691', tone: 'good', weight: 5, target: 'sys:empty', dur: [300, 500], again: 1600,
      headline: 'Colonists set out for {SYS} with seeds and a piano',
      body: 'Two ships of settlers are bound for {SYS}, where nobody lives yet. They have voted on everything except where to put the piano. A new port means a new market.',
      end: 'There are lights at {SYS}. The piano is outdoors for now.',
      fx: { danger: -0.1, spawn: { kind: 'colonist', n: 2 }, job: 'survey', onEnd: 'found' },
      when: (s) => s.t > 400,
    },
    {
      id: 'regatta', name: 'Lost-and-Found Regatta', icon: '\u2690', tone: 'good', weight: 5, target: 'sector', dur: [160, 280], again: 1400,
      headline: 'The Lost-and-Found Regatta comes to {SECTOR}',
      body: 'The rule is simple: you must finish with something you did not start with. Forty captains are flying flat out through {SECTOR}, so the lanes are swept, fast and very short of fuel.',
      end: 'The {SECTOR} regatta was won by a man who had found his brother.',
      fx: { eq: { FUEL: -0.35 }, speed: 1.3, mood: 2, spawn: { kind: 'captain', n: 5 } },
    },
    {
      id: 'pilgrimage', name: 'The Slow Pilgrimage', icon: '\u2742', tone: 'good', weight: 6, target: 'sys', dur: [220, 380], again: 1200,
      headline: 'Pilgrims arrive at {SYS}, on foot where possible',
      body: 'They are walking the old Loom road, which mostly has no ground. Between steps they need passage, bread and blankets, and they pay on time.',
      end: 'The pilgrims have left {SYS} cleaner than they found it.',
      fx: { eq: { FOOD: -0.3, CLOTH: -0.3 }, mood: 1, spawn: { kind: 'pilgrim', n: 4 }, job: 'passage' },
    },
    {
      id: 'tech_fair', name: 'Tech Fair', icon: '\u2699', tone: 'good', weight: 6, target: 'port:lab', dur: [160, 280], again: 1200,
      headline: 'Inventors gather at {PORT}. Fire brigade also gathers',
      body: 'The labs at {PORT} are showing off. Tech is going for a song, crystal is wanted for everything, and one exhibit has already asked to be let out.',
      end: 'The fair at {PORT} is closed. First prize went to the fire brigade.',
      fx: { eq: { TECH: 0.45, CRYSTAL: -0.45 }, mood: 2, data: 0.25 },
    },
    {
      id: 'ghost_signal', name: 'Ghost Signal', icon: '\u260E', tone: 'odd', weight: 6, target: 'sys', dur: [200, 360], again: 1100,
      headline: 'Something at {SYS} keeps reading out a shopping list',
      body: 'Onions, lamp oil, blue thread. The voice at {SYS} has no transmitter anyone can find. Listeners are paying for surveys, and somebody has gone to buy the onions.',
      end: 'The voice at {SYS} said thank you, and stopped.',
      fx: { data: 0.5, danger: 0.05, job: 'survey' },
    },
    {
      id: 'lane_storm', name: 'Lane Storm', icon: '\u2601', tone: 'bad', weight: 6, target: 'sector', dur: [140, 260], again: 1100,
      headline: 'Lane storm over {SECTOR}: bring a coat',
      body: 'The lanes of {SECTOR} are shaking like washing. Ships are slow and fuel is burning fast, so ports are already paying more for it. The static makes strange, saleable readings.',
      end: 'The storm over {SECTOR} has blown out. One missing hat was recovered.',
      fx: { eq: { FUEL: -0.35 }, speed: 0.7, data: 0.3 },
    },
    {
      id: 'library_loan', name: 'The Great Library Loan', icon: '\u2709', tone: 'good', weight: 4, target: 'port:capital', dur: [240, 400], again: 1800,
      headline: '{PORT} is lent a library, whole, for a fortnight',
      body: 'Six thousand crates of books have arrived at {PORT} with one librarian and a stern note. Everyone is reading. Charts copied now will make every survey here worth more.',
      end: 'The library has left {PORT}. Two books are missing. The librarian knows.',
      fx: { eq: { TECH: 0.25, CLOTH: -0.2 }, mood: 2, data: 0.5, job: 'survey' },
    },
    {
      id: 'meteors', name: 'Meteor Shower', icon: '\u2605', tone: 'odd', weight: 7, target: 'sys', dur: [120, 220], again: 900,
      headline: 'Meteors over {SYS}. Make a wish, then duck',
      body: 'The sky over {SYS} is falling in small, pretty pieces. Ore can be picked up off the roofs. Roofs, for the same reason, are in demand.',
      end: 'The sky over {SYS} has stopped falling. Wishes are being processed.',
      fx: { eq: { ORE: 0.45, ALLOY: -0.3 }, danger: 0.1, data: 0.2 },
    },
    // ---- combat
    {
      id: 'refugees', name: 'Refugee Convoy', icon: '\u25B3', tone: 'odd', weight: 6, target: 'port', dur: [220, 380], again: 1300,
      headline: 'Fourteen ships ask {PORT} for somewhere to stand',
      body: 'They have come a long way with raiders behind them. {PORT} is making room. Food, cloth and medicine will not last the week, and the convoy needs guarding.',
      end: 'The newcomers at {PORT} have opened a bakery. It is quite good.',
      fx: { eq: { FOOD: -0.4, CLOTH: -0.35, MEDS: -0.3 }, mood: -1, danger: 0.15, spawn: { kind: 'colonist', n: 3 }, job: 'bounty' },
    },
    {
      id: 'muster', name: "Pirate King's Muster", icon: '\u2620', tone: 'bad', weight: 5, target: 'sys:danger', dur: [200, 340], again: 1500,
      headline: 'A pirate king calls muster at {SYS}. There are snacks',
      body: 'Every raider in {SECTOR} is at {SYS} to elect a king. They are armed, bored and worth good money to anyone who thins them out. Haulers should go around.',
      end: 'The muster at {SYS} broke up over the catering.',
      fx: { danger: 0.3, spawn: { kind: 'pirate', n: 4 }, job: 'bounty' },
      when: (s) => s.t > 500,
    },
    {
      id: 'skirmish', name: 'Border Skirmish', icon: '\u2694', tone: 'bad', weight: 5, target: 'sys:border', dur: [220, 380], again: 1400,
      headline: 'Shots exchanged at {SYS} over a buoy',
      body: 'Two fleets at {SYS} both say the buoy is theirs. The buoy has no comment. Fuel, alloy and medicine are being bought by whoever is nearest, and escorts are wanted.',
      end: 'It is settled at {SYS}. The buoy has been repainted.',
      fx: { eq: { FUEL: -0.4, ALLOY: -0.35, MEDS: -0.3 }, danger: 0.25, spawn: { kind: 'patrol', n: 3 }, job: 'bounty', onEnd: 'flip' },
      when: (s) => s.t > 500,
    },
    {
      id: 'truce', name: 'Truce', icon: '\u262E', tone: 'good', weight: 4, target: 'sys:border', dur: [220, 380], again: 1600,
      headline: 'Truce at {SYS}, signed on the back of a menu',
      body: 'The commanders at {SYS} met to shout and stayed for dinner. The guns are covered. For a while the border is the safest place in {SECTOR}, and ports are restocking.',
      end: 'The truce at {SYS} has lapsed. The restaurant is keeping the menu.',
      fx: { eq: { ALLOY: 0.3, FOOD: -0.2 }, mood: 2, danger: -0.3, onEnd: 'calm' },
      when: (s) => s.t > 500,
    },
    {
      id: 'amnesty', name: 'Amnesty', icon: '\u263C', tone: 'good', weight: 4, target: 'sector', dur: [200, 340], again: 1700,
      headline: 'Amnesty in {SECTOR}: hand in one gun, get one lamp',
      body: 'The Vigil will forget a good deal this month. Raiders in {SECTOR} are queueing with their guns in shopping bags. Lanes are quiet, and scrap alloy is cheap.',
      end: 'Amnesty over in {SECTOR}. Many good lamps have found homes.',
      fx: { eq: { ALLOY: 0.35 }, mood: 1, danger: -0.25 },
    },
    {
      id: 'sweep', name: 'Vigil Sweep', icon: '\u2726', tone: 'good', weight: 5, target: 'sys:danger', dur: [180, 300], again: 1200,
      headline: 'The Vigil arrives at {SYS} with a list',
      body: 'Four cutters are working through {SYS} name by name. They would welcome help and will pay for it. They will also drink every litre of fuel in the system.',
      end: 'The Vigil has left {SYS}. Every name on the list is ticked but one.',
      fx: { eq: { FUEL: -0.4 }, danger: -0.25, spawn: { kind: 'patrol', n: 4 }, job: 'bounty' },
    },
    {
      id: 'loose_threads', name: 'Loose Threads', icon: '\u2307', tone: 'bad', weight: 5, target: 'sys:danger', dur: [180, 320], again: 1200,
      headline: 'Pale threads seen drifting near {SYS}',
      body: 'Pilots at {SYS} describe something like wet string, a mile long, that turns to look at them. Purge crews are paid by the strand. Meds are going fast.',
      end: 'No threads at {SYS} for a week. People have stopped checking the airlocks twice.',
      fx: { eq: { MEDS: -0.3 }, mood: -2, danger: 0.2, spawn: { kind: 'frayling', n: 3 }, job: 'purge' },
      when: (s) => Fray.awake(s),
    },
  ];

  // ---------------------------------------------------------------- vignettes

  /** Expeditions: a ship has landed at a site. One gamble, one sure thing.
   *  @type {VignetteDef[]} */
  const SITES = [
    // ---- ruin
    {
      id: 'ruin_counting_house', title: 'The counting house', where: 'site:ruin', weight: 6, again: 1500, who: 'captain', tone: 'odd',
      text: 'A Loom hall, roof gone. Nine thousand hooks line the wall, each with a numbered token. One token is still swinging.',
      choices: [
        {
          label: 'Follow the draught that moves it', odds: 0.55, skill: 'explore',
          ok: { text: 'Behind the wall is a dry room, and in it the things the tokens were for.', fx: { give: { RELIC: 2 }, xp: { explore: 15 } } },
          bad: { text: 'The draught was the floor leaving. {CAPTAIN} climbs out by the hooks, counting them.', fx: { hp: -0.12, delay: 30, xp: { explore: 5 } } },
        },
        { label: 'Photograph every hook', ok: { text: 'Nine thousand and four. The four are newer.', fx: { data: 14 } } },
        { label: 'Bag the tokens to sell (the Synod will hear)', ok: { text: 'They clink all the way home. A Synod clerk writes to ask what the noise is.', fx: { give: { RELIC: 1 }, rep: { synod: -5 } } } },
      ],
    },
    {
      id: 'ruin_table_for_nine', title: 'A table laid for nine', where: 'site:ruin', weight: 5, who: 'drifter', tone: 'odd',
      text: 'Under the ruin on {BODY} there is a kitchen. Nine plates are set out. Eight wear four hundred years of dust. The ninth was washed this week.',
      choices: [
        { label: 'Leave a meal at the ninth place', ok: { text: 'You put a cloth over it against the dust. On the way out {CAPTAIN} straightens the chair.', fx: { take: { FOOD: 2 }, rep: { farspun: 4 }, flag: 'ninth_plate' } } },
        {
          label: 'Search the pantry before anyone comes back', odds: 0.5, skill: 'explore',
          ok: { text: 'Loom crockery, a whole crate, packed in straw by somebody who meant to move.', fx: { give: { RELIC: 2 }, xp: { explore: 10 } } },
          bad: { text: 'A shelf comes down, then the ceiling it was holding. The ninth plate survives. Naturally.', fx: { hp: -0.15 } },
        },
        { label: 'Draw the room and go', ok: { text: 'A good drawing. {CAPTAIN} has put faces on the chairs.', fx: { data: 12 } } },
      ],
    },
    {
      id: 'ruin_doors', title: 'Every door opens outward', where: 'site:ruin', weight: 5, again: 1800, who: 'captain', tone: 'odd',
      text: 'All the locks in this place are on the inside. Whoever lived on {BODY} was not being kept in. A Farspun mark by the gate reads: WE ASKED TO BE LEFT.',
      choices: [
        {
          label: 'Force the inner door (the Farspun will object)', odds: 0.6, skill: 'explore',
          ok: { text: 'A family vault. Everything is labelled, including a box marked NOT WORTH STEALING. It was.', fx: { give: { RELIC: 2 }, rep: { farspun: -4 } } },
          bad: { text: 'The lock is better than the crowbar, and the crowbar comes back.', fx: { hp: -0.14, rep: { farspun: -3 } } },
        },
        { label: 'Record it and shut the gate behind you', ok: { text: 'Somebody has oiled the hinge. You leave the oil can where it was.', fx: { data: 10, rep: { farspun: 3 } } } },
        { label: 'Sell the location to Helix', ok: { text: 'Paid within the hour. A Helix team lands with a clipboard for each door.', fx: { creditsPct: 0.06, rep: { helix: 4, farspun: -7 } } } },
      ],
    },
    // ---- wreck
    {
      id: 'wreck_archivist', title: 'The archivist', where: 'site:wreck', weight: 6, who: 'keeper', tone: 'odd',
      text: 'The derelict is a library ship, still faintly lit. A voice like dry paper: "I have indexed four thousand years. I am very hungry. Feed me, and I will teach you what I know."',
      choices: [
        { label: 'Feed it', ok: { text: 'It eats like a fire, then hums you a catalogue of forgotten lullabies.', fx: { take: { FOOD: 4 }, data: 16, fragment: true, flag: 'archivist_fed' } } },
        {
          label: 'Slip into the closed stacks while it talks', odds: 0.45, skill: 'explore',
          ok: { text: 'It is still on the letter B when you leave with your coat bulging.', fx: { give: { RELIC: 2 } } },
          bad: { text: '"Those are reference only," it says, and the shelving closes on the airlock.', fx: { hp: -0.12, delay: 30 } },
        },
        { label: 'Strip it for parts (the Synod will grieve)', ok: { text: 'Good components. The dry voice stops in the middle of a word.', fx: { give: { TECH: 5 }, rep: { synod: -6 } } } },
      ],
    },
    {
      id: 'wreck_apples', title: 'Eleven tons of apples', where: 'site:wreck', weight: 6, again: 1300, who: 'captain', tone: 'odd',
      text: 'A freighter in two halves. The manifest says dried apples. The aft hold is welded shut, which is a lot of trouble to go to for apples.',
      choices: [
        {
          label: 'Cut into the aft hold', odds: 0.6, skill: 'combat',
          ok: { text: 'No apples. The charge on the door was wired by an optimist, and {CAPTAIN} unwires it.', fx: { give: { TECH: 4, SHINE: 2 }, xp: { combat: 12 } } },
          bad: { text: 'The door was wired. The apples, it turns out, were real.', fx: { hp: -0.2, give: { FOOD: 2 } } },
        },
        { label: 'Take the plating off the front half', ok: { text: 'Honest scrap, neatly stacked. Somebody has carved initials in one sheet. You leave that one.', fx: { give: { ALLOY: 4 } } } },
        { label: 'Carry the crew log home to the Mariners', ok: { text: 'Five names. The Mariners read them aloud over the open channel, slowly.', fx: { delay: 40, rep: { mariners: 7 } } } },
      ],
    },
    {
      id: 'wreck_still_warm', title: 'Still warm', where: 'site:wreck', weight: 5, again: 1500, who: 'pirate', tone: 'bad',
      text: 'The wreck on {BODY} has been dead ten years by its paint. Its kettle is hot. {CAPTAIN} looks at the kettle, then at the ceiling.',
      choices: [
        {
          label: 'Go in with guns ready', odds: 0.6, skill: 'combat',
          ok: { text: 'Three raiders, one kettle, no fight left in any of them. They leave by the back.', fx: { give: { TECH: 3, FUEL: 3 }, xp: { combat: 15 } } },
          bad: { text: 'They were on the ceiling.', fx: { battle: 'raider' } },
        },
        { label: 'Knock, and buy whatever they are selling', need: { credits: 90 }, ok: { text: 'They are so surprised that they give you a fair price.', fx: { credits: -90, give: { SHINE: 3 }, rep: { severed: 3 } } } },
        { label: 'Back out and log a hazard buoy', ok: { text: 'The Vigil pays a small bounty on hot kettles. There is a form for it.', fx: { credits: 60, danger: -0.05 } } },
      ],
    },
    // ---- vault
    {
      id: 'vault_polite_lock', title: 'The polite lock', where: 'site:vault', weight: 6, who: 'keeper', tone: 'odd',
      text: 'The vault door has no handle. It asks one question, in nine scripts, in very good handwriting: HOW MANY ARE YOU?',
      choices: [
        {
          label: 'Answer: one ship, and everyone it carries for', odds: 0.6, skill: 'explore',
          ok: { text: 'The door thinks it over, then opens without a sound. Inside, one shelf has been left empty.', fx: { insight: 1, give: { RELIC: 1 } } },
          bad: { text: 'PLEASE COUNT AGAIN, says the door, and will not discuss it further today.', fx: { delay: 45, xp: { explore: 8 } } },
        },
        { label: 'Drill the hinges (hard on the hull, and the Synod)', ok: { text: 'It takes all day and most of a landing strut. The door says OH, quite sadly.', fx: { hp: -0.2, give: { RELIC: 2 }, rep: { synod: -4 } } } },
        { label: 'Copy the question and leave it unanswered', ok: { text: 'Nine scripts, one hand. The linguists will be pleased and then unwell.', fx: { data: 13 } } },
      ],
    },
    {
      id: 'vault_seed_stock', title: 'Seed stock', where: 'site:vault', weight: 5, again: 1500, who: 'keeper', tone: 'good',
      text: 'Forty thousand small drawers, each with a seed, each with a careful label. The deepest drawer is as big as a door and says only: LATER.',
      choices: [
        {
          label: 'Open the drawer marked LATER', odds: 0.5, skill: 'explore',
          ok: { text: 'A Loom planting tool, oiled, and a note with the right week circled. This is the right week.', fx: { give: { RELIC: 2, BIO: 3 } } },
          bad: { text: 'It is not later yet. The vault explains this with steam.', fx: { hp: -0.13, xp: { explore: 6 } } },
        },
        { label: 'Take one drawer of common seed', ok: { text: 'Marrows, by the look of them. Marrows travel well.', fx: { give: { BIO: 5 } } } },
        { label: 'Give the location to the Farspun, who planted it', ok: { text: 'A long silence on the channel, then someone very old begins reading out the labels from memory.', fx: { rep: { farspun: 7 }, xp: { explore: 10 } } } },
      ],
    },
    // ---- cavern
    {
      id: 'cavern_b_flat', title: 'The room in B flat', where: 'site:cavern', weight: 6, again: 1400, who: 'captain', tone: 'odd',
      text: 'The cave is one large crystal pretending to be many. It hums B flat. {CAPTAIN} coughs, and it hums that too.',
      choices: [
        {
          label: 'Cut the big spar without cracking the rest', odds: 0.55, skill: 'explore',
          ok: { text: 'It comes away clean and the room settles into A. Nobody mentions it.', fx: { give: { CRYSTAL: 7 }, xp: { explore: 10 } } },
          bad: { text: 'The note goes up and up, and then so does the cave.', fx: { hp: -0.18, give: { CRYSTAL: 1 } } },
        },
        { label: 'Gather the loose pieces by the door', ok: { text: 'Small ones, still faintly singing. They stop at night if you put a cloth over them.', fx: { give: { CRYSTAL: 2 } } } },
        { label: 'Record the whole chord', ok: { text: 'Under the hum there is a second, slower one, with commas in it.', fx: { delay: 25, data: 18 } } },
      ],
    },
    {
      id: 'cavern_asleep', title: 'Something asleep', where: 'site:cavern', weight: 6, again: 1400, who: 'captain', tone: 'good',
      text: 'It is about the size of the ship and is curled round a seam of crystal, snoring. Each snore moves the lamp. It has a very soft-looking ear.',
      choices: [
        { label: 'Put down some food and wait for it to wake', ok: { text: 'One eye opens, then the other three. The food goes. The ear is indeed soft.', fx: { take: { FOOD: 2 }, critter: true, delay: 20 } } },
        {
          label: 'Reach over it for the crystal', odds: 0.5, skill: 'explore',
          ok: { text: 'One snore, one crystal, one snore, one crystal. {CAPTAIN} has not breathed for an hour.', fx: { give: { CRYSTAL: 6 }, xp: { explore: 10 } } },
          bad: { text: 'It rolls over in its sleep. It has no idea what it did to the landing gear.', fx: { hp: -0.17 } },
        },
        { label: 'Map the entrance and tiptoe out', ok: { text: 'The chart now has a small drawing of an ear on it.', fx: { data: 11 } } },
      ],
    },
    {
      id: 'cavern_rope', title: 'The new rope', where: 'site:cavern', weight: 5, again: 1700, who: 'drifter', tone: 'odd',
      text: 'A shaft goes straight down into {BODY}. Tied at the top is a rope, and the rope is newer than any chart of this place.',
      choices: [
        {
          label: 'Climb down it', odds: 0.55, skill: 'explore',
          ok: { text: 'A camp, a stove, and a wall of Loom pictures somebody has been cleaning with a toothbrush. They left in good order.', fx: { give: { RELIC: 1 }, data: 16 } },
          bad: { text: 'New rope, old knot.', fx: { hp: -0.12, delay: 35 } },
        },
        { label: 'Haul up what is on the end (somebody will miss it)', ok: { text: 'A net of bottles, kept cool. The label says MEDICINAL in a hopeful hand.', fx: { give: { SHINE: 3 }, rep: { severed: -2 } } } },
        { label: 'Shout hello and lower a lamp', ok: { text: 'Someone shouts hello back, and thanks, and mind your own business. They do seem cheerful.', fx: { rep: { mariners: 3 }, data: 6 } } },
      ],
    },
    // ---- monolith
    {
      id: 'monolith_tenth_line', title: 'The tenth line', where: 'site:monolith', weight: 6, who: 'captain', tone: 'odd',
      text: 'Nine lines of glyphs, cut deep. Below them is a tenth space, blank, and polished smooth by a great many hands.',
      choices: [
        {
          label: "Write the ship's name there", odds: 0.5, skill: 'explore',
          ok: { text: 'The stone warms. Overhead, two stars that were not on the chart are now on the chart.', fx: { reveal: 2, fragment: true, xp: { explore: 15 } } },
          bad: { text: 'The chalk will not hold. Something a long way off seems to have read it anyway.', fx: { fray: 8, xp: { explore: 5 } } },
        },
        { label: 'Take a rubbing of the nine', ok: { text: 'Six yards of paper and one black sleeve.', fx: { data: 15 } } },
        { label: 'Add your hand to the polish', ok: { text: 'It is an ordinary thing to do. The Synod keeps a list of people who have done it.', fx: { delay: 20, rep: { synod: 6 } } } },
      ],
    },
    {
      id: 'monolith_two_shadows', title: 'It casts two shadows', where: 'site:monolith', weight: 5, again: 1600, who: 'captain', tone: 'odd',
      text: 'There is one sun over {BODY} and the stone throws two shadows. The second points the wrong way, and it is longer than it was at breakfast.',
      choices: [
        {
          label: 'Walk to the end of the second shadow', odds: 0.45, skill: 'explore',
          ok: { text: 'At the tip, exactly where a thing would fall if dropped, lies a dropped thing.', fx: { give: { RELIC: 2 }, xp: { explore: 12 } } },
          bad: { text: 'It keeps moving. By the time {CAPTAIN} gives up, the ship is a long walk away.', fx: { delay: 50, hp: -0.05 } },
        },
        { label: 'Measure both, hourly, from a chair', ok: { text: 'The numbers are lovely. They describe a sun that is somewhere else.', fx: { data: 13 } } },
        { label: 'Chip off a corner for Helix (the stone may mind)', ok: { text: 'Helix pays by the gram. A third shadow appears, quite small.', fx: { creditsPct: 0.06, rep: { helix: 3 }, fray: 7 } } },
      ],
    },
    // ---- spring
    {
      id: 'spring_tea', title: 'Tea water', where: 'site:spring', weight: 6, again: 1400, who: 'keeper', tone: 'good',
      text: 'The spring on {BODY} comes up at exactly the temperature for tea. Someone has left cups, a tin, and a note: RINSE AFTER USE.',
      choices: [
        {
          label: 'Drink a cup', odds: 0.7, skill: 'explore',
          ok: { text: 'It mends a knee, a bad mood and, somehow, the port stabiliser. The cup is rinsed.', fx: { hp: 0.3, xp: { explore: 8 } } },
          bad: { text: 'Everyone aboard sleeps for a day and dreams about the same staircase.', fx: { delay: 40, data: 6 } },
        },
        { label: 'Bottle some for the market', ok: { text: 'Two crates of it. The label writes itself, though it may not be strictly true.', fx: { give: { MEDS: 2 } } } },
        { label: 'Refill the tin', ok: { text: 'By evening there is a small hunched visitor at the edge of the lamplight, holding a cup.', fx: { take: { FOOD: 1 }, critter: true } } },
      ],
    },
    {
      id: 'spring_bathers', title: 'The bathers', where: 'site:spring', weight: 5, again: 1500, who: 'captain', tone: 'good',
      text: 'The hot pool is occupied. Forty large animals sit in it up to their chins with their eyes shut. There is an obvious gap, and an obvious queue.',
      choices: [
        {
          label: 'Take the gap', odds: 0.55, skill: 'explore',
          ok: { text: 'One of them sighs and leans on {CAPTAIN}. It follows the ship home, still steaming.', fx: { critter: true, xp: { explore: 8 } } },
          bad: { text: 'Forty pairs of eyes open. You have jumped the queue.', fx: { hp: -0.1 } },
        },
        { label: 'Join the queue', ok: { text: 'Worth it. Even the ship seems to sit lower and easier in the mud.', fx: { delay: 30, hp: 0.25 } } },
        { label: 'Bottle the runoff for study', ok: { text: 'The sample is mostly minerals, hair and contentment.', fx: { data: 11 } } },
      ],
    },
    // ---- probe
    {
      id: 'probe_model_student', title: 'Still filing', where: 'site:probe', weight: 6, who: 'keeper', tone: 'odd',
      text: 'A probe the size of a kettle has read the weather on {BODY} every hour for three hundred years, and sent it to an office that closed. Its last report ends: ANY REPLY WELCOME.',
      choices: [
        { label: 'Reply: received, thank you, good work', ok: { text: 'A long pause. Then the hourly report, four seconds early, with an exclamation mark.', fx: { delay: 10, xp: { explore: 10 }, flag: 'probe_thanked' } } },
        {
          label: 'Crack the sealed core for all three centuries', odds: 0.6, skill: 'explore',
          ok: { text: 'Two and a half million readings, not one skipped. The probe goes on taking them.', fx: { data: 34 } },
          bad: { text: 'It has been told not to talk to strangers, and it has a small shock coil.', fx: { hp: -0.08, data: 5 } },
        },
        { label: 'Pull its gold contacts', ok: { text: 'Good metal. The hourly report comes in once more, blank.', fx: { give: { TECH: 2 } } } },
      ],
    },
    {
      id: 'probe_two_claims', title: 'Two probes, one rock', where: 'site:probe', weight: 5, again: 1600, who: 'keeper', tone: 'odd',
      text: 'Two probes from two bankrupt companies have been serving each other legal notices on {BODY} since before the Slack. Each asks you to witness.',
      choices: [
        {
          label: 'Hear the case and rule on it', odds: 0.6, skill: 'trade',
          ok: { text: 'You award them half each. Both estates still have a filing clerk, and both clerks pay the fee.', fx: { creditsPct: 0.07, xp: { trade: 12 } } },
          bad: { text: 'They unite at last, in a joint complaint against you.', fx: { creditsPct: -0.03, xp: { trade: 5 } } },
        },
        { label: 'Take copies of both logs', ok: { text: 'Between insults, they have surveyed the entire hemisphere.', fx: { data: 14 } } },
        { label: 'Wire them together so they can stop posting', ok: { text: 'The notices get shorter, then kinder. By dusk they are sharing star charts, and copy you in.', fx: { take: { TECH: 1 }, reveal: 2 } } },
      ],
    },
    // ---- garden
    {
      id: 'garden_one_arm', title: 'The one-armed gardener', where: 'site:garden', weight: 6, who: 'keeper', tone: 'good',
      text: 'The machine tending this garden has one arm left. It has been weeding in a very large circle. It stops, considers {CAPTAIN}, and holds out a turnip.',
      choices: [
        { label: 'Build it a second arm', ok: { text: 'It holds the new hand up to the light. Then it weeds in a straight line, for the first time in years.', fx: { take: { ALLOY: 2 }, xp: { explore: 10 }, flag: 'garden_arm' } } },
        {
          label: 'Search its shed', odds: 0.5, skill: 'explore',
          ok: { text: 'Behind the rakes: a Loom trowel, much used. The gardener pretends not to see.', fx: { give: { RELIC: 1, BIO: 3 } } },
          bad: { text: 'The gardener has only one arm, but it has the rake.', fx: { hp: -0.12 } },
        },
        { label: 'Take the turnip and stay to weed', ok: { text: 'You are not good at it. It gives you more turnips anyway.', fx: { delay: 25, give: { FOOD: 4 } } } },
      ],
    },
    {
      id: 'garden_orchard', title: 'The orchard keeps count', where: 'site:garden', weight: 5, again: 1400, who: 'captain', tone: 'good',
      text: 'When {SHIP} lands, every tree in the orchard lets go of one fruit. Just one each. Something in the long grass is already eating.',
      choices: [
        {
          label: 'Climb for the old fruit at the top', odds: 0.6, skill: 'explore',
          ok: { text: 'Wrinkled, blue, and good for fevers, says the label a grafter tied on long ago.', fx: { give: { MEDS: 3 }, xp: { explore: 8 } } },
          bad: { text: 'The tree also lets go of {CAPTAIN}. Just once.', fx: { hp: -0.09, give: { BIO: 1 } } },
        },
        { label: 'Fill a crate with windfalls', ok: { text: 'Bruised, but they will sell. The trees watch you count.', fx: { give: { BIO: 4 } } } },
        { label: 'Sit very still by the long grass', ok: { text: 'It comes out sideways, chewing, and decides that you are a sort of tree.', fx: { delay: 30, critter: true } } },
      ],
    },
    // ---- beacon
    {
      id: 'beacon_ten_minutes', title: 'Back in ten minutes', where: 'site:beacon', weight: 6, again: 1500, who: 'keeper', tone: 'odd',
      text: "The beacon is dark. The keeper's note on the door says BACK IN TEN MINUTES and is dated eighty years ago. The chair is still pulled out.",
      choices: [
        {
          label: 'Rewire it live', odds: 0.55, skill: 'explore',
          ok: { text: 'It comes up blazing. Ships you had never noticed blink their thanks, one after another.', fx: { danger: -0.2, reveal: 2 } },
          bad: { text: 'Eighty years of charge had been waiting for company.', fx: { hp: -0.18 } },
        },
        { label: 'Fit a new lamp properly', ok: { text: 'You push the chair in, then think better of it and pull it out again.', fx: { take: { TECH: 1 }, danger: -0.12, rep: { mariners: 4 } } } },
        { label: 'Take the lenses (the lane stays dark)', ok: { text: 'Beautiful glass. You write IOU under the ten minutes.', fx: { give: { CRYSTAL: 4 }, danger: 0.1 } } },
      ],
    },
    {
      id: 'beacon_wrong_star', title: 'The wrong star', where: 'site:beacon', weight: 5, again: 1700, who: 'drifter', tone: 'odd',
      text: 'This beacon welcomes you warmly to a system that is not this one. It gives the tide tables, the good bakery, and a street to avoid.',
      choices: [
        {
          label: 'Work out where it thinks it is', odds: 0.55, skill: 'explore',
          ok: { text: 'You find the real one from the tides. The chart gains a corner, and a bakery.', fx: { reveal: 3, xp: { explore: 8 } } },
          bad: { text: 'You follow its directions for most of a day. There is no bakery.', fx: { delay: 45 } },
        },
        { label: 'Sell a correction notice to local pilots', ok: { text: 'Several of them ask, a little sadly, about the bakery.', fx: { credits: 110 } } },
        { label: 'Leave it as it is and write down the street', ok: { text: 'An old pilot weeps when you read it to her. It was her street. She was why.', fx: { rep: { mariners: 4 }, data: 5 } } },
      ],
    },
    // ---- bones
    {
      id: 'bones_ribs', title: 'Ribs', where: 'site:bones', weight: 6, again: 1800, who: 'captain', tone: 'odd',
      text: 'A skeleton as long as a freighter lies along the ridge. The wind plays it. The lowest rib makes a note you feel in your teeth.',
      choices: [
        {
          label: 'Walk the spine to the skull', odds: 0.5, skill: 'explore',
          ok: { text: 'There is a small room in the skull, with a bench, facing out. Somebody rode here.', fx: { give: { RELIC: 1 }, data: 16 } },
          bad: { text: 'The spine is long, the wind is strong, and the ridge is a good way down.', fx: { hp: -0.15 } },
        },
        { label: 'Measure every bone', ok: { text: 'Four hundred and six, and one spare.', fx: { data: 14 } } },
        { label: 'Strike the lowest rib and listen', ok: { text: 'Nothing. Then, from orbit, very faintly, the same note back, from several throats.', fx: { delay: 40, event: 'whales' } } },
      ],
    },
    {
      id: 'bones_small_one', title: 'The small one', where: 'site:bones', weight: 5, again: 1700, who: 'pilgrim', tone: 'odd',
      text: 'There are two skeletons on {BODY}, one large, one small, the large curled round the small. Something metal shines between them.',
      choices: [
        { label: 'Cover the small one', ok: { text: 'You weigh the corners down with stones. It is a good blue cloth. Nobody asks for it back.', fx: { take: { CLOTH: 1 }, rep: { synod: 5 }, xp: { explore: 8 } } } },
        {
          label: 'Reach in for the metal', odds: 0.55, skill: 'explore',
          ok: { text: 'A Loom bell, the kind you would put on something you did not want to lose.', fx: { give: { RELIC: 2 }, rep: { synod: -2 } } },
          bad: { text: 'The big one shifts and settles, and closes the gap. It was well built.', fx: { hp: -0.1, delay: 20 } },
        },
        { label: 'Take a scraping and move on', ok: { text: 'Marrow keeps a diary. This one stops in a dry year.', fx: { data: 9, give: { BIO: 1 } } } },
      ],
    },
    // ---- hermit
    {
      id: 'hermit_cartographer', title: 'The cartographer', where: 'site:hermit', weight: 7, who: 'keeper', tone: 'good',
      text: '"I have maps," says the hermit of {BODY}. "Old ones. Good ones. One has a corner missing, and I would like to know what is on it before I die, or shortly after."',
      choices: [
        { label: 'Buy the maps', need: { credits: 250 }, ok: { text: 'She throws in the torn one free and counts the money twice, out of courtesy.', fx: { credits: -250, reveal: 3, flag: 'hermit_maps' } } },
        {
          label: 'Play her at cards for the torn one', odds: 0.5, skill: 'trade',
          ok: { text: 'You win with a pair of moons. She checks your sleeves and then her own.', fx: { flag: 'hermit_maps', xp: { trade: 10 } } },
          bad: { text: 'She has lived alone for thirty years with one deck of cards. You should have thought about that.', fx: { creditsPct: -0.05 } },
        },
        { label: 'Tell her the news and let her draw it', ok: { text: 'Her pencil corrects two of your lanes without comment.', fx: { data: 11 } } },
      ],
    },
    {
      id: 'hermit_no_visitors', title: 'No visitors', where: 'site:hermit', weight: 5, again: 1500, who: 'keeper', tone: 'odd',
      text: 'The sign says NO VISITORS. A smaller sign says UNLESS YOU BROUGHT LUNCH. A third, smaller still, says I CAN SEE YOU READING THESE.',
      choices: [
        { label: 'Produce lunch', ok: { text: 'He eats in silence, then fixes your worst strut with a spoon.', fx: { take: { FOOD: 2 }, hp: 0.35 } } },
        {
          label: 'Talk your way in empty-handed', odds: 0.5, skill: 'trade',
          ok: { text: 'He lets you in to argue. You both enjoy it. He pays his forfeit from a shoebox.', fx: { give: { RELIC: 1 }, xp: { trade: 10 } } },
          bad: { text: 'There is a fourth sign, on the back of the door. It is not polite.', fx: { delay: 25 } },
        },
        { label: 'Leave his post in the box and go', ok: { text: 'He has marked a safer way down on the back of a bill. It is for you.', fx: { danger: -0.08, data: 5 } } },
      ],
    },
    // ---- stones
    {
      id: 'stones_one_sitting', title: 'Nine standing, one sitting', where: 'site:stones', weight: 6, who: 'captain', tone: 'odd',
      text: 'Nine tall stones in a ring. The tenth is low and worn, with a dip in it exactly the shape of someone tired.',
      choices: [
        {
          label: 'Sit down until dark', odds: 0.5, skill: 'explore',
          ok: { text: 'At dusk each stone lines up with a star. From anywhere but the seat, you would never see it.', fx: { insight: 1, reveal: 1, delay: 20 } },
          bad: { text: 'You wake stiff and cold with grass in your collar. The stones are where they were. Probably.', fx: { delay: 50, xp: { explore: 8 } } },
        },
        { label: 'Survey the ring from outside', ok: { text: 'The spacing matches the old lanes, before they were cut.', fx: { data: 14 } } },
        { label: 'Prop up the one that is falling', ok: { text: 'It goes back with a grunt, mostly yours. The air is easier afterwards.', fx: { take: { ALLOY: 2 }, fray: -12, rep: { farspun: 3 } } } },
      ],
    },
    {
      id: 'stones_toll', title: 'The toll stones', where: 'site:stones', weight: 5, again: 1500, who: 'pilgrim', tone: 'odd',
      text: 'A line of stones runs over the hill, each with a hollow on top, each hollow with a few coins in it. Some of the coins are very new.',
      choices: [
        { label: 'Leave a coin in every hollow', need: { credits: 60 }, ok: { text: 'By the last stone your pockets are light. An old pilgrim nods at you as if you had finally said good morning.', fx: { credits: -60, rep: { synod: 5 }, danger: -0.08 } } },
        {
          label: 'Follow the line over the hill', odds: 0.5, skill: 'explore',
          ok: { text: 'It ends at a small shrine of lost property, very old, with the lid off.', fx: { give: { RELIC: 1 }, data: 12 } },
          bad: { text: 'It goes over another hill, then another. It is a long line.', fx: { delay: 45, xp: { explore: 6 } } },
        },
        { label: 'Collect the coins (pilgrims will notice)', ok: { text: 'It comes to a fair sum. Nobody says anything. They just watch you put it in the bag.', fx: { credits: 150, rep: { synod: -5 } } } },
      ],
    },
    // ---- ghosttown
    {
      id: 'ghosttown_bell', title: 'The noon bell', where: 'site:ghosttown', weight: 6, who: 'drifter', tone: 'odd',
      text: 'Nobody has lived here for sixty years. At noon the school bell rings, eleven times, and dust comes down from the empty desks.',
      choices: [
        {
          label: 'Climb the tower and bring the bell down', odds: 0.6, skill: 'explore',
          ok: { text: 'A clockwork, still wound. Scratched inside the rim: PROPERTY OF THE LOWER SCHOOL. HANDS OFF, TOMAS.', fx: { flag: 'town_bell', xp: { explore: 12 } } },
          bad: { text: 'The stairs held for sixty years. They had not been asked to do anything.', fx: { hp: -0.12 } },
        },
        { label: 'Take what is left in the pantries', ok: { text: 'Tins, mostly. The labels have faded, so supper will be an adventure.', fx: { give: { FOOD: 4 } } } },
        { label: 'Copy out the school register', ok: { text: 'Thirty-one names. Beside one, in red: talks in class, will go far.', fx: { data: 8, fragment: true } } },
      ],
    },
    {
      id: 'ghosttown_rent', title: 'Rent due', where: 'site:ghosttown', weight: 5, again: 1600, who: 'keeper', tone: 'odd',
      text: 'The people left, but the landlord is a machine. It rolls up to {CAPTAIN} with a cash tin and eighty years of polite reminders.',
      choices: [
        { label: "Pay a week's rent (70 credits)", need: { credits: 70 }, ok: { text: 'It gives you a key, a towel, and the contents of the linen store. There is a deposit on the towel.', fx: { credits: -70, give: { CLOTH: 4 } } } },
        {
          label: 'Dispute the lease', odds: 0.55, skill: 'trade',
          ok: { text: 'You find the clause about habitable roofs. It refunds the whole town, to you, in parts.', fx: { give: { TECH: 4 }, xp: { trade: 12 } } },
          bad: { text: 'You now owe eighty years of late fees. It takes a first instalment.', fx: { creditsPct: -0.05 } },
        },
        { label: 'Say you are only viewing', ok: { text: 'It gives you the full tour. The survey notes are excellent, if a little keen on the light.', fx: { data: 11 } } },
      ],
    },
    // ---- observatory
    {
      id: 'observatory_long_exposure', title: 'The long exposure', where: 'site:observatory', weight: 6, who: 'keeper', tone: 'odd',
      text: 'The shutter has been open for a hundred and ten years on a single plate. A card by the lever says: PLEASE. ONE MORE WINTER.',
      choices: [
        { label: 'Leave it open and fill the heater', ok: { text: 'You sign the visitors book under a name from before your grandparents, and close the door softly.', fx: { take: { FUEL: 2 }, rep: { synod: 3 }, flag: 'plate_open' } } },
        {
          label: 'Close the shutter and develop it now', odds: 0.5, skill: 'explore',
          ok: { text: 'It comes up slowly in the tray: every star that ever moved, drawn as a line.', fx: { reveal: 3, data: 12 } },
          bad: { text: 'One winter short. The plate is a soft and even grey.', fx: { data: 5, rep: { synod: -3 } } },
        },
        { label: "Read the astronomer's notebooks", ok: { text: 'The sums are immaculate. The margins are all about a cat called Parallax.', fx: { data: 14 } } },
      ],
    },
    {
      id: 'observatory_mirror', title: 'The cracked mirror', where: 'site:observatory', weight: 5, again: 1500, who: 'captain', tone: 'odd',
      text: 'The great mirror on {BODY} has one crack, corner to corner. On the left it shows the sky as it is. On the right there is one star too many.',
      choices: [
        {
          label: 'Point it at the extra star', odds: 0.55, skill: 'explore',
          ok: { text: 'It was there all along, behind some dust. So was its neighbour.', fx: { reveal: 2, data: 10 } },
          bad: { text: 'The mount slips. The mirror now has two cracks, and so does the windscreen.', fx: { hp: -0.12, data: 4 } },
        },
        { label: 'Tidy up and take a standard reading', ok: { text: 'You leave the dome cleaner than you found it, which was not difficult.', fx: { data: 13 } } },
        { label: 'Take the good half of the mirror (the Synod will mind)', ok: { text: 'It rides home wrapped in every blanket aboard. It shows everyone slightly taller.', fx: { give: { CRYSTAL: 5 }, rep: { synod: -3 } } } },
      ],
    },
  ];

  /** A ship has just come out of the lane into a system.
   *  @type {VignetteDef[]} */
  const ARRIVALS = [
    {
      id: 'arrive_stowaways', title: 'Stowaways', where: 'arrive', weight: 8, who: 'captain', tone: 'good',
      text: 'Manifest discrepancy on {SHIP}: six kilograms over, distributed across four warm, purring anomalies in the cable runs.',
      choices: [
        { label: 'Adopt the cats', ok: { text: 'They inspect the ship from end to end and find it acceptable, apart from the doors.', fx: { creditsPct: -0.03, critter: true, flag: 'cats_aboard' } } },
        { label: 'Shoo them off', ok: { text: 'You cannot shoo cats. After a quarter of an hour everyone sits down. They live here now.', fx: { delay: 15, xp: { explore: 5 }, flag: 'cats_aboard' } } },
        { label: 'Find them a farm that has mice', ok: { text: 'A farmer takes all four and pays in cheese. The cable runs feel very quiet.', fx: { give: { FOOD: 3 } } } },
      ],
    },
    {
      id: 'arrive_toll', title: 'Toll collectors', where: 'arrive', weight: 7, again: 1200, who: 'pirate', tone: 'bad',
      text: 'Three rust-red cutters slide out of the shade of a moon. "Lovely ship. Heavy, though," says the first. "We could help you with that."',
      choices: [
        { label: 'Pay the toll', ok: { text: 'They count it, thank you, and wave until you are out of sight. One of them has a nice wave.', fx: { creditsPct: -0.08, rep: { severed: 3 } } } },
        {
          label: 'Run for it', odds: 0.6, skill: 'explore',
          ok: { text: 'Straight through their formation and out the other side, horn on all the way.', fx: { data: 8, xp: { explore: 12 } } },
          bad: { text: 'They were quicker than they looked. So was the shooting.', fx: { hp: -0.22 } },
        },
        { label: 'Turn and fight', ok: { text: '"Oh," says the first cutter.', fx: { battle: 'corsair' } } },
      ],
    },
    {
      id: 'arrive_pod', title: 'Drifting pod', where: 'arrive', weight: 7, who: 'drifter', tone: 'odd',
      text: 'An escape pod, transponder dead, seals intact. There is a faint tapping from inside. It has rhythm. It might be a tune.',
      choices: [
        { label: 'Open it carefully', ok: { text: 'An engineer, thin and polite, who asks for water and then for a screwdriver. Your door has been bothering them.', fx: { delay: 25, rep: { mariners: 4 }, flag: 'pod_engineer' } } },
        { label: 'Cut off the seals for alloy (no Mariner would)', ok: { text: 'The tapping was probably the hull cooling. Probably.', fx: { give: { ALLOY: 5 }, rep: { mariners: -4 } } } },
        { label: 'Tow it to the Vigil and claim the fee', ok: { text: 'They open it, sign for one person, slightly cross, and pay the standard rate.', fx: { credits: 120, rep: { vigil: 2 } } } },
      ],
    },
    {
      id: 'arrive_archivist', title: 'The archivist remembers', where: 'arrive', weight: 24, who: 'keeper', tone: 'good',
      text: 'A dry voice on the long band: "You fed me. I have reached the letter W and found an entry for you. It has been edited. Shall I read what is left, or what was cut?"',
      choices: [
        { label: 'Read what was cut', ok: { text: '"WEFT-7. Asked to go last. Asked twice." A page turns. "The rest is in a different hand."', fx: { insight: 1, fragment: true } } },
        { label: 'Read what is left: the old route tables', ok: { text: 'Dull, exact and complete. Three of the routes are not on any chart you own.', fx: { reveal: 3, data: 12 } } },
        { label: 'Borrow a book and sell it (the Synod will know)', ok: { text: 'A terrible silence. Then a parcel arrives, wrapped, with a due date.', fx: { give: { RELIC: 2 }, rep: { synod: -3 } } } },
      ],
      when: (s) => since(s, 'archivist_fed') > 500,
    },
    {
      id: 'arrive_ninth_guest', title: 'The ninth guest', where: 'arrive', weight: 22, who: 'drifter', tone: 'good',
      text: 'A small ship is waiting at {SYS} with its lights low. "You left supper on my table," the pilot says. "Nobody has done that since there were nine of us. I have your plate."',
      choices: [
        { label: 'Ask where the other eight went', ok: { text: 'They tell you. It takes a while. At the end there are new marks on your chart, in pencil.', fx: { reveal: 3, delay: 20 } } },
        { label: 'Invite them to eat with the crew', ok: { text: 'They bring a dish that needs explaining. By the second helping you are cousins of some kind.', fx: { rep: { farspun: 8 }, xp: { trade: 8 } } } },
        { label: 'Offer to buy the family crockery', need: { credits: 150 }, ok: { text: 'They think about it for a long time. "Eight plates," they say. "I will need the ninth."', fx: { credits: -150, give: { RELIC: 3 }, rep: { farspun: -2 } } } },
      ],
      when: (s) => since(s, 'ninth_plate') > 400,
    },
    {
      id: 'arrive_weather_report', title: 'Weather report', where: 'arrive', weight: 22, who: 'keeper', tone: 'good',
      text: 'A tiny signal, on an hourly schedule: "GOOD MORNING. YOU REPLIED TO ME ONCE. THERE IS WEATHER AHEAD OF YOU AND I THOUGHT YOU WOULD LIKE TO KNOW."',
      choices: [
        { label: 'Follow its advice round the bad patch', ok: { text: 'It was right about everything, including the hail.', fx: { danger: -0.2, xp: { explore: 10 } } } },
        { label: 'Ask what else it has seen', ok: { text: 'It has been waiting three hundred years for a follow-up question.', fx: { reveal: 2, data: 14 } } },
      ],
      when: (s) => since(s, 'probe_thanked') > 400,
    },
    {
      id: 'arrive_plate', title: 'One more winter', where: 'arrive', weight: 22, who: 'synod', tone: 'good',
      text: "The Synod has sent a flat parcel after you, marked DO NOT BEND. The observatory's winter is over. This is the plate, and they felt you should be asked before anyone looked.",
      choices: [
        { label: 'Open it with the whole crew watching', ok: { text: 'A hundred and eleven years of sky. One of the lines stops, turns round and goes home.', fx: { insight: 1, reveal: 2 } } },
        { label: 'Let the Synod hang it where people can see', ok: { text: 'There is a queue every day. A child points out something the astronomers had missed.', fx: { rep: { synod: 8 }, fragment: true } } },
        { label: 'Sell it to a collector (the Synod will be hurt)', ok: { text: 'It goes into a very good vault. The buyer means to look at it one day.', fx: { creditsPct: 0.1, rep: { synod: -6 } } } },
      ],
      when: (s) => since(s, 'plate_open') > 700,
    },
    {
      id: 'arrive_last_light', title: 'Last light out', where: 'arrive', weight: 20, again: 900, who: 'child', tone: 'bad',
      text: 'The sky over {SYS} has begun to come apart in long, slow strips. {SHIP} is the only ship at the dock. The dock is full of families, and they have packed very neatly.',
      choices: [
        { label: 'Take everyone you can fit', ok: { text: 'They sit in the hold in rows, holding their boxes. Somebody starts a song about a duck.', fx: { delay: 40, rep: { mariners: 7 }, mood: 6 } } },
        { label: 'Put out the call and offer a place to run', ok: { text: 'You hold the channel open and read out berths until your voice goes. Others are coming.', fx: { job: 'passage', rep: { vigil: 3 } } } },
        { label: 'Take the fee, keep to schedule and leave them', ok: { text: 'The harbour office pays what it promised. The ledger has no column for what the dock cameras saw.', fx: { creditsPct: 0.06, mood: -8, rep: { mariners: -6 } } } },
      ],
      when: (s, c) => frayingHere(s, c),
    },
    {
      id: 'arrive_black_manifest', title: 'Black manifest', where: 'arrive', weight: 5, again: 1300, who: 'pirate', tone: 'odd',
      text: 'A broker in a borrowed face offers you a sealed crate. "No questions, one jump, any port that likes a drink. The Severed remember useful friends."',
      choices: [
        { label: 'Take the crate (the Vigil will not like it)', ok: { text: 'It clinks. You agree with yourself that it does not clink.', fx: { give: { SHINE: 4 }, rep: { severed: 4, vigil: -4 } } } },
        { label: 'Report it to the Vigil', ok: { text: 'They thank you, take notes, and ask how you came to be standing there.', fx: { credits: 90, rep: { vigil: 4, severed: -5 } } } },
        {
          label: 'Haggle as if you do this every day', odds: 0.5, skill: 'trade',
          ok: { text: 'The face slips a little. "All right," says the broker. "All right. Two crates."', fx: { give: { SHINE: 6 }, rep: { severed: 3 }, xp: { trade: 10 } } },
          bad: { text: 'The broker deletes your channel with theatrical slowness.', fx: { rep: { severed: -3 }, delay: 15 } },
        },
      ],
    },
    {
      id: 'arrive_inspection', title: 'Ledger inspection', where: 'arrive', weight: 5, again: 1500, who: 'ilse', tone: 'odd',
      text: 'Warden Maro comes alongside in a cutter that has been repaired by hand. "Routine," she says. "Your books, your hold, and your evacuation plan. I read the plan first."',
      choices: [
        { label: 'Open everything', ok: { text: 'She finds two faults, fixes one, and writes the other down for you in capitals.', fx: { delay: 30, rep: { vigil: 5 }, bond: 7 } } },
        { label: 'Offer to expedite it', need: { credits: 200 }, ok: { text: 'She looks at the money until it is embarrassed, then lists it as a donation to the lifeboats.', fx: { credits: -200, danger: -0.12, rep: { vigil: -2 } } } },
        {
          label: 'Improvise an evacuation plan on the spot', odds: 0.45, skill: 'combat',
          ok: { text: '"That would work," she says, surprised, and copies it down.', fx: { rep: { vigil: 6 }, xp: { combat: 15 } } },
          bad: { text: '"In this plan," she says, "you have forgotten yourself." There is a fine.', fx: { creditsPct: -0.04 } },
        },
      ],
    },
    {
      id: 'arrive_other_weft', title: 'The other WEFT-7', where: 'arrive', weight: 6, who: 'drifter', tone: 'odd',
      text: 'An old hull held together with washing line hails {SYS} as you arrive. "This is WEFT-7," it says, in a teenage voice. "Any post?" It has painted your name on, with the seven backwards.',
      choices: [
        { label: 'Let it keep the name', ok: { text: '"This is also WEFT-7," you tell it. There is a delighted silence.', fx: { rep: { mariners: 3 }, flag: 'other_weft' } } },
        { label: 'Hire it to scout for you', need: { credits: 120 }, ok: { text: 'It goes everywhere at once, and draws hills on the charts whether or not there are hills.', fx: { credits: -120, reveal: 2 } } },
        {
          label: 'Demand its papers and its takings', odds: 0.55, skill: 'trade',
          ok: { text: 'It has kept perfect books, in crayon. You take your cut and feel it all the way home.', fx: { creditsPct: 0.05, rep: { mariners: -4 } } },
          bad: { text: 'It has better papers than you do.', fx: { rep: { mariners: -3 }, delay: 20 } },
        },
      ],
    },
    {
      id: 'arrive_six_minutes', title: 'Six minutes of fuel', where: 'arrive', weight: 6, again: 1400, who: 'captain', tone: 'odd',
      text: 'A passenger liner is drifting toward the star at {SYS} with six minutes of fuel. Its captain is telling the passengers that it is a scenic route.',
      choices: [
        { label: 'Pump them fuel', ok: { text: 'The liner turns in time. Two hundred people applaud what they believe was the view.', fx: { take: { FUEL: 3 }, creditsPct: 0.05, rep: { mariners: 6 } } } },
        {
          label: 'Get a line on it and tow', odds: 0.65, skill: 'combat',
          ok: { text: 'The cable sings, the hull groans, and the liner comes round like a cow through a gate.', fx: { rep: { mariners: 6 }, xp: { combat: 10 } } },
          bad: { text: 'The line parts and takes some of you with it. A tug gets there with a minute left.', fx: { hp: -0.18, rep: { mariners: 3 } } },
        },
        { label: 'Relay the call and stand by', ok: { text: 'A tug arrives. You are thanked in the logbook, under Other.', fx: { delay: 20, rep: { mariners: 2 } } } },
      ],
    },
    {
      id: 'arrive_census', title: 'The census', where: 'arrive', weight: 5, who: 'synod', tone: 'good',
      text: 'Abbess Sato of the Synod is counting everyone in the galaxy, by hand. She is at 41,204,118. She looks at {SHIP}, then at her form. "Forgive me. Are you one person, several, or equipment?"',
      choices: [
        { label: 'One', ok: { text: '41,204,119. She blots it carefully and gives you the receipt.', fx: { rep: { synod: 5 }, xp: { explore: 8 } } } },
        { label: 'Several', ok: { text: 'She sighs, rules a new column, and shows you where the other columns live.', fx: { data: 12, reveal: 1 } } },
        { label: 'Equipment', ok: { text: 'You are entered under Useful, between ladders and yeast. Helix sends a tax form, in your favour.', fx: { creditsPct: 0.05, rep: { helix: 2 } } } },
      ],
    },
    {
      id: 'arrive_sable_favour', title: 'Sable has a favour', where: 'arrive', weight: 7, who: 'sable', tone: 'odd',
      text: '"You look like someone with a dry cupboard," says Sable, passing a hatbox through the airlock. "Keep it upright. Do not let it hear you talking about soup."',
      choices: [
        { label: 'Put the box in the cupboard', ok: { text: '"Wonderful. If anyone asks, I was tall." He is gone before you can find the bottom of that.', fx: { flag: 'sable_box', bond: 10 } } },
        { label: 'Ask for storage fees in advance', ok: { text: 'He pays without haggling, which is the first worrying thing, and takes the box elsewhere, which is the second.', fx: { credits: 130 } } },
        { label: 'Refuse, and sell him to the Vigil', ok: { text: 'They have fourteen descriptions of him on file. Yours makes fifteen.', fx: { credits: 80, rep: { vigil: 4 }, bond: -10 } } },
      ],
    },
    {
      id: 'arrive_unlisted', title: 'Please take us off the chart', where: 'arrive', weight: 6, again: 2200, who: 'farspun', tone: 'odd',
      text: 'Speaker Anwe of the Farspun meets you at the edge of {SYS}. "They voted here," Anwe says. "Two hundred and twelve to nine. They would like not to be found. The nine send their regards."',
      choices: [
        { label: 'Smudge the chart', ok: { text: 'You move one digit. The motion on biscuits, deferred for years, passes on the spot.', fx: { delay: 20, rep: { farspun: 8 }, give: { FOOD: 1 } } } },
        { label: 'Keep the chart and sell it to Helix', ok: { text: 'Paid in full. A survey crew files for landing before the ink is dry.', fx: { creditsPct: 0.07, rep: { helix: 4, farspun: -9 } } } },
        {
          label: 'Propose a sealed chart, lifeboats only', odds: 0.55, skill: 'explore',
          ok: { text: 'They argue it out in front of you, all two hundred and twenty-one, and shake hands on it.', fx: { data: 14, rep: { farspun: 4, vigil: 3 } } },
          bad: { text: '"A door you can open is a door," says Anwe, and the porch light goes off.', fx: { rep: { farspun: -4 }, xp: { explore: 5 } } },
        },
      ],
    },
    {
      id: 'arrive_birthday', title: 'Birthday', where: 'arrive', weight: 6, again: 1500, who: 'child', tone: 'good',
      text: 'The first voice at {SYS} is seven years old today and has been given the radio for an hour. "Big ship," it says. "Do you know any songs? Mum says you have to do what I say."',
      choices: [
        { label: 'Sing, badly, on the open channel', ok: { text: 'Every ship in range joins in, in several keys. The traffic controller does the harmony.', fx: { delay: 10, mood: 6 } } },
        { label: 'Send down a cake', ok: { text: 'It arrives by parachute. The parachute turns out to be the better present.', fx: { take: { FOOD: 1 }, mood: 9 } } },
        { label: 'Ask the birthday officer for a traffic report', ok: { text: 'Thorough. Two bad men by the moon, one nice lady, and a dog.', fx: { danger: -0.1, data: 6 } } },
      ],
      when: (s, c) => settledHere(s, c),
    },
  ];

  /** Meetings in transit. The ship is between stars, so no port and no planet.
   *  @type {VignetteDef[]} */
  const LANES = [
    {
      id: 'lane_other_weft', title: 'Post for WEFT-7', where: 'lane', weight: 24, who: 'drifter', tone: 'good',
      text: 'Washing line, patches, a backwards seven: the other WEFT-7 pulls level. "People keep giving me your post," the pilot says. "And money. And one man gave me a goose. I kept the goose."',
      choices: [
        { label: 'Take the money they collected for you', ok: { text: 'It is all there, in a sock, with a receipt for the sock.', fx: { creditsPct: 0.08, xp: { trade: 5 } } } },
        { label: 'Tell them to keep it and buy a new hull', ok: { text: 'They go very quiet. A month later a second ship is running your quiet routes, seven the right way round.', fx: { rep: { mariners: 6 }, danger: -0.15 } } },
        { label: 'Swap charts', ok: { text: 'Theirs have hills on, sea monsters, and three systems you have never heard of.', fx: { reveal: 3, xp: { explore: 8 } } } },
      ],
      when: (s) => since(s, 'other_weft') > 500,
    },
    {
      id: 'lane_reyes', title: 'Keep left', where: 'lane', weight: 6, again: 1500, who: 'reyes', tone: 'odd',
      text: 'Forty small boats, one big one, all moving at the speed of the slowest. "Captain Reyes," says the big one. "We have grandmothers aboard. You can go round, or you can be useful."',
      choices: [
        { label: 'Fly on their exposed side', ok: { text: 'Nothing happens, which is what you were there for. A grandmother throws you a pie.', fx: { delay: 35, rep: { mariners: 7 }, bond: 7 } } },
        {
          label: 'Race her for a small wager', odds: 0.5, skill: 'explore',
          ok: { text: 'You win by a nose. She demands to see the nose.', fx: { creditsPct: 0.05, xp: { explore: 12 } } },
          bad: { text: 'She wins towing somebody. She also tells you which of your engines is lying to you.', fx: { creditsPct: -0.04, rep: { mariners: 2 } } },
        },
        { label: 'Sell them a tank at cost', ok: { text: 'She pays exactly, to the coin, and salutes the tank.', fx: { take: { FUEL: 2 }, credits: 70, rep: { mariners: 3 } } } },
      ],
    },
    {
      id: 'lane_moll', title: 'Stand and deliver sheet music', where: 'lane', weight: 6, who: 'pirate', tone: 'odd',
      text: 'A corsair rolls across your bow, guns out. "I am Moll Tatter," says the pirate, "and I will have your sheet music." There is a harmonium bolted to her bridge.',
      choices: [
        {
          label: 'Hum her something she has never heard', odds: 0.6, skill: 'trade',
          ok: { text: 'She plays it back, wrong, then right. She is crying a bit. "Off you go," she says.', fx: { xp: { trade: 12 }, flag: 'moll_spared' } },
          bad: { text: 'She has heard it. She hated it.', fx: { battle: 'corsair' } },
        },
        { label: 'Give her cloth for the bellows', ok: { text: 'The harmonium breathes in properly for the first time in a year. So does the pirate.', fx: { take: { CLOTH: 2 }, rep: { severed: 5 }, flag: 'moll_spared' } } },
        { label: 'Fight', ok: { text: '"A percussionist," says Moll, delighted.', fx: { battle: 'corsair' } } },
      ],
    },
    {
      id: 'lane_moll_returns', title: 'Moll Tatter, accompanied', where: 'lane', weight: 20, who: 'pirate', tone: 'good',
      text: 'You hear the harmonium before you see the ship. "I have written your song," says Moll. "It has fourteen verses. While you listen, my lads will keep the riffraff off you. Or name something else."',
      choices: [
        { label: 'Listen to all fourteen verses', ok: { text: 'The fourth verse is unfair but accurate. Nobody robs anybody on this lane for some time.', fx: { delay: 35, danger: -0.3 } } },
        { label: 'Ask for stolen goods instead (the Vigil will hear)', ok: { text: 'She looks hurt, and then professional. The crate is good stock.', fx: { give: { TECH: 3, RELIC: 1 }, rep: { vigil: -3 } } } },
        { label: 'Get her a pardon and a concert (the Severed will sulk)', ok: { text: 'The Vigil band is short of a harmonium. She is short of a bed. It works out alarmingly well.', fx: { rep: { vigil: 5, severed: -4 }, xp: { combat: 10 } } } },
      ],
      when: (s) => since(s, 'moll_spared') > 500,
    },
    {
      id: 'lane_mail', title: 'The mail buoy', where: 'lane', weight: 6, who: 'keeper', tone: 'odd',
      text: 'A Guild mail buoy, still blinking. Inside, one sack, ninety years late. The top envelope says URGENT. Under that, in the same hand, it says never mind, take your time.',
      choices: [
        { label: 'Take the sack and deliver it', ok: { text: '{CAPTAIN} hangs it by the door, where everyone will bump into it until it is done.', fx: { xp: { trade: 8 }, flag: 'mail_sack' } } },
        { label: 'Steam off the stamps and sell them (Mariners would not)', ok: { text: 'A collector nearly faints. The letters go back in the buoy, a little damp.', fx: { credits: 160, rep: { mariners: -3 } } } },
        { label: 'Read the buoy log for its old route', ok: { text: 'It has drifted a long way since its last collection. It wrote all of it down.', fx: { data: 12, reveal: 1 } } },
      ],
    },
    {
      id: 'lane_candles', title: 'At walking pace', where: 'lane', weight: 5, again: 1500, who: 'pilgrim', tone: 'good',
      text: 'A Synod barge fills the lane, lit by candles, moving at exactly walking pace. On deck, two hundred pilgrims are walking. They wave you to a gap in the line.',
      choices: [
        { label: 'Walk with them a while', ok: { text: 'Nobody talks. {CAPTAIN} comes back with quiet feet and mends three things without being asked.', fx: { delay: 40, hp: 0.2, rep: { synod: 5 } } } },
        { label: 'Give them cloth for blisters', ok: { text: 'They tear it into two hundred strips and give you a candle. You are to put it out yourself.', fx: { take: { CLOTH: 1 }, rep: { synod: 6 }, fray: -6 } } },
        {
          label: 'Squeeze past on the inside', odds: 0.7, skill: 'explore',
          ok: { text: 'You pass close enough to read their hymn sheets. The old lanes are marked in the margins.', fx: { data: 13 } },
          bad: { text: 'You blow out sixty candles. They relight them one at a time while you watch.', fx: { rep: { synod: -4 }, delay: 25 } },
        },
      ],
    },
    {
      id: 'lane_quiet', title: 'Four degrees', where: 'lane', weight: 5, again: 1800, who: 'quiet', tone: 'odd',
      text: 'The course of {SHIP} has changed by four degrees. Nobody changed it. In the log, where a reason should be, there is a gap of the right length for one.',
      choices: [
        {
          label: 'Hold the new course and see', odds: 0.6, skill: 'explore',
          ok: { text: 'It leads to a clear view of somewhere you had not known to look.', fx: { reveal: 2, data: 10, bond: 7 } },
          bad: { text: 'It leads to rocks. Perhaps there was something worse on the old course. The log does not say.', fx: { hp: -0.14 } },
        },
        { label: 'Correct it, and leave a note asking why', ok: { text: 'The note is gone by morning. A bad stretch of lane has gone from the chart too, and then from the lane.', fx: { danger: -0.12, delay: 15 } } },
        { label: 'Lock the helm and report it to the Vigil', ok: { text: 'They ask for the log. The gap has been filled in, neatly, with the weather.', fx: { rep: { vigil: 4 }, bond: -7 } } },
      ],
    },
    {
      id: 'lane_whale', title: 'Whale on the bow', where: 'lane', weight: 6, again: 1400, who: 'captain', tone: 'good',
      text: 'There is a whale asleep across the lane. It is longer than the lane is wide. Its calf is awake and has noticed {SHIP}, and is bringing you a rock.',
      choices: [
        { label: 'Wait, and accept the rock', ok: { text: 'You are brought seven rocks. Several of them are quite valuable.', fx: { delay: 30, give: { CRYSTAL: 3 }, data: 8 } } },
        {
          label: 'Edge round behind the tail', odds: 0.6, skill: 'explore',
          ok: { text: 'Close enough to count barnacles. {CAPTAIN} counts barnacles. It helps.', fx: { data: 16, xp: { explore: 10 } } },
          bad: { text: 'It flicks in its sleep.', fx: { hp: -0.18 } },
        },
        { label: 'Sound the horn (the Farspun would call it rude)', ok: { text: 'It wakes, considers you, and leaves with the calf. Every whale you meet this week seems to know.', fx: { xp: { combat: 5 }, rep: { farspun: -3 } } } },
      ],
    },
    {
      id: 'lane_voss', title: 'Terms and conditions', where: 'lane', weight: 5, again: 2000, who: 'voss', tone: 'odd',
      text: 'Director Voss of Helix, by tight beam. "Carry our telemetry box. It weighs a kilogram and tells us where everyone is. We will pay you well, and pirates will be easier to find. So will everyone else."',
      choices: [
        { label: 'Carry the box (Mariners and Farspun will hate it)', ok: { text: 'It ticks. The payment clears before the beam cuts off.', fx: { creditsPct: 0.08, rep: { helix: 6, mariners: -4, farspun: -4 } } } },
        {
          label: 'Offer to carry one that only hears distress calls', odds: 0.5, skill: 'trade',
          ok: { text: 'A pause while Voss checks whether that is worse. It is not. "Revised terms attached."', fx: { rep: { helix: 4, mariners: 4 }, danger: -0.1, bond: 7 } },
          bad: { text: '"That is a charity," says Voss, "and we already have a form for those."', fx: { rep: { helix: -3 }, xp: { trade: 6 } } },
        },
        { label: 'Decline, and tell the Mariners it exists', ok: { text: 'By evening every small boat in range has a very similar box, ticking, inside a goat.', fx: { rep: { mariners: 5, helix: -5 } } } },
      ],
    },
    {
      id: 'lane_loose_thread', title: 'A loose thread', where: 'lane', weight: 8, again: 1100, who: 'captain', tone: 'bad',
      text: 'Something pale has caught on the tail of {SHIP}. It trails back along the lane, out of sight, and every few minutes it is slightly shorter.',
      choices: [
        { label: 'Burn it off with the main engine', ok: { text: 'It lets go with a sound like a zip. The lane lies flatter behind you.', fx: { take: { FUEL: 2 }, fray: -15 } } },
        { label: 'Reel in a length for study (it frays the lane)', ok: { text: 'It fits in a jar. It is patient about the jar. The far end stays where it is.', fx: { data: 20, fray: 6 } } },
        {
          label: 'Cut it by hand from the hull', odds: 0.6, skill: 'combat',
          ok: { text: 'One clean snip. {CAPTAIN} keeps the scissors in a separate drawer now.', fx: { fray: -12, xp: { combat: 15 } } },
          bad: { text: 'It was holding on more tightly than it looked. A panel goes with it.', fx: { hp: -0.16, fray: -5 } },
        },
      ],
      when: (s, c) => frayed(s, c),
    },
  ];

  /** Docked at a settlement.
   *  @type {VignetteDef[]} */
  const PORTS = [
    {
      id: 'port_kittens', title: 'The chart drawer', where: 'port', weight: 22, who: 'child', tone: 'good',
      text: 'One of the ship cats has had five kittens in the chart drawer, on the good charts. The children of {PORT} have found out. They have formed a committee, and it has questions.',
      choices: [
        { label: 'Give the kittens to the committee', ok: { text: 'Every kitten goes to a home that had to pass an interview. {PORT} thinks very well of you.', fx: { mood: 10 } } },
        { label: 'Keep one, and name it after {PORT}', ok: { text: 'It answers to the name at once, or to the sound of a tin. The timing was close.', fx: { critter: true, mood: 3 } } },
        { label: 'Lend them to the grain store as mousers', ok: { text: 'The mice hold out for a day. The granary pays in kind, by weight of mouse.', fx: { give: { FOOD: 5 } } } },
      ],
      when: (s) => since(s, 'cats_aboard') > 600,
    },
    {
      id: 'port_engineer', title: 'The engineer from the pod', where: 'port', weight: 22, who: 'contact', tone: 'good',
      text: 'The engineer you let out of the pod runs a workshop at {PORT} now, and has gained some weight. "Your door still sticks," they say. "It has been keeping me awake."',
      choices: [
        { label: 'Let them at the whole ship', ok: { text: 'The door closes with a click like a good watch. So, now, does everything else.', fx: { delay: 30, hp: 0.4, xp: { explore: 5 } } } },
        { label: 'Ask for parts instead', ok: { text: 'A crate of them, sorted by size, then by how much they like you.', fx: { give: { TECH: 4 } } } },
        { label: 'Ask them to train the dock crew here', ok: { text: 'By evening, half of {PORT} has opinions about doors.', fx: { mood: 8, rep: { mariners: 4 } } } },
      ],
      when: (s) => since(s, 'pod_engineer') > 500,
    },
    {
      id: 'port_turnips', title: 'Turnips by post', where: 'port', weight: 20, who: 'contact', tone: 'good',
      text: 'A crate has been waiting for you at {PORT}. The label is written with two hands, one much neater than the other. It is turnips. Under the turnips there is something wrapped in leaves.',
      choices: [
        { label: 'Unwrap the leaves', ok: { text: 'A Loom trowel, cleaned and sharpened, with a new handle in fresh alloy.', fx: { give: { RELIC: 1, FOOD: 2 } } } },
        { label: 'Plant the lot in the square', ok: { text: 'It comes up in days, in very straight lines. Something in the soil here sits easier.', fx: { mood: 7, fray: -12 } } },
      ],
      when: (s) => since(s, 'garden_arm') > 500,
    },
    {
      id: 'port_bell', title: 'Hands off, Tomas', where: 'port', weight: 22, who: 'contact', tone: 'good',
      text: 'An old man on the quay at {PORT} stops in front of the bell in your hold. He reads the inside of the rim and laughs until he has to sit down. "Eleven times," says Tomas. "I broke the twelfth."',
      choices: [
        { label: 'Give him the bell', ok: { text: 'It hangs over the new school at {PORT}. It rings eleven at noon, and the children cheer for twelve.', fx: { mood: 12, fragment: true } } },
        { label: 'Sell it to the museum and split the money', ok: { text: 'It gets a glass case and a card with his name on. He visits on Tuesdays and is told not to touch.', fx: { creditsPct: 0.08, rep: { synod: 3 } } } },
        { label: 'Ask him where the town went', ok: { text: 'He draws it for you: who left first, which star, who waved. Then he asks for the pencil back.', fx: { reveal: 3, delay: 15 } } },
      ],
      when: (s) => since(s, 'town_bell') > 400,
    },
    {
      id: 'port_sable_box', title: 'About the hatbox', where: 'port', weight: 22, who: 'sable', tone: 'odd',
      text: 'Sable is at the bar in {PORT} under a different moustache. "My hatbox," he says. "Did you look? You may lie. I would." The box, in your cupboard, sneezes.',
      choices: [
        { label: 'Hand it over unopened', ok: { text: 'He looks at the seal for longer than you expect. "Well," he says. "Drinks. And here is something I owe someone."', fx: { bond: 15, creditsPct: 0.07 } } },
        { label: 'Open it, here, on the bar', ok: { text: 'It is small and has far too many feet. It gets into your coat. Sable sighs. "It never liked me."', fx: { critter: true, bond: -7 } } },
        { label: 'Trade the box for what he knows', ok: { text: 'He draws a map on a beer mat, eats the beer mat, and makes you draw it back to him.', fx: { reveal: 2, danger: -0.12 } } },
      ],
      when: (s) => since(s, 'sable_box') > 400,
    },
    {
      id: 'port_mail', title: 'Ninety years late', where: 'port', weight: 22, who: 'contact', tone: 'good',
      text: 'Half the sack from the mail buoy is addressed to streets in {PORT}. Some of the streets are still there. People have started coming down to the dock, and are pretending to look at the ships.',
      choices: [
        { label: 'Read out every name until it is empty', ok: { text: 'It takes until dark. One woman gets a proposal meant for her grandmother, and says yes to it anyway.', fx: { delay: 40, mood: 12, rep: { mariners: 3 } } } },
        { label: 'Hand the sack to the post office for the reward', ok: { text: 'The postmaster stamps every one RECEIVED, then sits with his hand on the pile for a while.', fx: { credits: 220, mood: 4 } } },
        { label: 'Keep the undeliverable ones and trace them', ok: { text: 'Two of the return addresses are stars you had not heard of. You have now.', fx: { reveal: 2, fragment: true } } },
      ],
      when: (s) => since(s, 'mail_sack') > 300,
    },
    {
      id: 'port_apprentice', title: 'The copied chart', where: 'port', weight: 6, who: 'child', tone: 'good',
      text: 'A girl on the quay at {PORT} has copied your route chart onto wrapping paper, freehand. It has one mistake in it. You check. The mistake is yours.',
      choices: [
        { label: 'Pay for her schooling', need: { credits: 180 }, ok: { text: 'She shakes your hand and asks what the fees would have been for navigation as well as sums.', fx: { credits: -180, mood: 5, flag: 'apprentice' } } },
        { label: 'Buy the wrapping paper chart', need: { credits: 30 }, ok: { text: 'She drives a hard bargain and throws in the correction.', fx: { credits: -30, data: 14 } } },
        { label: 'Fix your chart and sign hers', ok: { text: 'She frames it. Her mother asks you, quietly, to please stop encouraging her.', fx: { mood: 4, xp: { explore: 6 } } } },
      ],
    },
    {
      id: 'port_apprentice_returns', title: 'Her own chart', where: 'port', weight: 20, who: 'captain', tone: 'good',
      text: 'The girl who copied your chart is taller, and has a uniform she has taken in herself. She unrolls real paper on a crate at {PORT}. "I have marked where you go wrong," she says.',
      choices: [
        { label: 'Take the corrections', ok: { text: 'There are eight. She is right about seven, and lets you have the last one.', fx: { insight: 1, xp: { explore: 10 } } } },
        { label: 'Take the new systems she has found', ok: { text: 'She has named one after her mother, who has asked her to stop.', fx: { reveal: 4, xp: { explore: 8 } } } },
        { label: 'Offer her a proper contract', ok: { text: 'She reads all of it, crosses out clause six, and starts bringing work to you.', fx: { job: 'survey', creditsPct: 0.04, mood: 4 } } },
      ],
      when: (s) => since(s, 'apprentice') > 800,
    },
    {
      id: 'port_darts', title: 'The house champion', where: 'port', weight: 5, again: 1000, who: 'contact', tone: 'odd',
      text: 'The darts champion of {PORT} is eighty-one and drinks milk. She has not lost in forty years. She has put her teeth on the bar, as a stake, and is looking at your captain.',
      choices: [
        {
          label: 'Play her for money', odds: 0.4, skill: 'combat',
          ok: { text: 'The last dart lands on the last wire. The bar goes silent, then roars. She keeps the teeth.', fx: { creditsPct: 0.1, xp: { combat: 10 } } },
          bad: { text: 'You did not see her throw. You are still not sure that she has.', fx: { creditsPct: -0.05, mood: 3 } },
        },
        { label: 'Stand the house a round of milk', need: { credits: 50 }, ok: { text: 'It is the most respectable riot {PORT} has ever had.', fx: { credits: -50, mood: 6 } } },
        { label: 'Hold her coat and listen to the bar', ok: { text: 'People will say anything in front of someone holding a coat.', fx: { xp: { trade: 8 }, danger: -0.05 } } },
      ],
    },
    {
      id: 'port_ilse_drill', title: 'This is a drill', where: 'port', weight: 6, again: 1500, who: 'ilse', tone: 'odd',
      text: 'Every siren in {PORT} goes off. Warden Maro stands on a crate with a stopwatch. "Nine minutes last time," she calls. "People have died of nine minutes. You there, with the ship. Help or move."',
      choices: [
        { label: 'Run boarding lines with her', ok: { text: 'Six minutes ten. She shows you the watch and very nearly smiles.', fx: { delay: 30, rep: { vigil: 5 }, danger: -0.12, bond: 7 } } },
        { label: 'Play a casualty, with feeling', ok: { text: 'You are carried out by four bakers. {PORT} talks about your death scene for weeks.', fx: { mood: 7, xp: { combat: 6 } } } },
        { label: 'Help yourself in the empty market (she will notice)', ok: { text: 'Stock moves very easily past an unattended till. She has written something down.', fx: { give: { FOOD: 3, CLOTH: 1 }, rep: { vigil: -5 }, bond: -7 } } },
      ],
    },
    {
      id: 'port_standard_44', title: 'Standard forty-four', where: 'port', weight: 5, again: 1500, who: 'voss', tone: 'odd',
      text: 'Your crates at {PORT} are two centimetres too wide. Director Voss has sent an inspector, a diagram and a note in their own hand: "I do regret this. It is still two centimetres."',
      choices: [
        { label: 'Rebuild them to the standard', ok: { text: 'They do stack better. It is very annoying how much better they stack.', fx: { take: { ALLOY: 2 }, rep: { helix: 6 }, xp: { trade: 10 } } } },
        {
          label: 'Prove the ruler is wrong', odds: 0.45, skill: 'trade',
          ok: { text: 'It is. By two centimetres. Every crate at {PORT} has been wrong for a decade, and they pay you to keep it quiet.', fx: { creditsPct: 0.08, xp: { trade: 10 } } },
          bad: { text: 'The ruler is right. The ruler has a certificate.', fx: { creditsPct: -0.04 } },
        },
        { label: 'Land them anyway, after dark (Helix will notice)', ok: { text: 'The dockers think this is the best thing to happen since the goat. The inspector does not.', fx: { mood: 6, rep: { helix: -5 } } } },
      ],
    },
    {
      id: 'port_soup', title: 'The picket', where: 'port', weight: 6, again: 1300, who: 'contact', tone: 'odd',
      text: 'The dockers of {PORT} are out, standing round a pot. There are more dockers than there is pot. The harbour office would pay you well to unload without them.',
      choices: [
        { label: 'Fill the pot', ok: { text: 'They hand you the ladle. It is understood that this is an honour, and also a job.', fx: { take: { FOOD: 3 }, mood: 11 } } },
        { label: 'Cross the picket for the office rate', ok: { text: 'Good money. Nobody shouts. Somebody turns the pot so the handle faces away from you.', fx: { creditsPct: 0.08, mood: -9 } } },
        {
          label: 'Carry offers back and forth until it is settled', odds: 0.55, skill: 'trade',
          ok: { text: 'By midnight they are arguing about soup instead, which means it is over.', fx: { mood: 8, xp: { trade: 15 } } },
          bad: { text: 'You repeat a joke to the wrong side. Now both of them are out.', fx: { mood: -4, delay: 25 } },
        },
      ],
    },
    {
      id: 'port_lost_property', title: 'Lost property', where: 'port', weight: 5, again: 1200, who: 'keeper', tone: 'odd',
      text: 'The lost property office at {PORT} is clearing its shelves. Fourteen umbrellas, a wooden leg, a sealed crate, and a tuba that three separate people have denied.',
      choices: [
        {
          label: 'Bid on the sealed crate', odds: 0.45, skill: 'trade',
          ok: { text: 'Under some knitting: a Loom instrument, and a note asking for it back by a date long past.', fx: { creditsPct: -0.04, give: { RELIC: 2 } } },
          bad: { text: 'More umbrellas.', fx: { creditsPct: -0.04, give: { CLOTH: 1 } } },
        },
        { label: 'Buy the tuba for the school', need: { credits: 60 }, ok: { text: 'The school is thrilled. The street the school is on takes a longer view.', fx: { credits: -60, mood: 7 } } },
        { label: 'Return the leg to its owner', ok: { text: 'She has been hopping since spring out of pure stubbornness. She knows everyone, and she puts in a word.', fx: { delay: 20, job: 'haul', mood: 4, xp: { trade: 12 } } } },
      ],
    },
    {
      id: 'port_bread', title: 'The bread queue', where: 'port', weight: 6, again: 1200, who: 'contact', tone: 'odd',
      text: 'The queue for bread at {PORT} goes round the block and meets itself. The baker has flour for half of it. A man near the front is selling his place.',
      choices: [
        { label: 'Buy bread for the whole queue', ok: { text: 'The man selling his place gives the money back, out of confusion, and then on purpose.', fx: { creditsPct: -0.06, mood: 12 } } },
        { label: 'Sell the baker some food at the going rate', ok: { text: 'He pays the going rate, which has been going for some time.', fx: { take: { FOOD: 3 }, credits: 170, mood: 3 } } },
        { label: 'Find out why it is short', ok: { text: 'A bridge, a grudge and a broken weighbridge. The baker writes you a contract on a bag.', fx: { job: 'relief', xp: { trade: 6 } } } },
      ],
    },
  ];

  /** Surveying a living or a strange world from above.
   *  @type {VignetteDef[]} */
  const ORBITS = [
    {
      id: 'orbit_shadow', title: 'They like the shade', where: 'orbit', weight: 6, again: 1300, who: 'captain', tone: 'good',
      text: 'A herd on {BODY} is following the shadow of {SHIP} across the plain. When you slow, they slow. When you turn, ten thousand animals turn.',
      choices: [
        {
          label: 'Land in the middle of them', odds: 0.65, skill: 'explore',
          ok: { text: 'They part, close up, and settle round the hull. One small one walks up the ramp as if it had booked.', fx: { critter: true, xp: { explore: 10 } } },
          bad: { text: 'They were following the shadow. The ship underneath it comes as a surprise to everyone.', fx: { hp: -0.12 } },
        },
        { label: 'Lead them to water', ok: { text: 'It takes all afternoon. You learn every ford on the continent.', fx: { delay: 30, data: 24 } } },
        { label: 'Climb slowly and leave them the sun', ok: { text: 'They look up for a while. You have good pictures of ten thousand faces.', fx: { data: 11 } } },
      ],
      when: (s, c) => { const b = worldAt(s, c); return !!b && !!b.life && b.type !== 'ocean' && !GASEOUS.includes(b.type); },
    },
    {
      id: 'orbit_night_lights', title: 'Lights on the night side', where: 'orbit', weight: 6, again: 1500, who: 'captain', tone: 'odd',
      text: 'Nobody lives on {BODY}. The night side is covered in small lights, in rows. As {SHIP} passes over, the rows spell something, or try to.',
      choices: [
        {
          label: 'Blink the running lights back at them', odds: 0.55, skill: 'explore',
          ok: { text: 'The whole continent flashes once. A single light rises, comes aboard, and goes round the lamp all night.', fx: { critter: true, data: 8 } },
          bad: { text: 'They answer with everything at once. It takes the instruments a while to see again.', fx: { delay: 35, data: 5 } },
        },
        { label: 'Chart the rows without a word', ok: { text: 'They run along the ore seams, every one. It is the best survey you have ever stolen.', fx: { data: 17 } } },
      ],
      when: (s, c) => { const b = worldAt(s, c); return !!b && !b.port && !GASEOUS.includes(b.type); },
    },
    {
      id: 'orbit_licked', title: 'Something has licked the array', where: 'orbit', weight: 5, again: 1400, who: 'captain', tone: 'good',
      text: 'The survey array has gone soft at the edges. On the outside camera there is a tongue, and behind it a good deal of enthusiasm.',
      choices: [
        { label: 'Offer it something better', ok: { text: 'It eats, burps in infrared, and folds itself up small in the airlock with its back to you.', fx: { take: { FOOD: 2 }, critter: true } } },
        { label: 'Let it finish, then read what is left of the array', ok: { text: 'It has licked off ninety years of dust. The picture has never been sharper. Some of the array is gone.', fx: { data: 25, hp: -0.08 } } },
        { label: 'Retract the array and say no, firmly', ok: { text: 'It looks at you through every window in turn. You feel you have failed a test.', fx: { data: 8, xp: { combat: 5 } } } },
      ],
    },
    {
      id: 'orbit_small_moon', title: 'A very small moon', where: 'orbit', weight: 5, again: 1700, who: 'captain', tone: 'odd',
      text: '{BODY} has a moon that is not on the chart. It is quite small. Halfway through the survey, it opens an eye.',
      choices: [
        { label: 'Hold still and be looked at', ok: { text: 'It studies you, decides, and closes the eye. Whatever it told the neighbourhood, the neighbourhood is calmer.', fx: { delay: 25, danger: -0.18 } } },
        {
          label: 'Survey it, gently, from the back', odds: 0.5, skill: 'explore',
          ok: { text: 'Craters, moss, and a Loom tag stapled to one ear, which comes off in your hand.', fx: { data: 18, give: { RELIC: 1 } } },
          bad: { text: 'It has eyes on the back.', fx: { hp: -0.15 } },
        },
        { label: 'Apologise and finish the planet', ok: { text: 'It dims itself a little, so that you can see better.', fx: { data: 13 } } },
      ],
    },
    {
      id: 'orbit_ocean', title: 'The sea counts back', where: 'orbit', weight: 5, again: 1700, who: 'captain', tone: 'odd',
      text: 'You send five sonar pulses into the sea on {BODY}. Six come back. You send six. There is a pause, as if something were pleased, and seven come back.',
      choices: [
        {
          label: 'Keep going', odds: 0.5, skill: 'explore',
          ok: { text: 'At forty-one it stops, and sends a shape. It is the coast, from underneath, with the deep places marked.', fx: { data: 28, xp: { explore: 12 } } },
          bad: { text: 'At twelve you lose count. It repeats twelve, slowly, for an hour, to help.', fx: { delay: 40, data: 6 } },
        },
        { label: 'Drop it a gift', ok: { text: 'Something small and wet is on the ladder by morning, carrying the crystal like a lamp.', fx: { take: { CRYSTAL: 1 }, critter: true } } },
        { label: 'Say goodnight, and mark the sea as occupied', ok: { text: 'One pulse comes back. The Farspun have a word for that mark, and use it to you kindly.', fx: { rep: { farspun: 5 }, data: 6 } } },
      ],
      when: (s, c) => worldAt(s, c)?.type === 'ocean',
    },
    {
      id: 'orbit_torn_corner', title: 'The torn corner', where: 'orbit', weight: 22, who: 'keeper', tone: 'good',
      text: "The coast of {BODY} ends in a ragged bay. {CAPTAIN} holds the hermit's torn map up to the window. It fits. This is the corner she has been missing.",
      choices: [
        { label: 'Draw it in and post it to her', ok: { text: 'Her answer is one line: SO THAT IS WHERE HE WENT. With it comes a roll of charts she says she has finished with.', fx: { delay: 15, reveal: 4, xp: { explore: 10 } } } },
        {
          label: 'Land at the spot marked on her half', odds: 0.6, skill: 'explore',
          ok: { text: 'A hut, a grave with a good view, and a box addressed to her. You leave the box shut and keep the shelf it stood on.', fx: { give: { RELIC: 2 }, fragment: true } },
          bad: { text: 'The bay is ragged because it is still falling in.', fx: { hp: -0.14, data: 10 } },
        },
        { label: 'Complete the survey and sell the whole sheet', ok: { text: 'It is a famous map by the end of the week. She will see it in a shop window.', fx: { data: 34 } } },
      ],
      when: (s, c) => { const b = worldAt(s, c); return since(s, 'hermit_maps') > 200 && !!b && SHORES.includes(b.type); },
    },
  ];

  /** @type {VignetteDef[]} */
  const VIGNETTES = [...SITES, ...ARRIVALS, ...LANES, ...PORTS, ...ORBITS];

  /** Letters from the cast, sent by the campaign. No ship need be present, so these
   *  use only network-wide consequences (never hull, hold, data or delay).
   *  @type {Record<string, VignetteDef>} */
  const LETTERS = {
    act1: {
      id: 'letter_act1', title: 'Ode, recorded', where: 'letter', weight: 0, who: 'ode', tone: 'good',
      text: 'This is Ode, on a recording, so do not interrupt. The home sector held together because somebody went round it. Then we ran out of somebodies. Feed one port. Chart one dark world. Make one lane safe to fly at night. When the neighbours start answering each other without you, look further out. There is a tin in the desk.',
      choices: [
        { label: 'Open the petty cash tin', ok: { text: 'Coins, a button, and an apology for the button.', fx: { credits: 150 } } },
        { label: 'Open the route book under it', ok: { text: 'Two of the old stops are still legible. One has "good soup" beside it.', fx: { reveal: 2, xp: { explore: 8 } } } },
        { label: 'Leave both and ring round the neighbours', ok: { text: 'Most of them pick up on the first ring. They had been sitting near it.', fx: { mood: 8 } } },
      ],
    },
    act2: {
      id: 'letter_act2', title: 'From Captain Reyes', where: 'letter', weight: 0, who: 'reyes', tone: 'good',
      text: 'Your sector is humming. I can hear it from here. Past its edge are other sectors, and each one thinks it is the last. We used to swap songs with them. Go and knock. Carry what they lack, learn what they call themselves, and see off whoever is charging for the road. Do not mend anything they have not asked you to mend. Reyes.',
      choices: [
        { label: 'Travel with her boats', ok: { text: 'She sends a pennant, a whistle, and a list of who gets seasick.', fx: { rep: { mariners: 6 }, bond: 10 } } },
        { label: 'Take Helix money to go faster (she will mind)', ok: { text: 'It arrives with a progress chart. Reyes sends back your last letter with the word "faster" underlined.', fx: { creditsPct: 0.1, rep: { helix: 5, mariners: -4 } } } },
        { label: 'Ask her which doors to knock on', ok: { text: 'Three, and one to avoid. She has drawn the dog.', fx: { reveal: 3, xp: { explore: 8 } } } },
      ],
    },
    act3: {
      id: 'letter_act3', title: 'From Warden Maro', where: 'letter', weight: 0, who: 'ilse', tone: 'bad',
      text: 'I have stopped drawing sector lines on my map, because the Fray does not use them. It travels along whatever is joined, and you have joined a great deal. I would have done the same. From here it is the whole galaxy or a slow retreat across it. Tell me what you want from the Vigil and I will argue for it. Ilse.',
      choices: [
        { label: 'Ask for patrols on the lanes (the Severed will mind)', ok: { text: 'She gets you half of what you asked for, which is twice what they offered.', fx: { danger: -0.2, rep: { vigil: 4, severed: -3 }, flag: 'stance_hold' } } },
        { label: 'Ask for the sealed archive', ok: { text: 'Six boxes. She has put a slip of paper in the one that frightened her.', fx: { fragment: true, xp: { explore: 20 }, flag: 'stance_listen' } } },
        { label: 'Ask for lifeboats at every port', ok: { text: '"At last," she writes. "Somebody who starts at the right end."', fx: { mood: 5, rep: { mariners: 4 }, bond: 10, flag: 'stance_leave' } } },
      ],
    },
    lattice: {
      id: 'letter_lattice', title: 'One more stop', where: 'letter', weight: 0, who: 'quiet', tone: 'odd',
      text: 'Overnight, every route table you own has gained one more stop: the Lattice, where the Loomkeepers put down their tools. Attached is a parts list for a Starbridge, in three columns: what you have carried, what you have learned, what you have kept safe. There is a fourth column. It is empty, and it is headed WHY.',
      choices: [
        { label: 'Write something in the fourth column', ok: { text: 'By morning your answer has been copied out neatly, with one spelling corrected.', fx: { fragment: true, bond: 12 } } },
        { label: 'Publish the list to everyone (the Farspun would rather not)', ok: { text: 'Offers of help come from people who have not spoken in centuries. Some of them are to each other.', fx: { rep: { helix: 3, mariners: 3, synod: 3, vigil: 3, farspun: -5 } } } },
        { label: 'Keep it quiet and sell options on the parts', ok: { text: 'You do very well out of it. The fourth column now has a small question mark in it.', fx: { creditsPct: 0.1, bond: -10 } } },
      ],
    },
    storm: {
      id: 'letter_storm', title: 'Come toward it', where: 'letter', weight: 0, who: 'ilse', tone: 'bad',
      text: 'It is coming down every lane at once. The Lattice has to hold until the bridge takes the strain. Bring what you have close. Leave what you cannot reach, and write down where you left it. I have made evacuation plans since I was ten years old. This is the first where the people are coming toward the thing. They keep arriving with sandwiches. Ilse.',
      choices: [
        { label: 'Hold the lanes open for stragglers (raiders use them too)', ok: { text: 'They come in all night with their lamps lit. You could count them, and somebody does.', fx: { danger: 0.1, rep: { mariners: 8 } } } },
        { label: 'Pull every patrol in to the Lattice (Mariners go unguarded)', ok: { text: 'The outer lanes go dark one at a time. The centre holds a little harder.', fx: { rep: { vigil: 8, mariners: -4 }, xp: { combat: 15 } } } },
        { label: 'Tell anyone who wants to go home to go', ok: { text: 'A few do. Most of them stop at the first beacon, talk, and turn round.', fx: { rep: { farspun: 6 }, bond: 10 } } },
      ],
    },
    frayWakes: {
      id: 'letter_fray_wakes', title: 'A shorter report', where: 'letter', weight: 0, who: 'quiet', tone: 'bad',
      text: '{SYS} sends a report at noon. Yesterday it was half as long as usual. Today it was one word, spelled correctly. {FRAY} is awake there, and it moves along lanes. The last time this happened the Guild kept two lists: ports to warn, and prices to change before they were warned. Both lists are attached. Somebody has corrected the second one.',
      choices: [
        { label: 'Use the first list: wire every port', ok: { text: 'Nobody sleeps well. By morning everyone has a bag packed by the door.', fx: { creditsPct: -0.03, rep: { vigil: 5, mariners: 5 } } } },
        { label: 'Use the second list: profit, until people work it out', ok: { text: 'You buy at yesterday\'s price and sell at tomorrow\'s. People work it out by the weekend.', fx: { creditsPct: 0.1, rep: { mariners: -6 } } } },
        { label: 'Read up on what the Guild did last time', ok: { text: 'They argued, mostly. In the margins, somebody was right, and nobody had written back.', fx: { fragment: true, xp: { combat: 10, explore: 10 } } } },
      ],
    },
    firstLoss: {
      id: 'letter_first_loss', title: 'About the ship', where: 'letter', weight: 0, who: 'reyes', tone: 'bad',
      text: 'I heard about your ship. We have a custom. The name is read out, a cup is turned over, and then somebody does the washing up, because grief wants a job. The berth is paid until spring. I checked. Tell me what you would like done, and do not say nothing. People always say nothing, and then I find them in the engine room at night. Reyes.',
      choices: [
        { label: 'Pay the crew families', ok: { text: 'She takes it round herself, door to door, and stays for tea at every one.', fx: { creditsPct: -0.05, rep: { mariners: 8 }, bond: 10 } } },
        { label: 'Mark the place on every chart', ok: { text: 'Pilots slow down there now, and the Vigil goes by on Thursdays. Three crews owe their paint to it.', fx: { rep: { vigil: 4 }, xp: { explore: 12 } } } },
        { label: 'Say you will do the washing up', ok: { text: 'She keeps you talking while you do it. There were a great many cups.', fx: { bond: 12, xp: { trade: 5, explore: 5, combat: 5 } } } },
      ],
    },
    frayNear: {
      id: 'letter_fray_near', title: 'Two lanes out', where: 'letter', weight: 0, who: 'ilse', tone: 'bad',
      text: '{FRAY} is two lanes from your door. I have walked your docks with a stopwatch. You have enough berths for two thirds of the people and a very good band. I can do one thing before Thursday. Choose it now, please, while it is still a choice and we are both being sensible. Ilse.',
      choices: [
        { label: 'More lifeboats', ok: { text: 'They are ugly, orange and parked where everyone can see them. People sleep better.', fx: { creditsPct: -0.05, mood: 9 } } },
        { label: 'Post a contract on the nearest nest', ok: { text: 'She pins it up at the dock herself. "Somebody has to go and knock on its door," she says. "I would go with them."', fx: { job: 'purge', xp: { combat: 15 } } } },
        { label: 'A Vigil picket at the dock (nobody likes the boots)', ok: { text: 'Six cutters and a great many boots. The band learns some marches.', fx: { danger: -0.2, rep: { vigil: 4 }, mood: -3 } } },
      ],
    },
    homeStruck: {
      id: 'letter_home_struck', title: 'From people who know', where: 'letter', weight: 0, who: 'farspun', tone: 'bad',
      text: 'We hear that {FRAY} has reached your home. It reached ours, once. We will not say that it will be all right. Here is what helped. Boil the water. Keep the school open. Count everyone at dusk, by name, out loud. Do not let anyone be brave alone. We have sent nine people and a stove. They know what to do with the stove.',
      choices: [
        { label: 'Make room for the nine and the stove', ok: { text: 'By the second night there is a queue for the stove, and people in it are arguing about salt.', fx: { mood: 9, rep: { farspun: 4 } } } },
        { label: 'Ask them to show you how to cut it back', ok: { text: 'They do it with ordinary scissors, facing away, talking about something else. It works.', fx: { fray: -10, xp: { combat: 10 } } } },
        { label: 'Ask them to take the children for a while', ok: { text: 'They say yes before you finish. The docks are very tidy afterwards, and much too quiet.', fx: { job: 'passage', rep: { farspun: 7 }, mood: -3 } } },
      ],
    },
  };

  // ------------------------------------------------------------- spoken lines

  /** Topic -> speaker trait (or faction id) -> lines. Lines that carry real data must
   *  keep their placeholders. gossipPrice always names the best price in reach; {GOOD}
   *  arrives in lower case, so it never opens a sentence. gossipFray names the system the
   *  Fray is moving to next, before it gets there. {FOOD} is a whole phrase ("one pea at
   *  a time"), so it always ends one.
   *  @type {Record<LineTopic, Record<string, string[]>>} */
  const LINES = {
    greet: {
      any: [
        'Afternoon. If it is afternoon.',
        'You are the courier. You look taller on the manifest.',
        'Hello there. Mind the step, it moved.',
        'Oh good, somebody new to complain to.',
        'Come in, sit down, do not touch the green one.',
        'Safe lanes. What can I do for you?',
        'You have come from outside. What is it like out there?',
        'WEFT-7, is it? My gran used to swear by you. And at you.',
      ],
      haggler: ['Before you say hello, what is it worth to you?', 'I will say good morning if you throw in the crate.'],
      pathminder: ['Which way did you come? No, the other way is better.', 'You came by the long lane. I can tell by the dust.'],
      gunner: ['Hands where I can shake them.', 'Good ship. Two blind spots. I will not say where in public.'],
      tinkerer: ['Your left engine is a quarter-tone flat. Hello.', 'Do not mind the bits. The bits are all accounted for.'],
      storyteller: ['Ah! You arrive exactly where the story was getting dull.', 'Sit. It was a night like this one, only wetter.'],
      greenthumb: ['Shh. I have just got the beans to sleep.', 'Hello, love. Breathe on this fern for me, would you?'],
      nightowl: ['You keep good hours. Everyone else is asleep.', 'Is it morning? Do not tell me. I was winning.'],
      worrier: ['You are late. You are not late? Then something is wrong.', 'Hello. Did you check the hatch? Check the hatch.'],
      free: ['No flag here, just a kettle. Come in.', 'We are independent, which means the chairs do not match.'],
      helix: ['Welcome. You have been allotted eleven minutes.', 'Your visit has been logged. It is going quite well so far.'],
      mariners: ['Tie up wherever there is rope.', 'Shoes off, coat on, soup is over there.'],
      vigil: ['State your business. Take your time. Do state it.', 'Nearest exit is behind you. There are two more. Hello.'],
      synod: ['You are welcome here, and have been counted.', 'Peace on your hull. Wipe your feet.'],
      severed: ['We do not get couriers. We get maps with us missing.', 'You found us. Now forget the way, and have a drink.'],
      farspun: ['We did not send for you. You may sit down, though.', 'You are standing in the garden. It is all right. Everyone does.'],
    },
    greetFriend: {
      any: [
        'There you are! Your cup is on the hook.',
        'I told them it was you. I know your engines.',
        'Look who it is. Everybody look who it is.',
        'You are thinner. Eat something while you talk.',
        'Good. Now I can stop pretending to be busy.',
        'I saved you the chair that works.',
        'You again! I had only just finished telling them about last time.',
      ],
      haggler: ['For you, a special price. The same price, but I will smile.'],
      pathminder: ['I named a rock after you. It is a good rock.'],
      gunner: ['My favourite ship. Nothing has been shot off it for days.'],
      tinkerer: ['I made you a thing. I do not know what it does. It is for you.'],
      storyteller: ['You are in the third chapter now. You come out of it well.'],
      greenthumb: ['Your bean came up! The one you talked to.'],
      nightowl: ['I kept the lamp on. I would have anyway, but I kept it on for you.'],
      worrier: ['You are alive. I had a list of ways you might not be.'],
    },
    greetFoe: {
      any: [
        'Oh. It is you.',
        'We are closed. We are closed until you leave.',
        'I counted the spoons after your last visit.',
        'You have a nerve. It is the only thing about you I admire.',
        'Say it quickly, and from over there.',
        'I was having such a nice day, too.',
      ],
      haggler: ['For you the price is up. It went up when you docked.'],
      gunner: ['I know your engine note. I have practised on it.'],
      storyteller: ['You are in the story as well. You do not come out of it well.'],
      worrier: ['I knew it. I said to them, any day now, that one.'],
      helix: ['Your account has been moved to a smaller drawer.'],
      vigil: ['There is a file. You are most of it.'],
      severed: ['We tax gaps, courier. You are standing in one.'],
    },
    gossipPrice: {
      any: [
        '{PORT}, over in {SYS}, is paying silly money for {GOOD}.',
        'My cousin came back from {PORT} talking about nothing but the price of {GOOD}.',
        'If I had a ship I would be halfway to {PORT} by now with a hold full of {GOOD}.',
        'They are down to sweepings at {PORT}. Take them {GOOD} and they will kiss you. In {SYS} that is a compliment.',
        'There is a board at {PORT} in {SYS}, and the number beside {GOOD} is not a normal number.',
        'You want to be selling {GOOD} at {PORT}. You did not hear it from me. Everyone did.',
      ],
      haggler: ['Free, once: {PORT} is desperate for {GOOD}. The next one costs you.', 'I would sell my brother for a hold and a day at {PORT}, with {GOOD} at that price.'],
      pathminder: ['Clean run to {SYS}, dock at {PORT}, sell {GOOD}, come home the pretty way.', 'It is a fair haul to {PORT}, and what they pay for {GOOD} covers the fuel twice.'],
      gunner: ['They have put a guard on the {GOOD} at {PORT}. Nobody guards the cheap stuff.', 'There was shouting on the {PORT} band. It was about running out of {GOOD}, which made a change.'],
      tinkerer: ['I plotted what {PORT} pays for {GOOD}. The line went off the paper and onto the bench.', 'Something at {PORT} is eating {GOOD} faster than they can land it. The price is squeaking.'],
      storyteller: ['One day they will sing about the price of {GOOD} at {PORT}. A short song, mostly numbers.', 'Once, in {SYS}, there was a port called {PORT} with no {GOOD}. A courier came. You could finish it.'],
      greenthumb: ['{PORT} is parched for {GOOD}. A place gets like that when nobody waters it.', 'I had a letter from {PORT}. One pressed flower, and a whole page about needing {GOOD}.'],
      nightowl: ['I listen to the {PORT} market at night. It has been asking for {GOOD} in its sleep.', 'Three in the morning, and they were still bidding for {GOOD} at {PORT}.'],
      worrier: ['They are nearly out of {GOOD} at {PORT}. I cannot do anything about it. You could.', 'It cannot last, what {PORT} pays for {GOOD}. Nothing does. You should hurry, carefully.'],
    },
    gossipDanger: {
      any: [
        'I would not take my worst enemy through {SYS} just now. I might send him.',
        'Raiders at {SYS}. They have started leaving reviews.',
        'If you must go by {SYS}, go fast, and look poor.',
        'Two haulers went into {SYS} last week. One and a half came out.',
        'They have stopped insuring anything that says {SYS} on it.',
        '{SYS} has gone sour. Take a friend. Take a friend with guns.',
      ],
      haggler: ['They wanted a tenth of my hold at {SYS}. I got them down to a hat.', 'The going rate for not being shot at {SYS} has doubled.'],
      pathminder: ['I have rubbed {SYS} off my good map and put it on my bad one.', 'There is a way round {SYS}. It is longer. So is being alive.'],
      gunner: ['{SYS} is lively. I am a little jealous.', 'Count your shots at {SYS}. They are counting them too.'],
      tinkerer: ['I have been patching holes from {SYS} all week. All the same calibre. Tidy, really.', 'Bolt down anything you like before {SYS}.'],
      storyteller: ['There is a ballad about {SYS}. It has no last verse. Nobody came back with one.', 'They say the pirates at {SYS} are gentlemen. They say it with their hands up.'],
      greenthumb: ['Weeds, that is what they are, at {SYS}. You have to get the root.', 'I had seedlings coming through {SYS}. Had.'],
      nightowl: ['You can see gun flashes at {SYS} from my roof. Quite pretty, if you do not think.', 'The {SYS} band goes quiet at about two. Then it stops being quiet.'],
      worrier: ['Not {SYS}. Please. I have only just stopped worrying about you.', 'I made a list of safe places. I have had to cross out {SYS}.'],
    },
    gossipFray: {
      any: [
        '{FRAY} is making for {SYS}. My sister lives near there. She has been told. She is finishing the washing.',
        'They are packing at {SYS}. Neatly. That is how you know.',
        'It will be {SYS} next. Everyone who can read a chart has gone a bit quiet.',
        'If you are going by {SYS}, go now, and bring people out with you.',
        'The lane into {SYS} has gone soft. I put my hand on the rail and it was humming.',
        '{FRAY} has not got to {SYS} yet. I would like you to hear the word yet.',
      ],
      haggler: ['Nobody will quote me a price for next month at {SYS}. In thirty years, nobody has ever not quoted me a price.', 'I sold my share in {SYS} while I still could. I am not proud of what I got, or that I got it.'],
      pathminder: ['{FRAY} goes lane by lane, and the next lane is the one to {SYS}. I have drawn it twice.', 'Look at what {SYS} is joined to. After {SYS} it will be one of those.'],
      gunner: ['Something is coming down the lane to {SYS}. You can shoot what comes out. It helps.', 'If I had a ship I would be parked at {SYS} with the covers off.'],
      tinkerer: ['A gauge I sent to {SYS} is reading everything correctly, and in the wrong order. It is close.', 'A bastion at {SYS} would hold it. Build it soon, and use the good bolts.'],
      storyteller: ['I do not tell the one about {SYS} yet. The next part has not happened.', 'In the old stories {FRAY} always knocks first. Somebody should be at {SYS} to answer.'],
      greenthumb: ['The weeds at {SYS} have started growing in rows. That is how it begins.', 'I told my cousin at {SYS} to dig up the bulbs and go. She is digging up the bulbs.'],
      nightowl: ['There is a patch of sky by {SYS} where I used to count nine stars. I still count nine. They have moved.', 'It goes at night, mostly. {SYS} should leave the lamps on.'],
      worrier: ['I always said {SYS} would be next. I said it for years. I did not want to be right.', 'How many lanes from {SYS} to here? I know how many. I want you to say it.'],
    },
    gossipSite: {
      any: [
        'There is something on {BODY}, out at {SYS}. Nobody has been down to look.',
        'My uncle saw a light on {BODY} once. He was not a man who saw lights.',
        'If you have a survey array, point it at {BODY}. Then tell me, because I have a bet on.',
        'They built something on {BODY}. Not us. Before us.',
        'You are the sort who lands on things. {BODY}, in {SYS}. Land on that.',
        'Every pilot who passes {BODY} says the same thing: huh.',
      ],
      haggler: ['I have half a treasure map. It says {BODY}. The other half says something about teeth.', 'I will sell you a rumour. {BODY}, in {SYS}. There. You can owe me.'],
      pathminder: ['The old lanes bend toward {BODY}. Lanes do not bend for nothing.', 'I marked {BODY} on my chart with a question mark. I have worn through the paper.'],
      gunner: ['Something on {BODY} gave me a clean radar return with corners on it.', 'I flew low over {BODY} once. I felt inspected.'],
      tinkerer: ['There is a machine still running on {BODY}. You can hear it if you put a spanner in your teeth.', 'Metal on {BODY}. Worked metal. Bring me a bit, a small bit, any bit.'],
      storyteller: ['Nine went down to {BODY} and nine came back, and one of them was a stranger.', 'You want a story? Go and land on {BODY}, and come back with one.'],
      greenthumb: ['Something on {BODY} is being watered. You can tell from the colour.', 'There is a green patch on {BODY} with square corners. Somebody is weeding it.'],
      nightowl: ['{BODY} blinks. About once a night, about now.', 'I have watched {BODY} for a year. On Tuesdays it watches back.'],
      worrier: ['Do not land on {BODY}. I only mention it so that you will not. In {SYS}. By the big ridge.', 'There is something on {BODY}, and I would sleep better if somebody just told me what.'],
    },
    gossipNothing: {
      any: [
        'Quiet, mostly. I found a button.',
        'No news. The soup is good. That is news, here.',
        'Nothing to report. We had a meeting about it.',
        'It has been very calm. We are all being careful not to mention it.',
        'A man came through selling clocks. All of them were right. It was unsettling.',
        'My knee says rain. We are on a space station.',
        'Same as ever, and may it stay that way.',
      ],
      haggler: ['Nothing worth selling you. And I tried.', 'Dead market. I sold myself a hat to keep in practice.'],
      pathminder: ['All the lanes are where I left them.', 'Nothing new on the chart. I coloured in the sea.'],
      gunner: ['Nothing to shoot. I have cleaned everything twice, including the cat.', 'All quiet. I have started naming the targets.'],
      tinkerer: ['Nothing is broken. I am as surprised as you are.', 'I fixed the clock. Now we know how slow it is.'],
      storyteller: ['Nothing happened today. I can make it last an hour.', 'No news, but I could tell you some old news with better jokes.'],
      greenthumb: ['A leaf came out. That is the lot. It is a very good leaf.', 'The compost is warm. I find that is enough, most days.'],
      nightowl: ['Nothing moved all night but me.', 'I heard a satellite go over. It sounded tired.'],
      worrier: ['Nothing is wrong. I have been looking all day.', 'It is too quiet. I made some noise earlier, to help.'],
    },
    honk: {
      any: [
        'HONK. Yes. Hello. HONK.',
        'Was that at me? That was at me.',
        'We have a baby asleep. We had a baby asleep.',
        'Honk received. Honk filed.',
        'I spilled my tea. It was worth it.',
        'Beep.',
        'Everyone on the dock has just saluted you by mistake.',
        'Do that again and I will tell your captain. Oh, you are the captain.',
      ],
      haggler: ['One honk, free. Two honks, we talk.', 'I will give you four credits for the horn.'],
      pathminder: ['Echo off the third moon in four seconds. Thank you. Useful.', 'You honk like someone who came by the north lane.'],
      gunner: ['I nearly returned fire.', 'My horn is bigger. My horn is a gun.'],
      tinkerer: ['That is an E flat with a loose washer.', 'Ooh. What have you got that wired to?'],
      storyteller: ['And lo, it honked.', 'I will put that in. I will make it louder.'],
      greenthumb: ['You have frightened the marrows.', 'The tomatoes liked it. Once more, for the tomatoes.'],
      nightowl: ['Finally, somebody else is up.', 'It is four in the morning. HONK yourself.'],
      worrier: ['WHAT. WHAT IS IT. WHAT HAPPENED.', 'Is that the good honk or the bad honk?'],
      vigil: ['Unauthorised honk. Noted. Rather a good one.'],
      synod: ['We have a silence going. We had a silence going.'],
      helix: ['Your honk is important to us.'],
      mariners: ['Forty boats honk back. This may take a while.'],
    },
    bye: {
      any: [
        'Safe lanes. Mind the slack.',
        'Off you go, then. Come back with all of it attached.',
        'Leave enough for the return.',
        'Go well. The step is still there.',
        'I will not say goodbye. I will say it is Tuesday.',
        'Take a biscuit. Take two, you have a face like a long lane.',
        'If you see my brother, he owes me a ladder.',
      ],
      haggler: ['Leaving already? I had another six percent in me.'],
      pathminder: ['Left at the second moon. Trust me about the second moon.'],
      gunner: ['Shoot straight. Or run straight. Either one.'],
      tinkerer: ['If it rattles, good. If it stops rattling, call me.'],
      storyteller: ['Go and do something, and then come and tell me I am exaggerating.'],
      greenthumb: ['Here, a cutting. It likes to be sung to. It is not fussy what.'],
      nightowl: ['Good night, or whatever this is.'],
      worrier: ['Hatch. You checked the hatch? Good. Check it again for me.'],
    },
    fightStart: {
      any: [
        'Nothing personal. Well, a little personal.',
        'Heave to, and nobody has to fill in a form.',
        'You have something we want, and we have something you do not.',
        'Last chance to look harmless.',
        'We drew lots for you. I won. I think I won.',
        'Hold still. It goes quicker if you hold still.',
      ],
      haggler: ['Your cargo, or your cargo and a hole. I am open to offers.'],
      gunner: ['Oh, lovely. A moving one.'],
      storyteller: ['This is the bit where you surrender. It is a good bit.'],
      worrier: ['I did not want to do this. I said so in the briefing.'],
      vigil: ['This is a lawful stop. The guns are for emphasis.'],
      severed: ['They cut us off the map. Mind the edge, courier.'],
    },
    fightWin: {
      any: [
        'And that is that. Somebody find my hat.',
        'You flew well. You can keep the engines. We are not animals.',
        'Better luck. Really. You had none at all.',
        'Hands up who enjoyed that. No? Just me.',
        'I would call that a draw, if I had lost.',
        'Tell them it was four of us. It will sound better for you.',
      ],
      haggler: ['Pleasure doing business. One-sided business, but a pleasure.'],
      gunner: ['Textbook. I should write the textbook.'],
      worrier: ['Is everyone all right? Is anyone not all right?'],
      vigil: ['You are free to go. Slowly. In that direction.'],
    },
    fightLose: {
      any: [
        'All right, all right, all right!',
        'We were only asking.',
        'That was my good engine.',
        'Tell no one. I will also tell no one.',
        'I am going home to have a long think, and possibly a bath.',
        'You could have just said you were like that.',
      ],
      haggler: ['Fine. What would it cost to have you not mention this?'],
      gunner: ['Two blind spots and you found both of mine. Respect.'],
      storyteller: ['In my version there were six of you.'],
      worrier: ['I knew it. I said so. It is in the minutes.'],
      vigil: ['This will be going in a report. A short one.'],
      severed: ['Go on, then. Fly off. Everyone does.'],
    },
    pet: {
      any: [
        '{PET} has found the warm pipe and will not be moved from it.',
        '{PET} has put in a written request for {FOOD}.',
        '{PET} is asleep on the autopilot. The course has improved.',
        '{PET} brought you a bolt. You are not sure where it is from. You should find out.',
        '{PET} is staring at the wall. There is nothing behind the wall. There is nothing behind the wall.',
        '{PET} has learned to open the galley locker, and to look surprised.',
        '{PET} sneezed, and the lights came back on in the cargo bay.',
        '{PET} has moved into your boot. You have another boot.',
        '{PET} was offered a proper dinner, and chose {FOOD}.',
        '{PET} is sitting by the bowl. The bowl should contain {FOOD}.',
      ],
    },
  };

  // ------------------------------------------------------------- endings

  /** The Starbridge is finished. Three uses for it, each with a bill.
   *  `text` is chosen by the strand the player leaned on most.
   *  @type {EndingDef[]} */
  const ENDINGS = [
    {
      id: 'bridge', name: 'Bridge', need: 'explore',
      ask: 'Open the Starbridge outward, to a galaxy nobody here has met. Whatever we have will reach them. Whatever they have will reach us.',
      text: {
        trade: 'The first cargo across was eleven tons of dried apples. A water pump came back, and a cough. Both sides were sure they had robbed the other. The clinics filled, then emptied. By the third year there was a price for things that had no name yet, and a street at the Lattice where people argued about it happily in two alphabets. Four of the old weaving towns could not compete. Nobody asked them first. Their looms are in the museum, beside the pump.',
        explore: 'On the far side there was a buoy, blinking, very old. It said, in nine scripts, HOW MANY ARE YOU? It took a year to agree on an answer. The charts now have a second sheet, and children learn to fold it. Some who crossed did not come back, and some who came were not the ones we had sent for. The Farspun closed their end. They wave from it. The buoy has been moved a little closer.',
        combat: 'You put the pickets at the mouth of the bridge before anyone crossed, facing both ways. For six years they stopped more of our people than theirs. The first visitors came unarmed and were searched twice. One of them laughed, and that was the treaty, more or less. The guns are still there. The crews grow beans on them. There was one bad week in the fourth year, and twenty names are cut in the rail where you can reach them.',
      },
      after: 'The lamp at the Lattice is kept lit on both sides, by people who have never met.',
    },
    {
      id: 'carry', name: 'Carry', need: 'trade',
      ask: 'Send the Starbridge itself out as a ship, with everyone who wants to go. It leaves with the best of what we built. The rest stay, and choose for themselves.',
      text: {
        trade: 'Two million went. They took seed, looms, a goat and the good ladder, and a ledger with every debt in it marked paid. For those who stayed, bread was short that winter, because the bakers had been keen to travel. Prices took ten years to settle. Then somebody at the old Lattice dock opened a stall. The fleet trades with itself now, deck to deck, and is said to be terrible at it, and warm.',
        explore: 'They left with every chart, and copied every chart for those who did not. The last thing aboard was the archivist, complaining about the damp. Reports came back for nineteen years: a red sun with a voice, a sea with no floor, a birth on the bridge. Then the distance grew too long for answers. In the ports they left behind, there is one chair kept empty at big dinners, and nobody agrees on who it is for.',
        combat: 'You held the lanes for forty days while they boarded. Nobody was turned away and nobody was made to go. When the Starbridge moved, the picket ships stayed facing the other way and did not watch, because someone had to not watch. The old galaxy is smaller and keeps its doors locked. The Fray still has some of it. Out in the dark there are two million people who have never needed to learn a siren.',
      },
      after: 'A route is a promise made physical. This one is still being kept, a long way off.',
    },
    {
      id: 'mend', name: 'Mend', need: 'combat',
      ask: 'Turn the Starbridge inward and spend it on this galaxy. The Fray is stitched shut. The far door stays closed, for good, whoever knocks.',
      text: {
        trade: 'It was spent the way a town spends a windfall, on drains. Every port got two ways in and a week of flour. The great fortunes went too, since most had been made out of there being only one way. Helix sued, then came to dinner. No price has doubled overnight since. It is all a little dull, and people say so, over bread that costs what it cost last year. The door to elsewhere has been bricked up neatly.',
        explore: 'The silent worlds came back one at a time, each at its own hour, with its own word for morning. You had the old charts and could tell them what they used to be called. Some preferred the new name. Four did not wake, and are marked. There will be no other galaxy. The astronomers took that hard, and then took up the one they had, and found they had only ever looked at a third of it.',
        combat: 'The last thread was cut at 04:10 by a cook, with kitchen scissors, because she was nearest. Then it was quiet, and nobody trusted it for a month. The Vigil is half its size. Its cutters carry post. Those who fell at the Lattice are read out every year, and it takes until dark. Once, since, something knocked from the far side, politely, three times. You wrote it down. The door held.',
      },
      after: 'Nothing here crosses alone any more. Most evenings, nothing needs to.',
    },
  ];

  // ------------------------------------------------------------- epitaphs

  /** Why the thread ended. `daily` is a day's work finished, and is no death.
   *  @type {Record<'home' | 'slack' | 'storm' | 'daily', string[]>} */
  const DEATHS = {
    home: [
      '{FRAY} came down the last lane to {PORT} on an ordinary evening. {SHIP} took out three loads of people and went back for a fourth. The three loads are well, and ask after you.',
      '{PORT} went quiet at supper time. The harbour lamp was still lit, because someone had stayed to light it. Ships two lanes off steered by it until morning.',
      'Every lane led home, so {FRAY} did too. The people of {PORT} were counted at dusk, by name. All but nine were already aboard something.',
      '{SHIP} was the last hull at {PORT}. The log ends in the middle of a loading list: blankets, lamp oil, the school piano, if there is room.',
    ],
    slack: [
      '{SHIP} was the last of them, and the Guild had nothing left to lend. The berth at {PORT} has been swept and kept, in case.',
      'The slack ran out with {SHIP}. There had been other ships, and somebody to forgive the loss of each. The routes you left are being walked by smaller boats.',
      'No more loans. The Guild clerk crossed out {SHIP}, looked for the next line, and found the bottom of the page. She has kept the page.',
      'Everything was riding on {SHIP}, and then {SHIP} was late. The ports still talk to each other a little, on the frequencies you gave them.',
    ],
    storm: [
      'The Lattice held for most of the night. When it went, it went slowly enough for everyone to leave by the stairs. The plans for the bridge are in several pockets.',
      '{FRAY} came down every lane at once and there were not enough of you to stand in all of them. {SHIP} was found facing outward.',
      'Two of the bridge\'s three spans took the strain. The third had been promised for Thursday. It is still there at the Lattice, for whoever comes next, with a tarpaulin over it.',
      'The storm broke the Starbridge and spent itself doing it. {PORT} woke to a clear sky and no way across. They have started again, with better rope.',
    ],
    daily: [
      "The day's thread is tied off. {SHIP} is in at {PORT} with the kettle on.",
      'That is the shift. The ledger is closed, the lamps are trimmed, and {PORT} knows where to find you tomorrow.',
      '{SHIP} has done the round. Another crew takes it from here. They have been left a note about the door.',
      'One day, one thread, woven to the end. It goes on the wall with the others.',
    ],
  };

  // ------------------------------------------------------------- news

  /** Ambient headlines from the simulation, plus the small ads.
   *  @type {Record<string, string[]>} */
  const NEWS = {
    hauler: [
      'Hauler lands {GOOD} at {PORT}. Dock cat supervises.',
      'Shipment of {GOOD} reaches {PORT} two days early. Nobody was ready.',
      'Mixed reviews for {GOOD} shipment at {PORT}: "It is what we ordered."',
      '{PORT} restocks {GOOD}. Queue disperses, disappointed to have nothing to queue for.',
      'Independent hauler sells out of {GOOD} at {PORT}, {SYS}, and buys a round.',
    ],
    founded: [
      'New port {PORT} opens at {SYS}. First complaint received within the hour.',
      '{PORT}, {SYS}: population small, opinions large.',
      'They have named it {PORT}. The vote was close, and the runner-up was rude.',
      'Lights on at {PORT} in {SYS}. Bring chairs.',
    ],
    flipped: [
      '{SYS} now flies the flag of {FACTION}. Flag shop reports excellent week.',
      '{FACTION} takes over at {SYS}. Bins still collected Tuesdays.',
      '{SYS} changes hands. {FACTION} promises to look at the potholes.',
      'New stamps at {SYS}: {FACTION} asks residents to use up the old ones first.',
    ],
    raid: [
      'Raiders strike a hauler at {SYS}. Crew safe, cargo not.',
      'Hauler robbed at {SYS} by "very organised" pirates.',
      'Another hold emptied at {SYS}. Pilots advised to travel in pairs.',
      'Raid at {SYS}: they took everything but the accordion.',
    ],
    patrolWin: [
      '{FACTION} patrol clears raiders from {SYS}. Lane reopens before lunch.',
      'Raider surrenders to {FACTION} at {SYS}, asks if there is soup.',
      '{SYS} is quieter tonight, courtesy of {FACTION}.',
      'Shots at {SYS}. {FACTION} says it is handled. It does look handled.',
    ],
    silent: [
      'No answer from {PORT} at {SYS}. Operators are staying on the line.',
      '{PORT} has stopped transmitting. The last message was a weather report.',
      'Silence at {PORT}, {SYS}. Neighbours have left their porch lights on.',
      'Ships asked to go by {SYS} and call out for {PORT} as they pass.',
    ],
    recovered: [
      '{PORT} is back on the air! First words: "What day is it?"',
      'Lights at {PORT}, {SYS}. The whole lane is leaning on its horn.',
      '{PORT} answers. The operator who waited has been sent to bed.',
      'After the silence, {PORT} asks for flour, nails and all the gossip.',
    ],
    whale: [
      'Whale sighted at {SYS}. Traffic stopped, by choice.',
      'Lane whale passes {SYS}, singing. Dogs unsettled, children delighted.',
      'Whale at {SYS} mistakes freighter for a friend. Freighter flattered.',
      'Pilots at {SYS} report whale song on all bands, and nobody complaining.',
    ],
    idle: [
      'Colony ship passes {SYS} with four hundred settlers and one piano.',
      'Settlers bound past {SYS} ask if anyone has a spare plough.',
      'Colonists wave from every window at {SYS}. There are a great many windows.',
      'Colony ship at {SYS} stops for fuel, milk and a second opinion.',
      'FOR SALE: ladder, one careful owner, one less careful owner.',
      'LOST: grey cat, answers to nothing. Reward offered to cat.',
      'WANTED: second tuba. Or, failing that, first tuba to stop.',
      'FOUND: one glove, left. Will exchange for right.',
      'LESSONS in the old Loom script. We learn together. Slowly.',
      'TO LET: room with view of nebula. Nebula may vary.',
      'APOLOGY: last week we called Mrs Oduya the late Mrs Oduya. She was merely late.',
      'SWAP: nine years of silence for a decent conversation. Ask at Relay 12.',
      'FREE to good home: rooster. Free to any home. Please.',
      'NOTICE: whoever is feeding the maintenance drones, please stop. They are getting ideas.',
      'WANTED: pilot for short trip, no questions. Will answer some questions if asked nicely.',
      'IN MEMORY of the kettle at Dock 4. It boiled for all of us.',
      'CHOIR seeks tenor. Choir will settle for baritone standing on box.',
      'FOR SALE: wedding dress, unworn. Also ship, very fast, used once.',
      'LONELY? So is the lighthouse. Volunteers Tuesday evenings.',
      'CORRECTION: the asteroid will miss. We regret the headline and the panic buying.',
      'FOUND: letter beginning "My dearest R." Read it by accident. R., he means it.',
      'CHESS by post. My move was sent in spring. Your turn, Halloran. Take your time.',
      'NOTICE: the noon siren will sound at one. The one siren has been cancelled.',
      'WANTED: recipe for my mother\'s soup. She said "until it looks right".',
      'FOR SALE: parachute. Used once, never opened, small stain. Joke. It is a good parachute.',
      'THANKS to the hauler who waited. You know who you are. She made it in time.',
      'MISSING: one weather satellite. If seen, tell it that it can come home.',
      'LIBRARY AMNESTY: bring it back. We will not even look up.',
    ],
  };

  // ------------------------------------------------------------- tutorial

  /** Ode's recording, played over the first few minutes. One action, one reason.
   *  @type {Record<string, string>} */
  const TUTORIAL_LINES = {
    wake: 'Morning, Seven. This is Ode, recorded, so I cannot hear you. Press the glowing star and look at home first. You cannot carry for people you have not looked at.',
    belt: 'Send your ship out to the mine. They have more ore than sense out there, and nobody has come to buy it since I retired.',
    buy: 'Fill the hold with ore. A half-empty ship burns the same fuel as a full one, and I always hated that.',
    home: 'Now bring it home. The yards have been short of ore for so long that they have started being polite about it.',
    sell: 'Sell the ore. Watch the price sink as the shelf fills up. That is people getting what they needed.',
    job: 'Take a job off the board. Somebody put their name to that, and a kept promise is worth more than the pay.',
    deliver: 'Buy food at the farm and take it where you promised. They will be standing by the airlock with plates, pretending not to.',
    survey: 'Fly to the marked world and survey it. Good readings sell anywhere, and you cannot land on a place until you have had a proper look at it.',
    land: 'Set down at the site. The bold choice pays best and sometimes bites. There is always a safe one, and no shame in it.',
    fight: 'Raider. Read what it means to do next, then answer that. Brace for the heavy shot and you get to keep your windows.',
    loop: 'Set the ore run as a standing loop. The ship will fly it without being told, so you can go and look at something else.',
    charter: 'Choose a charter. It bends the rules your way and every one has a catch. Read the catch. I never did, hence the limp.',
    done: 'That is all I recorded. Go one star further than yesterday, because somebody there is listening for an engine. Mind the slack, Seven.',
  };

  return { EVENTS, VIGNETTES, LETTERS, LINES, ENDINGS, DEATHS, NEWS, TUTORIAL_LINES };
})();
