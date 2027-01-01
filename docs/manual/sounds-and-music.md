# Add sounds and music

A pack can play sounds when things happen, and music that loops. This page adds a sound, plays it from a rule, and explains the limits the game puts on them.

## Add a sound

On the **Design** tab, under **Assets**:

- **Add sounds** adds files of your own: WAV, WA2 or Ogg Vorbis. A file the game can't play is refused, and the creator says why.
- No recording to hand? Pick a tone from the list (**Chime**, **Ding**, **Blip**, **Up**, **Down** or **Alarm**), press **Play** to hear it, and **Add tone** to put it in the pack. The tones are made by the creator, so they're free to use.

## Play it from a rule

1. On the **When** tab, pick a rule (or add one, like **I die**).
2. Open **Add what happens…** and pick **Sound**.
3. Choose the sound, and set its **volume** and **pitch** if you like.
4. Choose where it plays from. **not placed** plays it the same everywhere. The others place it in the world, so it sounds from that side: at **my ship**, **the killed ship, if on screen**, **the killer's ship, if on screen**, or **the nearest flag, if drawn**.
5. Choose what happens if the rule runs again while the sound still plays: **a new one overlaps it**, or **it replaces one still playing**.

## Music

**Music** is an action too. It plays one of the pack's sounds as the pack's music: looped, fading in and out. To stop the music, play nothing.

Use Ogg Vorbis for music: it keeps a long track small. Each pack has one music track at a time, and when several packs play music, players hear the one that started last.

## The game's limits

The game holds every pack to the same limits, so no pack can drown out the game:

- A sound played as a sound is at most 10 seconds long. Music can be any length.
- A pack can start 8 sounds a second, and have 16 playing at once. Past that, the game skips the new sound or stops the oldest.
- A pack's music can change at most twice a second.

The **When** tab's **Sound** meter shows your rules at their busiest. It says **Sound starts** so many of 8 a second and **Sounds held** so many of 16. If a meter says you're over, spread your sounds out or use fewer. The live stage counts the sounds that really play: see [Try it on the stage](try-it-on-the-stage).

The full rules are in the pack format's [sound limits](spec:pack-format#sound-limits) and the client API's [sound and music](spec:lua-client-api#sound-and-music-api-2).
