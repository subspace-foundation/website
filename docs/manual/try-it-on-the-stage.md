# Try it on the stage

The stage, under the **Design** and **When** tabs, runs your pack in the real game, right in the page. This page shows how to make things happen on it, and what its meters mean.

## Live client and Sketch

Above the stage are two buttons:

- **Live client** runs the game itself, offline, on a map of its own with your ship alone. Each change you make reloads the pack, so you see it at once.
- **Sketch** shows where each element sits, without the game. Click an element to select it, and drag it to move it. Dashed outlines are elements only a rule shows.

## Make things happen

Your ship is alone, so nobody kills it. Under the stage, **Make it happen** pretends instead:

- **I kill**, **I die**, **Streak 3**, **Other kill**, **Flag win** and **Goal** make that moment happen, so the rules that wait for it run.
- **Arena message** sends the words in the box beside it as an arena message.
- **I kill ×** 3 **every** 1 **s**, then **Go**, makes several kills in a row, for rules that count kills in a row.

In a rule on the **When** tab, **Try it on the stage** runs that rule.

## The meters

Under the stage, a line of meters counts what your pack costs the game:

- **Draw calls**: how many things the pack draws each frame.
- **Keyed**: how many of them can move smoothly.
- **Particles**: how many particles are alive.
- **Area**: how much of the screen the pack covers.
- **Sounds** in the last second, and music starts and stops.

Each meter shows the game's limit beside it. A meter near its limit turns to a warning; past it, the game leaves things out. Below them, the stage says **No script errors**, or shows the error.

## Other screens

**Screen**, above the stage, shows the design at other sizes and UI scales. Players' screens differ, so check that everything stays where you put it: [Put things on the screen](put-things-on-screen) explains anchors.

## When you're happy

**Download** the pack, and give it to a zone. [How a pack reaches players](how-packs-reach-players) explains the rest.

Want the pack to do something a design can't? The **Files & Lua** tab shows the Lua the creator writes for you, and the [Reference](reference) lists everything a script can use.
