"""
Reusable Blender 5.x helper for baking flat-color PBR props into a single
shared palette-atlas material (BaseColor + ORM + optional Emissive) with
clean, non-degenerate UV0 (TEXCOORD_0) coordinates.

Cuts multi-material static props (wearables.glb, toys.glb, egg_and_nest.glb)
down to 1 draw call per mesh while preserving exact Principled BSDF Base Color,
Roughness, Metallic, and Emission Strength values — and ensures 100% valid UV0
coverage for glb_audit.py and Godot 4 / Three.js r187!
"""

import math
import bpy


def linear_to_srgb(c: float) -> float:
    c = max(0.0, min(1.0, float(c)))
    if c <= 0.0031308:
        return c * 12.92
    return 1.055 * (c ** (1.0 / 2.4)) - 0.055


def ensure_spherical_uvs(obj: bpy.types.Object) -> None:
    """Assigns clean non-degenerate [0.02, 0.98] spherical UVs if an object lacks UV0."""
    mesh = obj.data
    if not isinstance(mesh, bpy.types.Mesh) or len(mesh.polygons) == 0:
        return
    uv_layer = mesh.uv_layers.active or mesh.uv_layers.new(name="UVMap")
    mesh.uv_layers.active = uv_layer
    uv_data = uv_layer.data

    # Compute local centroid so UVs wrap cleanly around each prop
    cx = sum(v.co.x for v in mesh.vertices) / max(1, len(mesh.vertices))
    cy = sum(v.co.y for v in mesh.vertices) / max(1, len(mesh.vertices))
    cz = sum(v.co.z for v in mesh.vertices) / max(1, len(mesh.vertices))

    for poly in mesh.polygons:
        for li in poly.loop_indices:
            v = mesh.vertices[mesh.loops[li].vertex_index].co
            dx, dy, dz = v.x - cx, v.y - cy, v.z - cz
            r = math.sqrt(dx * dx + dy * dy + dz * dz) + 1e-6
            u = 0.02 + 0.96 * ((math.atan2(dy, dx) / math.tau) + 0.5)
            vv = 0.02 + 0.96 * (math.acos(max(-1.0, min(1.0, dz / r))) / math.pi)
            uv_data[li].uv = (max(0.01, min(0.99, u)), max(0.01, min(0.99, vv)))


def _extract_bsdf_props(mat: bpy.types.Material) -> dict:
    base_lin = (0.8, 0.8, 0.8)
    rough = 0.5
    metal = 0.0
    emit_lin = (0.0, 0.0, 0.0)
    emit_str = 0.0
    if mat.node_tree:
        bsdf = mat.node_tree.nodes.get("Principled BSDF")
        if bsdf:
            bc = bsdf.inputs["Base Color"].default_value
            base_lin = (float(bc[0]), float(bc[1]), float(bc[2]))
            rough = float(bsdf.inputs["Roughness"].default_value)
            metal = float(bsdf.inputs["Metallic"].default_value)
            if "Emission Color" in bsdf.inputs and "Emission Strength" in bsdf.inputs:
                ec = bsdf.inputs["Emission Color"].default_value
                emit_lin = (float(ec[0]), float(ec[1]), float(ec[2]))
                emit_str = float(bsdf.inputs["Emission Strength"].default_value)
    return {
        "base_lin": base_lin,
        "rough": max(0.0, min(1.0, rough)),
        "metal": max(0.0, min(1.0, metal)),
        "emit_lin": emit_lin,
        "emit_str": max(0.0, emit_str),
    }


def bake_palette_atlas(
    objs: list[bpy.types.Object],
    mat_name: str = "mat_palette_atlas",
    skip_materials: set[str] | None = None,
) -> bpy.types.Material | None:
    """
    Merges all flat-color Principled BSDF materials across `objs` (excluding `skip_materials`)
    into one shared palette-atlas material with 8x8 solid-color swatch cells and non-degenerate UV0.
    Also guarantees valid non-degenerate UV0 on skipped-material polygons.
    """
    skip = skip_materials or set()
    palette_entries: list[dict] = []
    mat_to_idx: dict[str, int] = {}

    for obj in objs:
        mesh = obj.data
        if not isinstance(mesh, bpy.types.Mesh):
            continue
        for mat in mesh.materials:
            if mat is None or mat.name in skip or mat.name in mat_to_idx:
                continue
            mat_to_idx[mat.name] = len(palette_entries)
            palette_entries.append(_extract_bsdf_props(mat))

    if not palette_entries:
        for obj in objs:
            ensure_spherical_uvs(obj)
        return None

    # Pick grid dimensions (e.g. 8x8 = 64 swatches, 8 px per swatch -> 64x64 texture!)
    grid_n = max(4, math.ceil(math.sqrt(len(palette_entries))))
    cell_px = 8
    tex_size = grid_n * cell_px

    max_emit_str = max((e["emit_str"] for e in palette_entries), default=0.0)
    has_emission = max_emit_str > 1e-4

    bc_pixels = [0.0] * (tex_size * tex_size * 4)
    orm_pixels = [0.0] * (tex_size * tex_size * 4)
    em_pixels = [0.0] * (tex_size * tex_size * 4) if has_emission else None

    for idx, entry in enumerate(palette_entries):
        gx = idx % grid_n
        gy = idx // grid_n
        br, bg, bb = (linear_to_srgb(c) for c in entry["base_lin"])
        rough = entry["rough"]
        metal = entry["metal"]
        if has_emission:
            scale = entry["emit_str"] / max_emit_str
            er, eg, eb = (linear_to_srgb(c * scale) for c in entry["emit_lin"])
        else:
            er = eg = eb = 0.0

        for py in range(gy * cell_px, (gy + 1) * cell_px):
            for px in range(gx * cell_px, (gx + 1) * cell_px):
                off = (py * tex_size + px) * 4
                bc_pixels[off : off + 4] = [br, bg, bb, 1.0]
                # glTF 2.0 MetallicRoughness convention: R = AO (1.0), G = Roughness, B = Metallic
                orm_pixels[off : off + 4] = [1.0, rough, metal, 1.0]
                if em_pixels is not None:
                    em_pixels[off : off + 4] = [er, eg, eb, 1.0]

    bc_img = bpy.data.images.new(f"{mat_name}_basecolor", width=tex_size, height=tex_size, alpha=False)
    bc_img.colorspace_settings.name = "sRGB"
    bc_img.pixels.foreach_set(bc_pixels)
    bc_img.pack()

    orm_img = bpy.data.images.new(f"{mat_name}_orm", width=tex_size, height=tex_size, alpha=False)
    orm_img.colorspace_settings.name = "Non-Color"
    orm_img.pixels.foreach_set(orm_pixels)
    orm_img.pack()

    em_img = None
    if em_pixels is not None:
        em_img = bpy.data.images.new(f"{mat_name}_emissive", width=tex_size, height=tex_size, alpha=False)
        em_img.colorspace_settings.name = "sRGB"
        em_img.pixels.foreach_set(em_pixels)
        em_img.pack()

    # Build the single shared Principled BSDF material
    atlas_mat = bpy.data.materials.new(name=mat_name)
    atlas_mat.diffuse_color = (0.85, 0.85, 0.85, 1.0)
    nt = atlas_mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Roughness"].default_value = 1.0
    bsdf.inputs["Metallic"].default_value = 1.0

    bc_node = nt.nodes.new("ShaderNodeTexImage")
    bc_node.image = bc_img
    bc_node.interpolation = "Closest"
    nt.links.new(bc_node.outputs["Color"], bsdf.inputs["Base Color"])

    orm_node = nt.nodes.new("ShaderNodeTexImage")
    orm_node.image = orm_img
    orm_node.interpolation = "Closest"
    sep_node = nt.nodes.new("ShaderNodeSeparateColor")
    nt.links.new(orm_node.outputs["Color"], sep_node.inputs["Color"])
    nt.links.new(sep_node.outputs["Green"], bsdf.inputs["Roughness"])
    nt.links.new(sep_node.outputs["Blue"], bsdf.inputs["Metallic"])

    if em_img is not None and "Emission Color" in bsdf.inputs:
        em_node = nt.nodes.new("ShaderNodeTexImage")
        em_node.image = em_img
        em_node.interpolation = "Closest"
        nt.links.new(em_node.outputs["Color"], bsdf.inputs["Emission Color"])
        bsdf.inputs["Emission Strength"].default_value = max_emit_str

    # Remap every mesh polygon to either the shared atlas swatch or keep skipped material with valid UVs
    uv_rad = 0.22 / grid_n  # Stays strictly inside the inner 4x4 safe core of each 8x8 swatch!

    for obj in objs:
        mesh = obj.data
        if not isinstance(mesh, bpy.types.Mesh) or len(mesh.polygons) == 0:
            continue

        orig_mats = list(mesh.materials)
        has_atlased_face = any(
            (orig_mats[p.material_index].name in mat_to_idx)
            for p in mesh.polygons
            if p.material_index < len(orig_mats) and orig_mats[p.material_index] is not None
        )

        # Ensure baseline spherical UVs exist first (covers skipped-material faces cleanly)
        ensure_spherical_uvs(obj)
        uv_data = mesh.uv_layers.active.data

        if not has_atlased_face:
            continue

        # Build compact new material list: [atlas_mat, ...any kept skipped materials]
        new_mats: list[bpy.types.Material] = [atlas_mat]
        kept_remap: dict[int, int] = {}
        for old_i, m in enumerate(orig_mats):
            if m is not None and m.name in skip:
                kept_remap[old_i] = len(new_mats)
                new_mats.append(m)

        # Assign UVs & remapped material indices per polygon
        new_poly_mats: list[int] = []
        for poly in mesh.polygons:
            old_i = poly.material_index
            old_mat = orig_mats[old_i] if old_i < len(orig_mats) else None
            if old_mat is not None and old_mat.name in mat_to_idx:
                swatch_idx = mat_to_idx[old_mat.name]
                gx = swatch_idx % grid_n
                gy = swatch_idx // grid_n
                cu = (gx + 0.5) / grid_n
                cv = (gy + 0.5) / grid_n
                # Deterministic vertex-space micro-offset keeps shared vertices welded in glTF
                # while keeping every triangle strictly inside the solid swatch cell with non-zero UV area!
                for li in poly.loop_indices:
                    v = mesh.vertices[mesh.loops[li].vertex_index].co
                    du = (math.sin(v.x * 137.0 + v.y * 73.0 + v.z * 41.0)) * uv_rad
                    dv = (math.cos(v.x * 59.0 - v.y * 113.0 + v.z * 89.0)) * uv_rad
                    uv_data[li].uv = (cu + du, cv + dv)
                new_poly_mats.append(0)
            else:
                new_poly_mats.append(kept_remap.get(old_i, 0))

        mesh.materials.clear()
        for m in new_mats:
            mesh.materials.append(m)
        for poly, m_idx in zip(mesh.polygons, new_poly_mats, strict=True):
            poly.material_index = m_idx

    return atlas_mat
