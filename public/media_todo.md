# Magic Chess Upgrade Assets TODO List

Use this comprehensive checklist to organize, gather, and develop sound effects, visual enhancements, and animations to elevate the overall design, theme, and gameplay feel of Magic Chess!

---

## 🔊 Sound Effects (SFX)
Gather or render short (0.5s - 2s) audio clips in `.mp3` or `.wav` format:

- [ ] **Standard Chess Play**:
  - `move.mp3`: Subtle wooden landing tap when a piece moves to an empty square.
  - `capture.mp3`: Shorter, heavier wooden snap sound for captures.
- [ ] **Magical Triggers**:
  - `lightning.mp3`: Sudden high-voltage static crackle followed by a quick rumble.
  - `freeze.mp3`: Shimmering ice crystallization chime.
  - `shield.mp3`: Golden protective barrier hum or metallic block.
  - `portal.mp3`: Whirling, deep space hum when portals open or traverse.
  - `tornado.mp3`: Whooshing wind draft sweep.
  - `resurrection.mp3`: Uplifting, sparkling magical chime or choir swell.
  - `boulder.mp3`: Heavy stony crash or deep thud.
  - `swap.mp3`: Quick futuristic phase-shift or digital swish.
  - `mindcontrol.mp3`: Hypnotic psychic sound or mystical whisper.
  - `timewarp.mp3`: Ominous ticking sound winding backwards followed by a chime.
- [ ] **Match Alerts**:
  - `game_start.mp3`: A resonant gong or horn sounding the start of the battle.
  - `game_over.mp3`: Victorious fanfare (for wins) or a low, somber tone (for checkmates).
  - `chat_ping.mp3`: Soft magic chime when a new telepathic message is received.

---

## 🎨 Visual Effects (VFX)
CSS transitions, canvas particle systems, and sprites to style the game screen:

- [ ] **Magical Event Overlays**:
  - `lightning`: A sudden blinding white screen flash overlaid with blue branch sprites.
  - `freeze`: Shimmering frost patterns freezing the square borders and piece cards.
  - `shield`: An orbiting ring of golden runic symbols shielding the piece.
  - `portal`: A swirling cosmic purple vortex centered in portal squares.
  - `boulder`: A falling rock sprite crashing down with a dust cloud particle effect.
- [ ] **Piece Capture VFX**:
  - `capture_particles`: Stardust sparks (10-15 particles) bursting from the capture tile.
  - `dust_clouds`: Translucent gray/white smoke clouds puffing outwards when pieces are captured.
- [ ] **Camera Shakes**:
  - `heavy_impact`: Rapid screen-shiver (shaking the `#board-container`) during high-impact events like lightning strikes or falling boulders.

---

## 🎬 Custom Board Animations
Smoother transitions and keyframe movements:

- [ ] **Portal Travel Teleportation**:
  - Animate pieces sliding *into* one portal (scaling down to `0` and rotating) and sliding *out* of the other portal (scaling up from `0` and rotating) to visualize the seamless travel.
- [ ] **Turn Banner Notification**:
  - Slide in a large, transparent "WHITE'S TURN" / "BLACK'S TURN" notification banner across the center of the board on turn change.
- [ ] **Piece Decays & Resurrections**:
  - Captured pieces fade out into ashes (reducing opacity and floating upwards).
  - Resurrected pieces emerge from a green glowing pool with a rising particle trail.
- [ ] **Time Warp Rewind**:
  - Trigger a quick retro CRT-style rewind scanline filter or color-inversion overlay when turns are reverted.
