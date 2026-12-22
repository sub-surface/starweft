/* STARWEFT types. Declarations only: nothing here ships logic, nothing is built.
   Check with:  npx -y -p typescript@5 tsc -p jsconfig.json
   Every js/*.js file is a classic script that declares ONE top-level const module
   (U, D, Atlas, Gen, Eco, ...). Classic scripts share the global lexical scope, so
   tsc infers each module's API across files with no imports and no emit. */

// ---------------------------------------------------------------- identifiers

type GoodId = 'ORE' | 'GAS' | 'BIO' | 'CRYSTAL' | 'ALLOY' | 'FUEL' | 'FOOD' | 'CLOTH' | 'MEDS' | 'TECH' | 'RELIC' | 'SHINE';
type Hold = Partial<Record<GoodId, number>>;
/** The three ways to play. Every system that grants progress names one. */
type Strand = 'trade' | 'explore' | 'combat';
type FactionId = 'free' | 'helix' | 'mariners' | 'vigil' | 'synod' | 'severed' | 'farspun';
type StarId = 'M' | 'K' | 'G' | 'F' | 'A' | 'B' | 'O' | 'GIANT' | 'DWARF' | 'NEUTRON' | 'HOLE' | 'PROTO' | 'CARBON' | 'BROWN';
type BodyTypeId = 'molten' | 'barren' | 'desert' | 'terran' | 'ocean' | 'jungle' | 'tundra' | 'ice' | 'toxic' | 'carbon' | 'crystal' | 'gas' | 'icegiant' | 'belt' | 'station' | 'relic';
type PortKindId = 'capital' | 'mine' | 'farm' | 'skimmer' | 'refinery' | 'foundry' | 'lab' | 'weavery' | 'waystation' | 'haven';
type HullId = 'sparrow' | 'courier' | 'freighter' | 'liner' | 'superhauler' | 'pathfinder' | 'surveyor' | 'corvette' | 'lancer';
type ModuleId = 'torch' | 'racks' | 'lattice' | 'lance' | 'flak' | 'array' | 'berths' | 'falsehold' | 'medbay' | 'decoys' | 'ramscoop' | 'kitchen';
type WorkId = 'depot' | 'refinery' | 'garden' | 'relay' | 'yard' | 'bastion' | 'teahouse';
type ArchetypeId = 'courier' | 'cartographer' | 'stationwright' | 'envoy' | 'warden';
type PressureId = 'guided' | 'standard' | 'severe';
type SiteId = 'ruin' | 'wreck' | 'vault' | 'cavern' | 'monolith' | 'spring' | 'probe' | 'garden' | 'beacon' | 'bones' | 'hermit' | 'stones' | 'ghosttown' | 'observatory' | 'nest';
type FoeId = 'corsair' | 'raider' | 'reaver' | 'privateer' | 'cutter' | 'frayling' | 'weaver' | 'selvage';
type JobKind = 'haul' | 'relief' | 'passage' | 'survey' | 'recover' | 'bounty' | 'purge';
type CraftKind = 'hauler' | 'patrol' | 'pirate' | 'pilgrim' | 'colonist' | 'captain' | 'whale' | 'frayling';
type NpcRole = 'cast' | 'contact' | 'captain' | 'outlaw' | 'crew';
type Tone = 'good' | 'bad' | 'odd';

/** Anything carrying a serializable random stream. State is one. */
interface Rng { rng: number; }

// ------------------------------------------------------------------ modifiers

/** Every modifier in the game is one of these keys. Archetypes, pressure,
 *  conditions, astrolabe nodes and charters are all just sources of `Mods`;
 *  Paths.mod(state, key) is the only place they are summed. Fractions are
 *  additive (+0.25 = +25%). Keys marked (rule) are switches: 0 = off. */
interface ModTable {
  cargo: number; speed: number; spread: number; sell: number; depth: number;
  survey: number; dataValue: number; odds: number; surveyXp: number;
  guns: number; shield: number; hull: number; orders: number; salvage: number; bounty: number;
  jobPay: number; jobTime: number; jobSlots: number; rep: number; mood: number; cheer: number;
  workCost: number; shipCost: number; repair: number; startCredits: number;
  pirates: number; events: number; volatility: number; fraySpeed: number; frayStart: number; passengers: number;
  slack: number; remotePrices: number; loops: number; autoSurvey: number; patrol: number; smartLoop: number; weaveLanes: number; deepEar: number; // (rule)
  ghostManifest: number; shortageSense: number; livingCargo: number; backhaul: number; breadcrumbs: number; quietWake: number; firstFruits: number; // (rule)
  scabwork: number; openHand: number; firstLight: number; longWatch: number; guildGrace: number; fifthSeal: number; mutualSpares: number; smallTable: number; // (rule)
  imprint: number; chain: number; reciprocal: number; loomlight: number; bulwark: number; // (rule)
}
type ModKey = keyof ModTable;
type Mods = Partial<ModTable>;

// ------------------------------------------------------------------- registry

interface GoodDef { name: string; icon: string; base: number; cls: 'raw' | 'made' | 'fine' | 'rare'; hue: number; desc: string; illegal?: FactionId[]; }
interface HullDef {
  name: string; line: Strand; cargo: number; speed: number; hp: number; guns: number; shield: number; survey: number; berths: number;
  slots: number; cost: number; fuel: number; rank: [Strand, number]; desc: string;
}
interface ModuleDef { name: string; icon: string; cost: number; strand: Strand; desc: string; add: Partial<Record<'cargo' | 'speedPct' | 'hp' | 'guns' | 'shield' | 'survey' | 'berths' | 'escape' | 'mend' | 'hide' | 'charm', number>>; }
interface WorkDef { name: string; icon: string; cost: number; alloy: number; desc: string; }
interface FactionDef { name: string; short: string; hue: number; creed: string; desc: string; likes: GoodId[]; }
interface StarDef { name: string; weight: number; tint: string; size: number; heat: number; bodies: [number, number]; danger: number; desc: string; }
interface BodyTypeDef { name: string; weight: number; band: Array<'hot' | 'warm' | 'cold'>; size: [number, number]; palette: string[]; hab: number; life: number; goods: GoodId[]; desc: string; }
interface PortKindDef { name: string; icon: string; makes: Hold; eats: Hold; pop: [number, number]; desc: string; }
interface ArchetypeDef { name: string; icon: string; strand: Strand; bend: string; liability: string; hull: HullId; credits: number; cargo: Hold; mods: Mods; first: string; }
interface PressureDef { name: string; desc: string; mods: Mods; slack: number; score: number; }
interface ConditionDef { name: string; icon: string; tone: Tone; desc: string; mods: Mods; score: number; }
interface NodeDef { name: string; strand: Strand; ring: 1 | 2 | 3 | 4; slot: 0 | 1; cost: number; desc: string; mods: Mods; }
interface CharterDef { name: string; strand: Strand | 'any'; line: string; catch: string; mods: Mods; }
interface FoeDef { name: string; hp: number; guns: number; shield: number; speed: number; kind: 'pirate' | 'law' | 'fray'; intents: Partial<Record<IntentId, number>>; loot: number; xp: number; desc: string; }

/** A knot: one goal. Campaign acts ask for N knots from a set; Free Play shows
 *  the same definitions as open-ended ambitions. `stat` reads State.stats. */
interface KnotDef { id: string; /** counts from the start of the run, not the act */ total?: boolean; act: 1 | 2 | 3; strand: Strand; name: string; stat: StatKey; goal: number; line: string; }
interface ActDef { id: number; name: string; scale: string; need: number; line: string; }

// ------------------------------------------------------- content: worlds & text

interface SysTraitDef { id: string; name: string; blurb: string; tone: Tone; stars?: StarId[]; weight: number; fx: { danger?: number; data?: number; mood?: number; price?: Hold; whales?: number; site?: SiteId; }; }
interface BodyTraitDef { id: string; name: string; blurb: string; types: BodyTypeId[]; data: number; }
interface SiteDef { name: string; icon: string; types: BodyTypeId[]; weight: number; blurb: string; }
interface SectorKindDef { id: string; names: string[]; hue: number; danger: number; blurb: string; }

/** Consequences of a choice. Applied only by World.apply(), which also renders
 *  them to human-readable result lines, so text and effect cannot disagree. */
interface Fx {
  credits?: number;                // flat
  creditsPct?: number;             // fraction of current credits, e.g. -0.08
  hp?: number;                     // fraction of max hull on the acting ship, e.g. -0.2
  data?: number;                   // survey data to the acting ship
  insight?: number;                // astrolabe points
  give?: Hold;                     // into the hold, clamped to free space
  take?: Hold;                     // also a requirement: choice is locked without it
  rep?: Partial<Record<FactionId, number>>;
  mood?: number;                   // port here (or every port in the system)
  bond?: number;                   // with the speaking npc
  xp?: Partial<Record<Strand, number>>;
  fray?: number;                   // this system's fray level
  danger?: number;                 // this system's danger, 0..1 scale
  reveal?: number;                 // chart N nearest unseen systems
  fragment?: true;                 // next lore fragment
  critter?: true;                  // befriend this world's creature (or a stray)
  flag?: string;                   // state.flags[flag] = tick
  battle?: FoeId;                  // fight begins when the vignette closes
  job?: JobKind;                   // a job of this kind is offered here
  event?: string;                  // start a WorldEventDef by id, here
  delay?: number;                  // the ship is held for N ticks
}
interface Outcome { text: string; fx?: Fx; }
interface Choice {
  label: string;
  /** Extra requirements beyond fx.take. */
  need?: { credits?: number; hull?: HullId; guns?: number; rep?: Partial<Record<FactionId, number>>; pet?: boolean; };
  /** Base chance 0..1. Omit for a certain outcome. Skill adds +6% per rank. */
  odds?: number; skill?: Strand;
  ok: Outcome; bad?: Outcome;
}
type VignetteWhere = 'arrive' | 'lane' | 'port' | 'orbit' | `site:${SiteId}` | 'letter';
interface VignetteDef {
  id: string; title: string; where: VignetteWhere; weight: number;
  /** ticks before it may repeat; omit = once per run */
  again?: number;
  /** cast id, or a role to draw a procedural portrait for */
  who?: string;
  tone?: Tone;
  /** {SYS} {BODY} {PORT} {SHIP} {CAPTAIN} {WHO} {FACTION} {GOOD} {FRAY} {PET} are substituted. */
  text: string;
  choices: Choice[];
  /** Pure predicate over read-only state. */
  when?: (s: State, ctx: Ctx) => boolean;
}
/** Where something is happening. -1 / null when not applicable. */
interface Ctx { sys: number; body: number; ship: number; npc: string | null; site: number; good?: GoodId; }

type EventAim = 'port' | `port:${PortKindId}` | 'port:unhappy' | 'port:happy' | 'sys' | 'sys:danger' | 'sys:empty' | 'sys:giant' | 'sys:border' | 'sector' | 'galaxy';
interface WorldEventDef {
  id: string; name: string; icon: string; tone: Tone; weight: number; target: EventAim; dur: [number, number]; again: number;
  headline: string; body: string; end: string;
  fx: {
    eq?: Hold;                     // shifts a market's resting fullness: -0.4 = scarcer, dearer
    mood?: number;                 // mood per 10 ticks
    danger?: number; speed?: number; closed?: boolean; data?: number;
    spawn?: { kind: CraftKind; n: number }; job?: JobKind;
    onEnd?: 'nova' | 'found' | 'flip' | 'boom' | 'calm';
  };
  when?: (s: State) => boolean;
}
type LineTopic = 'greet' | 'greetFriend' | 'greetFoe' | 'gossipPrice' | 'gossipDanger' | 'gossipFray' | 'gossipSite' | 'gossipNothing' | 'honk' | 'bye' | 'fightStart' | 'fightWin' | 'fightLose' | 'pet';
interface CastDef { id: string; name: string; role: string; faction: FactionId; pronoun: 'she' | 'he' | 'they' | 'it'; line: string; }
interface FragmentDef { id: string; epoch: string; title: string; text: string; }
interface EndingDef { id: 'bridge' | 'carry' | 'mend'; name: string; ask: string; need: Strand; text: Record<Strand, string>; after: string; }

// ---------------------------------------------------------------- world state

interface Critter { seed: number; name: string; mood: string; food: string; }
interface Site { kind: SiteId; name: string; done: boolean; }
interface Port {
  name: string; kind: PortKindId; pop: number; mood: number; founded: number;
  stock: Record<GoodId, number>; cap: Record<GoodId, number>;
  /** resting fullness per good, 0..1. Derived at generation from kind; events bend it. */
  eq: Record<GoodId, number>;
  works: WorkId[]; mine: WorkId[];
  /** times the player has traded or delivered here */
  trades: number;
  /** last prices the player saw here, and when. */
  seen: { t: number; price: Partial<Record<GoodId, number>> } | null;
  silent: boolean;
}
interface WorldBody {
  id: number; name: string; type: BodyTypeId; orbit: number; angle: number; period: number; radius: number; temp: number; seed: number;
  ring: boolean; moons: number; trait: string | null; life: Critter | null; sites: Site[]; port: Port | null;
  scan: 0 | 1; named?: boolean;
}
interface Sys {
  id: number; name: string; x: number; y: number; star: StarId; star2: StarId | null; seed: number; sector: number; links: number[];
  trait: string | null; note: string; owner: FactionId; danger: number; fray: number;
  /** 0 unseen, 1 detected, 2 visited, 3 every body surveyed */
  known: 0 | 1 | 2 | 3;
  bodies: WorldBody[]; wonder: boolean;
  /** fights the player has won here */
  wins: number;
}
interface Sector { id: number; name: string; kind: string; hue: number; x: number; y: number; systems: number[]; }
interface Lane { a: number; b: number; len: number; /** player-woven */ woven?: boolean; flow: number; crumbs?: boolean; }

type Leg = { kind: 'hop'; from: number; to: number; t: number; dur: number } | { kind: 'lane'; from: number; to: number; t: number; dur: number };
interface LoopStop { body: number; buy: GoodId | null; }
type Order =
  | { kind: 'loop'; stops: LoopStop[]; i: number; trips: number; profit: number; paused?: string }
  | { kind: 'survey'; }
  | { kind: 'patrol'; sys: number; until?: number }
  | { kind: 'land'; body: number; site: number }
  | { kind: 'scan'; body: number };
interface Ship {
  id: number; name: string; hull: HullId; hue: number; captain: Captain; sys: number;
  /** body docked at / orbiting, or -1 while travelling */
  at: number;
  leg: Leg | null; path: number[]; dest: number;
  cargo: Hold; basis: Partial<Record<GoodId, number>>;
  /** units bought at each port, and what they cost: a port never pays a profit on its own goods, or counts them as a delivery */
  src: Partial<Record<GoodId, Record<string, [units: number, paid: number]>>>; pax: Passenger[]; data: number;
  hp: number; mods: ModuleId[]; order: Order | null;
  /** ticks left on a survey/hold in progress */
  busy: number; task: 'survey' | 'hold' | null;
  born: number; trips: number; earned: number; wins: number;
  /** trade profit made since docking */
  visit: number;
}
interface Captain { name: string; seed: number; trait: string; pronoun: 'she' | 'he' | 'they'; }
interface Passenger { job: number; name: string; to: number; }

interface Craft {
  id: number; kind: CraftKind; faction: FactionId; name: string; npc: string | null; foe: FoeId | null;
  sys: number; leg: Leg | null; path: number[]; dest: number; wait: number; good: GoodId | null; n: number; hp: number; hue: number;
  /** leaves after this tick */
  until?: number;
}
interface Npc {
  id: string; name: string; pronoun: 'she' | 'he' | 'they' | 'it'; role: NpcRole; faction: FactionId; trait: string; seed: number;
  bond: number; met: number; alive: boolean; home: number; craft: number;
  memory: Array<{ t: number; text: string }>;
}
interface Job {
  id: number; kind: JobKind; strand: Strand; title: string; brief: string; from: number; npc: string | null; faction: FactionId;
  /** body id for deliveries/passages/recovers, system id for survey/bounty/purge */
  target: number; good: GoodId | null; need: number; done: number; craft: number;
  /** lanes between the nearest known supply (or issuer) and the target */
  hops: number;
  pay: number; rep: number; made: number; ttl: number; due: number; pledged: boolean;
  state: 'offer' | 'active' | 'kept' | 'broken' | 'gone';
}
interface ActiveEvent { id: number; def: string; sys: number; body: number; sector: number; from: number; until: number; }
interface NewsItem { t: number; kind: 'world' | 'you' | 'trade' | 'fray' | 'people'; tone: Tone; text: string; sys: number; }

// --------------------------------------------------------------------- battle

type CommandId = 'fire' | 'brace' | 'evade' | 'patch' | 'jettison' | 'hail' | 'run';
type IntentId = 'fire' | 'heavy' | 'board' | 'guard' | 'mend' | 'call' | 'flee';
interface Battle {
  foe: FoeId; name: string; npc: string | null; craft: number; faction: FactionId; sys: number; ships: number[]; why: string;
  round: number; me: { shield: number; escape: number; patches: number; hails: number };
  them: { hp: number; max: number; shield: number; guns: number; intent: IntentId; n: number; charged: boolean };
  log: string[]; over: null | 'won' | 'lost' | 'fled' | 'truce' | 'gone'; loot: string[];
  /** a nest fight changes the system's fray on victory */
  nest?: boolean;
  /** a wave of the storm: whatever survives the fight hits the bridge */
  wave?: boolean;
}

// -------------------------------------------------------------------- pending

/** Modal decisions. The clock never runs while one is waiting. */
type Pending =
  | { kind: 'vignette'; def: string; ctx: Ctx; result?: { text: string; lines: string[]; good: boolean } }
  | { kind: 'battle'; battle: Battle }
  | { kind: 'charter'; options: string[]; why: string }
  | { kind: 'act'; act: number }
  | { kind: 'ending' }
  | { kind: 'over' };

// ------------------------------------------------------------------ run state

type StatKey =
  | 'profit' | 'sold' | 'loopTrips' | 'jobsKept' | 'jobsBroken' | 'portsTraded' | 'happyPorts' | 'joyPorts' | 'works' | 'relieved'
  | 'surveyed' | 'charted' | 'landings' | 'relics' | 'wonders' | 'sectors' | 'fragments' | 'woven'
  | 'battles' | 'bounties' | 'purged' | 'cleansed' | 'weavers' | 'safeSystems' | 'shipsLost';

interface Launch {
  mode: 'campaign' | 'free' | 'daily'; seed: string; archetype: ArchetypeId; pressure: PressureId;
  size: 'small' | 'medium' | 'large' | 'vast'; shape: 'spiral' | 'ring' | 'clusters' | 'disc'; home: 'sol' | 'wild';
  conditions: string[]; fray: boolean; tutorial: boolean;
  shipName: string; hue: number;
}
interface FrayState { on: boolean; name: string; temper: string; origin: number; wake: number; next: { from: number; to: number; at: number; /** the player has heard */ told: boolean } | null; woken: boolean; peak: number; }
interface StoryState {
  /** 0 = the Wake (tutorial), 1..3 acts, 4 = the Lattice, 5 = afterwards / free play */
  act: number; step: number; actStart: number; knots: string[]; base: Partial<Record<StatKey, number>>;
  /** act 4: the three pieces of the bridge, and the Unravelling */
  lattice: number; pieces: Record<Strand, number>; storm: { from: number; until: number; hold: number } | null;
  ending: null | 'bridge' | 'carry' | 'mend';
}
interface State {
  v: number; launch: Launch; rng: number; t: number; nextId: number;
  credits: number; slack: number; insight: number; score: number; streak: number;
  home: number;
  sectors: Sector[]; systems: Sys[]; lanes: Lane[]; ports: number[];
  ships: Ship[]; crafts: Craft[]; npcs: Record<string, Npc>; jobs: Job[]; events: ActiveEvent[]; news: NewsItem[];
  rep: Record<FactionId, number>; xp: Record<Strand, number>; nodes: string[]; charters: string[];
  stats: Record<StatKey, number>; flags: Record<string, number>; seen: Record<string, number>;
  pets: Critter[]; pet: number;
  fray: FrayState; story: StoryState; pending: Pending[];
  /** woven at every delivery, survey and victory: [strand index, hue, weight] */
  tapestry: Array<[number, number, number]>;
  over: null | { won: boolean; cause: string; text: string; t: number };
}

type Result = { ok: true; msg?: string; say?: { npc: string; text: string } } | { ok: false; msg: string };

/** Persistent across runs. Wider, never stronger. */
interface Chronicle {
  v: number; runs: Array<{ seed: string; mode: string; archetype: ArchetypeId; pressure: PressureId; t: number; score: number; won: boolean; cause: string; ending: string | null; ship: string; date: string; tapestry: Array<[number, number, number]> }>;
  endings: string[]; critters: Critter[]; fragments: string[]; daily: Record<string, number>; tutorialDone: boolean;
}
interface Prefs { music: number; sfx: number; scale: number; contrast: boolean; motion: boolean; /** pause when the chosen ship arrives */ arrive: boolean; /** write out what the sounds say */ captions: boolean; }

// ---------------------------------------------------------- presentation seams

/** Sim -> UI notifications. The sim never touches the DOM; Game.on() wires this. */
type Cue = 'click' | 'deny' | 'buy' | 'sell' | 'depart' | 'arrive' | 'survey' | 'discover' | 'job' | 'kept' | 'broken' | 'fight' | 'hit' | 'shield' | 'win' | 'lose' | 'alarm' | 'fray' | 'news' | 'rank' | 'knot' | 'charter' | 'honk' | 'pet' | 'build' | 'whale' | 'open' | 'close';
interface Signal { cue?: Cue; toast?: string; tone?: Tone; at?: number; }

/** js/art.js: pure drawing. Every function draws into a caller-owned context. */
interface ArtApi {
  /** Cached rotating planet. `spin` in turns (0..1), `light` = angle to the star in radians. */
  planet(ctx: CanvasRenderingContext2D, body: WorldBody, x: number, y: number, r: number, spin: number, light: number, opts?: { lights?: number; fray?: number }): void;
  star(ctx: CanvasRenderingContext2D, star: StarId, x: number, y: number, r: number, now: number, still?: boolean): void;
  ship(ctx: CanvasRenderingContext2D, hull: HullId, x: number, y: number, size: number, angle: number, hue: number, now: number, thrust?: number): void;
  craft(ctx: CanvasRenderingContext2D, kind: CraftKind, x: number, y: number, size: number, angle: number, hue: number, now: number): void;
  critter(ctx: CanvasRenderingContext2D, c: Critter, x: number, y: number, size: number, now: number): void;
  portrait(canvas: HTMLCanvasElement, who: { cast?: string; seed: number; faction: FactionId }, now: number): void;
  site(ctx: CanvasRenderingContext2D, kind: SiteId, x: number, y: number, size: number, seed: number, now: number): void;
  tapestry(canvas: HTMLCanvasElement, rows: State['tapestry'], seed: number): void;
  postcard(canvas: HTMLCanvasElement, body: WorldBody, sys: Sys, caption: string, stamp: string): void;
  /** Soft nebula wash for a sector, returned as a cached offscreen canvas. */
  nebula(seed: number, hue: number, size: number): HTMLCanvasElement;
  clear(): void;
}
/** js/sound.js: WebAudio synthesis only, no assets. Safe no-op without AudioContext. */
interface SoundApi {
  unlock(): void;
  cue(name: Cue): void;
  /** What a sound says, in words. Empty for the ones that only answer a press. */
  words(name: Cue): string;
  /** Called a few times a second; the score follows deterministic game state. */
  mood(m: { scale: 'galaxy' | 'system' | 'planet'; fray: number; battle: boolean; joy: number; paused: boolean; seed: number }): void;
  volume(music: number, sfx: number): void;
}

/** What the player is pointing at. */
type MapHit = { kind: 'sys' | 'body' | 'ship' | 'craft'; id: number };
type LayerId = 'none' | 'price' | 'fray' | 'owner' | 'danger';
/** What the player is looking at. Owned by main.js; never part of a run's State. */
interface View {
  level: 'galaxy' | 'system' | 'world';
  /** focused system, and focused world (-1 = none) */
  sys: number; body: number;
  /** selected ship id, or -1 */
  ship: number;
  hover: MapHit | null;
  layer: LayerId; good: GoodId | null;
  /** choosing a second system to weave a lane to, from this one; -1 = not weaving */
  weave: number;
  /** a body the interface wants noticed (tutorial, "show me"), or -1 */
  beacon: number;
}
/** js/chart.js: the map. Draws state, answers "what is under the pointer". Never mutates State. */
interface ChartApi {
  init(canvas: HTMLCanvasElement): void;
  resize(): void;
  /** `frac` = 0..1 progress into the next tick, for smooth motion. */
  draw(s: State, v: View, now: number, frac: number, opts: { motion: boolean; contrast: boolean }): void;
  /** What is under a point, in CSS pixels from the canvas corner. Touch passes a larger slop. */
  pick(x: number, y: number, slop?: number): MapHit | null;
  pan(dx: number, dy: number): void;
  /** Zoom about a point. Returns 'in' / 'out' when the gesture asks to change level. */
  zoom(factor: number, x: number, y: number): 'in' | 'out' | null;
  /** Glide the camera to the view's focus. `reset` also restores the default zoom. */
  focus(s: State, v: View, reset?: boolean): void;
  /** Space covered by panels, so the focus lands in what is left. CSS pixels. */
  insets(i: { left: number; right: number; top: number; bottom: number }): void;
  /** Where something is on screen right now, or null when out of view. */
  screen(p: MapHit): { x: number; y: number; r: number } | null;
  /** A short flourish at a system (arrival, sale, discovery...). */
  ping(sys: number, tone: Tone): void;
}
