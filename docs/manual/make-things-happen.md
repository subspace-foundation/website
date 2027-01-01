# Make things happen with rules

A rule says what happens when something happens in the game: show a banner on your third kill in a row, play a sound when you die, start a countdown when you enter an arena. Rules live on the editor's **When** tab.

## Add a rule

1. On the **When** tab, open **Add a rule…** and pick a moment, like **I make a kill**.
2. The rule opens on the right. Under it, open **Add what happens…** and pick what to do, like **Show** or **Sound**.
3. Fill in what the action needs: which element to show, which sound to play.

A rule can do several things: add another action under the first.

To see it work, press **Try it on the stage**, or use the stage's buttons: [Try it on the stage](try-it-on-the-stage).

## Moments

These are the moments a rule can wait for:

- your own game: **I make a kill**, **My streak goes up**, **I die**;
- the arena: **Any kill in the arena**, **A goal is scored**, **A flag game is won**, **An arena message says…**;
- the player: **I press a key**;
- the pack itself: **A counter ends**, **Every few seconds**, **The pack starts**, **I enter an arena**, **I leave the arena**.

**An arena message says…** waits for an arena message (the yellow lines) with your words in it. Many game modes announce their rounds and winners that way, so it's how a design can follow one.

**I press a key** can only use a function key or an editing key (F1 to F12, Insert, Home and so on). The game keeps the keys that fly, fire and chat.

The last moment, **A moment from main.lua**, is for packs that also have Lua of their own.

## Only sometimes

Under the moment, a rule can narrow when it runs:

- **each time**, or **in a row, each within** so many seconds: for "three kills, each within five seconds of the last".
- A streak test, on the kill and death moments: **streak at least** or **streak exactly** a number. For a banner at three kills without dying, use **My streak goes up** with **streak at least** 3.
- **Only** while a counter passes a test.

## What a rule can do

- **Show** and **Hide** an element. An element a rule shows needs **Shown** set to **When a rule shows it** in the inspector.
- **Set** an element's text, colour or opacity from now on.
- **Burst**: a burst of particles, such as sparks, a ring, confetti or smoke, at your ship or where a kill happened.
- **Sound** and **Music**: see [Add sounds and music](sounds-and-music).
- **Start**, **Stop**, **Reset**, **Add to** and **Put**: change a counter.

## Counters

A counter is a number the pack keeps: a round clock, a countdown, a score of its own. Under **Counters**, **Add a counter** makes one. Set where it starts (**from**), how much it changes (**by**), how often (**every** so many seconds) and where it ends (**stops at**). The first counter starts as a two-minute countdown: from 120, by -1, every second, stopping at 0.

Show a counter in text with `{counter.timer}`, using your counter's name. Add `:clock` to show it as minutes and seconds, like `{counter.timer:clock}`. **A counter ends** is a moment too, so a rule can show "Time's up" when it reaches its stop value.

**Remember it between sessions** keeps the counter's value when the player leaves and comes back.
