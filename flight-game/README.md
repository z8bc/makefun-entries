# Sky Ring Courier

A flight game for make.fun's "Make the best flight game" bounty
(https://make.fun/bounty/best-flight-game-20261220-1200).

Thread twelve glowing rings around a golden-hour island, pop the target
balloons and down the red drones on the way, then grease the landing on
the south runway before the light goes.

Built on Aurora3D, a hand-written WebGL1 engine (src/engine.js): custom
shaders (sunset sky with cirrus, lit/fogged meshes, real CC0 photo textures
for grass, sea and sky, billboard clouds, point particles). The
island is procedural — terrain, pine forest, village, airfield with
approach lights and PAPI, lighthouse with a rotating beam, sailboats,
wind turbines and bird flocks. No libraries, no network requests; the only image assets are the three
CC0 photos under game/assets/ (procedural canvas detail is the fallback
while they load):
- grass.jpg — ambientCG "Grass 004" colour map, CC0 1.0
  (https://ambientcg.com/a/Grass004), resized/graded for multiply detail.
- water.jpg — Poly Haven "Aerial Beach 01" diffuse, CC0
  (https://polyhaven.com/a/aerial_beach_01), neutralised ripple detail
  tinted by the water shader.
- sky.jpg — Poly Haven "Belfast Sunset (Pure Sky)" HDRI, CC0
  (https://polyhaven.com/a/belfast_sunset_puresky), tonemapped to an
  equirect JPEG with the sun rotated onto the engine's sun direction.

Combat: twin wing guns with tracers (F or click), lock-on homing
missiles (centre a target until LOCKED, then X), explosions with fire,
smoke, debris and shockwaves, falling wrecks, target markers and a
weapons panel. 10 balloons (300 pts) and 6 drones (600 pts); clearing
all targets pays a landing bonus.

Cockpit view (C toggles chase/cockpit): first-person airframe with a
live instrument panel — attitude, airspeed, altimeter, heading gyro,
VSI, fuel, RPM, throttle, annunciators and a mission readout — plus six
working toggle switches (keys 1-6 or click the levers): landing light,
guns arm/safe, strobes, airshow smoke, autopilot wing-leveller, sound.

Controls: Arrow keys / A,D bank, Up/Down pitch, mouse or touch-drag
steers, W/S throttle, Space boost, F/click guns, X missile, C view,
1-6 switches, P pause, R restart. Touch buttons for FIRE / MSL / VIEW.

Run locally: `node serve.ts` then open http://localhost:8080
Hand in: `mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts`

Static files under game/, no build step, no network requests.
MIT licensed.
