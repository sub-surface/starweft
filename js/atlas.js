/* STARWEFT atlas.js - what the galaxy is made of, in words: history, people, stars,
   worlds, places and names. Pure data. Rules live in data.js, events in stories.js. */
// @ts-check

const Atlas = (() => {
  /** The five breaths of history. FragmentDef.epoch is one of these ids.
   *  @type {Array<{ id: string, name: string, when: string, text: string }>} */
  const EPOCHS = [
    { id: 'loom', name: 'The Loom Epoch', when: 'about 12,000 years ago', text: 'Someone learns to hold a road open between two stars, and teaches others. The Loomkeepers keep the standards. Nobody wrote down their shape. Late in the age a slowship from Sol falls into a lane and arrives four years early.' },
    { id: 'fray', name: 'The Fray', when: 'about 500 years ago', text: 'Worlds that could feed themselves stop bothering, because the lanes are so good. Debts and shortcuts travel with the freight. So does something that sorts, unpicks and tidies. It starts at the edges, so pilots call it the Fray.' },
    { id: 'sundering', name: 'The Sundering', when: 'about 400 years ago', text: 'The Loomkeepers cut the great lanes in one night to starve the Fray. Inhabited regions survive because they are alone. Nobody was asked. The Loomkeepers close their own door last and are not heard from again.' },
    { id: 'slack', name: 'The Long Slack', when: 'the four centuries since', text: 'Every system makes do. Some learn to mend their own pumps, and find they like it. Some go quiet between one supply run and the next. The Courier Guild works the small lanes that are left until it runs out of couriers.' },
    { id: 'waking', name: 'The Waking', when: 'now', text: 'Old beacons begin to answer. In a dead Guild office above Earth, a small working ship called WEFT-7 comes off its blocks with one unfinished round on the board. Out past the lamps, the Fray has noticed the traffic.' },
  ];

  /** Found in this order. Read together they accuse the Loomkeepers of causing the
   *  Fray, containing it, and becoming it. No fragment settles the matter.
   *  @type {FragmentDef[]} */
  const FRAGMENTS = [
    { id: 'f01', epoch: 'waking', title: 'The Unfinished Round', text: 'WEFT-7, first entry in the continuity record: a freight manifest, a dead man\'s voice saying "finish the round," and a tin of petty cash. The tin has been counted twice, in two different hands.' },
    { id: 'f02', epoch: 'loom', title: 'Thread Count', text: 'Loomkeeper glyph, translated three times by scholars who were not speaking to one another: "A lane is a promise two stars keep to each other. We only wrote it down."' },
    { id: 'f03', epoch: 'loom', title: 'Falling In', text: 'Log of the slowship Procellaria: "Day 31,202. The stars moved. Navigator wept, chaplain laughed. Four years in one breath. Something held us the whole way and put us down gently."' },
    { id: 'f04', epoch: 'slack', title: 'Cut Charts', text: 'Severed lullaby: "They inked us off the maps, my love, they inked us off the maps, so we\'ll live where ink won\'t go, and tax the gaps, and tax the gaps."' },
    { id: 'f05', epoch: 'fray', title: 'The Last Instruction', text: 'Recovered packet, older than any human ship and still repeating: PREPARE EVERY WORLD. The standard mark is Loomkeeper. No definition of PREPARE survives. No definition of EVERY was needed.' },
    { id: 'f06', epoch: 'sundering', title: 'The Cut List', text: 'A list of 1,108 great lanes, with a time beside each. The last lane is the Loomkeepers\' own. Its anchor was cut from the inside, and the shavings have been swept up.' },
    { id: 'f07', epoch: 'sundering', title: 'Set Down Gently', text: 'Survey of the Lattice: no damage, no bodies, no sign of haste. Every tool is back on its hook except one. The empty hook is worn smooth, and it has no dust on it.' },
    { id: 'f08', epoch: 'fray', title: 'First Complaint', text: 'Dock clerk, Ross 128: "Forty crates in, forty crates out, now sorted by weight, then by colour, then by something I can\'t work out. The door was locked all night. Please advise. The cat won\'t go in there."' },
    { id: 'f09', epoch: 'fray', title: 'Standing Order 1', text: 'Vigil, first watch: "Should the gardener wake, do not negotiate. It is not deaf. It is certain." In later copies "gardener" is struck out and "Fray" written over it. The correction is unsigned.' },
    { id: 'f10', epoch: 'loom', title: 'Gardeners', text: 'Synod commentary: "They did not live on worlds. As far as we can tell they lived between them, and kept worlds the way we keep orchards." A later hand has added: and who was the fruit for?' },
    { id: 'f11', epoch: 'loom', title: 'First Market', text: 'The first trade between stars was eleven tons of dried apples for a water pump. Both captains went home certain they had robbed the other. The pump is still running.' },
    { id: 'f12', epoch: 'slack', title: 'Letter of Marque', text: 'Helix legal opinion, never withdrawn: "Piracy is the theft of freight. Privateering is the freight of theft. The distinction is a signature. Our fee is attached."' },
    { id: 'f13', epoch: 'slack', title: 'Unanswered', text: 'Relay log, Ross 248: 14,600 consecutive daily calls to Epsilon Indi. 14,600 silences. The operator\'s last entry is a recipe for soup, with quantities for two.' },
    { id: 'f14', epoch: 'sundering', title: 'Harbour Night', text: 'Harbourmaster, Tamsin Roads: "04:10. Lane closed. Nineteen ships still due. I have left the lamps on and put the kettle by. 04:40. Eighteen ships still due."' },
    { id: 'f15', epoch: 'fray', title: 'What Prepared Means', text: 'Frayed soil under the microscope: every grain indexed and shelved, like a library laid out for one reader. Nothing in it is dead. The shelf marks are in Loomkeeper script, with spelling mistakes.' },
    { id: 'f16', epoch: 'slack', title: 'The Last Courier', text: 'Final Guild dispatch: "Routes 7, 12 and 31 suspended. No relief crew. To whoever reads this: the weave doesn\'t break. It just stops being woven."' },
    { id: 'f17', epoch: 'fray', title: 'Quarantine Table', text: 'Loomkeeper schedule: lanes to be watched, worlds to be warned, lanes to be cut if it comes to that. It is dated eleven years before the first sighting of the Fray.' },
    { id: 'f18', epoch: 'loom', title: 'The Concord Oath', text: '"Souls to the Synod, ledgers to Helix, hulls to the Mariners, watch to the Vigil. The lanes to no one, the lanes to everyone." Forty signatures. A forty-first line is blank, and has been initialled.' },
    { id: 'f19', epoch: 'fray', title: 'Two Threads', text: 'Helix laboratory note: "Lane filament and Fray filament are the same material to nine decimal places. Lane filament has a knot every eleven metres. So has the other. It is tied left-handed."' },
    { id: 'f20', epoch: 'slack', title: 'Minutes of the Farspun', text: 'Motion: that our lane stay shut. Carried, 212 to 9. Motion: that a lamp be left on in case they are in trouble over there. Carried, all hands. Motion: biscuits. Deferred.' },
    { id: 'f21', epoch: 'sundering', title: 'Disposal', text: 'There is a lane to the black hole they call the Drifter. The Loomkeeper chart marks it DISPOSAL, one way only. The wear on the anchor runs in both directions.' },
    { id: 'f22', epoch: 'fray', title: 'Dependency Audit', text: 'Concord audit, final year: nine worlds in ten can no longer make their own pump seals. Recommendation: more lanes. Approved the same afternoon. The auditor asked for a transfer to a farm.' },
    { id: 'f23', epoch: 'slack', title: 'Holding Pattern', text: 'Vigil picket diary: "Nineteen years watching this nest and it has never crossed the lane mouth. Today I saw that it faces outward. I had thought there was one of us on guard here."' },
    { id: 'f24', epoch: 'waking', title: 'Six Minutes', text: 'The WEFT-7 record has a gap of six minutes on the night of the last departure. When the sound returns there is a second voice aboard, very polite, thanking the crew for holding the door.' },
    { id: 'f25', epoch: 'slack', title: 'Census', text: 'Synod survey of the empty halls: sleeping niches for 4,000 Loomkeepers, all swept. Fray nests counted in the region since the Sundering: 4,012. Footnote: twelve were probably counted twice.' },
    { id: 'f26', epoch: 'waking', title: 'Quiet Traffic', text: 'Routing advice received by forty ships: "Avoid Kestrel Gap on the ninth." No sender, no reason given. On the ninth something passed through Kestrel Gap, slowly, and found the lane empty.' },
    { id: 'f27', epoch: 'sundering', title: 'A Letter Not Sent', text: 'Loomkeeper draft, much corrected: "We are sorry about the distance. The thing was made in our workshop / found in our workshop / is our workshop." All three are crossed out. "Please keep warm" is not.' },
    { id: 'f28', epoch: 'waking', title: 'Borrowed', text: 'Inside the newest nest, hung on a loop of thread: one Loomkeeper hand tool, clean and recently oiled. The tag says BORROWED in an old and careful hand. The date to return it is next spring.' },
  ];

  /** @type {CastDef[]} */
  const CAST = [
    { id: 'ilse', name: 'Warden Ilse Maro', role: 'Warden of the Vigil', faction: 'vigil', pronoun: 'she', line: 'Keeps the evacuation plan in her coat and has walked every step of it. Warm, exact, and sometimes wrong through too much care.' },
    { id: 'sable', name: 'Sable', role: 'Broker and courier', faction: 'severed', pronoun: 'he', line: 'Has outlived several public stories about himself, two of which cannot both be true. Pays his debts early and tells you about them late.' },
    { id: 'voss', name: 'Director Voss', role: 'Director, Helix Combine', faction: 'helix', pronoun: 'they', line: 'Thinks a promise should have units. Their schedules have kept a great many people alive, and they can tell you how many.' },
    { id: 'reyes', name: 'Captain Reyes', role: 'Captain, Mariner Commons', faction: 'mariners', pronoun: 'she', line: 'Raised three children and a union on the same ship. Reads every building plan for the page where it turns into a border.' },
    { id: 'quiet', name: 'The Quiet Intelligence', role: 'Routing remnant', faction: 'free', pronoun: 'it', line: 'Speaks in delays, omissions and altered routing advice. It may be one mind, or the habits of several offices that never closed.' },
    { id: 'farspun', name: 'Speaker Anwe Nine-Kettles', role: 'Speaker for the Farspun', faction: 'farspun', pronoun: 'they', line: 'Speaks for nine households who shut their own lane and have slept well since. They will trade with anyone who knocks first.' },
    { id: 'ode', name: 'Guildmaster Ode', role: 'Last Guildmaster (recording)', faction: 'free', pronoun: 'he', line: 'Dead for some time and still giving directions. He recorded an answer for nearly everything, and an apology for the rest.' },
    { id: 'synod', name: 'Abbess Wilhelmina Sato', role: 'Keeper of the Roll, Stellar Synod', faction: 'synod', pronoun: 'she', line: 'Keeps the roll of lost ships and writes to every family by hand. Cheats at cards, openly, for the roof fund.' },
  ];

  /** The true neighbourhood. x, y are light years on the galactic plane with Sol at
   *  the origin (+x coreward); height is dropped. Proxima rides with Alpha Centauri.
   *  @type {Array<{ name: string, x: number, y: number, star: StarId, star2: StarId | null, note: string }>} */
  const STARS = [
    { name: 'Alpha Centauri', x: 3.1, y: -3.1, star: 'G', star2: 'K', note: 'The neighbours. Two suns much like ours, with little Proxima trailing behind carrying the shopping.' },
    { name: 'Barnard\'s Star', x: 5, y: 3, star: 'M', star2: null, note: 'The fastest mover in Earth\'s sky. It is going somewhere and has never said where.' },
    { name: 'Luhman 16', x: 1.7, y: -6.2, star: 'BROWN', star2: 'BROWN', note: 'Two brown dwarfs that never caught light. It took Earth until 2013 to notice them.' },
    { name: 'Wolf 359', x: -1.9, y: -3.9, star: 'M', star2: null, note: 'Tiny, dim and furious. It flares without warning and settles without apology.' },
    { name: 'Sirius', x: -5.8, y: -6.2, star: 'A', star2: 'DWARF', note: 'The Dog Star, brightest in the old sky, with a white dwarf the size of Earth on a short lead.' },
    { name: 'Epsilon Eridani', x: -6.7, y: -1.9, star: 'K', star2: null, note: 'A young, spotted sun inside a ring of dust, still unpacking.' },
    { name: 'Tau Ceti', x: -3.4, y: 0.4, star: 'G', star2: null, note: 'The old stories always sent colonists here first. When they finally came, they had read most of them.' },
    { name: 'Epsilon Indi', x: 7.3, y: -3.2, star: 'K', star2: 'BROWN', note: 'A calm orange sun that keeps a pair of brown dwarfs far out, like lanterns at the end of a drive.' },
    { name: '61 Cygni', x: 1.5, y: 11.2, star: 'K', star2: 'K', note: 'The first star whose distance anyone measured, in 1838, by a patient man with a very good telescope.' },
    { name: 'Procyon', x: -9.3, y: -6.2, star: 'F', star2: 'DWARF', note: 'A sun beginning to swell into old age. Its companion went first.' },
    { name: 'Ross 128', x: 0, y: -5.6, star: 'M', star2: null, note: 'A gentle red dwarf with a temperate world. The mysterious signal of 2017 turned out to be satellites.' },
    { name: 'Ross 248', x: -3.4, y: 9.3, star: 'M', star2: null, note: 'Voyager 2 is due past in forty thousand years. The harbour office has kept a berth free.' },
    { name: 'Teegarden\'s Star', x: -9.4, y: 3.4, star: 'M', star2: null, note: 'So dim that it lived next door unnoticed until 2003.' },
    { name: 'Kapteyn\'s Star', x: -3.4, y: -9.7, star: 'M', star2: null, note: 'Born in the galaxy\'s halo and passing through backwards. Few things you can see are older.' },
    { name: 'Van Maanen\'s Star', x: -4, y: 6.4, star: 'DWARF', star2: null, note: 'A bare white dwarf. There is ground-up rock in its light, and the rock used to be planets.' },
    { name: 'Gliese 876', x: 4.8, y: 6.1, star: 'M', star2: null, note: 'Three of its planets keep time at one, two and four, like a clock that takes four months to strike.' },
    { name: '40 Eridani', x: -12, y: -4.5, star: 'K', star2: 'DWARF', note: 'An orange sun with a white dwarf and a red dwarf in tow. Old television put a very logical planet here.' },
    { name: 'Altair', x: 11.1, y: 12.2, star: 'A', star2: null, note: 'Turns right round in under ten hours, and has flattened itself doing it.' },
    { name: '70 Ophiuchi', x: 14.1, y: 8.1, star: 'K', star2: 'K', note: 'Two orange suns on an eighty-eight year waltz. Astronomers once spent decades on planets that were not there.' },
    { name: 'Fomalhaut', x: 10, y: 3.7, star: 'A', star2: null, note: 'A white eye in a ring of dust. Its most famous planet turned out to be a cloud.' },
    { name: 'Delta Pavonis', x: 14.5, y: -8.5, star: 'G', star2: null, note: 'A yellow sun a little further along than ours. People come to see what retirement will look like.' },
    { name: 'Vega', x: 9.1, y: 21.8, star: 'A', star2: null, note: 'It was Earth\'s pole star once and will be again. In the meantime it takes visitors.' },
    { name: 'Arcturus', x: 12.6, y: 3.4, star: 'GIANT', star2: null, note: 'An orange giant crossing the disk at speed with a crowd of old stars behind it. A guest with luggage.' },
    { name: 'TRAPPIST-1', x: 7.7, y: 21, star: 'M', star2: null, note: 'Seven rocky worlds, all closer in than Mercury is to Sol. From each one the others are lamps in a window.' },
  ];

  /** Home. Trait ids are BODY_TRAITS, orbit is a display index.
   *  @type {{ bodies: Array<{ name: string, type: BodyTypeId, orbit: number, radius: number, temp: number, ring: boolean, moons: number, trait: string | null, port: { name: string, kind: PortKindId, pop: number } | null, sites: Array<{ kind: SiteId, name: string }> }> }} */
  const SOL = {
    bodies: [
      { name: 'Mercury',  type: 'barren',   orbit: 1, radius: 0.38, temp: 440, ring: false, moons: 0, trait: 'slowsunset',   port: null, sites: [] },
      { name: 'Venus',    type: 'toxic',    orbit: 2, radius: 0.95, temp: 737, ring: false, moons: 0, trait: 'kindaltitude', port: null, sites: [] },
      { name: 'Earth',    type: 'terran',   orbit: 3, radius: 1,    temp: 288, ring: false, moons: 0, trait: 'bluemorning',  port: { name: 'Earth Anchorage', kind: 'capital', pop: 14 }, sites: [] },
      { name: 'Luna',     type: 'barren',   orbit: 4, radius: 0.27, temp: 250, ring: false, moons: 0, trait: 'dustponds',    port: null, sites: [{ kind: 'ruin', name: 'The Swept Rooms' }] },
      { name: 'Mars',     type: 'desert',   orbit: 5, radius: 0.53, temp: 210, ring: false, moons: 2, trait: 'duststorm',    port: { name: 'Hellas Allotments', kind: 'farm', pop: 5 }, sites: [] },
      { name: 'The Belt', type: 'belt',     orbit: 6, radius: 0.5,  temp: 170, ring: false, moons: 0, trait: 'tiedrocks',    port: { name: 'Ceres Number Two Shaft', kind: 'mine', pop: 3 }, sites: [] },
      { name: 'Jupiter',  type: 'gas',      orbit: 7, radius: 11.2, temp: 125, ring: false, moons: 4, trait: 'oldstorm',     port: { name: 'Landlady\'s Skimworks', kind: 'skimmer', pop: 1.5 }, sites: [] },
      { name: 'Saturn',   type: 'gas',      orbit: 8, radius: 9.4,  temp: 95,  ring: true,  moons: 5, trait: 'hexstorm',     port: { name: 'Titan Boilerhouse', kind: 'refinery', pop: 2.5 }, sites: [] },
      { name: 'Neptune',  type: 'icegiant', orbit: 9, radius: 3.9,  temp: 55,  ring: false, moons: 1, trait: 'diamondhail',  port: null, sites: [{ kind: 'hermit', name: 'Pell\'s Kettle, Triton' }] },
    ],
  };

  /** What makes one system unlike the next. `price` is an offset: CRYSTAL: -0.3 = 30% cheaper.
   *  Traits that talk about several worlds are limited to stars that always have them.
   *  @type {SysTraitDef[]} */
  const SYS_TRAITS = [
    { id: 'ringshard', name: 'Ring-World Shard', tone: 'odd', stars: ['G', 'K', 'F'], weight: 3, blurb: 'A curved slab of somebody\'s ring-world, nine thousand kilometres long. One end still has grass on it.', fx: { data: 0.6, site: 'ruin' } },
    { id: 'graveyard', name: 'Ship Graveyard', tone: 'odd', weight: 3, blurb: 'Four hundred hulls, neatly parked, engines cold. Somebody comes round and changes the bulbs in the running lights.', fx: { danger: 0.12, price: { ALLOY: -0.35 }, site: 'wreck' } },
    { id: 'nursery', name: 'Whale Nursery', tone: 'good', weight: 3, blurb: 'Lane whales calve here. You cut your engines and wait. There is a law about it that has never once been used.', fx: { mood: 6, whales: 1 } },
    { id: 'lighthouse', name: 'Lighthouse Pulsar', tone: 'good', stars: ['NEUTRON'], weight: 9, blurb: 'The beam crosses every lane mouth in turn. Pilots set their clocks by it, and knit to the beat.', fx: { danger: -0.2, data: 0.5, site: 'beacon' } },
    { id: 'twindance', name: 'Twin Dance', tone: 'good', stars: ['M', 'K', 'G', 'F'], weight: 3, blurb: 'Two worlds share one orbit and trade places every few years. The almanac is mostly corrections.', fx: { data: 0.4, mood: 3 } },
    { id: 'shattered', name: 'Shattered Planet', tone: 'odd', weight: 3, blurb: 'One world here is in eleven pieces. The largest still has a road on it, and a sign giving the distance to town.', fx: { danger: 0.1, data: 0.3, price: { ORE: -0.35, CRYSTAL: -0.15 } } },
    { id: 'clockwork', name: 'Clockwork Worlds', tone: 'odd', stars: ['M', 'K', 'G', 'F'], weight: 3, blurb: 'Each world\'s year is an exact multiple of the next one\'s. Twice a century they all line up, and people picnic.', fx: { danger: -0.05, data: 0.6 } },
    { id: 'orchard', name: 'Comet Orchard', tone: 'good', stars: ['K', 'G', 'F', 'A'], weight: 3, blurb: 'Someone planted trees on the comets. They fruit once an orbit, all in the same week, and everyone drops everything.', fx: { mood: 8, whales: 0.2, price: { FOOD: -0.3, BIO: -0.25 } } },
    { id: 'sleepers', name: 'Sleeping Fleet', tone: 'bad', weight: 2, blurb: 'Sixty warships in parade order, crews asleep in ice, alarm clocks set. No two clocks agree on the year.', fx: { danger: 0.22, data: 0.4, site: 'vault' } },
    { id: 'masts', name: 'The Market of Masts', tone: 'good', weight: 3, blurb: 'A hundred ships lie moored side by side, and people shop by crossing decks. It is older than any port nearby.', fx: { danger: -0.08, mood: 10, price: { CLOTH: -0.2, FOOD: -0.15, TECH: -0.1 } } },
    { id: 'singingrings', name: 'Singing Rings', tone: 'good', stars: ['K', 'G', 'F', 'M'], weight: 3, blurb: 'Ice grinds on ice in the great rings, and the radio hears a choir warming up. It never quite starts.', fx: { data: 0.3, mood: 5, whales: 0.3 } },
    { id: 'librarymoon', name: 'Library Moon', tone: 'good', stars: ['K', 'G', 'F', 'A'], weight: 2, blurb: 'One moon is shelved to the core. Borrowing is allowed. The oldest fine still owing is eight centuries.', fx: { data: 0.8, mood: 4, site: 'vault' } },
    { id: 'flares', name: 'Flare Season', tone: 'bad', stars: ['M'], weight: 3, blurb: 'The star spits without warning. Old hands pick out the shade first and the landing site second.', fx: { danger: 0.12, data: 0.2, price: { MEDS: 0.3 } } },
    { id: 'milkdust', name: 'Milk Dust', tone: 'bad', stars: ['PROTO'], weight: 7, blurb: 'The dust is so thick that ships pay out a line behind them and follow it home.', fx: { danger: 0.2, data: 0.5, price: { GAS: -0.35 } } },
    { id: 'gemstar', name: 'Diamond Heart', tone: 'odd', stars: ['DWARF'], weight: 7, blurb: 'The dead star has crystallised all the way through. Three families each hold a deed to it.', fx: { data: 0.4, price: { CRYSTAL: -0.3 } } },
    { id: 'sootfall', name: 'Sootfall', tone: 'odd', stars: ['CARBON'], weight: 7, blurb: 'The star sheds soot over everything. A clean hull goes grey in a day, and a white shirt is a public statement.', fx: { data: 0.3, mood: -5, price: { CLOTH: 0.3, ORE: -0.15 } } },
    { id: 'slowwell', name: 'The Slow Well', tone: 'odd', stars: ['HOLE'], weight: 9, blurb: 'Clocks run late near the hole. A few grandparents have moored close in, to be sure of meeting everyone.', fx: { danger: 0.05, data: 0.9, whales: 0.2 } },
    { id: 'ember', name: 'The Pilot Light', tone: 'good', stars: ['BROWN'], weight: 6, blurb: 'The star never properly lit. Crews keep their coats on, and speak of it fondly, as they would a shy cousin.', fx: { danger: -0.05, mood: 6, price: { FUEL: 0.25 } } },
    { id: 'longsupper', name: 'The Long Supper', tone: 'odd', stars: ['GIANT'], weight: 6, blurb: 'The star has eaten its inner worlds and is still swelling. Each year it misses the next one, passing crews sit down to supper.', fx: { mood: 8, data: 0.3, price: { FOOD: 0.15 } } },
    { id: 'hardlight', name: 'Hard Light', tone: 'good', stars: ['O', 'B', 'A'], weight: 6, blurb: 'Starlight here is strong enough to lean on. Old captains cross the system on a bedsheet and some string.', fx: { danger: 0.06, price: { FUEL: -0.3 } } },
    { id: 'tollgate', name: 'The Honest Tollgate', tone: 'good', weight: 2, blurb: 'An unstaffed tollgate with a tin for the money. In two hundred years the tin has never come up short.', fx: { danger: -0.15, mood: 5 } },
    { id: 'deadletters', name: 'Dead Letter Office', tone: 'good', weight: 2, blurb: 'Post for places that no longer answer collects here. Passing crews read the birthday cards aloud, on the day.', fx: { data: 0.2, mood: 9 } },
    { id: 'wrongstars', name: 'Wrong Stars', tone: 'odd', weight: 2, blurb: 'Charts drawn here show three stars that do not exist. Every chart shows the same three, whoever holds the pencil.', fx: { data: 0.7, mood: -4 } },
    { id: 'weeded', name: 'Nobody\'s Garden', tone: 'bad', stars: ['K', 'G', 'F'], weight: 2, blurb: 'Every living world here has been weeded. The weeds are stacked by height. No gardener has been seen.', fx: { danger: 0.15, mood: -6, price: { BIO: -0.35 }, site: 'garden' } },
    { id: 'minefield', name: 'The Unsigned Peace', tone: 'bad', weight: 3, blurb: 'The war ended when both sides lost the paperwork. The mines still ask for a password. It is a rude one.', fx: { danger: 0.28, price: { ALLOY: -0.2, MEDS: 0.15 } } },
    { id: 'doorway', name: 'The Door', tone: 'odd', weight: 2, blurb: 'A stone doorway forty kilometres tall, standing in open space. The step is worn in the middle.', fx: { data: 0.6, mood: -2, site: 'monolith' } },
    { id: 'kettlestop', name: 'Kettle Stop', tone: 'good', weight: 3, blurb: 'A moon here vents hot water at the right temperature for tea. Half the lanes in the region bend to pass it.', fx: { danger: -0.08, mood: 14, site: 'spring' } },
    { id: 'lightson', name: 'Lights Left On', tone: 'bad', weight: 2, blurb: 'Whole towns lit and heated, doors unlocked, beds made. The breakfast tables are laid for tomorrow.', fx: { danger: 0.1, data: 0.3, mood: -9, site: 'ghosttown' } },
    { id: 'whalefall', name: 'Whale Fall', tone: 'odd', weight: 2, blurb: 'A whale died here before there were charts. Lamps are strung between the ribs, and visitors keep their voices down.', fx: { data: 0.2, mood: 4, whales: 0.5, site: 'bones' } },
    { id: 'blindcorner', name: 'Blind Corner', tone: 'odd', weight: 3, blurb: 'Something in the dust makes every scanner read zero. Customs officers find the place remarkably law-abiding.', fx: { danger: 0.18, price: { SHINE: -0.3, RELIC: -0.2 } } },
  ];

  /** One line a surveyor would write home about. `data` is a flat bonus to the reading.
   *  @type {BodyTraitDef[]} */
  const BODY_TRAITS = [
    { id: 'glasstide', name: 'Glass Tides', types: ['molten'], data: 12, blurb: 'The seas set solid every night and shatter at sunrise.' },
    { id: 'ironrain', name: 'Iron Rain', types: ['molten'], data: 16, blurb: 'Iron boils on the day side and falls as rain on the other. Bring a serious umbrella.' },
    { id: 'slowsunset', name: 'Walkable Sunset', types: ['barren'], data: 8, blurb: 'The shadow line crawls. Keep a steady pace west and it is evening for as long as your boots last.' },
    { id: 'dustponds', name: 'Dust Ponds', types: ['barren'], data: 7, blurb: 'Fine dust lies in the craters as level as water. A dropped wrench goes under without a ripple.' },
    { id: 'singingdunes', name: 'Singing Dunes', types: ['desert'], data: 12, blurb: 'The dunes hum at dusk, one low note, and dogs lie down to listen.' },
    { id: 'stormglass', name: 'Storm Glass', types: ['desert'], data: 14, blurb: 'Lightning has fused the sand into branching glass, some of it nine storeys high.' },
    { id: 'duststorm', name: 'Season of Dust', types: ['desert'], data: 6, blurb: 'Every few years one storm covers the whole planet. It is a good time to catch up on reading.' },
    { id: 'bluemorning', name: 'Blue Morning', types: ['terran'], data: 5, blurb: 'From orbit the dawn is a thin blue thread. Crews stop talking when it comes up.' },
    { id: 'fifthseason', name: 'Five Seasons', types: ['terran'], data: 10, blurb: 'There is a fifth season between summer and autumn. It lasts nine days and nothing gets done in it.' },
    { id: 'upfalls', name: 'Upward Falls', types: ['terran', 'jungle', 'tundra'], data: 13, blurb: 'Wind at the great cliff blows the waterfall back over the top. The river has never reached the sea.' },
    { id: 'glowtide', name: 'Glowing Tides', types: ['ocean'], data: 14, blurb: 'The surf lights up wherever something touches it. At night you can watch the shoals think.' },
    { id: 'slowwave', name: 'The Slow Wave', types: ['ocean'], data: 18, blurb: 'One wave, two kilometres high, has been going round the planet for ever. Birds nest on it.' },
    { id: 'floatingforests', name: 'Floating Forests', types: ['jungle', 'gas'], data: 18, blurb: 'Whole forests drift on gas-filled roots. Every gale makes the map a liar.' },
    { id: 'politevines', name: 'Polite Vines', types: ['jungle'], data: 13, blurb: 'The vines draw aside for walkers and close behind them. It is best to keep walking.' },
    { id: 'thunderfruit', name: 'Thunder Fruit', types: ['jungle'], data: 10, blurb: 'Ripe fruit goes off like a cannon and plants itself a mile away. Visitors wear a cooking pot.' },
    { id: 'walkingstones', name: 'Walking Stones', types: ['tundra', 'desert'], data: 12, blurb: 'The boulders move about a metre a year, all toward the pole. The tracks go back a very long way.' },
    { id: 'warmmoss', name: 'Warm Moss', types: ['tundra'], data: 14, blurb: 'The moss runs at blood heat. On cold nights everything that lives here sleeps on it together.' },
    { id: 'lowaurora', name: 'Low Aurora', types: ['tundra', 'ice'], data: 11, blurb: 'The aurora hangs low enough to walk through. It smells of pennies and lifts your hair.' },
    { id: 'talkingice', name: 'Talking Ice', types: ['ice'], data: 13, blurb: 'The ice creaks in long sentences. A linguist came for a week and has asked for more socks.' },
    { id: 'saltfountains', name: 'Salt Fountains', types: ['ice'], data: 16, blurb: 'Geysers throw the buried sea into orbit, where it freezes and falls back as very slow snow.' },
    { id: 'acidlace', name: 'Acid Lace', types: ['toxic'], data: 12, blurb: 'The rain has eaten the mountains into lace. You can see daylight through a whole range.' },
    { id: 'kindaltitude', name: 'The Kind Altitude', types: ['toxic'], data: 11, blurb: 'Fifty kilometres up, the air is shirtsleeve warm. Everything below that is a mistake.' },
    { id: 'pencilcountry', name: 'Pencil Country', types: ['carbon'], data: 9, blurb: 'The ground is graphite. Go for a walk and you have drawn a map of it.' },
    { id: 'tarmirrors', name: 'Tar Mirrors', types: ['carbon'], data: 11, blurb: 'Lakes of tar, black and perfectly flat. Pilots have tried to land on the stars in them.' },
    { id: 'glassrain', name: 'Glass Rain', types: ['crystal'], data: 20, blurb: 'It rains glass here, sideways. The sheltered valleys are polished like the inside of a bottle.' },
    { id: 'chimingspires', name: 'Chiming Spires', types: ['crystal'], data: 17, blurb: 'The spires ring when a ship goes over. Some captains go the long way round to play a tune.' },
    { id: 'prismdawn', name: 'Prism Dawn', types: ['crystal'], data: 13, blurb: 'Sunrise comes in one colour at a time. Red takes an hour. Violet is worth getting up for.' },
    { id: 'oldstorm', name: 'The Landlady', types: ['gas'], data: 10, blurb: 'One storm has blown for longer than there have been clocks. Skimmer crews knock before going in.' },
    { id: 'skyreefs', name: 'Sky Reefs', types: ['gas'], data: 22, blurb: 'Living reefs float where the pressure suits them, pink on top, with small quick things sheltering below.' },
    { id: 'hexstorm', name: 'Six-Sided Storm', types: ['gas'], data: 15, blurb: 'A storm with six straight sides sits on the pole. The corners are sharp enough to steer by.' },
    { id: 'diamondhail', name: 'Diamond Hail', types: ['icegiant'], data: 18, blurb: 'It hails diamonds, mostly small. Probes come back sparkling and full of holes.' },
    { id: 'sideways', name: 'Sideways World', types: ['icegiant'], data: 9, blurb: 'It lies on its side and rolls round its star. Each pole gets a summer forty years long.' },
    { id: 'rockchapel', name: 'The Tumbling Chapel', types: ['belt'], data: 14, blurb: 'One rock has been hollowed into a chapel. It turns as it goes, so there are pews on every wall.' },
    { id: 'tiedrocks', name: 'Tied-Up Rocks', types: ['belt'], data: 11, blurb: 'Every rock over ten metres is roped to its neighbour. They are good knots, and all the same knot.' },
    { id: 'catdeck', name: 'The Cats\' Deck', types: ['station'], data: 6, blurb: 'Deck nine belongs to the cats. It says so in the station charter, under Rights of Way.' },
    { id: 'paintlayers', name: 'Forty Coats of Paint', types: ['station'], data: 5, blurb: 'Every owner repainted and none of them scraped. The corridors are a hand narrower than the plans.' },
    { id: 'heightmarks', name: 'Height Marks', types: ['station'], data: 8, blurb: 'Pencil marks on one door frame record eleven generations of children. The last few are quite recent.' },
    { id: 'warmfloors', name: 'Warm Floors', types: ['relic'], data: 24, blurb: 'The floors are kept at body heat. Survey crews take their boots off without being asked.' },
    { id: 'wrongdoors', name: 'Doors of the Wrong Size', types: ['relic'], data: 26, blurb: 'The doors are four metres tall and as wide as a loaf. The handles are at knee height.' },
    { id: 'countinglights', name: 'Counting Lights', types: ['relic'], data: 30, blurb: 'A row of lamps is counting down in base seven. It has a long way to go.' },
  ];

  /** Places to set down and walk about. `nest` is placed by the sim, never by weight.
   *  @type {Record<SiteId, SiteDef>} */
  const SITES = {
    ruin:        { name: 'Roofless halls',     icon: '⊓', weight: 10, types: ['barren', 'desert', 'terran', 'jungle', 'tundra', 'ice', 'toxic', 'carbon', 'crystal'], blurb: 'Loomkeeper work. The roof is gone, but the hooks along the wall are still in their rows.' },
    wreck:       { name: 'Quiet wreck',        icon: '⌿', weight: 10, types: ['molten', 'barren', 'desert', 'ocean', 'tundra', 'ice', 'toxic', 'carbon', 'belt'], blurb: 'A ship that came down here and stayed. Some of the mugs are still on their hooks.' },
    vault:       { name: 'Sealed vault',       icon: '◈', weight: 4,  types: ['barren', 'desert', 'tundra', 'ice', 'carbon', 'crystal', 'belt', 'relic'], blurb: 'One door, a metre thick, shut by people who expected to be back.' },
    cavern:      { name: 'Deep cavern',        icon: '∩', weight: 8,  types: ['molten', 'barren', 'desert', 'jungle', 'tundra', 'ice', 'toxic', 'carbon', 'crystal'], blurb: 'It goes further down than the lamp does, and the air coming up is warm.' },
    monolith:    { name: 'Standing monolith',  icon: '▮', weight: 4,  types: ['molten', 'barren', 'desert', 'tundra', 'ice', 'carbon', 'belt', 'relic'], blurb: 'Black, upright, taller than it was from orbit.' },
    spring:      { name: 'Warm spring',        icon: '≈', weight: 6,  types: ['desert', 'terran', 'ocean', 'jungle', 'tundra', 'ice'], blurb: 'Clean hot water and a flat rock to sit on. A towel hangs folded on a branch of driftwood.' },
    probe:       { name: 'Lost probe',         icon: '⊕', weight: 7,  types: ['molten', 'barren', 'desert', 'ocean', 'ice', 'toxic', 'gas', 'icegiant', 'belt'], blurb: 'Old, small and still taking readings. It has been trying to report them for some time.' },
    garden:      { name: 'Tended garden',      icon: '❀', weight: 4,  types: ['terran', 'ocean', 'jungle', 'tundra', 'station', 'relic'], blurb: 'Rows of something edible, freshly watered. From orbit there is no telling who by.' },
    beacon:      { name: 'Old beacon',         icon: '☼', weight: 6,  types: ['molten', 'barren', 'ice', 'crystal', 'gas', 'icegiant', 'belt', 'station'], blurb: 'A Guild lamp on a tall mast, built to be seen from the next star over.' },
    bones:       { name: 'Whale bones',        icon: '≡', weight: 4,  types: ['desert', 'ocean', 'tundra', 'ice', 'gas', 'icegiant', 'belt'], blurb: 'Ribs the length of a street. They hum when the wind or the traffic is right.' },
    hermit:      { name: 'Hermit\'s lamp',     icon: '♙', weight: 5,  types: ['barren', 'desert', 'terran', 'jungle', 'tundra', 'ice', 'toxic', 'icegiant', 'belt', 'station'], blurb: 'One window, one light, and a line of washing that has been out for some time.' },
    stones:      { name: 'Ring of stones',     icon: '∴', weight: 6,  types: ['barren', 'desert', 'terran', 'jungle', 'tundra', 'crystal'], blurb: 'Tall stones set in a circle, and the ground between them worn smooth by feet.' },
    ghosttown:   { name: 'Empty town',         icon: '⌂', weight: 5,  types: ['barren', 'desert', 'terran', 'ocean', 'tundra', 'ice', 'toxic', 'station'], blurb: 'Two streets and a school. The curtains are drawn and the front gates were latched with care.' },
    observatory: { name: 'Cold observatory',   icon: '◓', weight: 4,  types: ['barren', 'tundra', 'ice', 'gas', 'icegiant', 'belt', 'station', 'relic'], blurb: 'A dome, a cold stove, and a chair worn to the shape of one observer.' },
    nest:        { name: 'Fray nest',          icon: '※', weight: 0,  types: ['molten', 'barren', 'desert', 'terran', 'ocean', 'jungle', 'tundra', 'ice', 'toxic', 'carbon', 'crystal', 'gas', 'icegiant', 'belt', 'station', 'relic'], blurb: 'Grey thread wound round something that used to have a door. Inside, it is sorting.' },
  };

  /** Neighbourhoods of the galaxy. `danger` also decides how far out they lie.
   *  @type {SectorKindDef[]} */
  const SECTORS = [
    { id: 'core',      names: ['The Hearth', 'Old Concord', 'The Near Lanes', 'Lamplight Ward', 'The Home Weave'], hue: 205, danger: 0.02, blurb: 'Short lanes, full kettles, and a port you can see from the last one.' },
    { id: 'lanterns',  names: ['The Lanterns', 'Festival Lights', 'The Long Table', 'Lamplighters\' Round', 'Candle Street'], hue: 48, danger: 0.06, blurb: 'Every station hangs a light out for the next. On feast days you can read by them.' },
    { id: 'foundry',   names: ['Ember Belt', 'The Anvils', 'Night Shift', 'Slag Gardens', 'Nine Chimneys'], hue: 24, danger: 0.11, blurb: 'Smelters, slipways and sandwiches. There is always a shift just ending.' },
    { id: 'oldstream', names: ['The Elder Stream', 'Pilgrim Current', 'The Long Bones', 'Grandmother\'s River', 'The Slow Procession'], hue: 228, danger: 0.15, blurb: 'Old stars going the same way together, with old roads strung between them.' },
    { id: 'nebula',    names: ['The Veil', 'Lantern Shroud', 'The Milkglass', 'Whisper Bank', 'The Wash'], hue: 288, danger: 0.2, blurb: 'Bright gas and poor visibility. Ships here travel by bell and by manners.' },
    { id: 'bloom',     names: ['The Bloom', 'Greenhouse Row', 'The Allotments', 'Pollen Drift', 'The Unmown'], hue: 112, danger: 0.24, blurb: 'Life got in everywhere and was never asked to leave. Check your boots.' },
    { id: 'quiet',     names: ['The Quiet', 'Dust Pocket', 'The Hush', 'Small Hours', 'The Unanswered'], hue: 255, danger: 0.29, blurb: 'Thin stars, long gaps, and relays that have been ringing for years.' },
    { id: 'verge',     names: ['The Verge', 'The Hem', 'Last Kettle', 'Far Stitch', 'Coat-Tails'], hue: 168, danger: 0.34, blurb: 'The edge of the good charts. After this they are drawn in pencil.' },
    { id: 'shoals',    names: ['The Tantrum Stars', 'The Crackle', 'Broken Crockery', 'Tanglewater', 'The Grounds'], hue: 335, danger: 0.41, blurb: 'Flares, rubble and bad tempers. Local pilots are excellent, or were.' },
    { id: 'reach',     names: ['Severed Reach', 'The Gaps', 'Inkless Margin', 'The Cut', 'Knife Country'], hue: 8, danger: 0.48, blurb: 'Left off the maps on purpose. The people who live here noticed.' },
  ];

  /** Names. A port pattern may hold {B}, the name of the world it stands on.
   *  @type {{ sysA: string[], sysB: string[], sysC: string[], port: Record<PortKindId, string[]>, first: string[], last: string[], ships: string[], craft: string[], outlaw: string[], traits: Array<{ id: string, name: string, perk: string, fx: string }> }} */
  const NAMES = {
    sysA: ['Ka', 'Ve', 'Tau', 'Or', 'Ze', 'Mi', 'Al', 'Sa', 'Ny', 'Cor', 'Hal', 'Ery', 'Lum', 'Pra', 'Tho', 'Vel', 'Qua', 'Ish', 'Bel', 'Dra', 'Fen', 'Gly', 'Hex', 'Ila', 'Jun', 'Kel', 'Lyr', 'Mar', 'Nov', 'Oph', 'Per', 'Rho', 'Sol', 'Tev', 'Umb', 'Wis', 'Xan', 'Yse', 'Zou', 'Ash', 'Bri', 'Cae', 'Dov', 'Eld', 'Gwy', 'Hes', 'Imo', 'Osk', 'Pell', 'Tam'],
    sysB: ['ra', 'lin', 'dos', 'me', 'tha', 'ven', 'ki', 'ros', 'na', 'bel', 'dur', 'phi', 'gan', 'het', 'ille', 'mon', 'nex', 'ola', 'pis', 'qar', 'rin', 'sho', 'tis', 'une', 'vox', 'wen', 'xis', 'yll', 'zar', 'eth', 'aro', 'bry', 'dell', 'esk', 'fa', 'low', 'mere', 'osh', 'sund', 'wick'],
    sysC: ['', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', ' Prime', ' Reach', ' Drift', ' Verge', ' Anchorage', ' Halo', ' Spur', ' Deep', ' Cradle', ' Gate', ' Shoal', ' Minor', ' Crossing', ' Ford', ' Hollow', ' Lantern'],
    port: {
      capital: ['{B} Anchorage', 'Port {B}', '{B} High Harbour', 'Greater {B}', '{B} Assembly', 'Old {B} Town', '{B} Concourse', 'Seven Bridges, {B}', '{B} Exchange', 'Upper {B}', 'Charterhouse, {B}', '{B} Terminus', 'Lamplight City, {B}'],
      mine: ['{B} Diggings', 'Long Shaft, {B}', '{B} Number Two Shaft', 'Deep {B}', '{B} Pithead', 'Lucky Bucket, {B}', '{B} Workings', 'Low Seam, {B}', '{B} Quarry', 'Hard Hat Hill, {B}', 'Third Try, {B}', '{B} Rockworks', 'Mostly Gravel, {B}'],
      farm: ['{B} Allotments', 'Long Furrow, {B}', '{B} Orchards', 'Turnip Hill, {B}', '{B} Terraces', 'New Acre, {B}', '{B} Commons', 'Windbreak, {B}', '{B} Granary', 'Beanfield, {B}', 'Early Frost, {B}', '{B} Seed House', 'Plenty of Cabbage, {B}'],
      skimmer: ['{B} Skimworks', 'High Net, {B}', '{B} Cloudstead', 'The Ladle, {B}', '{B} Drift Rig', 'Weather Permitting, {B}', '{B} Upper Deck', 'Long Hose, {B}', '{B} Balloon Yard', 'Skyhook, {B}', '{B} Windward', 'No Floor, {B}'],
      refinery: ['{B} Boilerhouse', 'Blue Flame, {B}', '{B} Cracking Yard', 'Two Stacks, {B}', '{B} Fuelworks', 'The Still, {B}', '{B} Tank Farm', 'Long Wick, {B}', '{B} Pipeworks', 'Warm Side, {B}', '{B} Burner Row', 'No Smoking, {B}'],
      foundry: ['{B} Foundry', 'Red Door, {B}', '{B} Slipways', 'The Crucible, {B}', '{B} Ironworks', 'Drop Hammer, {B}', '{B} Rolling Mill', 'Bright Rivet, {B}', '{B} Forge Row', 'Shift Bell, {B}', '{B} Casting House', 'Mind Your Fingers, {B}'],
      lab: ['{B} Institute', 'White Corridor, {B}', '{B} Glasshouse', 'The Annexe, {B}', '{B} Research Wing', 'Second Opinion, {B}', '{B} Dispensary', 'Clean Room, {B}', '{B} College', 'Long Bench, {B}', '{B} Field Station', 'Please Wash Hands, {B}'],
      weavery: ['{B} Weavery', 'Loom Street, {B}', '{B} Dyeworks', 'Nine Looms, {B}', '{B} Spinning House', 'The Bobbin, {B}', '{B} Ropewalk', 'Good Wool, {B}', '{B} Cloth Hall', 'Indigo Steps, {B}', '{B} Mending Rooms', 'The Warm Coat, {B}'],
      waystation: ['{B} Halt', 'First Kettle, {B}', '{B} Rest', 'Half Way, {B}', '{B} Lodge', 'Six Beds, {B}', '{B} Crossing', 'Spare Room, {B}', '{B} Lay-by', 'Lamp and Ladle, {B}', '{B} Bunkhouse', 'Soup Until Late, {B}', 'The Other Shoe, {B}'],
      haven: ['{B} Backdoor', 'No Sign, {B}', 'Under {B}', 'Cousin\'s Place, {B}', '{B} Undercroft', 'Ask for Marta, {B}', '{B} Far Side', 'Quiet Berth, {B}', '{B} Lee', 'Unlisted, {B}', 'The Cupboard, {B}', 'Nobody Here, {B}', 'Definitely a Farm, {B}'],
    },
    first: [
      'Amara', 'Aiko', 'Anselm', 'Bashir', 'Beatriz', 'Bronwen', 'Chidi', 'Dagny', 'Dilnoza', 'Ebele', 'Eitan', 'Elif', 'Emeka', 'Farida', 'Fionn', 'Freya',
      'Gita', 'Goran', 'Hana', 'Hassan', 'Hinemoa', 'Ignacio', 'Imani', 'Ingrid', 'Isamu', 'Ivo', 'Jaspreet', 'Jelena', 'Joon', 'Kalani', 'Kamala', 'Katya',
      'Kofi', 'Kwame', 'Leilani', 'Linh', 'Lucjan', 'Mairead', 'Malik', 'Marisol', 'Mateo', 'Mehmet', 'Mei', 'Mirembe', 'Nadia', 'Niamh', 'Nikolai', 'Noor',
      'Nthabiseng', 'Oksana', 'Omar', 'Paloma', 'Parisa', 'Petra', 'Rafael', 'Ravi', 'Ruta', 'Sanjay', 'Saoirse', 'Sefa', 'Soledad', 'Soren', 'Tala', 'Tariq',
      'Thandiwe', 'Tomasz', 'Uma', 'Valdis', 'Wambui', 'Wen', 'Yael', 'Yusuf', 'Zanele', 'Pell', 'Brindle', 'Osk', 'Threnna', 'Quillon', 'Tamsin', 'Vesh',
    ],
    last: [
      'Abara', 'Achterberg', 'Adeyemi', 'Akintola', 'Andersdotter', 'Aoki', 'Ardelean', 'Baptiste', 'Barzani', 'Bjornstad', 'Botha', 'Caballero', 'Chaudhry', 'Chukwu', 'Costa', 'Dang',
      'Dlamini', 'Dragomir', 'Eklund', 'Etxeberria', 'Farrokhzad', 'Fernandes', 'Fujimoto', 'Gallagher', 'Georgiou', 'Ghosh', 'Gunnarsson', 'Haddad', 'Halvorsen', 'Hashemi', 'Hoang', 'Ibarra',
      'Iyer', 'Jankowski', 'Jimenez', 'Kaplan', 'Kapoor', 'Kariuki', 'Kekona', 'Kovacs', 'Lindqvist', 'Llewellyn', 'Macharia', 'Mahlangu', 'Marchetti', 'Mendoza', 'Mikhailova', 'Moreau',
      'Nakamura', 'Nasser', 'Ngata', 'Novak', 'Nwosu', 'Oduya', 'Okafor', 'Osei', 'Ozturk', 'Pacheco', 'Petrosyan', 'Pham', 'Quispe', 'Rahman', 'Rautio', 'Rosenthal',
      'Saarinen', 'Sandoval', 'Shapiro', 'Siddiqui', 'Tamihana', 'Tanaka', 'Tran', 'Tshabalala', 'Vasquez', 'Whitlock', 'Yilmaz', 'Zhou', 'Ninebridge', 'Lanternhill', 'Saltmarsh', 'Underlamp',
    ],
    ships: [
      'Stitch', 'Bobbin', 'Shuttle', 'Spindle', 'Thimble', 'Skein', 'Warp', 'Weft', 'Loom', 'Needle', 'Twine', 'Braid', 'Knot', 'Filament', 'Strand', 'Lace', 'Hem', 'Selvedge',
      'Gossamer', 'Tassel', 'Plait', 'Cord', 'Fiber', 'Mote', 'Glimmer', 'Ember', 'Wisp', 'Dart', 'Swift', 'Petrel', 'Tern', 'Wren', 'Finch', 'Starling', 'Kite', 'Comet',
      'Pebble', 'Acorn', 'Tucker', 'Parcel', 'Bundle', 'Satchel', 'Caddy', 'Crate', 'Briefcase', 'Lantern', 'Beacon', 'Pilgrim', 'Errand', 'Ferry', 'Button', 'Ribbon', 'Patchwork', 'Mitten',
      'Plover', 'Curlew', 'Wagtail', 'Kestrel', 'Sandpiper', 'Dunlin', 'Teacup', 'Matchbox', 'Latchkey', 'Postcard', 'Thermos', 'Umbrella', 'Bookmark', 'Doorstop', 'Marble', 'Clothespeg',
    ],
    craft: [
      'Mind the Gap', 'Second Breakfast', 'Nearly There', 'Not My Fault', 'Ask Again Later', 'The Good Scissors', 'Somebody Else\'s Turn', 'Paid in Full', 'Paid in Part', 'A Small Disagreement',
      'Tuesday', 'Gently Used', 'Terms and Conditions', 'Return to Sender', 'My Other Ship', 'Warranty Void', 'Reasonable Offer', 'Exact Change', 'Grandmother\'s Advice', 'Sorry I\'m Late',
      'The Long Way Round', 'Do Not Stack', 'This Side Up', 'Contents May Settle', 'Tea for Nine', 'Last One, Honest', 'Unsupervised', 'It Was Like That', 'Cheaper by Weight', 'No Refunds',
      'Probably Fine', 'Fine, Fine', 'Ample Parking', 'Wet Paint', 'Borrowed Ladder', 'The Spare Key', 'Out to Lunch', 'Back in Five Minutes', 'Lost Property', 'Lower Your Expectations',
      'Mostly Paid For', 'Modest Proposal', 'Early Bird', 'The Other Sock', 'Elbow Room', 'Cold Toast', 'Leftovers', 'Strongly Worded Letter', 'A Bit of String', 'Room for One More',
      'Who Packed This', 'Mutual Friend', 'Good Enough for Thursday', 'Please Knock', 'Quiet Carriage', 'Larger on Paper', 'Aunt Philomena', 'The Dog\'s Idea', 'Any Other Business', 'Bring a Coat',
    ],
    outlaw: [
      'the Polite', 'Two-Receipts', 'the Punctual', 'Cold-Supper', 'the Reasonable', 'Three-Umbrellas', 'the Upholsterer', 'Loose-Change', 'the Understudy', 'Borrowed-Boots',
      'the Unindicted', 'Wrong-Door', 'the Sincere', 'Last-Biscuit', 'the Beekeeper', 'Six-Locks', 'the Landlord', 'Quiet-Shoes', 'the Accountant', 'Ask-Nobody',
      'the Slightly Older', 'Short-Measure', 'the Well-Rested', 'Double-Booked', 'the Florist', 'Spare-Teeth', 'the Previously Dead', 'Half-Past', 'the Regrettable', 'No-Forwarding-Address',
    ],
    traits: [
      { id: 'haggler', name: 'Haggler', perk: 'Never pays the first price, including for soup.', fx: 'Trades 2% better, and pirates listen.' },
      { id: 'pathminder', name: 'Pathminder', perk: 'Knows the short way, and why most people avoid it.', fx: 'Flies 8% faster.' },
      { id: 'gunner', name: 'Gunner', perk: 'Steady hands, loud opinions, spotless guns.', fx: '+15% guns.' },
      { id: 'tinkerer', name: 'Tinkerer', perk: 'Cannot pass a loose panel without fetching a screwdriver.', fx: 'The hull mends slowly between ports.' },
      { id: 'storyteller', name: 'Storyteller', perk: 'Leaves every port with a friend and a better version of events.', fx: 'Friendships form 50% faster.' },
      { id: 'greenthumb', name: 'Green Thumb', perk: 'Has tomatoes in the airlock, and they are doing well.', fx: '+5% to uncertain choices.' },
      { id: 'nightowl', name: 'Night Owl', perk: 'Best company on the late watch. Allow time before breakfast.', fx: 'Surveys 15% faster.' },
      { id: 'worrier', name: 'Worrier', perk: 'Whatever it is, they have already packed for it.', fx: 'Slips away from trouble more easily.' },
    ],
  };

  /** Small friendly animals: pre + (sometimes mid) + post, so Pob + ble, Moth + wick.
   *  Moods and foods finish the sentences "It is ..." and "It eats ...".
   *  @type {{ pre: string[], mid: string[], post: string[], moods: string[], foods: string[] }} */
  const CRITTER = {
    pre: ['Pob', 'Moth', 'Fum', 'Wim', 'Snor', 'Tum', 'Nib', 'Bram', 'Dob', 'Gub', 'Hob', 'Mum', 'Pim', 'Quib', 'Thim', 'Tib', 'Bur', 'Umb', 'Wob', 'Yam', 'Crum', 'Grum', 'Plum', 'Dim', 'Num', 'Fen', 'Scram', 'Bim', 'Ollo', 'Zib'],
    mid: ['a', 'er', 'o', 'i', 'in', 'um', 'adoo', 'iffle', 'en', 'u', 'ery', 'olo'],
    post: ['ble', 'wick', 'kin', 'let', 'by', 'mump', 'bin', 'tuft', 'foot', 'pip', 'ling', 'noodle', 'berry', 'button', 'whisk', 'puff', 'loaf', 'moss', 'bean', 'sock', 'worth', 'dew', 'bert', 'nose', 'crumb', 'twig'],
    moods: [
      'suspicious of spoons', 'devoted to one particular boot', 'asleep, but listening', 'proud of a small stone', 'easily impressed by doors', 'in charge, apparently', 'fond of engines', 'offended by hats',
      'waiting for someone', 'very brave indoors', 'calm in a way that spreads', 'certain it is a cat', 'keen to help with the wiring', 'shy until Thursday', 'delighted by string', 'embarrassed about something',
      'working on a theory', 'homesick on rainy decks', 'polite to machinery', 'a poor judge of height', 'convinced there is a second moon', 'good with children and airlocks', 'quietly collecting buttons', 'happiest near the kettle',
    ],
    foods: [
      'burnt toast, exclusively', 'the corners of maps', 'warm gravel', 'one pea at a time', 'moss, but only the good moss', 'soup steam', 'pencil shavings', 'whatever you are having',
      'cold tea', 'orange peel', 'candle ends', 'lint of any colour', 'biscuits it has hidden before', 'static electricity', 'very old cheese', 'turnip tops',
      'starlight, with salt', 'the crusts', 'frost off the windows', 'dried apple rings', 'expired ration bars', 'copper filings', 'jam, straight from the lid', 'nothing anyone has ever seen',
    ],
  };

  return { EPOCHS, FRAGMENTS, CAST, STARS, SOL, SYS_TRAITS, BODY_TRAITS, SITES, SECTORS, NAMES, CRITTER };
})();
