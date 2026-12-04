# Ripple — Creature Audio Attributions & Licensing

All natural animal and water recordings in `public/audio/creatures/` were sourced from Wikimedia Commons and verified against Wikimedia Commons `extmetadata` API records. Each file was trimmed (1.6–2.2 s), low-pass filtered (`6 kHz`), and loudness-normalized (`-18 LUFS`, `-3 dBTP`) via `ffmpeg` for gentle children's playback.

Creatures without a verified, gentle natural recording (`ladybug_flutter`, `butterfly_chime`, `parrot_call`, `seahorse_chime`) remain marked `"missing"` in `src/logic/creatureRegistry.ts` and use Web Audio synthesis fallback.

| Asset Key | Creature | Local File | Source URL | Creator / Credit | License | Attribution Required | Commercial Use & Modification |
|---|---|---|---|---|---|---|---|
| `frog_call` | Pond Frog | `public/audio/creatures/frog_call.mp3` | https://commons.wikimedia.org/wiki/File:Edible_frogs,_sounds._May._The_Village_of_Krzemienica,_%C5%81%C3%B3d%C5%BA_Voivodeship,_Poland.ogg | `WrS.tm.pl` (Own work) | **Public Domain** | No | Permitted (no restrictions) |
| `duck_call` | Pond Duck | `public/audio/creatures/duck_call.mp3` | https://commons.wikimedia.org/wiki/File:Anas_platyrhynchos_-_Mallard_-_XC62258.ogg | `Jonathon Jongsma` (`xeno-canto.org/62258`) | **CC BY-SA 3.0** (`https://creativecommons.org/licenses/by-sa/3.0`) | **Yes** | Permitted with attribution; modified audio shared under CC BY-SA 3.0 |
| `fish_bubble` | Pond Fish / Clownfish | `public/audio/creatures/fish_bubble.mp3` | https://commons.wikimedia.org/wiki/File:Water_bubbles_chortling.ogg | `stephan` (PDSounds #397) | **Public Domain** | No | Permitted (no restrictions) |
| `turtle_splash` | Shy Turtle | `public/audio/creatures/turtle_splash.mp3` | https://commons.wikimedia.org/wiki/File:Bathtub_water_splashes.ogg | `gradha` (PDSounds #775) | **Public Domain** | No | Permitted (no restrictions) |
| `bird_chirp` | Sky Bird | `public/audio/creatures/bird_chirp.mp3` | https://commons.wikimedia.org/wiki/File:Bird_singing.ogg | `jc` (PDSounds #604) | **Public Domain** | No | Permitted (no restrictions) |
| `owl_hoot` | Sky Owl | `public/audio/creatures/owl_hoot.mp3` | https://commons.wikimedia.org/wiki/File:Tawny_Owl_(Strix_aluco)_(W1CDR0001427_BD9).ogg | British Library digital collections (`W1CDR0001427 BD9`) | **CC BY-SA 4.0** (`https://creativecommons.org/licenses/by-sa/4.0`) | **Yes** | Permitted with attribution; modified audio shared under CC BY-SA 4.0 |
| `dolphin_call` | Dolphin | `public/audio/creatures/dolphin_call.mp3` | https://commons.wikimedia.org/wiki/File:161691_felixblume_dolphin-screaming-underwater-in-caribbean-sea-mexico.wav | `Felix Blume` (`freesound.org/people/felix.blume/`) | **CC0 1.0** (Public Domain) | No | Permitted (no restrictions) |
| `whale_song` | Whale | `public/audio/creatures/whale_song.mp3` | https://commons.wikimedia.org/wiki/File:Humpback-Whale-Song-and-Foraging-Behavior-on-an-Antarctic-Feeding-Ground-pone.0051214.s001.oga | `Stimpert A, Peavey L, Friedlaender A, Nowacek D` (PLOS ONE) | **CC BY 2.5** (`https://creativecommons.org/licenses/by/2.5`) | **Yes** | Permitted with attribution |
| `underwater_ambience` | Octopus (water movement) | `public/audio/creatures/underwater_ambience.mp3` | https://commons.wikimedia.org/wiki/File:Ludwig_Berger_-_sound_recording_of_Morteratsch_Glacier_%28forms_of_minutiae%29.wav | `Ludwig Berger` | **CC BY-SA 4.0** (`https://creativecommons.org/licenses/by-sa/4.0`) | **Yes** | Permitted with attribution; modified audio shared under CC BY-SA 4.0 |

## CC BY / CC BY-SA Attribution & Modification Notice

- `public/audio/creatures/duck_call.mp3` is a trimmed and loudness-normalized derivative of `File:Anas platyrhynchos - Mallard - XC62258.ogg` by Jonathon Jongsma, distributed under **CC BY-SA 3.0**.
- `public/audio/creatures/owl_hoot.mp3` is a trimmed and loudness-normalized derivative of `File:Tawny Owl (Strix aluco) (W1CDR0001427 BD9).ogg` from the British Library digital collections, distributed under **CC BY-SA 4.0**.
- `public/audio/creatures/whale_song.mp3` is a trimmed and loudness-normalized derivative of `File:Humpback-Whale-Song-and-Foraging-Behavior-on-an-Antarctic-Feeding-Ground-pone.0051214.s001.oga` by Stimpert A, Peavey L, Friedlaender A, and Nowacek D, distributed under **CC BY 2.5**.
- `public/audio/creatures/underwater_ambience.mp3` is a trimmed and loudness-normalized derivative of `File:Ludwig Berger - sound recording of Morteratsch Glacier (forms of minutiae).wav` by Ludwig Berger, distributed under **CC BY-SA 4.0**.

## Missing Recordings (Synthesised Fallback Only)

- `ladybug_flutter` — **Missing** (uses `glockenspiel` Web Audio synthesis)
- `butterfly_chime` — **Missing** (uses `musicbox` Web Audio synthesis)
- `parrot_call` — **Missing** (uses `kazoo` Web Audio synthesis)
- `seahorse_chime` — **Missing** (uses `musicbox` Web Audio synthesis)
