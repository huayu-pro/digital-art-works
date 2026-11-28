; TIANYUAN-16 self-hosting boot kernel.
; Every executable effect below is performed by TIANYUAN-16 instructions.
; Memory is display: heap text is written directly into RAM at 0x6000.
; Register conventions: R3 is the global phase, R15 is the hardware stack pointer.

.equ EPIGRAPHY_WORDS, 25       ; 24 UTF-16 text units + terminating zero
.equ RULER_WORDS, 23          ; 22 UTF-16 text units + terminating zero

_start:
    LDI R15, 0x7e             ; construct 0x7eff without any extended instruction word
    LDI R1, 8
    SHL R15, R1               ; R15 = 0x7e00
    LDI R1, 0x7f
    LDI R2, 1
    SHL R1, R2                ; R1 = 0x00fe
    ADD R1, R2                ; R1 = 0x00ff
    OR R15, R1                ; SP = 0x7eff
    LDI R3, 0                 ; deterministic phase accumulator
    CALL clear_scratch
    CALL copy_epigraphy
    CALL init_mmio
    CALL draw_ruler_ticks
    CALL select_preset

main_loop:
    LDI R1, 1
    ADD R3, R1                ; phase advances once per real VM loop
    CALL update_so4
    PUSH R3                   ; exercise the downward hardware stack
    CALL write_acoustics
    POP R3
    CALL self_modify          ; safely patches only its own LDI immediate operand
    CALL housekeeping
    JMP main_loop

; Copy the Song-block epigraphy and ruler inscription into the CRDT heap.
copy_epigraphy:
    LDI R4, 0x60
    LDI R5, 8
    SHL R4, R5                ; destination = 0x6000
    LDI R5, 0x10
    LDI R6, 8
    SHL R5, R6                ; source = 0x1000
    LDI R0, EPIGRAPHY_WORDS
    MEMCPY R4, R5, R0
    LDI R4, 0x61
    SHL R4, R6                ; destination = 0x6100
    LDI R5, 0x10
    SHL R5, R6                ; source base = 0x1000
    LDI R1, 0x19
    ADD R5, R1                ; source = 0x1019 (immediately after first string)
    LDI R0, RULER_WORDS
    MEMCPY R4, R5, R0
    RET

; Host-facing optical, quantum, acoustic and polarity controls.
init_mmio:
    LDI R2, 0x20
    LDI R1, 8
    SHL R2, R1                ; R2 = 0x2000
    LDI R4, 93
    LDI R1, 1
    SHL R4, R1                ; 186 = 93 << 1
    ST R4, [R2+0]             ; OPTICS_CASCADE_ATTEN Q8.8
    LDI R4, 1
    LDI R1, 7
    SHL R4, R1                ; 128 = 1 << 7
    ST R4, [R2+3]             ; a finite initial SO(4) XW angular velocity
    LDI R4, 8
    ADD R2, R4                ; R2 = 0x2008
    LDI R4, 0
    ST R4, [R2+0]             ; SCALE_LOG10 = 0.0 (10^0)
    LDI R4, 64
    ST R4, [R2+1]             ; TDSE effective hbar
    ST R4, [R2+2]             ; ASEMIC_ENTROPY midpoint
    LDI R4, 11
    LDI R1, 4
    SHL R4, R1                ; 176 = 11 << 4
    ST R4, [R2+3]             ; FDTD C = 0.6875, below CFL 0.6929
    LDI R4, 4
    ADD R2, R4                ; R2 = 0x200c
    LDI R4, 12
    ST R4, [R2+0]             ; FDTD damping
    LDI R4, 0
    ST R4, [R2+1]             ; Yang paper polarity
    RET

; Clear the 0x2080..0x2fff instrument scratch region, word by word.
clear_scratch:
    LDI R4, 0x20
    LDI R1, 8
    SHL R4, R1                ; 0x2000
    LDI R5, 1
    LDI R2, 7
    SHL R5, R2                ; 0x0080
    ADD R4, R5                ; R4 = 0x2080
    LDI R5, 0x0f
    SHL R5, R1                ; 0x0f00
    LDI R6, 1
    LDI R2, 7
    SHL R6, R2                ; 0x0080
    ADD R5, R6                ; 3968 words remain
    LDI R0, 0
scratch_loop:
    ST R0, [R4+0]
    LDI R1, 1
    ADD R4, R1
    SUB R5, R1
    JNZ scratch_loop
    RET

; Draw a sixteen-mark Song ruler scale into 0x6200..0x620f.
draw_ruler_ticks:
    LDI R4, 0x62
    LDI R1, 8
    SHL R4, R1                ; 0x6200
    LDI R5, 0
    LDI R7, 16
    LDI R6, 1
ruler_loop:
    ST R5, [R4+0]
    ADD R4, R6
    ADD R5, R6
    SUB R7, R6
    JNZ ruler_loop
    RET

; Round 11 preset dispatcher: MMIO 0x201B selects 0..3. Host patches the word
; before boot (or through the controlled patch path); values above 3 wrap to 3.
select_preset:
    LDI R2, 0x20
    LDI R1, 8
    SHL R2, R1                ; 0x2000
    LDI R1, 0x1b
    ADD R2, R1                ; 0x201b = STRATA_PRESET
    LD R4, [R2+0]
    LDI R5, 3
    AND R4, R5                ; R4 = preset & 3
    JZ preset_zero
    LDI R6, 1
    LDI R12, 0
    ADD R12, R4
    SUB R12, R6               ; preset - 1
    JZ preset_one
    LDI R6, 2
    LDI R12, 0
    ADD R12, R4
    SUB R12, R6               ; preset - 2
    JZ preset_two
    CALL build_preset_waterside
    RET
preset_zero:
    CALL build_courtyard_walls
    RET
preset_one:
    CALL build_preset_corridor
    RET
preset_two:
    CALL build_preset_pavilion
    RET

; Self-modification block at a stable address. The first instruction jumps
; over the patch site; the site's low seven bits are rewritten every loop.
.org 0x0200
self_modify:
    JMP self_modify_body
patch_site:
    LDI R11, 42               ; @0x0201: only this immediate is ever changed
self_modify_body:
    LDI R10, 2
    LDI R1, 8
    SHL R10, R1               ; 0x0200
    LDI R1, 1
    ADD R10, R1               ; R10 = 0x0201
    LD R12, [R10+0]           ; preserve opcode and register fields
    LDI R13, 0x7f
    NOT R13                   ; 0xff80: preserve everything above the operand
    AND R12, R13
    LDI R14, 0
    ADD R14, R3
    LDI R1, 0x7f
    AND R14, R1               ; new operand depends on deterministic phase
    OR R12, R14
    ST R12, [R10+0]           ; instruction after this line was already fetched
    RET

; Six SO(4) angular velocities plus the hyperplane slice, updated from
; Q1.15 fixed-point trigonometry. Each parallel SHR converts Q1.15 to Q4.12.
update_so4:
    LDI R2, 0x20
    LDI R1, 8
    SHL R2, R1                ; 0x2000
    LDI R1, 1
    ADD R2, R1                ; base 0x2001
    LDI R14, 3
    SIN16 R13, R3
    SHR R13, R14
    ST R13, [R2+0]            ; OMEGA_XY
    COS16 R13, R3
    SHR R13, R14
    ST R13, [R2+1]            ; OMEGA_XZ
    LDI R4, 0
    ADD R4, R3
    LDI R5, 1
    SHL R4, R5
    SIN16 R13, R4
    SHR R13, R14
    ST R13, [R2+2]            ; OMEGA_XW
    LDI R4, 0
    ADD R4, R3
    LDI R6, 0x20
    LDI R5, 8
    SHL R6, R5                ; 0x2000
    ADD R4, R6
    COS16 R13, R4
    SHR R13, R14
    ST R13, [R2+3]            ; OMEGA_YZ
    LDI R4, 4
    ADD R2, R4                ; base 0x2005
    LDI R4, 0
    ADD R4, R3
    LDI R5, 4
    SHR R4, R5
    ST R4, [R2+0]             ; OMEGA_YW: slow integer drift
    LDI R4, 0
    ADD R4, R3
    LDI R5, 1
    SHL R4, R5
    COS16 R13, R4
    SHR R13, R14
    ST R13, [R2+1]            ; OMEGA_ZW
    LDI R4, 0
    ADD R4, R3
    LDI R5, 2
    SHR R4, R5
    SIN16 R13, R4
    SHR R13, R14
    ST R13, [R2+2]            ; SO4_W_SLICE breathing
    LDI R4, 0
    ADD R4, R3
    LDI R5, 3
    SHR R4, R5
    LDI R5, 0x3f
    AND R4, R5
    LDI R5, 5
    LDI R1, 5
    SHL R5, R1                ; 0x00a0
    ADD R4, R5
    ST R4, [R6+0]             ; OPTICS_CASCADE_ATTEN bounded Q8.8 breathing [0.625, 0.871]
    RET

; Populate all twelve acoustic channels from the twelve-lu table, then emit
; each trigger as an actual WAVE_EMIT instruction.
write_acoustics:
    LDI R9, 0x30
    LDI R1, 8
    SHL R9, R1                ; 0x3000
    LDI R1, 4
    OR R9, R1                 ; instrument=3, trigger=1, velocity=0
    LDI R6, 0x20
    LDI R1, 8
    SHL R6, R1                ; 0x2000
    LDI R1, 0x20
    ADD R6, R1                ; channel pointer = 0x2020
    LDI R7, 0x11
    LDI R1, 8
    SHL R7, R1                ; table pointer = 0x1100
    LDI R8, 12
acoustic_loop:
    LD R10, [R7+0]            ; twelve-lu base
    ADD R10, R3
    LDI R11, 0x3f
    AND R10, R11              ; lu_index is six bits
    LDI R11, 6
    SHL R10, R11              ; position field within control word
    OR R10, R9
    ST R10, [R6+0]            ; control word for channel
    LD R10, [R7+0]
    ADD R10, R3
    LDI R12, 0
    ADD R12, R10
    LDI R11, 8
    SHL R12, R11
    OR R10, R12
    ST R10, [R6+1]            ; x/y position word
    LDI R1, 1
    ADD R6, R1
    ADD R6, R1                ; advance two words
    ADD R7, R1                ; next lu entry
    SUB R8, R1
    JNZ acoustic_loop
    WAVE_EMIT 0
    WAVE_EMIT 1
    WAVE_EMIT 2
    WAVE_EMIT 3
    WAVE_EMIT 4
    WAVE_EMIT 5
    WAVE_EMIT 6
    WAVE_EMIT 7
    WAVE_EMIT 8
    WAVE_EMIT 9
    WAVE_EMIT 10
    WAVE_EMIT 11
    RET

; Publish deterministic instrument telemetry into scope scratch.
housekeeping:
    LDI R4, 0x20
    LDI R1, 8
    SHL R4, R1
    LDI R2, 1
    LDI R5, 7
    SHL R2, R5                ; 0x0080
    ADD R4, R2                ; 0x2080
    ST R3, [R4+0]
    LDI R5, 0
    ADD R5, R3
    LDI R1, 1
    SHR R5, R1
    ST R5, [R4+1]
    COS16 R5, R3
    ST R5, [R4+2]
    SIN16 R5, R3
    ST R5, [R4+3]
    RET

; Populate Song architectural walls and mineral lantern pillars into 0x3000..0x5FFF.
; Word encoding: [intensity:4 | emissive:1 | material:3 | density:8].
build_courtyard_walls:
    LDI R0, 0x70
    LDI R1, 0x6c
    ADD R0, R1                ; R0 = 0x00dc (pine-soot ink wall, density=220)
    LDI R4, 0x36
    LDI R5, 8
    SHL R4, R5
    LDI R1, 64
    ADD R4, R1                ; north lintel start (64, 54) = 0x3640
    LDI R6, 0x52
    SHL R6, R5
    ADD R6, R1                ; south lintel start (64, 82) = 0x5240
    LDI R7, 127
    LDI R1, 1
    ADD R7, R1                ; span = 128 columns
wall_h_loop:
    ST R0, [R4+0]
    ST R0, [R6+0]
    ADD R4, R1
    ADD R6, R1
    SUB R7, R1
    JNZ wall_h_loop
    ; Carve central courtyard gate on north lintel (x=124..131)
    LDI R4, 0x36
    SHL R4, R5
    LDI R1, 124
    ADD R4, R1
    LDI R7, 8
    LDI R2, 0
    LDI R1, 1
gate_loop:
    ST R2, [R4+0]
    ADD R4, R1
    SUB R7, R1
    JNZ gate_loop
    ; Vertical colonnades at x=64 and x=191 for y=54..82
    LDI R4, 0x36
    SHL R4, R5
    LDI R1, 64
    ADD R4, R1                ; left colonnade (64, 54)
    LDI R6, 0x36
    SHL R6, R5
    LDI R1, 127
    ADD R6, R1
    LDI R1, 64
    ADD R6, R1                ; right colonnade (191, 54)
    LDI R7, 29
    LDI R2, 1
    SHL R2, R5                ; row stride = 256 words
    LDI R1, 1
wall_v_loop:
    ST R0, [R4+0]
    ST R0, [R6+0]
    ADD R4, R2
    ADD R6, R2
    SUB R7, R1
    JNZ wall_v_loop
    ; Place cinnabar (HgS) lantern pillar at (88, 68) -> 0x4458
    LDI R4, 0x75
    LDI R5, 9
    SHL R4, R5                ; 0xEA00
    LDI R5, 0x7f
    ADD R4, R5                ; 0xEA7F
    LDI R5, 1
    LDI R1, 7
    SHL R5, R1                ; 0x0080
    OR R4, R5                 ; R4 = 0xEAFF (cinnabar, emissive, intensity 14)
    LDI R6, 0x44
    LDI R5, 8
    SHL R6, R5
    LDI R1, 88
    ADD R6, R1
    ST R4, [R6+0]
    ST R4, [R6+1]
    ; Place gold-leaf (Au) lantern pillar at (168, 68) -> 0x44A8
    LDI R4, 0x66
    LDI R5, 9
    SHL R4, R5                ; 0xCC00
    LDI R5, 0x7f
    ADD R4, R5                ; 0xCC7F
    LDI R5, 1
    LDI R1, 7
    SHL R5, R1                ; 0x0080
    OR R4, R5                 ; R4 = 0xCCFF (gold leaf, emissive, intensity 12)
    LDI R6, 0x44
    LDI R5, 8
    SHL R6, R5
    LDI R1, 84
    ADD R6, R1
    ADD R6, R1                ; 0x44A8
    ST R4, [R6+0]
    ST R4, [R6+1]
    RET

; ---- Round 11 preset helpers -------------------------------------------------
; fill_h: R4 = start address, R7 = word count, R0 = word (row-major, +1 stride)
fill_h:
    LDI R1, 1
fill_h_loop:
    ST R0, [R4+0]
    ADD R4, R1
    SUB R7, R1
    JNZ fill_h_loop
    RET

; fill_v: R4 = start address, R7 = word count, R0 = word (+256 row stride)
fill_v:
    LDI R2, 1
    LDI R1, 8
    SHL R2, R1                ; stride = 256
    LDI R1, 1
fill_v_loop:
    ST R0, [R4+0]
    ADD R4, R2
    SUB R7, R1
    JNZ fill_v_loop
    RET

; Preset 1 — 明堂辟雍: four-column colonnade with lintels and lanterns.
build_preset_corridor:
    LDI R0, 0x70
    LDI R1, 0x6c
    ADD R0, R1                ; pine-soot ink wall 0x00DC
    LDI R9, 48                ; first column x
    LDI R8, 4                 ; four columns
corridor_col_loop:
    LDI R4, 0x30
    LDI R1, 8
    SHL R4, R1                ; 0x3000 (y = 48)
    ADD R4, R9
    LDI R7, 41                ; y = 48..88
    CALL fill_v
    LDI R1, 48
    ADD R9, R1                ; next column
    LDI R1, 1
    SUB R8, R1
    JNZ corridor_col_loop
    ; north lintel y=48 x=48..192
    LDI R4, 0x30
    LDI R1, 8
    SHL R4, R1
    LDI R1, 48
    ADD R4, R1
    LDI R7, 127
    CALL fill_h
    LDI R7, 18
    CALL fill_h
    ; south lintel y=88
    LDI R4, 0x58
    LDI R1, 8
    SHL R4, R1
    LDI R1, 48
    ADD R4, R1
    LDI R7, 127
    CALL fill_h
    LDI R7, 18
    CALL fill_h
    ; cinnabar lantern pillar at (120,68)
    LDI R0, 0x75
    LDI R1, 9
    SHL R0, R1                ; 0xEA00
    LDI R1, 0x7f
    ADD R0, R1
    LDI R1, 1
    LDI R6, 7
    SHL R1, R6                ; 0x0080
    OR R0, R1                 ; 0xEAFF
    LDI R4, 0x44
    LDI R1, 8
    SHL R4, R1                ; 0x4400 (y = 68)
    LDI R1, 120
    ADD R4, R1
    ST R0, [R4+0]
    ; gold lantern pillar at (136,68)
    LDI R0, 0x66
    LDI R1, 9
    SHL R0, R1                ; 0xCC00
    LDI R1, 0x7f
    ADD R0, R1
    LDI R1, 1
    LDI R6, 7
    SHL R1, R6
    OR R0, R1                 ; 0xCCFF
    LDI R4, 0x44
    LDI R1, 8
    SHL R4, R1
    LDI R1, 68
    LDI R6, 1
    SHL R1, R6                ; 136 (LDI immediate is 7-bit)
    ADD R4, R1
    ST R0, [R4+0]
    RET

; Preset 2 — 浑天仪象: stacked railings, window column grid and projecting eave.
build_preset_pavilion:
    LDI R0, 0x70
    LDI R1, 0x6c
    ADD R0, R1                ; ink wall
    ; five rails y = 52,60,68,76,84 from x=70..185
    LDI R9, 0x34
    LDI R1, 8
    SHL R9, R1                ; 0x3400
    LDI R1, 70
    ADD R9, R1                ; 0x3446
    LDI R8, 5
pav_rail_loop:
    LDI R4, 0
    ADD R4, R9
    LDI R7, 116
    CALL fill_h
    LDI R1, 8
    LDI R6, 8
    SHL R1, R6                ; +0x0800 (8 rows)
    ADD R9, R1
    LDI R1, 1
    SUB R8, R1
    JNZ pav_rail_loop
    ; six window columns x = 70,94,118,142,166,185
    LDI R9, 70
    LDI R8, 6
pav_col_loop:
    LDI R4, 0x34
    LDI R1, 8
    SHL R4, R1                ; 0x3400 (y = 52)
    ADD R4, R9
    LDI R7, 33                ; y = 52..84
    CALL fill_v
    LDI R1, 24
    ADD R9, R1
    LDI R1, 1
    SUB R8, R1
    JNZ pav_col_loop
pav_col_done:
    ; projecting eave y=50 x=62..193
    LDI R4, 0x32
    LDI R1, 8
    SHL R4, R1
    LDI R1, 62
    ADD R4, R1
    LDI R7, 127
    CALL fill_h
    LDI R7, 5
    CALL fill_h
    RET

; Preset 3 — 空山石室: waterline, cross-water piers and a zigzag bridge.
build_preset_waterside:
    LDI R0, 0x70
    LDI R1, 0x6c
    ADD R0, R1                ; ink wall
    ; waterline y=90 x=40..215
    LDI R4, 0x5a
    LDI R1, 8
    SHL R4, R1
    LDI R1, 40
    ADD R4, R1
    LDI R7, 127
    CALL fill_h
    LDI R7, 49
    CALL fill_h
    ; piers x = 48..208 step 20, y = 78..90
    LDI R9, 48
    LDI R8, 9
water_pier_loop:
    LDI R4, 0x4e
    LDI R1, 8
    SHL R4, R1                ; 0x4E00 (y = 78)
    ADD R4, R9
    LDI R7, 13
    CALL fill_v
    LDI R1, 20
    ADD R9, R1
    LDI R1, 1
    SUB R8, R1
    JNZ water_pier_loop
    ; zigzag bridge: six alternating short runs
    LDI R9, 0x4a
    LDI R1, 8
    SHL R9, R1                ; 0x4A00 (y = 74)
    LDI R1, 56
    ADD R9, R1                ; 0x4A38
    LDI R8, 6
    LDI R11, 1
water_bridge_loop:
    LDI R4, 0
    ADD R4, R9
    LDI R7, 11
    CALL fill_h
    LDI R1, 12
    ADD R9, R1                ; x += 12
    LDI R1, 3
    LDI R6, 8
    SHL R1, R6                ; 0x0300 (3 rows)
    LDI R2, 1
    AND R2, R11
    JZ water_minus
    ADD R9, R1
    JMP water_bridge_after
water_minus:
    SUB R9, R1
water_bridge_after:
    LDI R2, 1
    ADD R11, R2
    LDI R2, 1
    SUB R8, R2
    JNZ water_bridge_loop
    RET

.org 0x1000
epigraphy_text:
    .str "宋刻本·天元一尺　测圆海镜：洞渊九容，天元一术。"
ruler_text:
    .str "宋刻营造尺｜一尺三十二分｜分十厘｜积黍定管。"

.org 0x1100
twelve_lu:
    .dw 0, 2, 4, 5, 7, 9, 11, 12, 14, 16, 17, 19