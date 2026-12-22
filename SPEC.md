# STARWEFT product spec

This file says what STARWEFT is. [CLAUDE.md](CLAUDE.md) says how it is built.

Numbers here come from the code, and the constant is named so you can check it.
`D` is `js/data.js`. If a number here and the code disagree, the code is what
players get: fix this file, or fix the code on purpose.

Time runs in ticks. One tick is 400 ms at speed 1 (`D.TICK_MS`). The other speeds
are 3 and 9 times as fast (`D.SPEEDS`). Ten ticks are one day (`D.TICKS_PER_DAY`).

## 1. What the game is

The lanes between the stars were cut four centuries ago. People still live at both
ends. You fly WEFT-7, a small working ship from a Courier Guild that ran out of
couriers, with one unfinished round on the board. You trade between worlds, chart
what is past them, and stand guard over them. Something called the Fray is coming
the other way along the same lanes.

A run is one continuous galaxy with one map, one fleet and one clock. The clock
stops whenever the game asks you something. Three ways of playing, called strands,
run through everything: **trade**, **explore** and **combat**. Each earns its own
ranks and has its own answer to the Fray. The aim is that any one of them can carry
a whole run.

## 2. A campaign run

| Act (`D.ACTS`) | Scope | What moves it on |
|---|---|---|
| 0 The Wake | home system | finish or skip the tutorial |
| 1 Ignition | your sector | tie 3 of 9 knots |
| 2 Reach | many sectors | tie 4 of 12 knots |
| 3 Commit | the galaxy | tie 4 of 12 knots |
| 4 The Lattice | one place | build the Starbridge, then hold it |
| 5 After | everywhere | nothing; you can keep playing |

**The Wake** has 13 steps (`Story.STEPS`): look at home, fetch ore, sell it, keep a
contract, survey a world, land, answer a raider, set a trade loop, choose a charter.
Each step checks the state of the world, not which button was pressed. It can be
skipped, and it lets go by itself after 2,400 ticks or 4,000 credits of profit
(`D.TUNE.wakeTicks`, `D.TUNE.wakeProfit`), so nobody can farm it while the Fray waits.
The first ore run always pays. The teacher is a recording of the last Guildmaster, Ode.

**Knots** are goals (`D.KNOTS`, 33 in all). Each act offers some for every strand,
and any mix counts. A knot gives 1 insight. Most count from the start of the act.
Those that describe the present, such as happy ports (`D.LEVEL_STATS`), do not.

**The Lattice** is a wonder that is in every galaxy. In act 4 you build the
Starbridge there. It has three pieces, and each needs 100 (`D.BRIDGE.need`):

| Piece | Strand | Fed by (`D.BRIDGE`) |
|---|---|---|
| The Span | trade | alloy 0.8 and tech 1.6 a unit |
| The Pattern | explore | relics 12, insight 14, every world surveyed 2 |
| The Watch | combat | cloth 1.1 a unit, every nest cleared 20, any other fight won 6 |

What a full piece cannot use goes to the neediest other piece at 60%, so one strand
can finish all three.

**The storm** starts when you raise the bridge, and lasts 480 ticks (`Story.STORM`).
The hold starts at 100 and drains. Guns at the Lattice slow the drain by up to 42%,
friends by up to 35% and Works by up to 15%. Four waves arrive: a Frayling knot, two
Unweavers and the Selvage. A wave needs an armed ship there to meet it, or it costs
12 hold, 20 for the last. Winning gives hold back. So does more cargo and insight.

**Three endings** (`Stories.ENDINGS`), each written three ways for the strand that
led the run:

- **Bridge**: open the way to another galaxy. Needs explore.
- **Carry**: send the Starbridge out as a ship with whoever wants to go. Needs trade.
- **Mend**: spend it here, stitch the Fray shut, and close the far door. Needs combat.

An ending is open if its strand leads the run or has reached rank 3. After any of
them you may keep playing in act 5.

**Three ways to lose:**

- the Fray in the home system reaches 100;
- your last ship is lost and you have no slack left;
- the hold reaches 0 in the storm.

Losing a ship loses its cargo. The crew always survive. **Slack** is how often the
Guild will bail you out: 4 on Guided, 2 on Standard, 0 on Severe (`D.PRESSURES`).
One slack replaces a lost last ship with a Sparrow. One slack also buys 700 credits
when you have fewer than 250.

## 3. The Fray

The Fray is the one adversary. It has one of 10 names and one of 4 tempers
(`Fray.TEMPERS`): methodical, patient, hungry or homesick. The temper decides where
it goes and how fast.

- It wakes 1,500 ticks into act 1 (`D.TUNE.frayWake`), or within 150 ticks of act 2.
  Severe and some conditions change the first number.
- Each system has a level from 0 to 100. At 30 a nest forms. From 60 it can spread.
- It picks its next target early. You hear which, and when, in the last 12 days
  (`D.TUNE.frayWarn`), or at once with Deep Ear or a Relay you raised, or when somebody
  in a port tells you. If the source has been pushed under 45 by then, it does not
  cross.
- If it is ever cleared from every system before act 4, it goes quiet and wakes later
  somewhere else.
- From 35 it can stop ships that enter. At 100 the ports go silent.
- It moves faster in later acts and fastest in the storm.

Every strand has an answer:

| Strand | Answer |
|---|---|
| Trade | Relief contracts take 18 off the target system. A Bastion keeps the Fray out while any neighbouring system is under 60. |
| Explore | Each world surveyed in a frayed system takes 5 off it (`D.TUNE.surveyEbb`). Deep Ear slows the Fray by 20%. |
| Combat | Clearing a nest takes 45 off its system. Loomlight also takes 60 off every neighbour. |

## 4. Trade

- There are 12 goods (`D.GOODS`) and 10 kinds of port (`D.PORTS`). Ports make some
  goods and use others.
- Price follows how full the shelf is, from 2.2 times the base price when empty to
  0.2 when full (`D.TUNE.priceHi`, `D.TUNE.priceLo`). A large order is priced along
  that curve, so it moves the price as it goes. Brokers take 4% (`D.TUNE.spread`).
- Every unit aboard remembers where it was bought. Goods sold back to the port they
  came from never make a profit, and a port never counts its own goods as a delivery.
- Experience and score for profit count the whole visit, so selling one crate at a
  time earns no more than selling them together.
- Shine is illegal in Vigil, Helix and Synod space. A cutter may stop a ship that
  carries it. A False Hold hides it.
- Fuel is paid per lane. A ship with no money still flies.
- One ship may fly a standing trade loop. With Standing Orders, every ship may.
- There are 9 hulls (`D.HULLS`) and 12 modules (`D.MODULES`). Larger hulls need a
  strand rank. You buy and fit ships at a port with a shipyard. A fleet is at most
  14 ships (`Fleet.MAX`).
- **Works** (`D.WORKS`) are buildings you pay for at a port, one of each: Tea House,
  Garden, Depot, Relay, Workshop, Shipyard, Bastion. They cost credits and alloy.
- Every port has a mood from 0 to 100. Supply, Works and kept contracts raise it.
  The Fray and danger lower it.

## 5. Exploration

- You see systems next to the ones you have visited. Visiting charts a system.
- Two ships never read the same world. Surveying a world takes 30 ticks divided by the ship's survey rating
  (`D.TUNE.surveyTicks`). It yields data, which sells at any port. Synod ports pay
  35% more and Helix ports 15% more.
- A survey can show sites (`Atlas.SITES`, 15 kinds, one of them the Fray nest).
  Landing opens a short scene, or a fight at a nest. Uncertain choices show their
  odds first.
- A found relic takes room from the cheapest loose cargo, but never from goods an
  active contract is waiting for.
- There are 28 story fragments (`Atlas.FRAGMENTS`), kept in the Codex.
- Each galaxy has 5 to 8 wonders, more in larger ones. The Lattice is always one.
- Weftlines lets you weave a new lane between two systems you have visited.
- You may name an empty world outside the home system once, after surveying it.

## 6. Combat

- The foe shows what it will do next: fire, charge a heavy shot, board, guard, mend,
  call a friend or flee. You answer with orders, two a round to start with.
- The orders are fire, brace, evade, patch, jettison, hail and run
  (`Battle.COMMANDS`). Only a hail is a matter of chance, and its odds are shown.
- There are 8 foes (`D.FOES`): four pirates, one Vigil cutter and three from the
  Fray. They grow with your total rank.
- Up to two other armed ships in the system (12 guns or more) join in and add 60% of
  their guns.
- Ships on standing orders fight for themselves. You can also hand over any fight.
- Losing does not always lose the ship. Pirates sometimes, and the law always, empty
  the hold and leave it drifting.

## 7. Contracts

Contracts come from things that are true in the galaxy, such as an empty shelf, an
unread world or a pirate who is really there. There are 7 kinds (`Jobs.KINDS`): haul,
relief and passage for trade, survey and recover for explore, bounty and purge for
combat. You can hold 4 at once (`D.TUNE.jobSlots`). A contract is only offered where a
ship of yours can reach it through charted systems.

Any contract can be **pledged**. A pledge pays 60% more, moves standing twice as far
and gives half again the experience. It allows 62% of the time, and breaking it costs
double. If a contract can no longer be kept through no fault of yours, for example
because someone else took the bounty or read the worlds, or the port went silent, it
ends with no penalty.

## 8. Growth

- **Ranks.** Each strand has five, at 40, 120, 260, 480 and 800 experience
  (`D.TUNE.rank`). A rank gives 1 insight. So does a knot. So does a wonder.
- **The Astrolabe** (`D.NODES`) spends insight. It has 7 nodes per strand on four
  rings, costing 1 to 4, or 16 for a whole strand. A node needs any node on the ring
  inside it, in the same strand.
- **Charters** (`D.CHARTERS`) are 18 rule changes, each with a catch. You choose one
  of three. The campaign offers one at the end of the Wake and one at the start of
  acts 2, 3 and 4. Free play offers one at the start and one for every four ranks
  (`D.TUNE.charterEvery`).

## 9. People, creatures and events

- There are 8 named cast members (`Atlas.CAST`), 10 captains who travel the lanes,
  and one contact in every port. A bond runs from -100 to 100. People remember the
  last six things that passed between you.
- There are 6 powers besides the unaligned (`D.FACTIONS`). Standing runs from -100 to
  100. Powers at 25 or more, and people with a bond of 35 or more, help in the storm.
- Haulers, patrols, pirates, pilgrims and whales move through the galaxy whether or
  not you are looking. Haulers carry real goods.
- Some worlds have creatures. Survey the world, bring any cargo or data, and invite
  one aboard. You can pet it. You can also honk at anyone.
- There are 34 world events (`Stories.EVENTS`), such as famines, strikes, regattas,
  novas and new colonies. They change prices, danger, speed or survey results while
  they last, and some leave a permanent mark. At most 9 run at once.
- There are 77 short scenes (`Stories.VIGNETTES`) with two or three choices each, and
  9 campaign letters (`Stories.LETTERS`).
- Deliveries, surveys and victories add threads to the run's **tapestry**, which you
  can save as a picture. You can also save postcards of worlds.

## 10. Modes and run options

| Mode | What it is |
|---|---|
| Campaign | the acts above |
| Free play | no acts and no ending. All 33 knots are open as goals. The Fray can be turned off. |
| Daily thread | one small galaxy per UTC date, on Standard, with two conditions, for 2,400 ticks (`D.TUNE.dailyTicks`). The date sets who flies, the shape and the conditions. The best score is kept in this browser. |

The options for a new run:

- **Who is flying** (`D.ARCHETYPES`). Each has one rule in its favour and one against.

  | | For | Against |
  |---|---|---|
  | Courier | each contract kept in a row pays 10% more, up to 50% | one break resets it |
  | Cartographer | a first survey also brings home a sample | 25% less hold |
  | Stationwright | every third contract kept raises a free Work | contracts pay 15% less |
  | Envoy | friendly ports sell to you for 15% less | broken promises cost double |
  | Warden | each fight won makes a system safer for good | 25% more pirates |

- **Pressure** (`D.PRESSURES`): Guided, Standard or Severe. It changes slack, Fray
  speed, pirates, contract time and starting credits.
- **Conditions** (`D.CONDITIONS`): up to three of Fat Purse, Golden Age, Open Skies,
  The Quiet Year, Boom and Bust, Pilgrim Tide, Glass Hulls, Pirate Tithe, Thin
  Margins, Hungry Fray and Iron Thread.
- **Galaxy size** (`D.SIZES`): 90, 150, 240 or 360 systems.
- **Shape**: spiral, ring, clusters or disc.
- **Home**: Sol, with 24 real nearby stars around it (`Atlas.STARS`), or Wild, which
  is invented.
- **Seed, ship name and paint**, and whether to start with the Wake.

Pressure and conditions multiply the score. The multiplier never falls below 0.3.

## 11. Saving and sharing

- The run saves itself in the browser every 15 seconds and when the page is hidden.
  There is one run at a time. A lost or daily run clears its save when it ends. A won
  one keeps it, so its last page can still be reopened and carried on.
- The last tab to open the run plays it. Any other tab stops and saves nothing.
- If the browser refuses to save, the game says so, in the menu too, and keeps the run
  for as long as the tab is open.
- A run can be saved to a file from the menu, and opened from the title page of any
  browser. Opening one asks before it replaces a run in progress. A file that is
  damaged, or holds anything but plain words and known ids, is refused.
- The **Chronicle** keeps the last 24 finished runs, up to 60 creatures, the endings
  and fragments you have seen, and daily bests. It gives no power to later runs.
- A **galaxy code** rebuilds the same galaxy and rules. It holds the seed, mode,
  archetype, pressure, size, shape, home, Fray setting and conditions. It does not
  hold progress.
- Saves from the old game are detected and left alone. This version cannot open them.

## 12. Interface and accessibility options

The map has three depths: galaxy, system and world. Four layers can be laid over it:
prices, the Fray, who runs it, and danger. Contracts, the Astrolabe and the Codex are
sheets over the map. The layout changes when less text fits across the window: at 100%
the phone layout begins below 760 pixels, and at 200% below 1,520.

Settings: music volume, sound volume, text size from 85% to 200%, moving scenery,
stronger contrast, captions for sounds, and pausing when a ship you sent arrives.
Moving scenery starts off if the system asks for reduced motion. On a phone, text stops
growing at about 140%, which is all the width can hold.

What the code has for keyboard and screen readers:

- controls are buttons that Tab reaches, focus is outlined, and dialogs hold focus
  and give it back;
- dialogs and icon controls carry roles and labels, and passing messages go to a live
  region;
- a disabled control says why when pressed;
- the Codex lists charted places, nearest first, with a search;
- the clock stops for every question, and it can be paused at any time.

## 13. World

This history is in the game (`Atlas.EPOCHS`):

1. **The Loom Epoch.** The Loomkeepers learn to hold a road open between two stars.
2. **The Fray.** Worlds stop feeding themselves because the lanes are so good.
   Something that sorts, unpicks and tidies travels with the freight.
3. **The Sundering.** The Loomkeepers cut the great lanes in one night to starve it.
   Nobody was asked. They are not heard from again.
4. **The Long Slack.** Every system makes do. Some like it. Some go quiet.
5. **The Waking.** Old beacons answer, and WEFT-7 comes off its blocks.

The Sundering was not simple cowardice or clean salvation, and reconnecting is not
always good. The question behind the story is what kind of connection deserves to
last. The fragments suggest that the Loomkeepers caused the Fray, contained it, or
became it. No fragment settles which. Keep it that way.

**Cast.** Pronouns are fixed (`Atlas.CAST`).

| Name | Who |
|---|---|
| Warden Ilse Maro (she) | the Vigil. Plans evacuations. Sometimes wrong through too much care. |
| Sable (he) | the Severed. Broker and courier with several public stories. |
| Director Voss (they) | Helix. Thinks a promise should have units. |
| Captain Reyes (she) | the Mariners. Wary of plans that turn into borders. |
| The Quiet Intelligence (it) | speaks in delays and omissions. May not be one mind. |
| Speaker Anwe Nine-Kettles (they) | the Farspun, who shut their own lane and have slept well since. |
| Guildmaster Ode (he) | dead, recorded, still giving directions. |
| Abbess Wilhelmina Sato (she) | the Synod. Keeps the roll of lost ships. |

Nobody exists only to explain things or to praise the player.

## 14. Voice

Quiet, concrete, kind, and sometimes wry. Prefer the object to the moral: an empty
berth, a mended pump, the kettle left on. Textile words are a structure, not a pun in
every line.

Do:

- use short sentences, shorter still under pressure;
- name the people and places affected;
- make a choice state an action and its cost;
- let ambiguity come from needs that conflict.

Do not:

- write cruelty as texture, or civilians as scenery;
- reassure, or make everyone grateful;
- explain history in dialogue;
- joke in a way that makes suffering unreal;
- offer a fake choice, hint vaguely, or repeat a tooltip;
- go over 50 words for an event or scene, or offer more than three choices. Letters
  may run longer.

Lines that may return with a changed meaning: "Mind the slack." "Nothing crosses
alone." "Leave enough for the return." "A route is a promise made physical."

## 15. Known gaps and not done

- There is no second save slot and no save migration. A save in the browser that fails
  its checks is not opened. The game says so and keeps it, but offers no way to get it
  back.
- There is no online scoreboard. Daily scores stay in one browser.
- Keys cannot be changed. There is no colour-blind mode.
- Stars and ships on the map cannot be focused one by one. Keyboard and screen-reader
  players use the lists instead.
- Text is English only.
- The travel risk shown is close to what happens on dangerous routes, but too low on
  quiet ones: in 1,166 scripted trips, those shown at about 20% were stopped 34% of the
  time. It counts the pirates where they are now, and they move while you fly.
- A standing loop of ore inside the home system earns very little.
- On a phone, crowded systems leave out some port names. The Lattice's label overlaps
  its picture, and a creature's name sits a little far from the creature.
- At text sizes above 100% on a phone, the top bar keeps its normal size.
- No playtest results are recorded. How long a run takes, how hard it is and how well
  the Wake teaches are not claims this file makes.

## 16. What was cut, and why

### Things the old game had

These worked, or were in the code, and are gone or much smaller. Late research guarded
some of them, so not every player will have seen them.

| The old game | Now | Why |
|---|---|---|
| Three acts timed by score quotas. At the end of each you could bank a win or push on | four acts of knots. An ending wins the run, and stopping early records nothing | a quota measures one thing; a knot can be tied by any of the three paths |
| A cure to research, make and deliver; one choice between Hold, Cure and Exodus; evacuating worlds | relief contracts, surveys of frayed systems, clearing nests, then the Starbridge and one of three endings | the Fray needed an answer from each path, not one from research |
| Six rival companies with buy-outs, embargoes and trade blitzes, and better prices for ruling a port | not in the game. Traffic, pirates and ten captains remain | one adversary |
| Raiding traders, infamy, black markets | not in the game. You fight hostile ships only, and can smuggle Shine | the combat path is about keeping lanes open. Playing as a pirate is lost |
| Escorts, hired patrols, blockades | patrol orders for your own ships | one order in place of three |
| Research tree, doctrines, aptitudes, boons, commissions | the Astrolabe and charters | one way to grow and one way to bend rules |
| Founders, and starts unlocked by earlier runs | five archetypes, all open | nothing is locked behind an earlier run |
| Sliders for a galaxy's wealth, age and threat clock; a myth, motto and sigil | size, shape, home, pressure and up to three of 11 conditions | a few named rules are easier to share and compare |
| Moving your home | home stays where it is | home is what the Fray can take from you |
| Routes with many stops and shared ships, stock targets, supply runs, factory chains, automatic shipbuilding, order queues | loops between two ports, survey and patrol orders | fewer screens and a smaller fleet. This is the largest loss for anyone who liked running an empire |
| The market terminal: price history, movers, supply map | price arrows, a price layer on the map, and the best trades listed at each port | a decision belongs at the port. Price history is lost |
| Depots that hold goods, warp gates, the Penrose tap, extractors and other planet facilities, worlds that build for themselves | seven Works, and Weftlines | one way to build |
| A map you could turn in three dimensions, the outer dark, neighbouring galaxies in view | a flat map that zooms from the galaxy to one world | the detail went into systems and worlds |
| Six named regions with their own events | sectors, which mostly set danger | not rebuilt |
| Beacons, pointers to things off screen, calls to answer later, bookmarks, a camera that follows a ship | the Relay, the place search and finding a ship | not rebuilt |
| Named saves, backups, opening older saves | one save, and run files | an old save describes a different game |
| A default speed, the start-up sequence, ship models in the Codex | not in the game | not rebuilt |

The old game also ran distant systems less often to save time. This one runs every
system on every tick.

### Things only the old plan had

The old spec promised these, and neither game has had them: runs that hand over to a
successor, an Archive and an Interregnum; separate play at bubble and galaxy scale;
corridors with capacity, fronts and an intergalactic map you can play on; 30 charters
with rerolls; six pledge families and renegotiation; ten objective families on screen; a
Fray with several kinds and five stages; war on the map with supplies and retreat lines;
loop priorities and risk limits; 30 epitaphs; remappable keys; colour-vision modes; and
balance targets taken from observed play.
