# RC Drift

Drive an RC drift car on your real floor with a Meta Quest 3. It runs in the Quest browser using WebXR, so there is nothing to install on the headset.

**[Play it now: parthikb.github.io/rc-drift](https://parthikb.github.io/rc-drift/)**

Open that link in your Quest browser, press **Drive on my floor**, then point at the floor and pull the right trigger. On a computer, the same link opens a preview you can drive with the keyboard.

![A blue RC car drifting across a wooden floor in the computer preview, leaving smoke and tyre marks](screenshot.jpg)

## Run it from your computer

You need Python 3 and OpenSSL on your computer, and a Quest on the same Wi-Fi.

```bash
python3 start.py
```

1. In the Quest browser, open the `https://…:8443` address it prints.
2. The browser warns about the certificate, because your computer made its own. Choose **Advanced**, then **Proceed**.
3. Press **Drive on my floor**, point at the floor and pull the right trigger.

The car hits walls, furniture and larger things on the floor using the headset's room scan. If there isn't one yet, choose **Scan room** in Options, or run **Space Setup** in the Quest settings. To let the car go through everything, turn **Boundaries** off in Options.

To try it without a headset, open `http://localhost:8080` on your computer. `python3 start.py --local` keeps the game off your network.

## Controls

| Quest | Gamepad | Keyboard | Action |
|---|---|---|---|
| Right trigger | Right trigger | W | Throttle |
| Left trigger | Left trigger | S | Brake, then reverse |
| Either stick | Left stick | A, D | Steer |
| Right grip | A | Space | Handbrake |
| Left grip | Y | E | Escape the police, once the bar is full. In a race: back to the line |
| A, B, X or Y | Start | | Open or close Options |

**Gamepad:** connect it to the headset or computer, open the game and press any button. The start page names the pad when it finds it. If the name appears with a warning about mixed-up buttons, switch the pad to X-Input mode. It works on its own in AR: in Options, the stick or D-pad moves, A picks and B goes back. To place the car or ramps, or draw a track, look at the floor and press A. A USB receiver needs a USB-C adapter to fit the headset, and not every pad is supported by the Quest.

**Options** in the headset is a panel you point at. It moves the car, changes its paint and size, raises or lowers it to meet your floor, adds and clears cones and ramps, matches your room's light, rescans the room, turns boundaries, power-ups, police and music on or off, and resets the score. The Quest allows one scan each time you enter AR.

For a car that looks like it's really there, choose **Set light** and point at your lamp or window. The shadow and shine then come from it, and swing round as you drive past. Pick a warm, neutral or cool colour and a brightness to match your room.

On a keyboard, **C** drops a cone, **J** puts a kicker in front of the car and **T** a tabletop, **P** changes the paint and **R** resets the car.

## Scoring and power-ups

Drifting earns points: more angle and more speed earn more. Swing from one side to the other without stopping to link drifts, up to ×5. Points join your total when the drift ends, and a crash loses the ones you haven't banked. Your total and best drift are saved on the headset.

To drift, build some speed, steer, and stay on the throttle. The car counter-steers for you, like the gyro in a real RC drift car.

Each link also turns up the show. The tyre trails glow hotter, sparks start at ×3, fire at ×4, and ×5 is a full rainbow blaze. The music starts when you drift and adds a layer with every link: drums and bass, then hats and claps, cowbells, chords, and a lead. A crash cuts it off.

Drive through a floating token to pick up its power. A ring around the car shows the time left, and powers can overlap.

| Power | Lasts | What it does |
|---|---|---|
| Nitro | 4 s | Extra speed |
| Double points | 10 s | Drifts and smashed cones pay twice |
| Shield | 15 s | Keeps your points through one crash |
| Ice | 8 s | Freezes the floor for much bigger slides |
| Portals | 14 s | Opens two portals on your walls. Drive into one and out of the other. Mid-drift, it counts as a link |
| Cone rain | 12 s | Cones fall from the ceiling. Smash them for 100 points each |

## Racing your ghost

Open **Race tracks** in Options and pick one. A road appears on your floor, bent to fit your room scan. Your first clean lap becomes a see-through ghost car. Beat it, and your new lap takes its place.

- **Ready-made tracks:** Oval, Figure 8, Hairpins, and Room Tour, which follows the edge of your open floor. In a small room the car and road shrink to fit.
- **Your own:** choose **Draw one**, then hold the trigger and trace a loop. Red parts are too tight or in the way, so draw over them. You can add ramps to it as well.
- **Laps:** staying off the road for about a second, taking a short cut or opening Options means that lap doesn't count.
- **Medals:** bronze, silver and gold depend on the track's length and corners.
- **Boost strips:** drive over the yellow arrows for a push.
- **Ghosts:** show your best lap, your best three, or none.

Tracks and laps are saved in your browser with the room they belong to, for up to three rooms. A track always goes in the room you're standing in. If one doesn't fit properly, **Save scan** on the Race page writes what the headset sees to `room-scan.json` on your computer. It appears only when you play from `start.py`, and the file stays out of git. Police and power-ups stay away during a race. On a computer, press 1 to 4 to race, 5 to draw with the mouse (Enter when done), and 0 to stop.

## Ramps and jumps

Pick **Kicker** or **Tabletop** in Options, point at the floor and pull the right trigger. The stick turns the ramp, and it shows red where it doesn't fit. Pull the trigger on a ramp to pick it up again, and press A when you're done. You can have up to four, and they last until you leave AR.

- **Air time:** 80 points for every tenth of a second, from about a quarter of a second up. Land in a drift, or catch one just after, and it pays double and counts as a link.
- **In the air:** throttle lifts the nose and the brake drops it. A drift in progress is safe until you land.
- **Crashes:** hit a wall before you've settled and the jump pays nothing.
- **Police:** they drive around ramps for now. Jump over a police car for 500 extra points.

Ramps match the car size you've picked, so choose the size first.

## Police chase

Drift enough and a siren starts behind you. One of your walls flashes red and blue, then a police car bursts through it. Without a room scan, it appears on open floor instead.

- **The pot:** everything you score during the chase goes into a pot, multiplied by your wanted stars. Points you banked before the chase are always safe.
- **Wanted stars:** you gain a star every 11 seconds, up to five. The police get faster, read your slides further ahead, and call for backup: a second car at three stars and a third at five. Each getaway starts your next chase a star higher, up to three. Getting busted takes you back to one.
- **Helicopter:** at four stars a police helicopter flies in and puts a searchlight on you. The light has a red ring while it can see you. In the light, the Escape bar fills at half speed and smoke doesn't hide you from the police cars. Swerve hard from side to side to slip out, go through a portal, or stop under a table. Tables work if your room scan has them.
- **Escape:** drift while staying out of reach to fill the Escape bar. When it's full, squeeze the left grip to get away with the pot, or stay for more. A ram knocks the bar back until it's full.
- **Caught:** if they stay right on you for about two seconds, you're busted and lose the pot.
- **Room to run:** in a tight room, all the cars shrink while the chase is on, then yours goes back to the size you picked. Choose a size in Options mid-chase to override it.
- **Shake them off:** they are fast in a straight line but run wide in corners. Your tyre smoke blinds them and cones slow them down. Nitro outruns them, Ice spins them out, they can't follow you through a portal, and a Shield saves you once.

Moving the car, rescanning the room or turning Police off ends the chase, and the pot goes with it.

## How it works

| File | What it does |
|---|---|
| `app/physics.js` | Tyre grip, weight transfer, steering gyro, wall collisions, jumps and landings |
| `app/track.js`, `app/track-worker.js` | The tracks, and bending them to fit the room, off the main thread |
| `app/race.js` | Laps, ghosts, medals and boost strips |
| `app/places.js` | Saves tracks and ghosts with the room they belong to |
| `app/trackfx.js` | The road, the start gate and the ghost cars |
| `app/ramps.js` | The ramps' shapes, where they fit, and the slope under each wheel |
| `app/rampfx.js` | What the ramps look like |
| `app/car.js` | The car and cone models, built in code |
| `app/effects.js` | Tyre marks, smoke and synthesised sound |
| `app/music.js` | The soundtrack: its instruments, its tune, and how it follows your drift |
| `app/gamepad.js` | Reads an ordinary gamepad, and rumbles it |
| `app/room.js` | Turns the headset's room scan into walls, and hides the car behind furniture |
| `app/light.js` | Works out where your lamp is and how it lights the car |
| `app/roomlight.js` | Draws the shadow, shine and reflections that light makes |
| `app/keepalive.js` | Keeps the game running through errors and room scans |
| `app/slice.js` | Finds obstacles in the scan's 3D mesh |
| `app/rules.js` | Drift scoring, links, air time, power-ups, portals and cone rain |
| `app/police.js` | The police car's driving, and the rules of the chase |
| `app/policefx.js` | The police car, its lights and its siren |
| `app/helicopter.js` | How the helicopter flies, and how its searchlight finds and loses you |
| `app/helifx.js` | The helicopter, its searchlight and its rotor sound |
| `app/powerfx.js` | What each power looks like: flames, frost, shield, coins and falling cones |
| `app/driftfx.js` | Glowing trails, sparks and fire that grow with each link |
| `app/portalfx.js` | The portals, and the car split across them |
| `app/tokens.js` | The floating power-up models |
| `app/particles.js` | Sparks, coins and confetti |
| `app/menu.js` | Layout and drawing of the Options panel |
| `app/main.js` | Controls, scoring, AR session and the computer preview |
| `start.py` | Serves the game over https, which WebXR needs |

Handling is set by the `TUNE` values at the top of `app/physics.js`. [Three.js](https://threejs.org) loads from a CDN, so the headset needs internet access.

## Test

```bash
node --test test/*.mjs
```
