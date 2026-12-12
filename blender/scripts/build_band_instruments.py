"""
Headless Blender 5.3 script to sculpt, Cycles-bake, and export:
  public/assets/models/band_instruments.glb

Builds 4 Pixar/Storybook anatomy-matched prehistoric band instruments for
Multi-Dino Playdate 2.0 ("Dino Band Jam"), packed into 1 unified 1024^2
KTX2 PBR atlas (bake_metallic=True, precomputed MikkTSpace TANGENTs,
doubleSided=False, 4 primitives / 1 material):

  1. `inst_rex_bongo`       — Grounded twin carved-oak jungle bongos for Baby T-Rex
  2. `inst_trike_tambourine`— Grounded tripod Amber-Jingle Tambourine stand for Baby Triceratops
  3. `inst_brachio_chimes`  — Tall grounded Golden Bamboo Chime Tree for Baby Brachiosaurus
  4. `inst_ptero_panflute`  — Talon-held Golden Bamboo Pan-Flute for hovering Mini Pterodactyl

Run:
  /Applications/Blender.app/Contents/MacOS/Blender --background --python blender/scripts/build_band_instruments.py
"""

from __future__ import annotations

import math
import os
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

from nest_bake_utils import (  # noqa: E402
    bake_shared_pbr_atlas,
    export_ktx2_glb,
    render_nest_studio_shot,
)

ROOT_DIR = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
OUT_GLB = os.path.join(ROOT_DIR, "public", "assets", "models", "band_instruments.glb")
PREVIEW_PNG = os.path.join(ROOT_DIR, "blender", "work", "band_instruments_preview.png")


def reset_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)


def hex_rgba(hex_str: str) -> tuple[float, float, float, float]:
    h = hex_str.lstrip("#")
    r = int(h[0:2], 16) / 255.0
    g = int(h[2:4], 16) / 255.0
    b = int(h[4:6], 16) / 255.0

    def to_lin(c: float) -> float:
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4

    return (to_lin(r), to_lin(g), to_lin(b), 1.0)


def make_proc_mat(
    name: str,
    hex_a: str,
    hex_b: str,
    roughness: float = 0.55,
    metallic: float = 0.0,
    noise_scale: float = 28.0,
    bump_strength: float = 0.22,
    pattern: str = "noise",
    emit_hex: str | None = None,
    emit_strength: float = 0.0,
) -> bpy.types.Material:
    mat = bpy.data.materials.new(name)
    mat.use_backface_culling = True
    c1 = hex_rgba(hex_a)
    c2 = hex_rgba(hex_b)
    mat.diffuse_color = c1

    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Metallic"].default_value = metallic

    tex_coord = nt.nodes.new("ShaderNodeTexCoord")
    mapping = nt.nodes.new("ShaderNodeMapping")
    nt.links.new(tex_coord.outputs["Object"], mapping.inputs["Vector"])

    if pattern == "wood":
        mapping.inputs["Scale"].default_value = (1.0, 1.0, 4.5)
        tex = nt.nodes.new("ShaderNodeTexWave")
        tex.wave_type = "RINGS"
        tex.rings_direction = "Z"
        tex.inputs["Scale"].default_value = noise_scale * 0.4
        tex.inputs["Distortion"].default_value = 4.2
        tex.inputs["Detail"].default_value = 4.0
        nt.links.new(mapping.outputs["Vector"], tex.inputs["Vector"])
        fac_out = tex.outputs["Fac"]
    elif pattern == "wave":
        tex = nt.nodes.new("ShaderNodeTexWave")
        tex.wave_type = "BANDS"
        tex.bands_direction = "Z"
        tex.inputs["Scale"].default_value = noise_scale
        tex.inputs["Distortion"].default_value = 2.6
        tex.inputs["Detail"].default_value = 3.5
        nt.links.new(mapping.outputs["Vector"], tex.inputs["Vector"])
        fac_out = tex.outputs["Fac"]
    else:
        tex = nt.nodes.new("ShaderNodeTexNoise")
        tex.inputs["Scale"].default_value = noise_scale
        tex.inputs["Detail"].default_value = 5.0
        tex.inputs["Roughness"].default_value = 0.56
        nt.links.new(mapping.outputs["Vector"], tex.inputs["Vector"])
        fac_out = tex.outputs["Fac"]

    mix_col = nt.nodes.new("ShaderNodeMix")
    mix_col.data_type = "RGBA"
    mix_col.inputs["A"].default_value = c1
    mix_col.inputs["B"].default_value = c2
    nt.links.new(fac_out, mix_col.inputs["Factor"])
    nt.links.new(mix_col.outputs["Result"], bsdf.inputs["Base Color"])

    mr = nt.nodes.new("ShaderNodeMapRange")
    mr.inputs["To Min"].default_value = max(0.08, roughness - 0.08)
    mr.inputs["To Max"].default_value = min(0.95, roughness + 0.08)
    nt.links.new(fac_out, mr.inputs["Value"])
    nt.links.new(mr.outputs["Result"], bsdf.inputs["Roughness"])

    if bump_strength > 0.0:
        bump = nt.nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = bump_strength
        bump.inputs["Distance"].default_value = 0.0022
        nt.links.new(fac_out, bump.inputs["Height"])
        nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    if emit_hex is not None and emit_strength > 0.0:
        bsdf.inputs["Emission Color"].default_value = hex_rgba(emit_hex)
        bsdf.inputs["Emission Strength"].default_value = emit_strength

    return mat


def new_mesh_obj(name: str, bm: bmesh.types.BMesh, mat: bpy.types.Material) -> bpy.types.Object:
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    for poly in mesh.polygons:
        poly.use_smooth = True
    mesh.materials.append(mat)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    return obj


def join_objects(name: str, objs: list[bpy.types.Object]) -> bpy.types.Object:
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    joined = bpy.context.view_layer.objects.active
    joined.name = name
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return joined


def add_cylinder_between(
    name: str,
    p0: Vector,
    p1: Vector,
    r0: float,
    r1: float,
    segs: int,
    mat: bpy.types.Material,
) -> bpy.types.Object:
    vec = p1 - p0
    length = max(1e-4, vec.length)
    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        cap_tris=False,
        segments=segs,
        radius1=r0,
        radius2=r1,
        depth=length,
    )
    rot = Vector((0, 0, 1)).rotation_difference(vec.normalized()).to_matrix().to_4x4()
    mid = (p0 + p1) * 0.5
    bmesh.ops.transform(bm, matrix=Matrix.Translation(mid) @ rot, verts=bm.verts)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return new_mesh_obj(name, bm, mat)


# ---------------------------------------------------------------------------
# 1. Baby T-Rex — Grounded Twin Jungle Bongos (`inst_rex_bongo`)
# ---------------------------------------------------------------------------


def build_rex_bongo(mats: dict[str, bpy.types.Material]) -> bpy.types.Object:
    """Grounded twin carved-oak jungle bongos at Z=0, slightly angled toward Rex's arms."""
    parts: list[bpy.types.Object] = []

    specs = [
        ("bongo_L", -0.062, 0.056, 0.044, 0.165),
        ("bongo_R", 0.056, 0.048, 0.038, 0.148),
    ]
    for tag, cx, r_top, r_bot, height in specs:
        # Tapered curved oak shell (revolved barrel silhouette resting solidly at Z = 0)
        bm = bmesh.new()
        segs = 18
        rings = [
            (r_bot * 0.96, 0.0),
            (r_bot * 1.04, height * 0.14),
            (r_bot * 1.02, height * 0.45),
            (r_top * 1.04, height * 0.80),
            (r_top, height * 0.96),
            (r_top * 0.86, height * 0.97),
        ]
        n_r = len(rings)
        grid: list[list[bmesh.types.BMVert]] = []
        for i in range(segs):
            ang = (i / segs) * math.tau
            ca, sa = math.cos(ang), math.sin(ang)
            grid.append([bm.verts.new((cx + r * ca, r * sa, z)) for (r, z) in rings])
        for i in range(segs):
            ni = (i + 1) % segs
            for p in range(n_r - 1):
                bm.faces.new((grid[i][p], grid[ni][p], grid[ni][p + 1], grid[i][p + 1]))
        # Cap bottom & top cleanly
        bm.faces.new([grid[i][0] for i in range(segs - 1, -1, -1)])
        bm.faces.new([grid[i][-1] for i in range(segs)])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        parts.append(new_mesh_obj(f"{tag}_shell", bm, mats["wood_oak"]))

        # Taut cream parchment drumhead
        head_bm = bmesh.new()
        bmesh.ops.create_cone(
            head_bm,
            cap_ends=True,
            cap_tris=False,
            segments=18,
            radius1=r_top * 0.95,
            radius2=r_top * 0.93,
            depth=0.012,
        )
        bmesh.ops.translate(head_bm, verts=head_bm.verts, vec=Vector((cx, 0.0, height)))
        parts.append(new_mesh_obj(f"{tag}_head", head_bm, mats["parchment"]))

        # Golden brass tension hoop + decorative teal painted belly stripe
        for band_i, (bz, br, bmat) in enumerate([
            (height * 0.93, r_top * 1.05, mats["gold_metal"]),
            (height * 0.56, (r_bot + r_top) * 0.535, mats["teal_accent"]),
            (height * 0.12, r_bot * 1.05, mats["wood_dark"]),
        ]):
            rbm = bmesh.new()
            bmesh.ops.create_cone(
                rbm,
                cap_ends=True,
                cap_tris=False,
                segments=18,
                radius1=br,
                radius2=br,
                depth=0.014 if band_i == 1 else 0.011,
            )
            bmesh.ops.translate(rbm, verts=rbm.verts, vec=Vector((cx, 0.0, bz)))
            parts.append(new_mesh_obj(f"{tag}_band_{band_i}", rbm, bmat))

        # Raised amber dino-paw dot emblem on drumhead
        paw_bm = bmesh.new()
        bmesh.ops.create_cone(
            paw_bm,
            cap_ends=True,
            cap_tris=False,
            segments=8,
            radius1=r_top * 0.28,
            radius2=r_top * 0.19,
            depth=0.004,
        )
        bmesh.ops.translate(paw_bm, verts=paw_bm.verts, vec=Vector((cx, 0.0, height + 0.007)))
        parts.append(new_mesh_obj(f"{tag}_paw", paw_bm, mats["amber_glow"]))

    # Carved wooden center bridge block linking the two drums cleanly
    bridge_bm = bmesh.new()
    bmesh.ops.create_cube(bridge_bm, size=1.0)
    bmesh.ops.scale(bridge_bm, vec=Vector((0.056, 0.032, 0.052)), verts=bridge_bm.verts)
    bmesh.ops.translate(bridge_bm, verts=bridge_bm.verts, vec=Vector((-0.003, 0.0, 0.088)))
    parts.append(new_mesh_obj("bongo_bridge", bridge_bm, mats["wood_dark"]))

    return join_objects("inst_rex_bongo", parts)


# ---------------------------------------------------------------------------
# 2. Baby Triceratops — Grounded Tripod Tambourine Stand (`inst_trike_tambourine`)
# ---------------------------------------------------------------------------


def build_trike_tambourine_stand(mats: dict[str, bpy.types.Material]) -> bpy.types.Object:
    """Grounded carved-oak tripod stand holding an angled Amber-Jingle Dino Tambourine at Z=0.185m."""
    parts: list[bpy.types.Object] = []

    # 1. Three sturdy carved-oak tripod legs + center wooden collar resting solidly at Z = 0
    hub = Vector((0.0, 0.0, 0.125))
    for i in range(3):
        ang = (i / 3.0) * math.tau + math.pi / 6.0
        foot = Vector((math.cos(ang) * 0.088, math.sin(ang) * 0.088, 0.004))
        parts.append(add_cylinder_between(f"trike_leg_{i}", foot, hub, 0.011, 0.0095, 8, mats["wood_dark"]))
        # Little rounded wooden foot pad flat on Z = 0
        f_bm = bmesh.new()
        bmesh.ops.create_cone(
            f_bm, cap_ends=True, cap_tris=False, segments=8, radius1=0.015, radius2=0.012, depth=0.008
        )
        bmesh.ops.translate(f_bm, verts=f_bm.verts, vec=Vector((foot.x, foot.y, 0.004)))
        parts.append(new_mesh_obj(f"trike_foot_{i}", f_bm, mats["wood_oak"]))

    # Center oak post rising up to cradle the tambourine
    post_top = Vector((0.0, 0.0, 0.172))
    parts.append(add_cylinder_between("trike_post", Vector((0, 0, 0.105)), post_top, 0.014, 0.012, 10, mats["wood_oak"]))

    # Golden brass collar ring around tripod hub
    col_bm = bmesh.new()
    bmesh.ops.create_cone(
        col_bm, cap_ends=True, cap_tris=False, segments=12, radius1=0.022, radius2=0.020, depth=0.018
    )
    bmesh.ops.translate(col_bm, verts=col_bm.verts, vec=hub)
    parts.append(new_mesh_obj("trike_collar", col_bm, mats["gold_metal"]))

    # 2. Angled Amber-Jingle Tambourine mounted cleanly atop the stand (tilted 32 deg toward Trike!)
    tamb_parts: list[bpy.types.Object] = []
    segs = 18
    profile = [
        (0.062, -0.016),
        (0.076, -0.015),
        (0.074, -0.007),
        (0.074, 0.007),
        (0.076, 0.015),
        (0.062, 0.016),
    ]
    n_p = len(profile)
    hoop_bm = bmesh.new()
    ring_verts: list[list[bmesh.types.BMVert]] = []
    for i in range(segs):
        ang = (i / segs) * math.tau
        ca, sa = math.cos(ang), math.sin(ang)
        ring_verts.append([hoop_bm.verts.new((r * ca, r * sa, z)) for (r, z) in profile])
    for i in range(segs):
        ni = (i + 1) % segs
        for p in range(n_p):
            np_idx = (p + 1) % n_p
            hoop_bm.faces.new((
                ring_verts[i][p],
                ring_verts[ni][p],
                ring_verts[ni][np_idx],
                ring_verts[i][np_idx],
            ))
    bmesh.ops.recalc_face_normals(hoop_bm, faces=hoop_bm.faces)
    tamb_parts.append(new_mesh_obj("tt_hoop", hoop_bm, mats["wood_oak"]))

    head_bm = bmesh.new()
    bmesh.ops.create_cone(
        head_bm, cap_ends=True, cap_tris=False, segments=18, radius1=0.064, radius2=0.064, depth=0.010
    )
    bmesh.ops.translate(head_bm, verts=head_bm.verts, vec=Vector((0, 0, 0.010)))
    tamb_parts.append(new_mesh_obj("tt_head", head_bm, mats["parchment"]))

    # Raised amber 3-toe dino-paw emblem on top
    for p_name, px, py, pr in [
        ("tt_heel", 0.0, -0.010, 0.016),
        ("tt_t1", -0.016, 0.011, 0.0075),
        ("tt_t2", 0.0, 0.017, 0.0080),
        ("tt_t3", 0.016, 0.011, 0.0075),
    ]:
        pbm = bmesh.new()
        bmesh.ops.create_cone(
            pbm, cap_ends=True, cap_tris=False, segments=8, radius1=pr, radius2=pr * 0.7, depth=0.004
        )
        bmesh.ops.translate(pbm, verts=pbm.verts, vec=Vector((px, py, 0.0165)))
        tamb_parts.append(new_mesh_obj(p_name, pbm, mats["amber_glow"]))

    # 6 golden brass jingle zill pairs around rim
    for idx in range(6):
        ang = (idx / 6.0) * math.tau + math.pi / 6.0
        zx = math.cos(ang) * 0.076
        zy = math.sin(ang) * 0.076
        for pair_i, z_off in enumerate((-0.0034, 0.0034)):
            zbm = bmesh.new()
            bmesh.ops.create_cone(
                zbm, cap_ends=True, cap_tris=False, segments=8, radius1=0.013, radius2=0.011, depth=0.0026
            )
            bmesh.ops.translate(zbm, verts=zbm.verts, vec=Vector((zx, zy, z_off)))
            tamb_parts.append(
                new_mesh_obj(f"tt_zill_{idx}_{pair_i}", zbm, mats["gold_glow"] if pair_i == 1 else mats["gold_metal"])
            )

    # Tilt tambourine +34 deg toward Trike (-Y in Blender = +Z facing Trike in Three.js) so drumhead & paw face forward!
    tilt_m = Matrix.Translation(Vector((0.0, 0.0, 0.188))) @ Matrix.Rotation(math.radians(34.0), 4, "X")
    for tp in tamb_parts:
        tp.data.transform(tilt_m)
        parts.append(tp)

    return join_objects("inst_trike_tambourine", parts)


# ---------------------------------------------------------------------------
# 3. Baby Brachiosaurus — Tall Golden Bamboo Chime Tree (`inst_brachio_chimes`)
# ---------------------------------------------------------------------------


def build_brachio_chime_tree(mats: dict[str, bpy.types.Material]) -> bpy.types.Object:
    """Tall grounded golden bamboo chime arch (~0.45m tall) matching Brachio's gentle long neck."""
    parts: list[bpy.types.Object] = []

    # 1. Grounded flared carved-oak pedestal base at Z = 0
    base_bm = bmesh.new()
    bmesh.ops.create_cone(
        base_bm, cap_ends=True, cap_tris=False, segments=18, radius1=0.088, radius2=0.068, depth=0.022
    )
    bmesh.ops.translate(base_bm, verts=base_bm.verts, vec=Vector((0.0, 0.0, 0.011)))
    parts.append(new_mesh_obj("chime_base", base_bm, mats["wood_dark"]))

    # Decorative golden ring around pedestal
    ring_bm = bmesh.new()
    bmesh.ops.create_cone(
        ring_bm, cap_ends=True, cap_tris=False, segments=18, radius1=0.072, radius2=0.070, depth=0.008
    )
    bmesh.ops.translate(ring_bm, verts=ring_bm.verts, vec=Vector((0.0, 0.0, 0.024)))
    parts.append(new_mesh_obj("chime_base_ring", ring_bm, mats["gold_metal"]))

    # 2. Twin curved wooden uprights rising to a crossbar at Z = 0.43m
    for side_i, sx in enumerate((-0.072, 0.072)):
        p_bot = Vector((sx * 0.72, 0.0, 0.020))
        p_mid = Vector((sx * 1.06, 0.0, 0.240))
        p_top = Vector((sx * 0.96, 0.0, 0.430))
        parts.append(add_cylinder_between(f"chime_post_a_{side_i}", p_bot, p_mid, 0.013, 0.011, 8, mats["wood_oak"]))
        parts.append(add_cylinder_between(f"chime_post_b_{side_i}", p_mid, p_top, 0.011, 0.0095, 8, mats["wood_oak"]))

    # Top oak crossbar + finial knobs + twin emerald leaf accents
    parts.append(
        add_cylinder_between(
            "chime_bar", Vector((-0.092, 0.0, 0.430)), Vector((0.092, 0.0, 0.430)), 0.011, 0.011, 10, mats["wood_oak"]
        )
    )
    for k_i, kx in enumerate((-0.096, 0.096)):
        kbm = bmesh.new()
        bmesh.ops.create_icosphere(kbm, subdivisions=1, radius=0.015)
        bmesh.ops.translate(kbm, verts=kbm.verts, vec=Vector((kx, 0.0, 0.430)))
        parts.append(new_mesh_obj(f"chime_knob_{k_i}", kbm, mats["amber_glow"]))

    # Sculpted emerald leaf crown perched on top-left & top-right of the crossbar
    for l_i, (lx, lyaw) in enumerate([(-0.048, 0.38), (0.048, -0.38)]):
        lbm = bmesh.new()
        bmesh.ops.create_cone(
            lbm, cap_ends=True, cap_tris=False, segments=8, radius1=0.018, radius2=0.004, depth=0.054
        )
        rot = Matrix.Rotation(math.radians(64.0), 4, "Y") if lx > 0 else Matrix.Rotation(math.radians(-64.0), 4, "Y")
        rot = Matrix.Rotation(lyaw, 4, "Z") @ rot
        for v in lbm.verts:
            v.co.y *= 0.35
        bmesh.ops.transform(lbm, matrix=Matrix.Translation(Vector((lx, 0.0, 0.452))) @ rot, verts=lbm.verts)
        bmesh.ops.recalc_face_normals(lbm, faces=lbm.faces)
        parts.append(new_mesh_obj(f"chime_leaf_{l_i}", lbm, mats["leaf_green"]))

    # 3. Five graduated shimmering golden-amber bamboo chime tubes suspended from crossbar!
    tube_xs = [-0.056, -0.028, 0.0, 0.028, 0.056]
    tube_lens = [0.195, 0.172, 0.150, 0.128, 0.108]
    for i, (tx, tlen) in enumerate(zip(tube_xs, tube_lens, strict=True)):
        # Suspension cord
        parts.append(
            add_cylinder_between(
                f"chime_cord_{i}",
                Vector((tx, 0.0, 0.426)),
                Vector((tx, 0.0, 0.396)),
                0.0022,
                0.0022,
                5,
                mats["parchment"],
            )
        )
        # Chime tube (alternating golden brass and glowing starlight amber!)
        top_z = 0.396
        bot_z = top_z - tlen
        tmat = mats["gold_glow"] if i % 2 == 0 else mats["gold_metal"]
        parts.append(
            add_cylinder_between(
                f"chime_tube_{i}",
                Vector((tx, 0.0, bot_z)),
                Vector((tx, 0.0, top_z)),
                0.0095,
                0.0095,
                10,
                tmat,
            )
        )
        # Cute bamboo/brass ring node near bottom of each chime
        nbm = bmesh.new()
        bmesh.ops.create_cone(
            nbm, cap_ends=True, cap_tris=False, segments=10, radius1=0.0115, radius2=0.0115, depth=0.007
        )
        bmesh.ops.translate(nbm, verts=nbm.verts, vec=Vector((tx, 0.0, bot_z + 0.014)))
        parts.append(new_mesh_obj(f"chime_node_{i}", nbm, mats["periwinkle_accent"]))

    return join_objects("inst_brachio_chimes", parts)


# ---------------------------------------------------------------------------
# 4. Mini Pterodactyl — Talon-Held Golden Bamboo Pan-Flute (`inst_ptero_panflute`)
# ---------------------------------------------------------------------------


def build_ptero_panflute(mats: dict[str, bpy.types.Material]) -> bpy.types.Object:
    """Compact golden bamboo pan-flute centered at (0,0,0) for hovering Mini Pterodactyl."""
    parts: list[bpy.types.Object] = []

    pipe_count = 6
    spacing = 0.0185
    start_x = -0.5 * (pipe_count - 1) * spacing
    lengths = [0.092, 0.082, 0.072, 0.063, 0.055, 0.048]
    top_z = 0.036

    for i, plen in enumerate(lengths):
        px = start_x + i * spacing
        # Gentle pan-flute curve along Y so it looks handcrafted & organic
        py = -abs(i - 2.5) * 0.0032
        bot_z = top_z - plen
        pmat = mats["bamboo_gold"] if i % 2 == 0 else mats["gold_metal"]
        parts.append(
            add_cylinder_between(
                f"flute_pipe_{i}",
                Vector((px, py, bot_z)),
                Vector((px, py, top_z)),
                0.0076,
                0.0078,
                10,
                pmat,
            )
        )
        # Darker mouthpiece bore recess ring on top
        mbm = bmesh.new()
        bmesh.ops.create_cone(
            mbm, cap_ends=True, cap_tris=False, segments=10, radius1=0.0052, radius2=0.0052, depth=0.003
        )
        bmesh.ops.translate(mbm, verts=mbm.verts, vec=Vector((px, py, top_z + 0.001)))
        parts.append(new_mesh_obj(f"flute_mouth_{i}", mbm, mats["wood_dark"]))

    # Twin terracotta leather binding bands wrapping across all 6 pipes!
    for b_i, bz in enumerate((0.016, -0.006)):
        bbm = bmesh.new()
        bmesh.ops.create_cube(bbm, size=1.0)
        bmesh.ops.scale(bbm, vec=Vector((0.118, 0.022, 0.012)), verts=bbm.verts)
        bmesh.ops.translate(bbm, verts=bbm.verts, vec=Vector((0.0, -0.004, bz)))
        parts.append(new_mesh_obj(f"flute_band_{b_i}", bbm, mats["terracotta_strap"]))

    # Glowing amber gemstone clasp in the center
    cbm = bmesh.new()
    bmesh.ops.create_icosphere(cbm, subdivisions=1, radius=0.010)
    for v in cbm.verts:
        v.co.y *= 0.6
        v.co += Vector((0.0, -0.014, 0.005))
    parts.append(new_mesh_obj("flute_clasp", cbm, mats["amber_glow"]))

    return join_objects("inst_ptero_panflute", parts)


def main() -> None:
    reset_scene()

    mats = {
        "wood_oak": make_proc_mat("bi_wood_oak", "#B87B44", "#845026", roughness=0.56, noise_scale=24.0, bump_strength=0.32, pattern="wood"),
        "wood_dark": make_proc_mat("bi_wood_dark", "#6B4223", "#462812", roughness=0.66, noise_scale=28.0, bump_strength=0.34, pattern="wood"),
        "parchment": make_proc_mat("bi_parchment", "#F4E8D1", "#DCC7A4", roughness=0.82, noise_scale=78.0, bump_strength=0.22),
        "gold_metal": make_proc_mat("bi_gold", "#F5C84B", "#D6971E", roughness=0.22, metallic=0.88, noise_scale=42.0, bump_strength=0.10),
        "gold_glow": make_proc_mat("bi_gold_glow", "#FFE36E", "#F2AE24", roughness=0.20, metallic=0.72, noise_scale=36.0, bump_strength=0.12, emit_hex="#FFD84A", emit_strength=0.68),
        "amber_glow": make_proc_mat("bi_amber", "#F79E16", "#C45A08", roughness=0.16, metallic=0.22, noise_scale=30.0, bump_strength=0.14, emit_hex="#F7A01E", emit_strength=0.45),
        "bamboo_gold": make_proc_mat("bi_bamboo", "#E6B856", "#C48E2E", roughness=0.36, metallic=0.12, noise_scale=34.0, bump_strength=0.22, pattern="wave"),
        "terracotta_strap": make_proc_mat("bi_terra", "#D45C3B", "#9E3B20", roughness=0.72, noise_scale=52.0, bump_strength=0.26),
        "teal_accent": make_proc_mat("bi_teal", "#3AC2B5", "#207D76", roughness=0.38, noise_scale=44.0, bump_strength=0.18, emit_hex="#3AC2B5", emit_strength=0.15),
        "periwinkle_accent": make_proc_mat("bi_peri", "#7FA6F2", "#527CE0", roughness=0.34, noise_scale=42.0, bump_strength=0.16, emit_hex="#7FA6F2", emit_strength=0.22),
        "leaf_green": make_proc_mat("bi_leaf", "#44BD5E", "#29823E", roughness=0.46, noise_scale=36.0, bump_strength=0.22, pattern="wave"),
    }

    rex_bongo = build_rex_bongo(mats)
    trike_tamb = build_trike_tambourine_stand(mats)
    brachio_chimes = build_brachio_chime_tree(mats)
    ptero_flute = build_ptero_panflute(mats)

    export_objs = [rex_bongo, trike_tamb, brachio_chimes, ptero_flute]

    bake_shared_pbr_atlas(
        export_objs,
        prefix="band_instruments",
        tex_size=1024,
        orm_size=512,
        island_margin=0.016,
        ao_tint_srgb=(0.40, 0.32, 0.24),
        ao_strength=0.40,
        ao_samples=16,
        isolate_ao_per_object=True,
        bake_metallic=True,
        bake_emission=True,
        emission_strength=1.0,
        normal_strength=0.95,
        coat_weight=0.0,
        double_sided=False,
    )

    raw_kb, stripped_kb = export_ktx2_glb(OUT_GLB, export_objs)
    total_tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in export_objs)
    print(
        f"[build_band_instruments] Exported {OUT_GLB} "
        f"({stripped_kb / (1024 * 1024):.2f} MiB, raw {raw_kb / (1024 * 1024):.2f} MiB, "
        f"{total_tris:,} tris, {len(export_objs)} nodes)"
    )

    if os.environ.get("SKIP_PREVIEW") != "1":
        rex_bongo.location = (-0.28, 0.0, 0.0)
        trike_tamb.location = (-0.08, 0.0, 0.0)
        brachio_chimes.location = (0.14, 0.0, 0.0)
        ptero_flute.location = (0.32, 0.0, 0.14)
        render_nest_studio_shot(
            PREVIEW_PNG,
            cam_pos=Vector((0.02, -0.92, 0.34)),
            target=Vector((0.02, 0.0, 0.18)),
            lens=42.0,
            res=1024,
            samples=20,
        )
        print(f"[build_band_instruments] Rendered studio preview: {PREVIEW_PNG}")


if __name__ == "__main__":
    main()
