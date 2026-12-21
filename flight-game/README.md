# Sky Ring Courier

A flight game for make.fun's "Make the best flight game" bounty
(https://make.fun/bounty/best-flight-game-20261220-1200).

Thread 10 glowing rings over an island, then land on the runway before
time runs out. Chase view over procedural terrain, lit instruments,
altitude / speed / heading HUD, heading tape, artificial horizon,
next-ring guidance, stall behaviour, engine sound and ring chimes.

Controls: Arrow keys / A,D bank, Up/Down pitch, W/S throttle,
mouse steers, Space boost, P pause, R restart.

Run locally: `node serve.ts` then open http://localhost:8080
Hand in: `mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts`

Static files under game/, no build step, no network requests.
MIT licensed.
