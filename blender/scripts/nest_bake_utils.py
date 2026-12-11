"""Shared headless Blender 5.3 Cycles PBR baking, KTX2 export, and studio preview utilities
for the Cozy Floor Nest (`egg_and_nest.glb` and `nest_upgrades.glb`).
"""

from __future__ import annotations

import os
import sys
import bpy
import numpy as np
from mathutils import Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)
from glb_ktx2_strip import strip_ktx2_fallback_images  # noqa: E402


def srgb_to_linear(c: float) -> float:
    if c <= 0.04045:
        return c / 12.92
    return ((c + 0.055) / 1.055) ** 2.4


def hex_rgba(hex_str: str, alpha: float = 1.0) -> tuple[float, float, float, float]:
    h = hex_str.lstrip("#")
    return (
        srgb_to_linear(int(h[0:2], 16) / 255.0),
        srgb_to_linear(int(h[2:4], 16) / 255.0),
        srgb_to_linear(int(h[4:6], 16) / 255.0),
        alpha,
    )


def arr_linear_to_srgb(arr: np.ndarray) -> np.ndarray:
    a = np.clip(arr, 0.0, 1.0)
    return np.where(a <= 0.0031308, a * 12.92, 1.055 * np.power(a, 1.0 / 2.4) - 0.055)


def arr_srgb_to_linear(arr: np.ndarray) -> np.ndarray:
    a = np.clip(arr, 0.0, 1.0)
    return np.where(a <= 0.04045, a / 12.92, np.power((a + 0.055) / 1.055, 2.4))


def _has_metal_gpu() -> bool:
    if sys.platform != "darwin":
        return False
    try:
        prefs = bpy.context.preferences.addons["cycles"].preferences
        prefs.compute_device_type = "METAL"
        prefs.refresh_devices()
        return any(d.type == "METAL" for d in prefs.devices)
    except Exception:
        return False


def configure_studio_render_engine(scene, cycles_samples: int = 24) -> None:
    """Use EEVEE only when Metal GPU is accessible; otherwise Cycles CPU + OIDN."""
    if os.environ.get("BLENDER_STUDIO_CPU") != "1" and _has_metal_gpu():
        scene.render.engine = "BLENDER_EEVEE"
    else:
        scene.render.engine = "CYCLES"
        scene.cycles.device = "CPU"
        scene.cycles.samples = cycles_samples
        scene.cycles.use_adaptive_sampling = True
        scene.cycles.use_denoising = True
        scene.cycles.max_bounces = 4
        scene.cycles.diffuse_bounces = 2
        scene.cycles.glossy_bounces = 2
        scene.cycles.transmission_bounces = 0
        scene.cycles.volume_bounces = 0
        scene.cycles.transparent_max_bounces = 4


def configure_cycles_bake(scene, samples: int = 16) -> None:
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = samples
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.use_denoising = False
    scene.cycles.max_bounces = 2
    scene.cycles.diffuse_bounces = 1
    scene.cycles.glossy_bounces = 1
    scene.cycles.transmission_bounces = 0
    scene.cycles.volume_bounces = 0
    scene.render.bake.use_selected_to_active = False
    scene.render.bake.use_clear = True
    scene.render.bake.margin_type = "EXTEND"


def get_or_create_gltf_orm_group():
    ng = bpy.data.node_groups.get("glTF Material Output")
    if ng is None:
        ng = bpy.data.node_groups.new("glTF Material Output", "ShaderNodeTree")
        ng.interface.new_socket(name="Occlusion", in_out="INPUT", socket_type="NodeSocketFloat")
    return ng


def wire_packed_orm(nt, bsdf, orm_img) -> None:
    orm_tex = nt.nodes.new("ShaderNodeTexImage")
    orm_tex.image = orm_img
    sep = nt.nodes.new("ShaderNodeSeparateColor")
    nt.links.new(orm_tex.outputs["Color"], sep.inputs["Color"])
    nt.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
    nt.links.new(sep.outputs["Blue"], bsdf.inputs["Metallic"])

    gltf_out = nt.nodes.new("ShaderNodeGroup")
    gltf_out.node_tree = get_or_create_gltf_orm_group()
    nt.links.new(sep.outputs["Red"], gltf_out.inputs["Occlusion"])


def smart_unwrap_objects(objs: list, island_margin: float = 0.015, angle_limit_deg: float = 62.0) -> None:
    """Jointly smart-project a list of mesh objects onto a clean non-overlapping UV atlas."""
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objs:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(
        angle_limit=angle_limit_deg * (3.14159265 / 180.0),
        island_margin=island_margin,
        area_weight=0.0,
        correct_aspect=True,
        scale_to_bounds=True,
    )
    bpy.ops.object.mode_set(mode="OBJECT")


def triangulate_ngons(objs: list) -> None:
    """Triangulate only >4-sided faces so Blender 5.3 MikkTSpace export_tangents=True always succeeds."""
    for obj in objs:
        if obj.type != "MESH":
            continue
        bpy.ops.object.select_all(action="DESELECT")
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_all(action="DESELECT")
        bpy.ops.mesh.select_face_by_sides(number=4, type="GREATER")
        bpy.ops.mesh.quads_convert_to_tris(quad_method="BEAUTY", ngon_method="BEAUTY")
        bpy.ops.object.mode_set(mode="OBJECT")
        obj.data.validate(verbose=False)


def _add_active_bake_image_node(mats: list, img) -> list[tuple]:
    created = []
    for mat in mats:
        if mat is None or not mat.use_nodes:
            continue
        nt = mat.node_tree
        node = nt.nodes.new("ShaderNodeTexImage")
        node.image = img
        for n in nt.nodes:
            n.select = False
        node.select = True
        nt.nodes.active = node
        created.append((nt, node))
    return created


def _remove_bake_nodes(created: list[tuple]) -> None:
    for nt, node in created:
        nt.nodes.remove(node)


def bake_shared_pbr_atlas(
    objs: list,
    prefix: str,
    tex_size: int = 1024,
    orm_size: int = 512,
    island_margin: float = 0.015,
    ao_tint_srgb: tuple[float, float, float] = (0.42, 0.34, 0.25),
    ao_strength: float = 0.48,
    ao_samples: int = 16,
    isolate_ao_per_object: bool = False,
    bake_emission: bool = False,
    sheen_weight: float = 0.0,
    sheen_roughness: float = 0.65,
    sheen_tint_hex: str = "#B0C896",
    coat_weight: float = 0.0,
    coat_roughness: float = 0.3,
    normal_strength: float = 1.0,
    emission_strength: float = 0.0,
    metallic_val: float = 0.0,
    bake_metallic: bool = False,
    double_sided: bool = False,
    unwrap: bool = True,
) -> tuple:
    """Bake DIFFUSE, AO, NORMAL, ROUGHNESS (and optional METALLIC / EMIT) across `objs` into 1 shared PBR material.

    Returns (baked_material, imgs_dict).
    """
    scene = bpy.context.scene
    configure_cycles_bake(scene, samples=ao_samples)
    if unwrap:
        smart_unwrap_objects(objs, island_margin=island_margin)

    # Keep bake margin strictly below UV island margin so adjacent islands never bleed!
    margin_px = max(4, min(14, int(tex_size * island_margin * 0.65)))
    orm_margin_px = max(2, min(8, int(orm_size * island_margin * 0.65)))

    # Collect all procedural source materials used across `objs`
    src_mats = []
    seen = set()
    for obj in objs:
        for mat in obj.data.materials:
            if mat and mat.name not in seen:
                seen.add(mat.name)
                src_mats.append(mat)

    # Temporarily hide all other scene objects so they don't pollute AO rays
    target_set = set(objs)
    prev_hide = {}
    for o in bpy.context.scene.objects:
        prev_hide[o] = o.hide_render
        if o not in target_set:
            o.hide_render = True
        else:
            o.hide_render = False

    def select_targets(subset: list) -> None:
        bpy.ops.object.select_all(action="DESELECT")
        for o in subset:
            o.select_set(True)
        bpy.context.view_layer.objects.active = subset[0]

    # 1. Bake DIFFUSE (color pass only — pure Base Color albedo).
    # When baking metallic materials into the same atlas, Cycles DIFFUSE pass scales by (1 - Metallic),
    # which would blacken metals! Temporarily zero Metallic during DIFFUSE color bake, then restore.
    saved_metallic = []
    if bake_metallic:
        for mat in src_mats:
            if mat is None or not mat.use_nodes:
                continue
            nt = mat.node_tree
            bsdf_node = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
            if bsdf_node is None:
                continue
            m_inp = bsdf_node.inputs.get("Metallic")
            if m_inp is None:
                continue
            prev_links = [lnk.from_socket for lnk in m_inp.links]
            prev_val = float(m_inp.default_value)
            for lnk in list(m_inp.links):
                nt.links.remove(lnk)
            m_inp.default_value = 0.0
            saved_metallic.append((nt, m_inp, prev_val, prev_links))

    diff_img = bpy.data.images.new(f"{prefix}_diff_raw", tex_size, tex_size, alpha=False, float_buffer=True)
    diff_img.colorspace_settings.name = "Linear Rec.709"
    created = _add_active_bake_image_node(src_mats, diff_img)
    scene.render.bake.margin = margin_px
    scene.render.bake.use_pass_direct = False
    scene.render.bake.use_pass_indirect = False
    scene.render.bake.use_pass_color = True
    select_targets(objs)
    bpy.ops.object.bake(type="DIFFUSE")
    _remove_bake_nodes(created)

    for nt, m_inp, prev_val, prev_links in saved_metallic:
        m_inp.default_value = prev_val
        for sock in prev_links:
            nt.links.new(sock, m_inp)

    # 2. Bake Tangent-Space MikkTSpace NORMAL
    norm_img = bpy.data.images.new(f"{prefix}_normal", tex_size, tex_size, alpha=False, float_buffer=False)
    norm_img.colorspace_settings.name = "Non-Color"
    created = _add_active_bake_image_node(src_mats, norm_img)
    scene.render.bake.margin = margin_px
    scene.render.bake.normal_space = "TANGENT"
    select_targets(objs)
    bpy.ops.object.bake(type="NORMAL")
    _remove_bake_nodes(created)

    # 3. Bake AO (at orm_size)
    ao_img = bpy.data.images.new(f"{prefix}_ao_raw", orm_size, orm_size, alpha=False, float_buffer=True)
    ao_img.colorspace_settings.name = "Non-Color"
    created = _add_active_bake_image_node(src_mats, ao_img)
    scene.render.bake.margin = orm_margin_px
    if isolate_ao_per_object and len(objs) > 1:
        scene.render.bake.use_clear = True
        for idx, o in enumerate(objs):
            for other in objs:
                other.hide_render = other is not o
            select_targets([o])
            scene.render.bake.use_clear = idx == 0
            bpy.ops.object.bake(type="AO")
        for other in objs:
            other.hide_render = False
        scene.render.bake.use_clear = True
    else:
        select_targets(objs)
        bpy.ops.object.bake(type="AO")
    _remove_bake_nodes(created)

    # 4. Bake ROUGHNESS (at orm_size)
    rough_img = bpy.data.images.new(f"{prefix}_rough_raw", orm_size, orm_size, alpha=False, float_buffer=True)
    rough_img.colorspace_settings.name = "Non-Color"
    created = _add_active_bake_image_node(src_mats, rough_img)
    scene.render.bake.margin = orm_margin_px
    select_targets(objs)
    bpy.ops.object.bake(type="ROUGHNESS")
    _remove_bake_nodes(created)

    # 4b. Optional METALLIC bake (at orm_size via temporary Emission pass so 1 atlas can mix cloth & metal!)
    metal_arr = None
    if bake_metallic:
        metal_raw = bpy.data.images.new(f"{prefix}_metal_raw", orm_size, orm_size, alpha=False, float_buffer=True)
        metal_raw.colorspace_settings.name = "Non-Color"
        saved_surface = []
        for mat in src_mats:
            if mat is None or not mat.use_nodes:
                continue
            nt = mat.node_tree
            out_node = next((n for n in nt.nodes if n.type == "OUTPUT_MATERIAL"), None)
            bsdf_node = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
            if out_node is None or bsdf_node is None:
                continue
            prev_links = [lnk.from_socket for lnk in out_node.inputs["Surface"].links]
            for lnk in list(out_node.inputs["Surface"].links):
                nt.links.remove(lnk)
            em_node = nt.nodes.new("ShaderNodeEmission")
            em_node.inputs["Strength"].default_value = 1.0
            m_inp = bsdf_node.inputs.get("Metallic")
            if m_inp is not None and m_inp.is_linked:
                nt.links.new(m_inp.links[0].from_socket, em_node.inputs["Color"])
            else:
                mv = float(m_inp.default_value) if m_inp is not None else float(metallic_val)
                em_node.inputs["Color"].default_value = (mv, mv, mv, 1.0)
            nt.links.new(em_node.outputs["Emission"], out_node.inputs["Surface"])
            saved_surface.append((nt, out_node, em_node, prev_links))

        created = _add_active_bake_image_node(src_mats, metal_raw)
        scene.render.bake.margin = orm_margin_px
        select_targets(objs)
        bpy.ops.object.bake(type="EMIT")
        _remove_bake_nodes(created)

        for nt, out_node, em_node, prev_links in saved_surface:
            for lnk in list(out_node.inputs["Surface"].links):
                nt.links.remove(lnk)
            nt.nodes.remove(em_node)
            for sock in prev_links:
                nt.links.new(sock, out_node.inputs["Surface"])

        metal_arr = np.array(metal_raw.pixels[:], dtype=np.float32).reshape((orm_size, orm_size, 4))[:, :, 0]
        bpy.data.images.remove(metal_raw)

    # 5. Optional EMIT bake (at orm_size for crisp glowing gems/mushrooms/lanterns)
    emit_img = None
    if bake_emission:
        emit_raw = bpy.data.images.new(f"{prefix}_emit_raw", orm_size, orm_size, alpha=False, float_buffer=True)
        emit_raw.colorspace_settings.name = "Linear Rec.709"
        created = _add_active_bake_image_node(src_mats, emit_raw)
        scene.render.bake.margin = orm_margin_px
        select_targets(objs)
        bpy.ops.object.bake(type="EMIT")
        _remove_bake_nodes(created)

        emit_lin = np.array(emit_raw.pixels[:], dtype=np.float32).reshape((orm_size, orm_size, 4))
        emit_srgb = arr_linear_to_srgb(np.clip(emit_lin[:, :, :3], 0.0, 1.0))
        emit_rgba = np.ones((orm_size, orm_size, 4), dtype=np.float32)
        emit_rgba[:, :, :3] = emit_srgb
        emit_img = bpy.data.images.new(f"{prefix}_emit", orm_size, orm_size, alpha=False, float_buffer=False)
        emit_img.colorspace_settings.name = "sRGB"
        emit_img.pixels.foreach_set(emit_rgba.ravel())
        emit_img.pack()
        bpy.data.images.remove(emit_raw)

    # Restore visibility
    for o, h in prev_hide.items():
        o.hide_render = h

    # Post-process BaseColor: multiply warm/earthy tinted AO into linear diffuse, convert to 8-bit sRGB!
    diff_lin = np.array(diff_img.pixels[:], dtype=np.float32).reshape((tex_size, tex_size, 4))[:, :, :3]
    ao_arr = np.array(ao_img.pixels[:], dtype=np.float32).reshape((orm_size, orm_size, 4))[:, :, 0]
    rough_arr = np.array(rough_img.pixels[:], dtype=np.float32).reshape((orm_size, orm_size, 4))[:, :, 0]

    # Bilinear upsample AO from orm_size -> tex_size if needed
    if orm_size != tex_size:
        ys = np.linspace(0, orm_size - 1, tex_size)
        xs = np.linspace(0, orm_size - 1, tex_size)
        y0 = np.floor(ys).astype(np.int32)
        x0 = np.floor(xs).astype(np.int32)
        y1 = np.minimum(y0 + 1, orm_size - 1)
        x1 = np.minimum(x0 + 1, orm_size - 1)
        wy = (ys - y0)[:, None]
        wx = (xs - x0)[None, :]
        ao_hi = (
            ao_arr[np.ix_(y0, x0)] * (1 - wy) * (1 - wx)
            + ao_arr[np.ix_(y0, x1)] * (1 - wy) * wx
            + ao_arr[np.ix_(y1, x0)] * wy * (1 - wx)
            + ao_arr[np.ix_(y1, x1)] * wy * wx
        )
    else:
        ao_hi = ao_arr

    ao_hi = np.clip(ao_hi, 0.0, 1.0)[:, :, None]
    tint_lin = arr_srgb_to_linear(np.array(ao_tint_srgb, dtype=np.float32))[None, None, :]
    ao_factor = (1.0 - ao_strength) + ao_strength * (tint_lin * (1.0 - ao_hi) + ao_hi)
    albedo_lin = np.clip(diff_lin * ao_factor, 0.0, 1.0)
    # Write direct sRGB values into 8-bit sRGB image (LEARNINGS.md!)
    albedo_srgb = arr_linear_to_srgb(albedo_lin)

    albedo_rgba = np.ones((tex_size, tex_size, 4), dtype=np.float32)
    albedo_rgba[:, :, :3] = albedo_srgb
    albedo_img = bpy.data.images.new(f"{prefix}_albedo", tex_size, tex_size, alpha=False, float_buffer=False)
    albedo_img.colorspace_settings.name = "sRGB"
    albedo_img.pixels.foreach_set(albedo_rgba.ravel())
    albedo_img.pack()

    # Pack ORM (R=AO, G=Roughness, B=Metallic)
    orm_rgba = np.ones((orm_size, orm_size, 4), dtype=np.float32)
    orm_rgba[:, :, 0] = np.clip(0.32 + 0.68 * ao_arr, 0.0, 1.0)
    orm_rgba[:, :, 1] = np.clip(rough_arr, 0.06, 0.98)
    orm_rgba[:, :, 2] = np.clip(metal_arr, 0.0, 1.0) if metal_arr is not None else metallic_val
    orm_img = bpy.data.images.new(f"{prefix}_orm", orm_size, orm_size, alpha=False, float_buffer=False)
    orm_img.colorspace_settings.name = "Non-Color"
    orm_img.pixels.foreach_set(orm_rgba.ravel())
    orm_img.pack()

    norm_img.pack()

    # Clean up temporary raw float images
    bpy.data.images.remove(diff_img)
    bpy.data.images.remove(ao_img)
    bpy.data.images.remove(rough_img)

    # Build clean glTF Principled BSDF material
    mat = bpy.data.materials.new(name=f"mat_{prefix}")
    mat.use_backface_culling = not double_sided
    avg_rgb = albedo_lin.mean(axis=(0, 1))
    mat.diffuse_color = (float(avg_rgb[0]), float(avg_rgb[1]), float(avg_rgb[2]), 1.0)
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")

    tex_alb = nt.nodes.new("ShaderNodeTexImage")
    tex_alb.image = albedo_img
    nt.links.new(tex_alb.outputs["Color"], bsdf.inputs["Base Color"])

    wire_packed_orm(nt, bsdf, orm_img)

    tex_norm = nt.nodes.new("ShaderNodeTexImage")
    tex_norm.image = norm_img
    norm_map = nt.nodes.new("ShaderNodeNormalMap")
    norm_map.inputs["Strength"].default_value = normal_strength
    nt.links.new(tex_norm.outputs["Color"], norm_map.inputs["Color"])
    nt.links.new(norm_map.outputs["Normal"], bsdf.inputs["Normal"])

    if emit_img is not None and "Emission Color" in bsdf.inputs:
        tex_emit = nt.nodes.new("ShaderNodeTexImage")
        tex_emit.image = emit_img
        nt.links.new(tex_emit.outputs["Color"], bsdf.inputs["Emission Color"])
        bsdf.inputs["Emission Strength"].default_value = emission_strength if emission_strength > 0 else 1.0

    if sheen_weight > 0.0 and "Sheen Weight" in bsdf.inputs:
        bsdf.inputs["Sheen Weight"].default_value = sheen_weight
        bsdf.inputs["Sheen Roughness"].default_value = sheen_roughness
        bsdf.inputs["Sheen Tint"].default_value = hex_rgba(sheen_tint_hex)

    if coat_weight > 0.0 and "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = coat_weight
        bsdf.inputs["Coat Roughness"].default_value = coat_roughness

    # Assign unified baked material to all target objects
    for obj in objs:
        obj.data.materials.clear()
        obj.data.materials.append(mat)

    return mat, {"albedo": albedo_img, "normal": norm_img, "orm": orm_img, "emit": emit_img}


def render_nest_studio_shot(
    filepath: str,
    cam_pos: Vector,
    target: Vector,
    lens: float = 54.0,
    res: int = 960,
    samples: int = 24,
) -> None:
    """Render a sunlit studio preview matching the concept-sheet warm cream floor look."""
    os.makedirs(os.path.dirname(filepath), exist_ok=True)
    scene = bpy.context.scene
    configure_studio_render_engine(scene, cycles_samples=samples)
    scene.render.resolution_x = res
    scene.render.resolution_y = res
    scene.render.film_transparent = False

    # Soft studio floor catcher
    bpy.ops.mesh.primitive_plane_add(size=4.0, location=(0.0, 0.0, -0.0005))
    floor = bpy.context.active_object
    floor.name = "_studio_floor"
    fmat = bpy.data.materials.new("_studio_floor_mat")
    fmat.diffuse_color = hex_rgba("#EFE8DC")
    bsdf = fmat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = hex_rgba("#EFE8DC")
    bsdf.inputs["Roughness"].default_value = 0.85
    floor.data.materials.append(fmat)

    world = bpy.data.worlds.new("_NestPreviewWorld")
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = hex_rgba("#EFE7DA")
        bg.inputs["Strength"].default_value = 0.42
    prev_world = scene.world
    scene.world = world

    lights = []
    for lname, loc, energy, color, size in [
        ("KeySun", (0.78, -0.95, 1.18), 30.0, (1.0, 0.95, 0.86), 0.70),
        ("FillSky", (-0.88, -0.55, 0.72), 11.0, (0.84, 0.92, 1.0), 1.0),
        ("WarmRim", (0.10, 0.95, 0.65), 16.0, (1.0, 0.90, 0.74), 0.80),
    ]:
        ldata = bpy.data.lights.new(lname, type="AREA")
        ldata.shape = "DISK"
        ldata.energy = energy
        ldata.color = color
        ldata.size = size
        lobj = bpy.data.objects.new(lname, ldata)
        bpy.context.collection.objects.link(lobj)
        lobj.location = loc
        lobj.rotation_euler = (target - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
        lights.append((lobj, ldata))

    cam_data = bpy.data.cameras.new("_NestPreviewCam")
    cam_obj = bpy.data.objects.new("_NestPreviewCam", cam_data)
    bpy.context.collection.objects.link(cam_obj)
    scene.camera = cam_obj
    cam_obj.location = cam_pos
    cam_obj.rotation_euler = (target - cam_pos).to_track_quat("-Z", "Y").to_euler()
    cam_data.lens = lens

    scene.render.filepath = filepath
    bpy.ops.render.render(write_still=True)

    bpy.data.objects.remove(cam_obj, do_unlink=True)
    bpy.data.cameras.remove(cam_data, do_unlink=True)
    bpy.data.objects.remove(floor, do_unlink=True)
    bpy.data.materials.remove(fmat, do_unlink=True)
    for lobj, ldata in lights:
        bpy.data.objects.remove(lobj, do_unlink=True)
        bpy.data.lights.remove(ldata, do_unlink=True)
    scene.world = prev_world
    bpy.data.worlds.remove(world, do_unlink=True)


def export_ktx2_glb(filepath: str, objs: list) -> tuple[int, int]:
    """Triangulate n-gons, export glTF 2.0 KTX2 with MikkTSpace tangents, and strip PNG fallbacks."""
    triangulate_ngons(objs)
    os.makedirs(os.path.dirname(filepath), exist_ok=True)
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objs:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]

    bpy.ops.export_scene.gltf(
        filepath=filepath,
        use_selection=True,
        export_format="GLB",
        export_yup=True,
        export_tangents=True,
        export_apply=True,
        export_animations=False,
        export_image_format="AUTO",
        export_image_add_compressed_images=True,
        export_compressed_images_type="KTX2",
        export_compressed_images_fallback=False,
        export_use_ktx_compression=True,
        export_ktx_zstd_level=15,
        export_image_quality=92,
    )
    return strip_ktx2_fallback_images(filepath)
