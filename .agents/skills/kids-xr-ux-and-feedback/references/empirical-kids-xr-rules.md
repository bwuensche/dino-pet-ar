# Empirical Kids XR Design Rules (Ages 3–12)

Distilled from primary studies in `research/xr-kids-apps/` (`A1`–`A6`, `E1`/`E6`/`E7`/`E8`) and `research/pet_bonding.txt`. Cite these thresholds when making UX, timing, readability, or motivation trade-offs.

---

## 1. Developmental Comprehension & Motor Bands

| Dimension | Pre-Readers (Ages 3–6) | Early Readers (Ages 7–8) | Tweens (Ages 9–12) | Primary Source |
| :--- | :--- | :--- | :--- | :--- |
| **Reading & Scanning** | **"Not at all"** (0 required words); elevated letter crowding (`d = 1.55`). | Slow letter-by-letter (`~100 wpm` → 20 words eats `12 s` of a 30 s beat). | Scanning (`~112–133 wpm`); still skip paragraphs at every age. | `A5 ui-readability.md` F1–F2 (NN/g n=125); `child-text-contrast-readability.md` E2–E4 |
| **Working Memory (Dual-Task)** | **`1.33`** items at age 5 (NOT adult `7 ± 2`); 1 objective max. | **`~2`** items; ages 6–8 **silently drop verbal rules** during motor play. | **`~3.1`** items; max 2 objectives with persistent visual cues. | `A1 attention-language.md` F4–F5 (Cowan 2020 n=180) |
| **Emotion & Icon Decoding** | Miss subtle facial micro-expressions (NN/g *Panda Restaurant 3*); **44%** of preschool icons undecodable; embellishing icons *raises* load. | Concrete object icons + 1–2 word labels; **peak hold-over mis-tap risk (`3.93%` at 7–10)** when targets move. | Nuanced posture, gaze, social cues & short hints; hold-over drops to `1.59%`. | `pet_bonding.txt` §4; `A5 ui-readability.md` F8–F10, F14 (Hiniker RCT n=34; Anthony 2013) |
| **Reaction Time & Loops** | Wide buffers (`> 350 ms`); episodic action → immediate payoff (`5–10 s` loop). | Simple RT **`258 ms`** (vs `183 ms` adults); `5–10 s` loops; local causality only. | Simple RT **`206 ms`**; global goal comprehension arrives ~age 9; `10–20 s` loops. | `A1 motor-control.md` F7 (Park 2023 n=442); `attention-language.md` F1, F6–F8 |
| **Motor & Touch Targets** | No required flick/drag/pinch `< 4`; single-tap `≥ 80–120 px` (`~18–20 mm`). | `≥ 14.4 mm` targets (`0.37%` error vs `26.7–33%` at `4.8 mm`); **zero dead gutters** (gutters double misses: `30.2%` vs `17.8%`). | Controllers & hands reach parity at 11–12; guard against arm fatigue in long blocks. | `A5 interaction-grammar.md` F3, F5–F8; `E1 Puddle Makers` |
| **XR Contrast & Distance** | Zero required text; audio redundant; `≥ 40 cm` focal distance (`1.25–5 m` ideal to avoid VAC). | VST/Camera AR contrast **`≥ 7:1`** floor, **`10:1`** target, **`< 15:1`** ceiling (avoid 21:1 halation). | Same `7:1–14:1` contrast band; `≥ 16–24 dmm` text; **never animate/scroll text**. | `child-text-contrast-readability.md` §4.1–4.3; `vision-ergonomics.md` F5 |

---

## 2. Feedback Timing, Motivation & Audio/Haptic Thresholds

- **Latency Budgets:** Visual–auditory/haptic asynchrony noticed at **`25–40 ms`**; touch response lag noticed above **`80 ms`**; XR head-tracked lag feels broken above **`20 ms`** → fire instant acknowledgement within **`≤ 50 ms`** (`A5 ui-readability.md` F13).
- **Simultaneous Action + Audio:** Simultaneous movement + audio beats sequential at 1-day and 4-week retention; for self-produced manipulation, simultaneous audio is **`OR = 4.76`** (`A6 embodied-learning.md` F8; `representational-action-dismantling.md` §3).
- **Spatial Permanence:** Children tap the previous location of a moved target **`38.8%`** of the time (**`81%`** kids) → lock core dock & Quick Ring indices permanently (`A5 ui-readability.md` F14).
- **Spatial Contiguity:** World-anchored diegetic cues directly on the dino/toy/nest beat split-attention HUD banners (`A1 attention-language.md` F14, Mayer CTML; `A5 onboarding-scaffolding.md` F11).
- **Intrinsic Motivation vs. Rewards:**
  - Expected contingent rewards undermine children's intrinsic motivation (**`d = −0.36` to `−0.48`**; Deci/Koestner/Ryan 1999; Lehtivuori 2022 142 RCTs).
  - **Unexpected delights (`d = −0.04 ns`)** have zero undermining; **informational competence feedback (`d = +0.33` to `+0.66`)** increases motivation; child autonomy choice nearly doubles engagement (`233 s` vs `121 s`, `A1` F3).
- **Ear Safety & Haptics:**
  - Launch with audio ON (under-5s cannot unmute, `A5` F3), cap soft audio ceiling at **`≤ 75 dB`** with a mandatory **`DynamicsCompressorNode`** limiter (`02_SAFETY_PRIVACY_AND_COMPLIANCE.md` §2 #5).
  - Avoid heavy impulse haptics (degraded VR grasp accuracy in Ocampo et al. VRST 2026, `A2 input-modalities.md` F1) and never rely on haptics alone (bare hand-tracking has zero haptics).
- **Photosensitive Safety:** Avoid pulsing/flashing in the **`3–60 Hz`** band (peak `10–20 Hz`); keep calm breathing/beacon animations **`~0.4–1.2 Hz`** (`E7 Slow Light`, `A3 limits-risk-regulation`).

---

## 3. Winning Virtual-Pet Reference Patterns

- **Pokémon-Amie / Refresh:** Visibly slower chew on final treat before polite full-tummy refusal; higher-pitched squeaks on favorite touch zones; unmistakable **Hearts → `♪` Musical Notes** shift on satiation; play digests fullness.
- **PF.Magic *Dogz / Petz* & *Stay: Forever Home*:** Hide numeric meters; layer real-time procedural gaze/blink/breath/posture over base animation; periodic reciprocal eye contact (never creepy uninterrupted staring).
- **Forever Pets & Gorilla Tag:** 1-tap play entry lifted conversion **`51% → 78%`**; zero-text environmental discovery beats text tutorial walls.
- **E1 (*Puddle Makers*) & E7 (*Slow Light*):** Story/Picture Cards & descriptive competence moments replace numeric score bars; `1.8–3 s` press-and-hold Parental Gate protects adult settings.
