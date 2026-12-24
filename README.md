# Undervattensbåt

An arcade U-boat game for the browser: hunt convoys through the periscope,
lead your torpedoes onto merchant ships, rescue divers, and run silent and
deep when the escorts, aircraft and depth charges come for you.

<p align="center">
  <img src="docs/images/gameplay.jpg" alt="Cross-section of the sea: the U-boat under a convoy at dusk, a hit trawler burning" width="820">
</p>

* **24 levels** in six operations: Kattegatt, Skagerrak, North Atlantic,
  Arctic Run, Biscay and the Southern Ocean; day, dusk, night, fog, rain,
  snow, storms and ice.
* **Six difficulties**: super easy, easy, normal, hard, super hard and
  insane, each with its own **top 10**.
* A **periscope** with target identification and a torpedo computer;
  torpedoes climb to their running depth, so depth matters for every shot.
* **Being hunted**: hydrophones, sonar pings, the thermal layer, silent
  running, battery, decoys, depth charges, hedgehogs, bombers and blimps.
* **High-quality procedural graphics**: animated sky, water, light shafts,
  weather, fire, smoke and sinking ships, all drawn on a canvas, plus
  synthesised sound and music. No image or sound files.
* **Every screen**: phones (touch controls), tablets, desktops and 4K TVs,
  keyboard and gamepad.
* **English and Swedish**: follows the browser, or pick a flag in the top
  right corner.
* **Settings**: remap every key, colour palettes (including colour-blind
  and high-contrast), boat and HUD colours, graphics quality, HUD size,
  CRT effect, aiming aids, sound and music.
* **Go server** in one static binary: configurable by flags, environment
  or JSON file (any port, TLS, limits), with scripts for self-signed and
  Let's Encrypt certificates.
* **Hardened for Linux**: Landlock, seccomp, capability drop,
  no_new_privs, a locked-down systemd unit, SELinux and AppArmor policies,
  strict CSP and other security headers.
* Works with the **[arcade launcher](https://github.com/rom/arcadelauncher)**
  from the start (`deploy/arcade/`).

<p align="center">
  <img src="docs/images/periscope-storm.jpg" alt="Periscope view in a gale with the target data and a firing solution" width="400">
  <img src="docs/images/phone-landscape.jpg" alt="The game on a phone" width="400">
</p>

## Quick start

```bash
make build
```

```bash
./bin/uboat -port 8090
```

Then open `http://localhost:8090/`. Arrows or WASD steer and dive, Space
fires, Q raises the periscope, F fires the deck gun, R releases a decoy,
C runs silent and P pauses.

## Documentation

* [docs/USAGE.md](docs/USAGE.md): playing, settings, running the server,
  every configuration option, the arcade launcher
* [docs/INSTALL.md](docs/INSTALL.md): building, the systemd service,
  certificates, SELinux/AppArmor, Docker, reverse proxies
* [docs/DESIGN.md](docs/DESIGN.md): game design and architecture
* [docs/SECURITY.md](docs/SECURITY.md): threat model and hardening

## Layout

```
cmd/uboat/          server entry point
internal/config/    flags, environment and JSON configuration
internal/server/    HTTP server, API, TLS, rate limits, headers
internal/scores/    top 10 tables per difficulty
internal/sandbox/   Landlock, seccomp, capabilities, no_new_privs
web/                the game (HTML, CSS, ES modules), embedded in the binary
test/               simulation tests (node --test)
configs/            example configuration
scripts/            install, self-signed and Let's Encrypt certificates
deploy/             systemd, SELinux, AppArmor, arcade launcher entry
docs/               documentation
```

## License

GPL-3.0, see [LICENSE](LICENSE).
