"""
Post-export helper for Blender 5.3 KTX2 (KHR_texture_basisu) glTF binaries (.glb).

Blender 5.3.1 natively encodes Basis Universal KTX2 textures (ETC1S for color maps,
UASTC + Zstd UNORM for non-color normal/ORM data maps) via its bundled
`libbf_intern_ktx_bridge`, but still embeds the original PNG fallback image alongside
each KTX2 image. This helper strips redundant fallback images, repacks the BIN chunk
with strict 4-byte alignment, and marks `KHR_texture_basisu` in `extensionsRequired`
for optimal Quest 3 / mobile GPU VRAM and lean download size (fully compatible with
Three.js r187 KTX2Loader, Blender 5.3 importer, and Godot 4 GLTFDocumentExtensionTextureKTX).
"""

import json
import os
import struct

GLB_MAGIC = 0x46546C67  # "glTF"
CHUNK_JSON = 0x4E4F534A  # "JSON"
CHUNK_BIN = 0x004E4942  # "BIN\0"


def strip_ktx2_fallback_images(glb_path: str) -> tuple[int, int]:
    """Strip redundant PNG/WebP fallback images from a KTX2-enabled .glb in place.

    Returns (before_bytes, after_bytes).
    """
    with open(glb_path, "rb") as f:
        raw = f.read()

    before_size = len(raw)
    magic, version, total_len = struct.unpack_from("<III", raw, 0)
    if magic != GLB_MAGIC or version != 2:
        raise ValueError(f"Invalid GLB header in {glb_path}: magic={hex(magic)} version={version}")
    if total_len > len(raw):
        raise ValueError(f"Truncated GLB {glb_path}: header={total_len}, actual={len(raw)}")

    json_len, json_type = struct.unpack_from("<II", raw, 12)
    if json_type != CHUNK_JSON:
        raise ValueError(f"Expected JSON chunk first in {glb_path}")
    gltf = json.loads(raw[20 : 20 + json_len].decode("utf-8"))

    bin_offset = 20 + json_len
    bin_data = b""
    if bin_offset + 8 <= total_len:
        bin_len, bin_type = struct.unpack_from("<II", raw, bin_offset)
        if bin_type != CHUNK_BIN:
            raise ValueError(f"Unexpected second chunk type {hex(bin_type)} in {glb_path}")
        bin_data = raw[bin_offset + 8 : bin_offset + 8 + bin_len]

    textures = gltf.get("textures", [])
    images = gltf.get("images", [])
    buffer_views = gltf.get("bufferViews", [])
    accessors = gltf.get("accessors", [])

    # 1. Remove fallback texture.source whenever KHR_texture_basisu provides a KTX2 image
    ktx_texture_count = 0
    for tex in textures:
        exts = tex.get("extensions")
        if isinstance(exts, dict) and "KHR_texture_basisu" in exts:
            ktx_src = exts["KHR_texture_basisu"].get("source")
            if isinstance(ktx_src, int):
                ktx_texture_count += 1
                tex.pop("source", None)
                exts.pop("EXT_texture_webp", None)

    if ktx_texture_count == 0:
        return before_size, before_size

    # 2. Keep only images still referenced by any texture
    used_image_indices: set[int] = set()
    for tex in textures:
        if isinstance(tex.get("source"), int):
            used_image_indices.add(tex["source"])
        exts = tex.get("extensions") or {}
        for ext_name in ("KHR_texture_basisu", "EXT_texture_webp"):
            ext = exts.get(ext_name)
            if isinstance(ext, dict) and isinstance(ext.get("source"), int):
                used_image_indices.add(ext["source"])

    img_remap: dict[int, int] = {}
    new_images = []
    for old_idx, img in enumerate(images):
        if old_idx in used_image_indices:
            img_remap[old_idx] = len(new_images)
            new_images.append(img)

    for tex in textures:
        if isinstance(tex.get("source"), int):
            tex["source"] = img_remap[tex["source"]]
        exts = tex.get("extensions") or {}
        for ext_name in ("KHR_texture_basisu", "EXT_texture_webp"):
            ext = exts.get(ext_name)
            if isinstance(ext, dict) and isinstance(ext.get("source"), int):
                ext["source"] = img_remap[ext["source"]]

    gltf["images"] = new_images

    # 3. Keep only bufferViews still referenced by kept images or accessors
    used_bv_indices: set[int] = set()
    for img in new_images:
        if isinstance(img.get("bufferView"), int):
            used_bv_indices.add(img["bufferView"])
    for acc in accessors:
        if isinstance(acc.get("bufferView"), int):
            used_bv_indices.add(acc["bufferView"])
        sparse = acc.get("sparse")
        if isinstance(sparse, dict):
            for key in ("indices", "values"):
                sub = sparse.get(key)
                if isinstance(sub, dict) and isinstance(sub.get("bufferView"), int):
                    used_bv_indices.add(sub["bufferView"])

    bv_remap: dict[int, int] = {}
    new_buffer_views = []
    new_bin_parts: list[bytes] = []
    cursor = 0

    for old_idx, bv in enumerate(buffer_views):
        if old_idx not in used_bv_indices:
            continue
        old_offset = bv.get("byteOffset", 0)
        byte_len = bv["byteLength"]
        chunk = bin_data[old_offset : old_offset + byte_len]

        # Enforce strict 4-byte alignment per glTF 2.0 specification
        pad = (4 - (cursor % 4)) % 4
        if pad:
            new_bin_parts.append(b"\x00" * pad)
            cursor += pad

        new_bv = dict(bv)
        new_bv["byteOffset"] = cursor
        bv_remap[old_idx] = len(new_buffer_views)
        new_buffer_views.append(new_bv)
        new_bin_parts.append(chunk)
        cursor += len(chunk)

    for img in new_images:
        if isinstance(img.get("bufferView"), int):
            img["bufferView"] = bv_remap[img["bufferView"]]
    for acc in accessors:
        if isinstance(acc.get("bufferView"), int):
            acc["bufferView"] = bv_remap[acc["bufferView"]]
        sparse = acc.get("sparse")
        if isinstance(sparse, dict):
            for key in ("indices", "values"):
                sub = sparse.get(key)
                if isinstance(sub, dict) and isinstance(sub.get("bufferView"), int):
                    sub["bufferView"] = bv_remap[sub["bufferView"]]

    gltf["bufferViews"] = new_buffer_views

    # Final 4-byte zero-padding for BIN chunk
    bin_pad = (4 - (cursor % 4)) % 4
    if bin_pad:
        new_bin_parts.append(b"\x00" * bin_pad)
        cursor += bin_pad
    new_bin = b"".join(new_bin_parts)

    if gltf.get("buffers"):
        gltf["buffers"][0]["byteLength"] = len(new_bin)

    # 4. Update extensionsUsed / extensionsRequired accurately
    has_webp = any(img.get("mimeType") == "image/webp" for img in new_images)
    ext_used = list(gltf.get("extensionsUsed", []))
    ext_req = list(gltf.get("extensionsRequired", []))
    if "KHR_texture_basisu" not in ext_used:
        ext_used.append("KHR_texture_basisu")
    if "KHR_texture_basisu" not in ext_req:
        ext_req.append("KHR_texture_basisu")
    if not has_webp:
        ext_used = [e for e in ext_used if e != "EXT_texture_webp"]
        ext_req = [e for e in ext_req if e != "EXT_texture_webp"]
    gltf["extensionsUsed"] = ext_used
    gltf["extensionsRequired"] = ext_req

    # 5. Reassemble 4-byte-aligned GLB
    json_bytes = json.dumps(gltf, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    json_pad = (4 - (len(json_bytes) % 4)) % 4
    if json_pad:
        json_bytes += b" " * json_pad

    out_total = 12 + 8 + len(json_bytes) + 8 + len(new_bin)
    header = struct.pack("<III", GLB_MAGIC, 2, out_total)
    json_hdr = struct.pack("<II", len(json_bytes), CHUNK_JSON)
    bin_hdr = struct.pack("<II", len(new_bin), CHUNK_BIN)

    tmp_path = f"{glb_path}.ktx2tmp"
    with open(tmp_path, "wb") as f:
        f.write(header)
        f.write(json_hdr)
        f.write(json_bytes)
        f.write(bin_hdr)
        f.write(new_bin)
    os.replace(tmp_path, glb_path)

    after_size = os.path.getsize(glb_path)
    print(
        f"Stripped KTX2 PNG fallbacks ({ktx_texture_count} KTX2 textures): "
        f"{before_size / 1048576:.2f} MiB -> {after_size / 1048576:.2f} MiB"
    )
    return before_size, after_size
