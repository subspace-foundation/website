# What packs can and can't do

Packs can draw, play sounds, react to the game and show their own panels. They can't cheat, and they can't harm the player's computer. This page says what each side of that line holds, and why the line is there.

## What a pack can do

- **Draw on the screen.** Text, shapes and pictures on the HUD, over the world, or beneath the ships, with glow, motion and particles.
- **React to the game.** The game tells a pack when a player is killed, when a chat message arrives, when the player enters an arena, when a goal is scored or a team wins the flag game.
- **Show what the player can already see**: the scores, the players in the stat box, the ships and flags on screen and on the radar.
- **Play sounds and music**, from the pack's own files.
- **Have its own controls**: buttons, sliders and text boxes in panels, and keys such as F8 or F9.
- **Remember things** between games, like a best lap time, on the player's own computer.
- **Talk to the zone**: send messages to the zone's server and get answers, for game modes and shops.
- **Change how ships and names look**: ship art, skins a zone hands out, and name effects.
- **Take settings from the zone**, so one pack can look different in each arena.

The [client API](spec:lua-client-api) lists every one of these in full, and the [Reference](reference) lists every function a script can call.

## What a pack can't do, and why

Every pack follows two rules, so that packs are fair to play against:

- **It only shows what the player could already see.** A pack sees what the game is showing the player right now. It can't see a cloaked ship, a player off the radar, anyone else's energy, or another arena. If it could, a pack would be a cheat.
- **It never plays for the player.** A pack can't steer, fire, pick a ship or press keys. It only hears the keys it was given and clicks on its own buttons. It can't take the flying or firing keys, or your chat keys, with one exception: a pack you chose (never one the zone requires) may use one letter to open its menu. That letter then opens the menu when the chat line is empty, and you can turn it off. A menu you open may borrow the keyboard for a moment: the letters, digits, Backspace and Esc, and for a form also Enter, Delete and the arrows, which stop steering, thrust and paging until the form lets go. Pressing Esc, or a few seconds without a key, gives them back. The client API's [menu keys and key capture](spec:lua-client-api#menu-keys-and-key-capture) sets out exactly what a menu may borrow.

The [client API](spec:lua-client-api#what-a-pack-can-see) sets out both rules and what each value a pack reads shows.

Packs are also safe to accept, because every script runs in a **sandbox**:

- it can't read or write files, reach the internet, or start programs;
- it has a budget: each time the game runs it, a script may only do so much work and hold so much memory;
- a script that keeps going over its budget is stopped, and the player keeps flying and is told which pack stopped.

The [Lua sandbox](spec:lua-sandbox) page has the exact limits.

That is why a zone can ask its players to accept its packs, and why a player can try a new zone's packs without worry.

## Two versions of the API

A pack says which version of the script API it was written for, in its manifest. **API 1** is drawing, keys, sounds, saved data and talking to the zone. **API 2** adds richer graphics, the game state a player can see, widgets, sound options and music, and HUD slots. A client that doesn't know the API an optional pack needs leaves that pack out, and the player keeps playing. If the pack is required, the zone counts the client as not having it and refuses it that arena: see [how a pack reaches players](how-packs-reach-players).

Next: [how a pack reaches players](how-packs-reach-players).
