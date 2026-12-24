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

| Quest | Keyboard | Action |
|---|---|---|
| Right trigger | W | Throttle |
| Left trigger | S | Brake, then reverse |
| Either stick | A, D | Steer |
| Right grip | Space | Handbrake |
| A, B, X or Y | | Open or close Options |

**Options** in the headset is a panel you point at. It moves the car, changes its paint and size, raises or lowers it to meet your floor, adds and clears cones, rescans the room, turns boundaries, power-ups and music on or off, and resets the score. The Quest allows one scan each time you enter AR.

On a keyboard, **C** drops a cone, **P** changes the paint and **R** resets the car.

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

## How it works

| File | What it does |
|---|---|
| `app/physics.js` | Tyre grip, weight transfer, steering gyro and wall collisions |
| `app/car.js` | The car and cone models, built in code |
| `app/effects.js` | Tyre marks, smoke and synthesised sound |
| `app/music.js` | The soundtrack: its instruments, its tune, and how it follows your drift |
| `app/room.js` | Turns the headset's room scan into walls, and hides the car behind furniture |
| `app/slice.js` | Finds obstacles in the scan's 3D mesh |
| `app/rules.js` | Drift scoring, links, power-ups, portals and cone rain |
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
